-- =====================================================================
-- PHASE 6
--  1. Plans (approved): Basic 9,900원 / 50 products, Pro 19,900원 /
--     unlimited products. Same features. No free plan.
--  2. purge_test_data(): deletes Mock orders and options and gives back
--     the stock those test orders changed (approved option A), recorded as
--     a 'test_cleanup' ledger row.
--  3. Auto sync settings and failure tracking on integrations.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Plans. max_products NULL = unlimited.
-- ---------------------------------------------------------------------
alter table public.plans alter column max_products drop not null;

insert into public.plans (id, name, price_krw, max_products, features, sort_order)
values ('basic', 'Basic', 9900, 50,
        '{"coupang_sync": true, "auto_sync": true, "reorder_recommendations": true, "csv_export": true}', 1)
on conflict (id) do update
  set name = excluded.name, price_krw = excluded.price_krw, max_products = excluded.max_products,
      features = excluded.features, sort_order = excluded.sort_order, is_public = true;

update public.plans
   set name = 'Pro', price_krw = 19900, max_products = null, sort_order = 2, is_public = true,
       features = '{"coupang_sync": true, "auto_sync": true, "reorder_recommendations": true, "csv_export": true}'
 where id = 'pro';

-- Existing Free / Starter subscribers move to Basic, then the old plans go.
update public.subscriptions set plan_id = 'basic' where plan_id in ('free', 'starter');
delete from public.plans where id in ('free', 'starter');

-- New sign-ups start on Basic. Status 'trialing' until payments exist
-- (PHASE 8 decides the trial length and what happens when it ends).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (user_id, business_name)
  values (new.id, nullif(left(coalesce(new.raw_user_meta_data ->> 'business_name', ''), 100), ''));

  insert into public.subscriptions (user_id, plan_id, status)
  values (new.id, 'basic', 'trialing');

  return new;
end;
$$;

create or replace function public.enforce_product_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_found  boolean;
  v_limit  integer;
  v_count  integer;
begin
  -- Lock the user's subscription row so concurrent inserts are serialized.
  select true, p.max_products into v_found, v_limit
    from public.subscriptions s
    join public.plans p on p.id = s.plan_id
   where s.user_id = new.user_id
     and s.status in ('trialing', 'active', 'past_due')
   for update of s;

  if v_found is null then
    -- No usable subscription: the smallest paid plan's limit applies.
    select max_products into v_limit from public.plans where id = 'basic';
  elsif v_limit is null then
    return new; -- unlimited plan
  end if;

  select count(*) into v_count from public.products where user_id = new.user_id;
  if v_count >= coalesce(v_limit, 0) then
    raise exception 'PLAN_PRODUCT_LIMIT_REACHED'
      using errcode = 'P0001', detail = format('limit=%s', v_limit);
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- 2. Test data cleanup
-- ---------------------------------------------------------------------
alter table public.stock_movements drop constraint stock_movements_reason_check;
alter table public.stock_movements add constraint stock_movements_reason_check
  check (reason in ('initial', 'manual_adjust', 'sale', 'cancel', 'return_restock', 'test_cleanup'));

-- Deletes the caller's Mock orders and Mock Coupang options. For every
-- product, the net stock change caused by Mock orders (sales, cancels,
-- return restocks) is reversed with one 'test_cleanup' ledger row. Manual
-- adjustments and products are kept. Returns counts as JSON.
create or replace function public.purge_test_data(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r          record;
  v_products integer := 0;
  v_orders   integer;
  v_items    integer;
begin
  if not public.is_service_role() and (auth.uid() is null or auth.uid() <> p_user_id) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  -- Net change per product from ledger rows tied to Mock order lines.
  for r in
    select sm.product_id, sum(sm.quantity_delta)::integer as net
      from public.stock_movements sm
      join public.order_items oi on oi.id = sm.order_item_id and oi.user_id = sm.user_id
      join public.orders o on o.id = oi.order_id and o.user_id = oi.user_id
     where sm.user_id = p_user_id
       and o.data_source = 'mock'
       and sm.reason in ('sale', 'cancel', 'return_restock')
     group by sm.product_id
    having sum(sm.quantity_delta) <> 0
  loop
    perform public.stock_movement_internal(
      p_user_id, r.product_id, -r.net, 'test_cleanup', 'test_cleanup:' || gen_random_uuid()::text, null);
    v_products := v_products + 1;
  end loop;

  delete from public.orders where user_id = p_user_id and data_source = 'mock';
  get diagnostics v_orders = row_count;
  delete from public.coupang_items where user_id = p_user_id and data_source = 'mock';
  get diagnostics v_items = row_count;

  return jsonb_build_object('orders', v_orders, 'items', v_items, 'products_restored', v_products);
end;
$$;

revoke all on function public.purge_test_data(uuid) from public, anon;
grant execute on function public.purge_test_data(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 3. Auto sync
-- ---------------------------------------------------------------------
alter table public.integrations
  add column auto_sync              boolean     not null default true,
  -- Consecutive failed scheduled runs; reset on success.
  add column auto_sync_failures     integer     not null default 0 check (auto_sync_failures >= 0),
  -- Set after 3 consecutive failures; cleared when the user resumes.
  add column auto_sync_paused_at    timestamptz,
  add column last_order_synced_at   timestamptz,
  add column last_product_synced_at timestamptz;

-- The browser may read these (non-secret) columns; writes stay server-only.
grant select (auto_sync, auto_sync_failures, auto_sync_paused_at, last_order_synced_at, last_product_synced_at)
  on public.integrations to authenticated;

create index integrations_auto_sync_idx on public.integrations (status, auto_sync) where auto_sync;
