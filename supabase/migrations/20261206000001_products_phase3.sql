-- =====================================================================
-- PHASE 3: product management helpers
--  * products.stock_state: derived stock state for filtering/counting
--  * set_stock_level(): "set to counted quantity" adjustment, computed
--    atomically inside the database (no read-then-write race)
-- =====================================================================

-- 'out'  : current_stock <= 0
-- 'low'  : current_stock <= safety_stock
-- 'ok'   : otherwise
alter table public.products
  add column stock_state text generated always as (
    case
      when current_stock <= 0 then 'out'
      when current_stock <= safety_stock then 'low'
      else 'ok'
    end
  ) stored;

create index products_user_stock_state_idx on public.products (user_id, stock_state);

-- Sets a product's stock to an absolute counted quantity (stocktake).
-- Idempotent on event_key. Returns the resulting stock level.
create or replace function public.set_stock_level(
  p_product_id  uuid,
  p_target      integer,
  p_event_key   text,
  p_note        text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := auth.uid();
  v_current  integer;
begin
  if v_uid is null then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_target is null or p_target < 0 or p_target > 10000000 then
    raise exception 'INVALID_TARGET' using errcode = '22023';
  end if;

  select current_stock into v_current
  from public.products
  where id = p_product_id and user_id = v_uid
  for update;
  if not found then
    raise exception 'PRODUCT_NOT_FOUND' using errcode = 'P0002';
  end if;

  -- Already applied (double submit / retry): report the current level.
  if exists (select 1 from public.stock_movements where user_id = v_uid and event_key = p_event_key) then
    return v_current;
  end if;

  if p_target = v_current then
    return v_current; -- nothing to change, nothing to record
  end if;

  insert into public.stock_movements
    (user_id, product_id, quantity_delta, stock_after, reason, event_key, note, created_by)
  values
    (v_uid, p_product_id, p_target - v_current, p_target, 'manual_adjust', p_event_key, p_note, v_uid);

  update public.products set current_stock = p_target where id = p_product_id;
  return p_target;
end;
$$;

revoke all on function public.set_stock_level(uuid, integer, text, text) from public, anon;
grant execute on function public.set_stock_level(uuid, integer, text, text) to authenticated;
