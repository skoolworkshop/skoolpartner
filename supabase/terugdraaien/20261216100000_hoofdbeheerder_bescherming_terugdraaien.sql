-- Terugdraaien van migratie 20261216100000_hoofdbeheerder_bescherming.
-- Haalt alleen de databasecontrole weg; de servercode blijft beschermen.
begin;
drop trigger if exists profiles_bewaak_hoofdbeheerder on public.profiles;
drop function if exists public.bewaak_laatste_hoofdbeheerder();
commit;
