-- =============================================================================
-- SkoolPartner - 056 - Controles alleen voor het eigen account, instellingen
--                      alleen via de server
-- =============================================================================
-- Aanleiding: de Supabase-beveiligingscontrole. Twee dingen konden een
-- ingelogde gebruiker via de database rechtstreeks opvragen, buiten de
-- applicatie om:
--
--   1. get_setting(), get_setting_int() en get_setting_bool() gaven ook de
--      instellingen terug die niet openbaar zijn.
--   2. is_admin(), is_super_admin(), has_organization_access(),
--      is_organization_beheerder() en user_organization_ids() namen elk
--      willekeurig account aan. Zo kon iemand nagaan of een ander account
--      beheerder is of bij welke locaties dat account hoort.
--
-- WAT ER VERANDERT
--   1. De drie instellingenfuncties zijn niet meer los aan te roepen door
--      bezoekers of ingelogde gebruikers. De databasefuncties die ze gebruiken
--      (inwisselen, punten vrijgeven, laten vervallen, overdragen) draaien met
--      verhoogde rechten en blijven ze dus gewoon gebruiken. De applicatie
--      leest instellingen via de server of via de tabel met haar eigen regels.
--   2. De vijf controlefuncties geven voor een ander account dan het eigen
--      account altijd "nee" of niets terug, tenzij wie het vraagt beheerder
--      is. Voor de server (service role) en voor databasefuncties zonder
--      ingelogde gebruiker verandert niets.
--
-- WAT ER NIET VERANDERT
--   De beveiligingsregels (RLS) roepen deze functies aan voor het eigen
--   account en werken dus precies als nu. Niemand krijgt meer of minder te
--   zien dan voorheen. Geen gegevens worden aangepast.
--
-- TERUGDRAAIEN
--   supabase/terugdraaien/20261215190000_beveiliging_eigen_account_en_instellingen_terugdraaien.sql
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Instellingen alleen via de server
-- -----------------------------------------------------------------------------
revoke execute on function public.get_setting(text) from public, anon, authenticated;
revoke execute on function public.get_setting_int(text, integer) from public, anon, authenticated;
revoke execute on function public.get_setting_bool(text, boolean) from public, anon, authenticated;
grant execute on function public.get_setting(text) to service_role;
grant execute on function public.get_setting_int(text, integer) to service_role;
grant execute on function public.get_setting_bool(text, boolean) to service_role;

-- -----------------------------------------------------------------------------
-- 2. Controles alleen voor het eigen account (of door een beheerder)
-- -----------------------------------------------------------------------------
-- De voorwaarde is overal dezelfde:
--   auth.uid() is null          de server of een databasefunctie zonder gebruiker
--   p_user = auth.uid()         het eigen account (zo roepen de RLS-regels het aan)
--   wie vraagt is beheerder     beheerders mogen elk account controleren
-- De beheerderscontrole leest de tabel direct, zodat is_admin() zichzelf niet
-- aanroept.

create or replace function public.is_admin(p_user uuid default auth.uid())
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce(
    (select p.is_admin and not p.is_blocked
     from public.profiles p
     where p.id = p_user
       and (auth.uid() is null
            or p_user = auth.uid()
            or exists (select 1 from public.profiles ik
                       where ik.id = auth.uid() and ik.is_admin and not ik.is_blocked))),
    false
  );
$$;

create or replace function public.is_super_admin(p_user uuid default auth.uid())
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce(
    (select p.is_super_admin and not p.is_blocked
     from public.profiles p
     where p.id = p_user
       and (auth.uid() is null
            or p_user = auth.uid()
            or exists (select 1 from public.profiles ik
                       where ik.id = auth.uid() and ik.is_admin and not ik.is_blocked))),
    false
  );
$$;

create or replace function public.user_organization_ids(p_user uuid default auth.uid())
returns setof uuid
language sql stable security definer
set search_path = public
as $$
  select m.organization_id
  from public.organization_members m
  join public.profiles p on p.id = m.user_id
  where m.user_id = p_user
    and m.status = 'active'
    and p.is_blocked = false
    and (auth.uid() is null
         or p_user = auth.uid()
         or exists (select 1 from public.profiles ik
                    where ik.id = auth.uid() and ik.is_admin and not ik.is_blocked));
$$;

-- has_organization_access() gaat via user_organization_ids() en volgt dus
-- dezelfde regel. Hij wordt hier opnieuw vastgelegd zodat dat zichtbaar is.
create or replace function public.has_organization_access(p_org uuid, p_user uuid default auth.uid())
returns boolean
language sql stable security definer
set search_path = public
as $$
  select p_org is not null and exists (
    select 1 from public.user_organization_ids(p_user) o where o = p_org
  );
$$;

create or replace function public.is_organization_beheerder(p_org uuid, p_user uuid default auth.uid())
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.organization_members m
    where m.organization_id = p_org
      and m.user_id = p_user
      and m.status = 'active'
      and m.role = 'beheerder'
      and (auth.uid() is null
           or p_user = auth.uid()
           or exists (select 1 from public.profiles ik
                      where ik.id = auth.uid() and ik.is_admin and not ik.is_blocked))
  );
$$;

commit;
