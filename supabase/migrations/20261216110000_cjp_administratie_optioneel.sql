-- =============================================================================
-- SkoolPartner - 059 - CJP: interne administratie los en optioneel
-- =============================================================================
-- De CJP-weborder regelt de school in de officiële omgeving van CJP; de
-- budgethouder keurt hem daar goed. SkoolPartner maakt, keurt en betaalt niets
-- bij CJP. Het webordernummer, de goedkeuringsdatum, de ontvangstdatum en het
-- Moneybird-factuurnummer zijn uitsluitend voor onze eigen administratie.
--
-- WAT ER VERANDERT
--   Twee controles uit migratie 057 vervallen:
--     - cjp_requests_weborder_compleet (status vroeg om nummer en datum);
--     - cjp_requests_ontvangen_compleet (ontvangstdatum alleen bij status
--       "ontvangen").
--   Daardoor is elk veld los en optioneel. De kolom financial_status blijft
--   bestaan met haar huidige waarde, maar het beheer gebruikt haar niet meer.
--
-- WAT ER NIET VERANDERT
--   Geen kolom en geen gegevens worden verwijderd. Het CJP-grootboek, de
--   correcties, terugboekingen, historie en saldoberekening blijven gelijk.
--   Een ontvangstdatum voor de goedkeuringsdatum blijft geweigerd, net als
--   nummers langer dan 100 tekens.
--
-- TERUGDRAAIEN
--   supabase/terugdraaien/20261216110000_cjp_administratie_optioneel_terugdraaien.sql
-- =============================================================================

begin;

alter table public.cjp_parking_requests
  drop constraint if exists cjp_requests_weborder_compleet,
  drop constraint if exists cjp_requests_ontvangen_compleet;

comment on column public.cjp_parking_requests.financial_status is
  'Niet meer in gebruik sinds migratie 059. De interne velden zijn los en optioneel.';

notify pgrst, 'reload schema';

commit;
