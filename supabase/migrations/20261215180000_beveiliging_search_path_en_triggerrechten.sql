-- =============================================================================
-- SkoolPartner - 055 - Twee kleine beveiligingsverbeteringen
-- =============================================================================
-- WAAROM
--
--   De Supabase Security Advisor geeft twee waarschuwingen die zonder gevolgen
--   voor de werking zijn op te lossen.
--
--   1. Zeven functies hebben geen vast zoekpad (search_path). In theorie kan
--      een functie dan een verkeerde tabel of functie oppakken. Klanten mogen
--      niets aanmaken in het schema, dus het risico is klein, maar een vast
--      zoekpad maakt het onmogelijk.
--
--   2. Vijf triggerfuncties zijn via de API aan te roepen door iedereen,
--      ook zonder in te loggen. Een triggerfunctie weigert een losse aanroep,
--      maar ze horen helemaal niet aanroepbaar te zijn. Het recht wordt
--      ingetrokken. Een trigger zelf heeft dat recht niet nodig: hij blijft
--      gewoon afgaan bij een nieuwe gebruiker of een gewijzigd profiel.
--
-- WAT DIT NIET DOET
--
--   Geen functie, tabel, regel of gegeven verandert van inhoud. De werking
--   van registreren, inloggen, profielen en de rest blijft gelijk.
--
-- TERUGDRAAIEN
--
--   supabase/terugdraaien/20261215180000_beveiliging_search_path_en_triggerrechten_terugdraaien.sql

-- 1. Vast zoekpad
alter function public.set_updated_at() set search_path = public;
alter function public.email_domain(text) set search_path = public;
alter function public.is_public_email_domain(text) set search_path = public;
alter function public.guard_organization_domain() set search_path = public;
alter function public.log_loyalty_status_change() set search_path = public;
alter function public.refresh_thread_stats() set search_path = public;
alter function public.organizations_compose_address() set search_path = public;

-- 2. Triggerfuncties niet meer los aanroepbaar via de API
revoke execute on function public.guard_profile_email() from public, anon, authenticated;
revoke execute on function public.guard_profile_privileges() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.sync_profile_email_from_auth() from public, anon, authenticated;
-- rls_auto_enable is een functie die Supabase zelf in het project zet; hij staat
-- niet in onze migraties. Alleen intrekken als hij bestaat.
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end;
$$;
