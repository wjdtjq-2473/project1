-- =====================================================================
-- PHASE 4 fix: explicit privileges for the server (service_role).
--
-- Some Supabase projects do not give service_role automatic privileges on
-- new tables, so the server (Secret key) got "permission denied" (42501).
-- service_role is only ever used on the server; it still filters every
-- query by user id in the application code.
-- =====================================================================

grant usage on schema public to service_role;

grant select, insert, update, delete on
  public.plans,
  public.profiles,
  public.subscriptions,
  public.integrations,
  public.products,
  public.coupang_items,
  public.orders,
  public.order_items,
  public.stock_movements,
  public.sync_logs
to service_role;

grant execute on function public.apply_stock_movement(uuid, uuid, integer, text, text, text, uuid) to service_role;
grant execute on function public.is_service_role() to service_role;
