-- Terugdraaien van migratie 20261215180000_beveiliging_search_path_en_triggerrechten.
-- Zet de oude situatie terug: geen vast zoekpad en uitvoerrecht voor iedereen.
-- Alleen gebruiken als de migratie aantoonbaar iets stuk maakt.

alter function public.set_updated_at() reset search_path;
alter function public.email_domain(text) reset search_path;
alter function public.is_public_email_domain(text) reset search_path;
alter function public.guard_organization_domain() reset search_path;
alter function public.log_loyalty_status_change() reset search_path;
alter function public.refresh_thread_stats() reset search_path;
alter function public.organizations_compose_address() reset search_path;

grant execute on function public.guard_profile_email() to public;
grant execute on function public.guard_profile_privileges() to public;
grant execute on function public.handle_new_user() to public;
grant execute on function public.sync_profile_email_from_auth() to public;
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    grant execute on function public.rls_auto_enable() to public;
  end if;
end;
$$;
