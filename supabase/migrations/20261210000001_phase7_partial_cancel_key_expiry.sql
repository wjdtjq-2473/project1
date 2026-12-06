-- =====================================================================
-- PHASE 7
--  1. Partial cancels. Coupang reports per option line: shippingCount
--     (ordered) and cancelCount (confirmed canceled units). A line keeps
--     its status when only some units are canceled; the canceled units go
--     back to stock once, in steps (idempotent per cumulative total).
--  2. Coupang Open API keys expire after 180 days: store the expiry date.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Partial cancels
-- ---------------------------------------------------------------------
alter table public.order_items
  add column canceled_quantity integer not null default 0;

update public.order_items set canceled_quantity = quantity where status = 'canceled';

alter table public.order_items
  add constraint order_items_canceled_quantity_check
  check (canceled_quantity >= 0 and canceled_quantity <= quantity);

-- Same rules as PHASE 5, plus step 3 now handles partial cancels:
--  1) lines not yet deducted follow their option's current link
--  2) deduct each tracked line once (full quantity) unless fully canceled
--  3) give back canceled units: target = quantity if status 'canceled',
--     else canceled_quantity. Only the part not given back yet is added,
--     with event key 'cancel:<line>:<target>' (PHASE 5 rows used
--     'cancel:<line>' and count as already given back). Decreases are
--     ignored: stock is never deducted again by a cancel correction.
create or replace function public.reconcile_order_stock(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r        record;
  v_count  integer := 0;
begin
  if not public.is_service_role() and (auth.uid() is null or auth.uid() <> p_user_id) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  update public.order_items oi
     set product_id = ci.product_id
    from public.coupang_items ci
   where oi.user_id = p_user_id
     and ci.user_id = p_user_id
     and ci.id = oi.coupang_item_id
     and not oi.sale_applied
     and oi.product_id is distinct from ci.product_id;

  for r in
    select oi.id, oi.product_id, oi.quantity
      from public.order_items oi
      join public.products p on p.id = oi.product_id and p.user_id = oi.user_id
     where oi.user_id = p_user_id
       and not oi.sale_applied
       and oi.status <> 'canceled'
       and oi.canceled_quantity < oi.quantity
       and oi.ordered_at >= p.tracking_started_at
     order by oi.ordered_at
     for update of oi
  loop
    if public.stock_movement_internal(p_user_id, r.product_id, -r.quantity, 'sale', 'sale:' || r.id, r.id) is not null then
      v_count := v_count + 1;
    end if;
    update public.order_items set sale_applied = true where id = r.id;
  end loop;

  for r in
    select oi.id, sm.product_id,
           case when oi.status = 'canceled' then oi.quantity else oi.canceled_quantity end as target,
           coalesce((select sum(c.quantity_delta)
                       from public.stock_movements c
                      where c.user_id = p_user_id
                        and c.reason = 'cancel'
                        and (c.event_key = 'cancel:' || oi.id or c.event_key like 'cancel:' || oi.id || ':%')), 0)::integer as given
      from public.order_items oi
      join public.stock_movements sm
        on sm.user_id = oi.user_id and sm.event_key = 'sale:' || oi.id
     where oi.user_id = p_user_id
       and oi.sale_applied
       and (oi.status = 'canceled' or oi.canceled_quantity > 0)
  loop
    if r.target > r.given then
      if public.stock_movement_internal(p_user_id, r.product_id, r.target - r.given, 'cancel',
                                        'cancel:' || r.id || ':' || r.target, r.id) is not null then
        v_count := v_count + 1;
      end if;
    end if;
  end loop;

  return v_count;
end;
$$;

-- Return restock gives back only the units that were not canceled.
create or replace function public.confirm_return_restock(p_order_item_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := auth.uid();
  v_item     record;
  v_product  uuid;
  v_stock    integer;
  v_qty      integer;
begin
  if v_uid is null then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  select id, status, quantity, canceled_quantity, product_id, return_restocked
    into v_item
    from public.order_items
   where id = p_order_item_id and user_id = v_uid
   for update;
  if not found then
    raise exception 'ORDER_ITEM_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_item.status <> 'returned' then
    raise exception 'NOT_RETURNED' using errcode = '22023';
  end if;
  if v_item.return_restocked then
    return null;
  end if;
  v_qty := v_item.quantity - v_item.canceled_quantity;
  if v_qty <= 0 then
    raise exception 'NOT_RETURNED' using errcode = '22023';
  end if;

  select product_id into v_product
    from public.stock_movements
   where user_id = v_uid and event_key = 'sale:' || v_item.id;
  v_product := coalesce(v_product, v_item.product_id);
  if v_product is null then
    raise exception 'NO_LINKED_PRODUCT' using errcode = '22023';
  end if;

  perform public.stock_movement_internal(v_uid, v_product, v_qty, 'return_restock', 'return:' || v_item.id, v_item.id);
  update public.order_items set return_restocked = true where id = v_item.id;

  select current_stock into v_stock from public.products where id = v_product;
  return v_stock;
end;
$$;

revoke all on function public.confirm_return_restock(uuid) from public, anon, service_role;
grant execute on function public.confirm_return_restock(uuid) to authenticated;

-- Demand excludes canceled units (and canceled / returned lines).
create or replace function public.product_sales_since(p_since timestamptz)
returns table (product_id uuid, units bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select oi.product_id, sum(oi.quantity - oi.canceled_quantity)::bigint
    from public.order_items oi
   where oi.product_id is not null
     and oi.ordered_at >= p_since
     and oi.status not in ('canceled', 'returned')
   group by oi.product_id;
$$;

create or replace function public.daily_sales_since(p_since timestamptz)
returns table (day date, units bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select (oi.ordered_at at time zone 'Asia/Seoul')::date as day, sum(oi.quantity - oi.canceled_quantity)::bigint
    from public.order_items oi
   where oi.ordered_at >= p_since
     and oi.status not in ('canceled', 'returned')
   group by 1
   order by 1;
$$;

-- ---------------------------------------------------------------------
-- 2. API key expiry (Coupang: valid for 180 days)
-- ---------------------------------------------------------------------
alter table public.integrations
  add column key_expires_at       date,
  -- true when the date was estimated (saved date + 180 days), not entered.
  add column key_expiry_estimated boolean not null default false;

grant select (key_expires_at, key_expiry_estimated) on public.integrations to authenticated;
