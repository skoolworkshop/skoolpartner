-- Terugdraaien van migratie 20261216170000_cjp_waarvoor.sql
-- Let op: hiermee verdwijnt wat er bij "Waarvoor" is ingevuld.
begin;
revoke select (purpose) on public.cjp_parking_requests from authenticated;
alter table public.cjp_parking_requests drop constraint if exists cjp_parking_requests_purpose_lengte;
alter table public.cjp_parking_requests drop column if exists purpose;
delete from supabase_migrations.schema_migrations where version = '20261216170000';
notify pgrst, 'reload schema';
commit;
