-- =====================================================================
-- StockPilot initial schema
--
-- Principles
--  * Every user-owned row carries user_id and is protected by RLS.
--  * Cross-table references use composite FKs (id, user_id) so a row can
--    never point at another user's data, even from server code.
--  * Stock is only ever changed through apply_stock_movement(), which
--    writes an append-only ledger row keyed by a unique event_key
--    (idempotent: replaying the same event is a no-op).
--  * Plans (prices / limits) live in a table, not in application code.
--  * Billing and subscription rows are written only by the server
--    (service_role), never by the browser.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- True when the current request runs with the service_role key (server only).
create or replace function public.is_service_role()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'role', '') = 'service_role';
$$;

-- ---------------------------------------------------------------------
-- plans (configurable pricing; public read, no user_id by design)
-- ---------------------------------------------------------------------
create table public.plans (
  id            text primary key,
  name          text not null,
  price_krw     integer not null check (price_krw >= 0),
  max_products  integer not null check (max_products >= 0),
  features      jsonb not null default '{}'::jsonb,
  is_public     boolean not null default true,
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create trigger plans_updated_at before update on public.plans
  for each row execute function public.set_updated_at();

-- Seed values. Change prices/limits with an UPDATE, not a code change.
insert into public.plans (id, name, price_krw, max_products, features, sort_order) values
  ('free',    'Free',    0,     10,   '{"coupang_sync": false, "reorder_recommendations": false, "low_stock_alerts": false, "advanced_analytics": false, "mock_only": true}', 0),
  ('starter', 'Starter', 14900, 300,  '{"coupang_sync": true,  "reorder_recommendations": true,  "low_stock_alerts": true,  "advanced_analytics": false, "mock_only": false}', 1),
  ('pro',     'Pro',     24900, 1000, '{"coupang_sync": true,  "reorder_recommendations": true,  "low_stock_alerts": true,  "advanced_analytics": true,  "mock_only": false}', 2);

-- ---------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------
create table public.profiles (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null unique references auth.users (id) on delete cascade,
  business_name  text check (char_length(business_name) <= 100),
  contact_name   text check (char_length(contact_name) <= 50),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- subscriptions (one per user; written by server/billing only)
-- ---------------------------------------------------------------------
create table public.subscriptions (
  id                        uuid primary key default gen_random_uuid(),
  user_id                   uuid not null unique references auth.users (id) on delete cascade,
  plan_id                   text not null references public.plans (id),
  status                    text not null default 'active'
                              check (status in ('trialing', 'active', 'past_due', 'canceled')),
  current_period_start      timestamptz,
  current_period_end        timestamptz,
  trial_ends_at             timestamptz,
  cancel_at_period_end      boolean not null default false,
  billing_provider          text,
  external_customer_id      text,
  external_subscription_id  text,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now()
);

create trigger subscriptions_updated_at before update on public.subscriptions
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- integrations (Coupang credentials; secrets stored encrypted by the app)
-- ---------------------------------------------------------------------
create table public.integrations (
  id                       uuid primary key default gen_random_uuid(),
  user_id                  uuid not null references auth.users (id) on delete cascade,
  provider                 text not null default 'coupang' check (provider in ('coupang')),
  mode                     text not null default 'mock' check (mode in ('mock', 'live')),
  status                   text not null default 'disconnected'
                             check (status in ('disconnected', 'checking', 'connected', 'auth_error', 'api_error')),
  vendor_id                text check (char_length(vendor_id) <= 50),
  -- AES-256-GCM ciphertext produced by the server. Never selectable by clients.
  access_key_encrypted     text,
  secret_key_encrypted     text,
  encryption_key_version   integer,
  last_tested_at           timestamptz,
  last_error               text,
  last_synced_at           timestamptz,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  unique (user_id, provider),
  unique (id, user_id)
);

create trigger integrations_updated_at before update on public.integrations
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- products (one row = one sellable option / SKU)
-- ---------------------------------------------------------------------
create table public.products (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references auth.users (id) on delete cascade,
  name                 text not null check (char_length(name) between 1 and 200),
  sku                  text not null check (char_length(sku) between 1 and 100),
  option_name          text check (char_length(option_name) <= 200),
  -- Changed only through apply_stock_movement(). May go negative on oversell.
  current_stock        integer not null default 0,
  safety_stock         integer not null default 0 check (safety_stock between 0 and 1000000),
  lead_time_days       integer not null default 7 check (lead_time_days between 0 and 365),
  unit_cost            numeric(12, 2) check (unit_cost >= 0),
  status               text not null default 'active' check (status in ('active', 'inactive')),
  -- Start of sales history; used for the "data insufficient" rule.
  tracking_started_at  timestamptz not null default now(),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (user_id, sku),
  unique (id, user_id)
);

create index products_user_status_idx on public.products (user_id, status);
create index products_user_name_idx on public.products (user_id, name);

create trigger products_updated_at before update on public.products
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- coupang_items (Coupang options, linked to products by vendor_item_id)
-- ---------------------------------------------------------------------
create table public.coupang_items (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references auth.users (id) on delete cascade,
  product_id          uuid,
  data_source         text not null check (data_source in ('mock', 'live')),
  seller_product_id   text check (char_length(seller_product_id) <= 50),
  vendor_item_id      text not null check (char_length(vendor_item_id) between 1 and 50),
  item_name           text,
  option_name         text,
  last_seen_at        timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (user_id, data_source, vendor_item_id),
  unique (id, user_id),
  foreign key (product_id, user_id) references public.products (id, user_id)
    on delete set null (product_id)
);

create index coupang_items_product_idx on public.coupang_items (product_id);

create trigger coupang_items_updated_at before update on public.coupang_items
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- orders / order_items (no buyer personal data is stored)
-- ---------------------------------------------------------------------
create table public.orders (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users (id) on delete cascade,
  data_source        text not null check (data_source in ('mock', 'live')),
  external_order_id  text not null check (char_length(external_order_id) between 1 and 100),
  ordered_at         timestamptz not null,
  raw_status         text,
  last_synced_at     timestamptz not null default now(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (user_id, data_source, external_order_id),
  unique (id, user_id)
);

create index orders_user_ordered_at_idx on public.orders (user_id, ordered_at desc);

create trigger orders_updated_at before update on public.orders
  for each row execute function public.set_updated_at();

create table public.order_items (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  order_id          uuid not null,
  coupang_item_id   uuid,
  product_id        uuid,
  -- Provider's stable line identifier (exact composition defined in PHASE 7
  -- from the official API docs).
  external_line_id  text not null check (char_length(external_line_id) between 1 and 200),
  vendor_item_id    text not null,
  quantity          integer not null check (quantity > 0),
  -- Normalized lifecycle status used by the stock rules.
  status            text not null check (status in
                      ('paid', 'preparing', 'shipping', 'delivered', 'canceled', 'return_requested', 'returned')),
  raw_status        text,
  -- Returns are restocked only after the seller confirms (see docs).
  return_restocked  boolean not null default false,
  status_changed_at timestamptz not null default now(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (order_id, external_line_id),
  unique (id, user_id),
  foreign key (order_id, user_id) references public.orders (id, user_id) on delete cascade,
  foreign key (coupang_item_id, user_id) references public.coupang_items (id, user_id)
    on delete set null (coupang_item_id),
  foreign key (product_id, user_id) references public.products (id, user_id)
    on delete set null (product_id)
);

create index order_items_user_product_idx on public.order_items (user_id, product_id);
create index order_items_order_idx on public.order_items (order_id);

create trigger order_items_updated_at before update on public.order_items
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- stock_movements (append-only ledger)
-- ---------------------------------------------------------------------
create table public.stock_movements (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  product_id      uuid not null,
  order_item_id   uuid,
  quantity_delta  integer not null check (quantity_delta <> 0),
  stock_after     integer not null,
  reason          text not null check (reason in
                    ('initial', 'manual_adjust', 'sale', 'cancel', 'return_restock')),
  -- Idempotency key, e.g. "sale:<order_item_id>". Unique per user.
  event_key       text not null check (char_length(event_key) between 1 and 300),
  note            text check (char_length(note) <= 500),
  created_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (user_id, event_key),
  foreign key (product_id, user_id) references public.products (id, user_id) on delete cascade,
  foreign key (order_item_id, user_id) references public.order_items (id, user_id)
    on delete set null (order_item_id)
);

create index stock_movements_product_created_idx
  on public.stock_movements (user_id, product_id, created_at desc);

-- ---------------------------------------------------------------------
-- sync_logs
-- ---------------------------------------------------------------------
create table public.sync_logs (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  integration_id   uuid,
  job_type         text not null check (job_type in ('orders', 'products')),
  trigger_source   text not null check (trigger_source in ('manual', 'schedule', 'retry')),
  status           text not null default 'running' check (status in ('running', 'success', 'failed')),
  attempt          integer not null default 1 check (attempt >= 1),
  range_from       timestamptz,
  range_to         timestamptz,
  items_processed  integer not null default 0,
  error_message    text,
  started_at       timestamptz not null default now(),
  finished_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (integration_id, user_id) references public.integrations (id, user_id)
    on delete set null (integration_id)
);

-- At most one running job of each type per user (duplicate-sync guard).
create unique index sync_logs_one_running_idx
  on public.sync_logs (user_id, job_type) where status = 'running';
create index sync_logs_user_started_idx on public.sync_logs (user_id, started_at desc);

create trigger sync_logs_updated_at before update on public.sync_logs
  for each row execute function public.set_updated_at();

-- =====================================================================
-- Business rules enforced in the database
-- =====================================================================

-- New user -> profile + free subscription.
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
  values (new.id, 'free', 'active');

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Plan product limit (server-side guarantee, independent of the UI).
create or replace function public.enforce_product_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer;
  v_count integer;
begin
  -- Lock the user's subscription row so concurrent inserts are serialized.
  select p.max_products into v_limit
  from public.subscriptions s
  join public.plans p on p.id = s.plan_id
  where s.user_id = new.user_id
    and s.status in ('trialing', 'active', 'past_due')
  for update of s;

  if v_limit is null then
    -- No usable subscription: fall back to the free plan limit.
    select max_products into v_limit from public.plans where id = 'free';
  end if;

  select count(*) into v_count from public.products where user_id = new.user_id;

  if v_count >= v_limit then
    raise exception 'PLAN_PRODUCT_LIMIT_REACHED'
      using errcode = 'P0001', detail = format('limit=%s', v_limit);
  end if;

  return new;
end;
$$;

create trigger products_enforce_limit
  before insert on public.products
  for each row execute function public.enforce_product_limit();

-- The single, transactional way to change stock. Idempotent on event_key.
-- Returns the ledger row id, or NULL when the event was already applied.
create or replace function public.apply_stock_movement(
  p_user_id        uuid,
  p_product_id     uuid,
  p_delta          integer,
  p_reason         text,
  p_event_key      text,
  p_note           text default null,
  p_order_item_id  uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := auth.uid();
  v_new_stock integer;
  v_id        uuid;
begin
  -- Browser users may only touch their own data, and only manual adjustments.
  if not public.is_service_role() then
    if v_uid is null or v_uid <> p_user_id then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
    if p_reason <> 'manual_adjust' then
      raise exception 'FORBIDDEN_REASON' using errcode = '42501';
    end if;
  end if;

  if p_delta = 0 then
    raise exception 'ZERO_DELTA' using errcode = '22023';
  end if;

  -- Lock the product row (also verifies ownership).
  perform 1 from public.products
  where id = p_product_id and user_id = p_user_id
  for update;
  if not found then
    raise exception 'PRODUCT_NOT_FOUND' using errcode = 'P0002';
  end if;

  -- Idempotency: the unique (user_id, event_key) constraint decides.
  insert into public.stock_movements
    (user_id, product_id, order_item_id, quantity_delta, stock_after, reason, event_key, note, created_by)
  select p_user_id, p_product_id, p_order_item_id, p_delta,
         current_stock + p_delta, p_reason, p_event_key, p_note, v_uid
  from public.products where id = p_product_id
  on conflict (user_id, event_key) do nothing
  returning id, stock_after into v_id, v_new_stock;

  if v_id is null then
    return null; -- already applied
  end if;

  update public.products
     set current_stock = v_new_stock
   where id = p_product_id;

  return v_id;
end;
$$;

-- Opening stock on product creation is recorded in the ledger.
create or replace function public.record_initial_stock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.current_stock <> 0 then
    insert into public.stock_movements
      (user_id, product_id, quantity_delta, stock_after, reason, event_key, created_by)
    values
      (new.user_id, new.id, new.current_stock, new.current_stock, 'initial',
       'initial:' || new.id::text, auth.uid());
  end if;
  return new;
end;
$$;

create trigger products_record_initial_stock
  after insert on public.products
  for each row execute function public.record_initial_stock();

-- =====================================================================
-- Privileges + Row Level Security
-- Start from nothing, then grant exactly what the browser role may do.
-- =====================================================================
revoke all on all tables in schema public from anon, authenticated;
revoke all on function public.apply_stock_movement(uuid, uuid, integer, text, text, text, uuid) from public, anon;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.enforce_product_limit() from public, anon, authenticated;
revoke all on function public.record_initial_stock() from public, anon, authenticated;
grant execute on function public.apply_stock_movement(uuid, uuid, integer, text, text, text, uuid)
  to authenticated, service_role;

alter table public.plans           enable row level security;
alter table public.profiles        enable row level security;
alter table public.subscriptions   enable row level security;
alter table public.integrations    enable row level security;
alter table public.products        enable row level security;
alter table public.coupang_items   enable row level security;
alter table public.orders          enable row level security;
alter table public.order_items     enable row level security;
alter table public.stock_movements enable row level security;
alter table public.sync_logs       enable row level security;

-- plans: public pricing page can read public plans.
grant select on public.plans to anon, authenticated;
create policy plans_read on public.plans
  for select to anon, authenticated using (is_public);

-- profiles: read + edit own (insert happens in the signup trigger).
grant select on public.profiles to authenticated;
grant update (business_name, contact_name) on public.profiles to authenticated;
create policy profiles_select_own on public.profiles
  for select to authenticated using (user_id = (select auth.uid()));
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- subscriptions: read own only. Changing plans is a server/billing action.
grant select on public.subscriptions to authenticated;
create policy subscriptions_select_own on public.subscriptions
  for select to authenticated using (user_id = (select auth.uid()));

-- integrations: browser may read non-secret columns of its own row only.
-- All writes (including encrypted keys) go through the server.
grant select (id, user_id, provider, mode, status, vendor_id, last_tested_at,
              last_error, last_synced_at, created_at, updated_at)
  on public.integrations to authenticated;
create policy integrations_select_own on public.integrations
  for select to authenticated using (user_id = (select auth.uid()));

-- products: full CRUD on own rows, except current_stock (ledger only).
grant select, delete on public.products to authenticated;
grant insert (user_id, name, sku, option_name, current_stock, safety_stock, lead_time_days, unit_cost, status)
  on public.products to authenticated;
grant update (name, sku, option_name, safety_stock, lead_time_days, unit_cost, status)
  on public.products to authenticated;
create policy products_select_own on public.products
  for select to authenticated using (user_id = (select auth.uid()));
create policy products_insert_own on public.products
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy products_update_own on public.products
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy products_delete_own on public.products
  for delete to authenticated using (user_id = (select auth.uid()));

-- coupang_items: read own; linking to a product is allowed from the browser.
grant select on public.coupang_items to authenticated;
grant update (product_id) on public.coupang_items to authenticated;
create policy coupang_items_select_own on public.coupang_items
  for select to authenticated using (user_id = (select auth.uid()));
create policy coupang_items_update_own on public.coupang_items
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- orders / order_items / stock_movements / sync_logs: read-only for users.
-- They are written by the sync engine (service_role) or SECURITY DEFINER functions.
grant select on public.orders, public.order_items, public.stock_movements, public.sync_logs
  to authenticated;
create policy orders_select_own on public.orders
  for select to authenticated using (user_id = (select auth.uid()));
create policy order_items_select_own on public.order_items
  for select to authenticated using (user_id = (select auth.uid()));
create policy stock_movements_select_own on public.stock_movements
  for select to authenticated using (user_id = (select auth.uid()));
create policy sync_logs_select_own on public.sync_logs
  for select to authenticated using (user_id = (select auth.uid()));
