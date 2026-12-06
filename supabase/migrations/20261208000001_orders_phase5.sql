-- =====================================================================
-- PHASE 5: orders → stock
--
-- Rules (approved):
--  * A line that is not canceled deducts its quantity ONCE ("sale:<id>").
--  * If it is canceled after the deduction, the quantity is added back
--    ONCE ("cancel:<id>").
--  * return_requested / returned change nothing automatically. The seller
--    confirms a restock ("return:<id>").
--  * Only orders placed at/after the product's tracking start (when it was
--    registered and its opening stock counted) change stock. Earlier
--    orders are still used for sales statistics.
--  * Lines of options that are not linked to a product are stored only.
--  * Coupang's own sellable stock is never changed by this service.
-- =====================================================================

alter table public.order_items
  add column ordered_at   timestamptz not null default now(),
  add column sale_applied boolean     not null default false;

create index order_items_user_ordered_at_idx on public.order_items (user_id, ordered_at desc);

-- ---------------------------------------------------------------------
-- Internal ledger writer: same as apply_stock_movement() but without the
-- caller checks. Callable only by other SECURITY DEFINER functions here.
-- ---------------------------------------------------------------------
create or replace function public.stock_movement_internal(
  p_user_id        uuid,
  p_product_id     uuid,
  p_delta          integer,
  p_reason         text,
  p_event_key      text,
  p_order_item_id  uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new_stock integer;
  v_id        uuid;
begin
  if p_delta = 0 then
    raise exception 'ZERO_DELTA' using errcode = '22023';
  end if;

  perform 1 from public.products
  where id = p_product_id and user_id = p_user_id
  for update;
  if not found then
    raise exception 'PRODUCT_NOT_FOUND' using errcode = 'P0002';
  end if;

  insert into public.stock_movements
    (user_id, product_id, order_item_id, quantity_delta, stock_after, reason, event_key, created_by)
  select p_user_id, p_product_id, p_order_item_id, p_delta,
         current_stock + p_delta, p_reason, p_event_key, auth.uid()
  from public.products where id = p_product_id
  on conflict (user_id, event_key) do nothing
  returning id, stock_after into v_id, v_new_stock;

  if v_id is null then
    return null; -- already applied
  end if;

  update public.products set current_stock = v_new_stock where id = p_product_id;
  return v_id;
end;
$$;

revoke all on function public.stock_movement_internal(uuid, uuid, integer, text, text, uuid)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Applies the order rules for one user. Idempotent: safe to run after
-- every sync and after every link change. Returns the number of ledger
-- rows written.
-- ---------------------------------------------------------------------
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

  -- 1) Lines not yet deducted follow their option's current product link.
  update public.order_items oi
     set product_id = ci.product_id
    from public.coupang_items ci
   where oi.user_id = p_user_id
     and ci.user_id = p_user_id
     and ci.id = oi.coupang_item_id
     and not oi.sale_applied
     and oi.product_id is distinct from ci.product_id;

  -- 2) Deduct sales (linked, not canceled, ordered after tracking start).
  for r in
    select oi.id, oi.product_id, oi.quantity
      from public.order_items oi
      join public.products p on p.id = oi.product_id and p.user_id = oi.user_id
     where oi.user_id = p_user_id
       and not oi.sale_applied
       and oi.status <> 'canceled'
       and oi.ordered_at >= p.tracking_started_at
     order by oi.ordered_at
     for update of oi
  loop
    if public.stock_movement_internal(p_user_id, r.product_id, -r.quantity, 'sale', 'sale:' || r.id, r.id) is not null then
      v_count := v_count + 1;
    end if;
    update public.order_items set sale_applied = true where id = r.id;
  end loop;

  -- 3) Add back canceled lines whose sale was deducted (same product).
  for r in
    select oi.id, oi.quantity, sm.product_id
      from public.order_items oi
      join public.stock_movements sm
        on sm.user_id = oi.user_id and sm.event_key = 'sale:' || oi.id
     where oi.user_id = p_user_id
       and oi.status = 'canceled'
       and oi.sale_applied
       and not exists (
         select 1 from public.stock_movements c
          where c.user_id = p_user_id and c.event_key = 'cancel:' || oi.id)
  loop
    if public.stock_movement_internal(p_user_id, r.product_id, r.quantity, 'cancel', 'cancel:' || r.id, r.id) is not null then
      v_count := v_count + 1;
    end if;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.reconcile_order_stock(uuid) from public, anon;
grant execute on function public.reconcile_order_stock(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Seller confirms that a returned item came back in sellable condition.
-- Returns the product's new stock, or null when already confirmed.
-- ---------------------------------------------------------------------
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
begin
  if v_uid is null then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  select id, status, quantity, product_id, return_restocked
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

  -- Restock the product the sale was deducted from, else the linked one.
  select product_id into v_product
    from public.stock_movements
   where user_id = v_uid and event_key = 'sale:' || v_item.id;
  v_product := coalesce(v_product, v_item.product_id);
  if v_product is null then
    raise exception 'NO_LINKED_PRODUCT' using errcode = '22023';
  end if;

  perform public.stock_movement_internal(v_uid, v_product, v_item.quantity, 'return_restock', 'return:' || v_item.id, v_item.id);
  update public.order_items set return_restocked = true where id = v_item.id;

  select current_stock into v_stock from public.products where id = v_product;
  return v_stock;
end;
$$;

revoke all on function public.confirm_return_restock(uuid) from public, anon, service_role;
grant execute on function public.confirm_return_restock(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Sales statistics (run as the caller, so RLS limits them to own rows).
-- Canceled and returned lines are not counted as demand.
-- ---------------------------------------------------------------------
create or replace function public.product_sales_since(p_since timestamptz)
returns table (product_id uuid, units bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select oi.product_id, sum(oi.quantity)::bigint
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
  select (oi.ordered_at at time zone 'Asia/Seoul')::date as day, sum(oi.quantity)::bigint
    from public.order_items oi
   where oi.ordered_at >= p_since
     and oi.status not in ('canceled', 'returned')
   group by 1
   order by 1;
$$;

revoke all on function public.product_sales_since(timestamptz) from public, anon;
revoke all on function public.daily_sales_since(timestamptz) from public, anon;
grant execute on function public.product_sales_since(timestamptz) to authenticated, service_role;
grant execute on function public.daily_sales_since(timestamptz) to authenticated, service_role;
