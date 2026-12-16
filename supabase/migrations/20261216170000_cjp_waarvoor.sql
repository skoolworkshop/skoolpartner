-- =============================================================================
-- SkoolPartner - 062 - Waarvoor is het CJP-tegoed geparkeerd?
-- =============================================================================
-- Bij een CJP-aanvraag kan nu kort worden vastgelegd waarvoor het tegoed
-- bedoeld is, bijvoorbeeld "Cultuurdag klas 3, voorjaar 2027". Dit is voor
-- de school bedoeld: zij ziet het bij haar aanvragen en in de historie.
--
-- WAT ER VERANDERT
--   cjp_parking_requests krijgt de kolom purpose (tekst, hooguit 300 tekens,
--   optioneel). Een klant mag die kolom van zijn eigen aanvragen lezen.
--
-- WAT ER NIET VERANDERT
--   De interne notitie (internal_note) blijft onleesbaar voor klanten.
--   Bestaande aanvragen houden een lege purpose. Het grootboek, de saldi en
--   de regel dat tegoed niet vervalt (migratie 053) blijven gelijk.
--
-- TERUGDRAAIEN
--   supabase/terugdraaien/20261216170000_cjp_waarvoor_terugdraaien.sql
-- =============================================================================

begin;

alter table public.cjp_parking_requests
  add column if not exists purpose text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'cjp_parking_requests_purpose_lengte'
      and conrelid = 'public.cjp_parking_requests'::regclass
  ) then
    alter table public.cjp_parking_requests
      add constraint cjp_parking_requests_purpose_lengte
      check (purpose is null or char_length(purpose) <= 300);
  end if;
end
$$;

comment on column public.cjp_parking_requests.purpose is
  'Waarvoor het tegoed bedoeld is, in woorden van de school. Zichtbaar voor de school.';

-- Lezen gaat per kolom (migratie 046); deze kolom mag de school zien.
grant select (purpose) on public.cjp_parking_requests to authenticated;

notify pgrst, 'reload schema';

commit;
