-- PHASE 8-3
-- 1) The 30-day free trial starts at sign-up, without a card. The card and
--    the consent to the paid conversion are asked for 7 days before the end
--    (lib/billing/policy.ts: no card or no consent at the end = no charge,
--    the account becomes read-only and the data is kept).
-- 2) products.sale_price: the selling price the seller types in by hand.
--    Used only to estimate the money a stock-out may cost. Never sent to Coupang.

-- ---------------------------------------------------------------------
-- 1) Trial without a card
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (user_id, business_name)
  values (new.id, nullif(left(coalesce(new.raw_user_meta_data ->> 'business_name', ''), 100), ''));

  insert into public.subscriptions (user_id, plan_id, status, trial_ends_at, current_period_start, current_period_end)
  values (new.id, 'basic', 'trialing', now() + interval '30 days', now(), now() + interval '30 days');

  return new;
end;
$$;

-- Users who signed up under 8-2 and stopped at the card step: their 30-day
-- trial starts now (they never had one).
update public.subscriptions
   set status = 'trialing',
       trial_ends_at = now() + interval '30 days',
       current_period_start = now(),
       current_period_end = now() + interval '30 days',
       trial_notice_sent_at = null
 where status = 'incomplete';

-- ---------------------------------------------------------------------
-- 2) Selling price (typed in by the seller)
-- ---------------------------------------------------------------------
alter table public.products
  add column sale_price numeric(12, 2) check (sale_price >= 0);

comment on column public.products.sale_price is
  'Selling price typed in by the seller. Only used to estimate stock-out loss.';

-- Column grants are explicit on products (current_stock stays ledger-only).
grant insert (sale_price) on public.products to authenticated;
grant update (sale_price) on public.products to authenticated;
