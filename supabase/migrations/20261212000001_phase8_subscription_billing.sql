-- =====================================================================
-- PHASE 8-2  Subscription billing (Toss Payments; test / mock modes only)
--   Status flow:
--     incomplete  signed up, no card yet          → only the card page
--     trialing    card registered, 30-day trial   → full access
--     active      paid for the current period     → full access
--     past_due    payment failed, retried 7 days  → full access
--     expired     trial ended without consent, or retries ran out → read-only
--     canceled    canceled and the paid period ended               → read-only
--   Every write here is done by the server (service_role). Users read
--   their own non-secret columns only.
-- =====================================================================

alter table public.subscriptions drop constraint subscriptions_status_check;
alter table public.subscriptions add constraint subscriptions_status_check
  check (status in ('incomplete', 'trialing', 'active', 'past_due', 'expired', 'canceled'));

alter table public.subscriptions
  -- Random value sent to Toss as customerKey (never the user id or e-mail).
  add column customer_key            text unique check (customer_key is null or char_length(customer_key) between 22 and 255),
  -- AES-256-GCM, bound to the user id (server only, never selectable by users).
  add column billing_key_encrypted   text,
  add column payment_mode            text check (payment_mode in ('mock', 'toss_test')),
  add column card_number_masked      text check (char_length(card_number_masked) <= 30),
  add column card_issuer_code        text check (char_length(card_issuer_code) <= 10),
  add column card_registered_at      timestamptz,
  add column trial_notice_sent_at    timestamptz,
  -- What the user agreed to pay: plan, amount and when.
  add column consented_at            timestamptz,
  add column consent_plan_id         text references public.plans (id),
  add column consent_amount          integer check (consent_amount is null or consent_amount >= 0),
  add column next_billing_at         timestamptz,
  add column pending_plan_id         text references public.plans (id),
  add column past_due_since          timestamptz,
  add column last_payment_attempt_at timestamptz;

-- Users may read their own row, but not the encrypted billing key or customer key.
revoke select on public.subscriptions from authenticated;
grant select (id, user_id, plan_id, status, current_period_start, current_period_end, trial_ends_at,
              cancel_at_period_end, billing_provider, payment_mode, card_number_masked, card_issuer_code,
              card_registered_at, trial_notice_sent_at, consented_at, consent_plan_id, consent_amount,
              next_billing_at, pending_plan_id, past_due_since, created_at, updated_at)
  on public.subscriptions to authenticated;

-- New sign-ups must register a card first (decision: card at sign-up).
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
  values (new.id, 'basic', 'incomplete');

  return new;
end;
$$;

-- Existing users who never registered a card: register first; the 30-day
-- trial starts when they do.
update public.subscriptions
   set status = 'incomplete', trial_ends_at = null
 where status = 'trialing' and billing_key_encrypted is null;

-- ---------------------------------------------------------------------
-- Payments: one row per charge attempt. order_id is unique, so two runs
-- of the billing job cannot charge the same attempt twice.
-- ---------------------------------------------------------------------
create table public.payments (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  order_id        text not null unique check (char_length(order_id) between 6 and 64 and order_id ~ '^[A-Za-z0-9_=-]+$'),
  plan_id         text not null references public.plans (id),
  amount          integer not null check (amount > 0),
  mode            text not null check (mode in ('mock', 'toss_test')),
  status          text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  due_at          timestamptz not null,
  attempt         integer not null check (attempt >= 1),
  period_start    timestamptz,
  period_end      timestamptz,
  payment_key     text check (char_length(payment_key) <= 200),
  error_code      text check (char_length(error_code) <= 60),
  created_at      timestamptz not null default now(),
  paid_at         timestamptz,
  unique (user_id, due_at, attempt)
);
create index payments_user_created_idx on public.payments (user_id, created_at desc);
-- At most one in-progress or successful payment per due date: even two
-- billing runs racing each other cannot charge the same period twice.
create unique index payments_one_live_per_due_idx on public.payments (user_id, due_at) where status in ('pending', 'paid');

alter table public.payments enable row level security;
create policy payments_select_own on public.payments
  for select to authenticated using (user_id = (select auth.uid()));

grant select, insert, update, delete on public.payments to service_role;

-- Billing notices (trial ending, payment failed, ...) use the PHASE 7.5 mail log.
alter table public.email_logs drop constraint email_logs_kind_check;
alter table public.email_logs add constraint email_logs_kind_check check (kind in ('stock_alert', 'test', 'billing'));

-- ---------------------------------------------------------------------
-- Read-only accounts (expired / canceled) and accounts without a card
-- cannot change data with their own login, even when calling the database
-- API directly. The app checks this too; this is the safety net.
-- Server work (service_role) is not affected.
-- ---------------------------------------------------------------------
create or replace function public.enforce_write_access()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') = 'authenticated'
     and not exists (
       select 1 from public.subscriptions s
        where s.user_id = (select auth.uid())
          and s.status in ('trialing', 'active', 'past_due')
     ) then
    raise exception 'SUBSCRIPTION_READ_ONLY' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end;
$$;
revoke all on function public.enforce_write_access() from public, anon, authenticated;

create trigger products_enforce_write_access
  before insert or update or delete on public.products
  for each row execute function public.enforce_write_access();
create trigger coupang_items_enforce_write_access
  before update on public.coupang_items
  for each row execute function public.enforce_write_access();

-- ---------------------------------------------------------------------
-- Table privileges. Tables created after the first migration got
-- Supabase's default "all" grants; row-level security already blocked
-- writes, but users should hold only the privileges they need.
-- (Revoking table privileges also drops column grants, so re-grant them.)
-- ---------------------------------------------------------------------
revoke all on public.payments, public.email_logs, public.stock_alert_state, public.notification_settings from anon, authenticated;
grant select on public.payments, public.email_logs, public.stock_alert_state, public.notification_settings to authenticated;
grant insert (user_id, email_enabled, notify_stockout, notify_reorder, recipient_email) on public.notification_settings to authenticated;
grant update (email_enabled, notify_stockout, notify_reorder, recipient_email) on public.notification_settings to authenticated;
