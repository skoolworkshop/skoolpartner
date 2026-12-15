-- Terugdraaien van migratie 20261215190000_beveiliging_eigen_account_en_instellingen.
-- Zet de vijf controlefuncties en de rechten op de instellingenfuncties terug
-- zoals ze waren. Er worden geen gegevens aangeraakt.

begin;

grant execute on function public.get_setting(text) to authenticated;
grant execute on function public.get_setting_int(text, integer) to authenticated;
grant execute on function public.get_setting_bool(text, boolean) to authenticated;

create or replace function public.is_admin(p_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select p.is_admin and not p.is_blocked from public.profiles p where p.id = p_user),
    false
  );
$$;

create or replace function public.is_super_admin(p_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select p.is_super_admin and not p.is_blocked from public.profiles p where p.id = p_user),
    false
  );
$$;

create or replace function public.user_organization_ids(p_user uuid default auth.uid())
returns setof uuid language sql stable security definer set search_path = public as $$
  select m.organization_id
  from public.organization_members m
  join public.profiles p on p.id = m.user_id
  where m.user_id = p_user
    and m.status = 'active'
    and p.is_blocked = false;
$$;

create or replace function public.has_organization_access(p_org uuid, p_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select p_org is not null and exists (
    select 1 from public.user_organization_ids(p_user) o where o = p_org
  );
$$;

create or replace function public.is_organization_beheerder(p_org uuid, p_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.organization_members m
    where m.organization_id = p_org
      and m.user_id = p_user
      and m.status = 'active'
      and m.role = 'beheerder'
  );
$$;

commit;
