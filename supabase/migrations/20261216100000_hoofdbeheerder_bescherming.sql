-- =============================================================================
-- SkoolPartner - 058 - Het laatste hoofdbeheerdersaccount blijft altijd bestaan
-- =============================================================================
-- Anne en Clinten gebruiken samen contact@skoolworkshop.nl als
-- hoofdbeheerder. Raakt dat account zijn rechten kwijt, wordt het geblokkeerd
-- of verwijderd, dan kan niemand meer bij het beheer.
--
-- De servercode van SkoolPartner weigert dat al. Deze controle in de
-- database geldt daarnaast voor elke route: ook de Supabase SQL-editor, de API
-- met de service role en het verwijderen van een gebruiker in Supabase Auth
-- (dat haalt via de koppeling ook het profiel weg).
--
-- WAT ER VERANDERT
--   Een trigger op profiles weigert, als er daarna geen enkele actieve
--   hoofdbeheerder meer over is:
--     - is_super_admin uitzetten;
--     - is_admin uitzetten bij een hoofdbeheerder;
--     - blokkeren (is_blocked aan);
--     - het profiel verwijderen.
--   Met meer dan één actieve hoofdbeheerder kan het gewoon, zodat je een
--   account kunt vervangen door eerst een nieuwe hoofdbeheerder te maken.
--
-- WAT ER NIET VERANDERT
--   Geen gegevens worden aangepast. Gewone beheerders en klanten merken niets.
--
-- TERUGDRAAIEN
--   supabase/terugdraaien/20261216100000_hoofdbeheerder_bescherming_terugdraaien.sql
-- =============================================================================

begin;

create or replace function public.bewaak_laatste_hoofdbeheerder()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_anderen integer;
begin
  -- Alleen relevant als dit nu een actieve hoofdbeheerder is.
  if not (old.is_super_admin and not old.is_blocked) then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if tg_op = 'UPDATE'
     and new.is_super_admin
     and new.is_admin
     and not new.is_blocked then
    return new;
  end if;

  -- Eén tegelijk: twee hoofdbeheerders die elkaar op hetzelfde moment
  -- degraderen, kunnen samen nooit de laatste weghalen.
  perform pg_advisory_xact_lock(hashtext('skoolpartner:hoofdbeheerders'));

  select count(*) into v_anderen
  from public.profiles
  where id <> old.id and is_super_admin and is_admin and not is_blocked;

  if v_anderen = 0 then
    raise exception 'Dit is het laatste actieve hoofdbeheerdersaccount. Dat kan niet worden geblokkeerd, gedegradeerd of verwijderd.';
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

revoke execute on function public.bewaak_laatste_hoofdbeheerder() from public, anon, authenticated;

drop trigger if exists profiles_bewaak_hoofdbeheerder on public.profiles;
create trigger profiles_bewaak_hoofdbeheerder
  before update or delete on public.profiles
  for each row execute function public.bewaak_laatste_hoofdbeheerder();

commit;
