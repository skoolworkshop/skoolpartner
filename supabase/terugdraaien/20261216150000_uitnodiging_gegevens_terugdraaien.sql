-- Terugdraaien van migratie 20261216150000_uitnodiging_gegevens.
-- LET OP: de vooraf ingevulde gegevens van openstaande uitnodigingen gaan
-- verloren; de uitnodigingen zelf blijven werken.
begin;
alter table public.organization_invites drop column if exists details;
notify pgrst, 'reload schema';
commit;
