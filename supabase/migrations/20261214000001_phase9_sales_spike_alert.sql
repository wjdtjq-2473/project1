-- =====================================================================
-- PHASE 9  Sales spike alert
--  "최근 3일 판매가 평소의 2배 이상" (calculated by the server, lib/inventory/spike.ts)
--  1. notification_settings.notify_spike: on/off (default on).
--  2. sales_spike_state: products that are spiking now, so each spike is
--     e-mailed once (written by the server only).
--  3. mark_sales_spikes(): atomically records the spiking products and
--     returns only the ones that just started spiking.
--  4. email_logs.kind gets 'sales_spike'.
-- =====================================================================

-- 1. Setting
alter table public.notification_settings
  add column notify_spike boolean not null default true;

grant insert (notify_spike) on public.notification_settings to authenticated;
grant update (notify_spike) on public.notification_settings to authenticated;

-- 2. Spike state per product
create table public.sales_spike_state (
  product_id  uuid primary key references public.products (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  started_at  timestamptz not null default now()
);
create index sales_spike_state_user_idx on public.sales_spike_state (user_id);

alter table public.sales_spike_state enable row level security;
revoke all on public.sales_spike_state from anon, authenticated;
grant select on public.sales_spike_state to authenticated;
grant select, insert, update, delete on public.sales_spike_state to service_role;
create policy sales_spike_state_select_own on public.sales_spike_state
  for select to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------
-- 3. Record spikes (server only)
--   p_product_ids: every product of p_user_id that is spiking now.
--   - spiking now, not stored    → store and return it (alert)
--   - spiking now, already stored → nothing (no repeat alert)
--   - stored, not spiking anymore → delete (the next spike alerts again)
--   Products not owned by p_user_id are ignored. Two checks at the same
--   time cannot both alert: the insert is "on conflict do nothing".
-- ---------------------------------------------------------------------
create or replace function public.mark_sales_spikes(p_user_id uuid, p_product_ids uuid[])
returns table (product_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_service_role() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  delete from public.sales_spike_state s
   where s.user_id = p_user_id
     and not (s.product_id = any (coalesce(p_product_ids, '{}'::uuid[])));

  return query
    insert into public.sales_spike_state as s (product_id, user_id)
    select p.id, p_user_id
      from public.products p
     where p.user_id = p_user_id
       and p.id = any (coalesce(p_product_ids, '{}'::uuid[]))
    on conflict on constraint sales_spike_state_pkey do nothing
    returning s.product_id;
end;
$$;

revoke all on function public.mark_sales_spikes(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.mark_sales_spikes(uuid, uuid[]) to service_role;

-- 4. Mail log kind
alter table public.email_logs drop constraint email_logs_kind_check;
alter table public.email_logs add constraint email_logs_kind_check
  check (kind in ('stock_alert', 'test', 'billing', 'sales_spike'));
