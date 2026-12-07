-- =====================================================================
-- PHASE 7.5  Low-stock e-mail alerts
--  1. notification_settings: one row per user (on/off, which levels, recipient).
--  2. stock_alert_state: the last alert level per product, so each product
--     is alerted once per escalation (written by the server only).
--  3. email_logs: every alert / test e-mail (test mode keeps the body so the
--     app can show a "sent mail" box). Written by the server only.
--  4. escalate_stock_alerts(): atomically records the new levels and
--     returns only the products that just got worse.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Settings
-- ---------------------------------------------------------------------
create table public.notification_settings (
  user_id          uuid primary key references auth.users (id) on delete cascade,
  email_enabled    boolean not null default true,
  notify_stockout  boolean not null default true,
  notify_reorder   boolean not null default true,
  -- null = the account e-mail
  recipient_email  text check (recipient_email is null or (char_length(recipient_email) <= 254 and recipient_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create trigger notification_settings_updated_at before update on public.notification_settings
  for each row execute function public.set_updated_at();

alter table public.notification_settings enable row level security;

grant select on public.notification_settings to authenticated;
grant insert (user_id, email_enabled, notify_stockout, notify_reorder, recipient_email)
  on public.notification_settings to authenticated;
grant update (email_enabled, notify_stockout, notify_reorder, recipient_email)
  on public.notification_settings to authenticated;
create policy notification_settings_select_own on public.notification_settings
  for select to authenticated using (user_id = (select auth.uid()));
create policy notification_settings_insert_own on public.notification_settings
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy notification_settings_update_own on public.notification_settings
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------
-- 2. Alert state per product
-- ---------------------------------------------------------------------
create table public.stock_alert_state (
  product_id  uuid primary key references public.products (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  level       text not null check (level in ('reorder', 'stockout')),
  changed_at  timestamptz not null default now()
);
create index stock_alert_state_user_idx on public.stock_alert_state (user_id);

alter table public.stock_alert_state enable row level security;
grant select on public.stock_alert_state to authenticated;
create policy stock_alert_state_select_own on public.stock_alert_state
  for select to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------
-- 3. E-mail log
-- ---------------------------------------------------------------------
create table public.email_logs (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  kind          text not null check (kind in ('stock_alert', 'test')),
  mode          text not null check (mode in ('mock', 'resend')),
  to_email      text not null,
  subject       text not null,
  body_text     text not null,
  body_html     text,
  status        text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'skipped')),
  error_code    text,
  provider_id   text,
  created_at    timestamptz not null default now(),
  sent_at       timestamptz
);
create index email_logs_user_created_idx on public.email_logs (user_id, created_at desc);

alter table public.email_logs enable row level security;
grant select on public.email_logs to authenticated;
create policy email_logs_select_own on public.email_logs
  for select to authenticated using (user_id = (select auth.uid()));

grant select, insert, update, delete on
  public.notification_settings, public.stock_alert_state, public.email_logs
to service_role;

-- ---------------------------------------------------------------------
-- 4. Escalation (server only)
--   p_levels: [{"product_id": "...", "level": "none" | "reorder" | "stockout"}]
--   Rank none < reorder < stockout.
--   - higher than stored  → store, and return it (alert)
--   - lower than stored   → store the lower level (or delete for none), no alert
--   Rows are locked, so two checks at the same time cannot both alert.
--   Products not owned by p_user_id are ignored.
-- ---------------------------------------------------------------------
create or replace function public.escalate_stock_alerts(p_user_id uuid, p_levels jsonb)
returns table (product_id uuid, level text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  r        record;
  v_prev   text;
  v_rank   integer;
  v_prank  integer;
begin
  if not public.is_service_role() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  for r in
    select (e->>'product_id')::uuid as pid, e->>'level' as lvl
      from jsonb_array_elements(coalesce(p_levels, '[]'::jsonb)) e
     where e->>'level' in ('none', 'reorder', 'stockout')
     order by 1
  loop
    perform 1 from public.products p where p.id = r.pid and p.user_id = p_user_id for update;
    if not found then
      continue;
    end if;

    select s.level into v_prev from public.stock_alert_state s where s.product_id = r.pid;
    v_prank := case v_prev when 'stockout' then 2 when 'reorder' then 1 else 0 end;
    v_rank  := case r.lvl  when 'stockout' then 2 when 'reorder' then 1 else 0 end;

    if v_rank = v_prank then
      continue;
    elsif v_rank = 0 then
      delete from public.stock_alert_state s where s.product_id = r.pid;
    else
      insert into public.stock_alert_state as s (product_id, user_id, level, changed_at)
      values (r.pid, p_user_id, r.lvl, now())
      on conflict on constraint stock_alert_state_pkey
        do update set level = excluded.level, changed_at = excluded.changed_at;
      if v_rank > v_prank then
        product_id := r.pid;
        level := r.lvl;
        return next;
      end if;
    end if;
  end loop;
end;
$$;

revoke all on function public.escalate_stock_alerts(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.escalate_stock_alerts(uuid, jsonb) to service_role;

-- ---------------------------------------------------------------------
-- 5. Sales for one user (server only; same rules as product_sales_since)
--    The alert check runs without a browser session (e.g. scheduled sync).
-- ---------------------------------------------------------------------
create or replace function public.product_sales_for_user(p_user_id uuid, p_since timestamptz)
returns table (product_id uuid, units bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select oi.product_id, sum(oi.quantity - oi.canceled_quantity)::bigint
    from public.order_items oi
   where public.is_service_role()
     and oi.user_id = p_user_id
     and oi.product_id is not null
     and oi.ordered_at >= p_since
     and oi.status not in ('canceled', 'returned')
   group by oi.product_id;
$$;

revoke all on function public.product_sales_for_user(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.product_sales_for_user(uuid, timestamptz) to service_role;
