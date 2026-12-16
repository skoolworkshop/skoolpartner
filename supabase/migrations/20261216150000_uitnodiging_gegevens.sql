-- =============================================================================
-- SkoolPartner - 061 - Gegevens van de genodigde bij een uitnodiging
-- =============================================================================
-- Bij het uitnodigen kan Skool Workshop alvast voornaam, achternaam, functie
-- en telefoonnummer van de genodigde invullen. Zijn die en de gegevens van de
-- school compleet, dan activeert de genodigde zijn account met één klik en
-- staat hij direct op het dashboard. Ontbreekt er iets, dan vult hij alleen
-- dat aan.
--
-- WAT ER VERANDERT
--   organization_invites krijgt de kolom details (jsonb), standaard leeg.
--   Daarin staan firstName, lastName, jobTitle en phone voor zover ingevuld.
--
-- WAT ER NIET VERANDERT
--   Bestaande uitnodigingen houden een lege details en werken gewoon. De
--   rechten blijven gelijk: alleen beheerders en de beheerder van de school
--   zien uitnodigingen (bestaand beleid).
--
-- TERUGDRAAIEN
--   supabase/terugdraaien/20261216150000_uitnodiging_gegevens_terugdraaien.sql
-- =============================================================================

begin;

alter table public.organization_invites
  add column if not exists details jsonb not null default '{}'::jsonb;

comment on column public.organization_invites.details is
  'Bij het uitnodigen al bekende gegevens van de genodigde: firstName, lastName, jobTitle, phone.';

notify pgrst, 'reload schema';

commit;
