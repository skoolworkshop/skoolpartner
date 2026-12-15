-- =============================================================================
-- Terugdraaien van migratie 054: SkoolPoints per docent
-- =============================================================================
-- Zet de functies, de weergave en de leesrechten terug zoals ze vóór migratie
-- 20261215160000_punten_per_docent.sql waren: één saldo per schoollocatie.
--
-- WAT BLIJFT STAAN
--
--   - Het regeltype 'transfer'. Postgres kan een enumwaarde niet verwijderen.
--   - Overdrachtsregels die sinds de migratie zijn ontstaan. Een overdracht is
--     altijd een paar binnen één locatie (min bij de docent, plus bij de
--     school), dus het locatiesaldo blijft kloppen. Verwijderen hoeft niet.
--   - De kolommen redemption_requests.bron en
--     loyalty_transactions.transfer_from_user_id. Ze worden niet meer gelezen
--     en bewaren alleen wat er is gebeurd.
--
-- Er verdwijnen dus geen punten en er komen er geen bij.
--
-- Uitvoeren in de SQL Editor van Supabase, als geheel.

begin;

drop trigger if exists organization_members_punten_naar_school on public.organization_members;
drop function if exists public.loyalty_member_departed();
drop function if exists public.loyalty_transfer_to_school(uuid, uuid, text, uuid);
drop function if exists public.request_redemption(uuid, integer, uuid, text, text, text);
drop view if exists public.loyalty_owner_balances;

-- Leesrechten: weer alles van de eigen locatie.
drop policy if exists loyalty_transactions_select on public.loyalty_transactions;
create policy loyalty_transactions_select on public.loyalty_transactions
  for select to authenticated
  using (public.is_admin() or public.has_organization_access(organization_id));

drop policy if exists loyalty_transaction_events_select on public.loyalty_transaction_events;
create policy loyalty_transaction_events_select on public.loyalty_transaction_events
  for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.loyalty_transactions t
      where t.id = loyalty_transaction_events.transaction_id
        and public.has_organization_access(t.organization_id)
    )
  );

drop policy if exists redemption_requests_select on public.redemption_requests;
create policy redemption_requests_select on public.redemption_requests
  for select to authenticated
  using (public.is_admin() or public.has_organization_access(organization_id));

-- De weergave per locatie zoals in migratie 045.
create or replace view public.loyalty_balances
with (security_invoker = true)
as
with locaties as (
  select a.organization_id, min(a.enrolled_at) as enrolled_at, bool_or(a.is_active) as is_active
  from public.loyalty_accounts a
  group by a.organization_id
),
totalen as (
  select t_1.organization_id,
    coalesce(sum(t_1.points) filter (where t_1.status in ('available', 'reserved', 'redeemed', 'expired')), 0)::integer as available_points,
    coalesce(sum(t_1.points) filter (where t_1.status = 'pending'), 0)::integer as pending_points,
    coalesce(-sum(t_1.points) filter (where t_1.status = 'reserved'), 0)::integer as reserved_points,
    coalesce(-sum(t_1.points) filter (where t_1.status = 'redeemed'), 0)::integer as redeemed_points,
    coalesce(-sum(t_1.points) filter (where t_1.status = 'expired' and t_1.points < 0), 0)::integer as expired_points,
    coalesce(sum(t_1.points) filter (where t_1.points > 0 and t_1.status in ('available', 'reserved', 'redeemed', 'expired')), 0)::integer as lifetime_earned_points,
    max(t_1.occurred_at) filter (where t_1.points > 0) as last_earned_at
  from public.loyalty_transactions t_1
  where t_1.status not in ('reversed', 'cancelled')
  group by t_1.organization_id
)
select l.organization_id, l.enrolled_at, l.is_active,
  coalesce(t.available_points, 0) as available_points,
  coalesce(t.pending_points, 0) as pending_points,
  coalesce(t.reserved_points, 0) as reserved_points,
  coalesce(t.redeemed_points, 0) as redeemed_points,
  coalesce(t.expired_points, 0) as expired_points,
  coalesce(t.lifetime_earned_points, 0) as lifetime_earned_points,
  t.last_earned_at
from locaties l
left join totalen t on t.organization_id = l.organization_id;
revoke all on public.loyalty_balances from public, anon;
grant select on public.loyalty_balances to authenticated, service_role;

-- De functies zoals ze in productie stonden op 15 december 2026.
create or replace function public.request_redemption(p_org uuid, p_points integer, p_booking_id uuid default null::uuid, p_booking_reference text default null::text, p_note text default null::text)
 returns redemption_requests
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_account uuid;
  v_available integer;
  v_min integer;
  v_max integer;
  v_value integer;
  v_booking public.bookings;
  v_request public.redemption_requests;
  v_tx uuid;
begin
  if auth.uid() is null then raise exception 'Niet ingelogd'; end if;
  if not public.has_organization_access(p_org) then raise exception 'Geen toegang tot deze organisatie'; end if;
  if not public.get_setting_bool('loyalty_enabled', true) then raise exception 'SkoolPartner is momenteel niet actief'; end if;
  if p_points is null or p_points <= 0 then raise exception 'Kies een geldig aantal punten'; end if;

  v_min := public.get_setting_int('redemption_minimum_points', 500);
  v_max := public.get_setting_int('redemption_maximum_points_per_booking', 0);
  v_value := public.get_setting_int('point_value_cents_per_100', 250);
  if p_points < v_min then raise exception 'Minimaal % SkoolPoints per verzoek', v_min; end if;
  if v_max > 0 and p_points > v_max then raise exception 'Maximaal % SkoolPoints per boeking', v_max; end if;

  if p_booking_id is not null then
    select * into v_booking from public.bookings where id = p_booking_id;
    if v_booking.id is null or v_booking.organization_id <> p_org then raise exception 'Deze boeking hoort niet bij uw organisatie'; end if;
    if v_booking.status <> 'confirmed' then raise exception 'U kunt punten alleen gebruiken voor een bevestigde workshop'; end if;
    if v_booking.scheduled_date is null or v_booking.scheduled_date < current_date then raise exception 'U kunt punten alleen gebruiken voor een workshop die nog moet komen'; end if;
  end if;

  perform 1 from public.organizations where id = p_org for update;

  if not exists (
    select 1 from public.loyalty_accounts where organization_id = p_org and is_active
  ) then
    raise exception 'Uw organisatie neemt nog niet deel aan SkoolPartner';
  end if;

  v_account := public.ensure_loyalty_account(p_org, auth.uid());

  v_available := public.loyalty_location_points(p_org);
  if p_points > v_available then
    raise exception 'Onvoldoende saldo: % beschikbaar, % gevraagd', v_available, p_points;
  end if;

  insert into public.redemption_requests (
    organization_id, requested_by, points, value_cents, point_value_cents_per_100,
    booking_id, booking_reference, note, status
  )
  values (
    p_org, auth.uid(), p_points, (p_points * v_value) / 100, v_value, p_booking_id,
    coalesce(nullif(trim(coalesce(p_booking_reference, '')), ''), v_booking.reference),
    nullif(trim(coalesce(p_note, '')), ''), 'requested'
  )
  returning * into v_request;

  insert into public.loyalty_transactions (
    organization_id, user_id, account_id, type, status, points, point_value_cents_per_100,
    description, source, redemption_id, booking_id, created_by
  )
  values (
    p_org, auth.uid(), v_account, 'redemption_reserve', 'reserved', -p_points, v_value,
    coalesce('Gereserveerd voor ' || v_booking.workshop_name, 'Gereserveerd voor inwisselverzoek'),
    'portal', v_request.id, p_booking_id, auth.uid()
  )
  returning id into v_tx;

  update public.redemption_requests
     set reserve_transaction_id = v_tx
   where id = v_request.id
  returning * into v_request;

  return v_request;
end $function$;
revoke all on function public.request_redemption(uuid, integer, uuid, text, text) from public, anon;
grant execute on function public.request_redemption(uuid, integer, uuid, text, text) to authenticated, service_role;

create or replace function public.cancel_redemption(p_request uuid, p_reason text default null::text)
 returns redemption_requests
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_request public.redemption_requests;
begin
  select * into v_request from public.redemption_requests where id = p_request for update;
  if v_request.id is null then
    raise exception 'Verzoek niet gevonden';
  end if;

  if not (public.is_admin() or public.has_organization_access(v_request.organization_id)) then
    raise exception 'Geen toegang tot dit verzoek';
  end if;

  if v_request.status not in ('requested', 'approved') then
    raise exception 'Dit verzoek kan niet meer worden geannuleerd';
  end if;

  update public.loyalty_transactions
  set status = 'cancelled', reason = coalesce(p_reason, 'Verzoek geannuleerd')
  where id = v_request.reserve_transaction_id;

  update public.redemption_requests
  set status = 'cancelled', decided_at = now(), decided_by = auth.uid(),
      decision_note = p_reason
  where id = p_request
  returning * into v_request;

  return v_request;
end;
$function$;

create or replace function public.loyalty_available_points(p_org uuid)
 returns integer
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select case
    when public.is_admin() or public.has_organization_access(p_org)
      then public.loyalty_location_points(p_org)
    else 0
  end;
$function$;

create or replace function public.expire_loyalty_points()
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_row record;
  v_count integer := 0;
  v_remaining integer;
  v_account uuid;
begin
  if not public.get_setting_bool('points_expiry_enabled', true) then
    return 0;
  end if;

  for v_row in
    select organization_id, sum(points)::integer as expiring_points
    from public.loyalty_transactions
    where status = 'available'
      and points > 0
      and expires_at is not null
      and expires_at <= now()
    group by organization_id
  loop
    perform 1 from public.organizations where id = v_row.organization_id for update;

    v_remaining := least(v_row.expiring_points, public.loyalty_location_points(v_row.organization_id));

    update public.loyalty_transactions
    set status = 'expired'
    where status = 'available'
      and points > 0
      and expires_at is not null
      and expires_at <= now()
      and organization_id = v_row.organization_id;

    if v_remaining > 0 then
      select id into v_account
        from public.loyalty_accounts
       where organization_id = v_row.organization_id
       order by enrolled_at, id
       limit 1;

      insert into public.loyalty_transactions (
        organization_id, account_id, type, status, points,
        point_value_cents_per_100, description, source, external_reference
      )
      values (
        v_row.organization_id, v_account, 'expiry', 'expired', -v_remaining,
        public.get_setting_int('point_value_cents_per_100', 250),
        'SkoolPoints verlopen', 'system',
        'expiry:' || v_row.organization_id::text || ':' || to_char(now(), 'YYYY-MM-DD')
      )
      on conflict do nothing;
      v_count := v_count + 1;
    end if;
  end loop;

  return v_count;
end;
$function$;

create or replace function public.release_points_for_invoice(p_invoice uuid)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_paid boolean;
  v_count integer := 0;
begin
  select fully_paid into v_paid from public.invoices where id = p_invoice;
  if not coalesce(v_paid, false) then
    return 0;
  end if;

  with released as (
    update public.loyalty_transactions t
    set status = 'available',
        available_at = now(),
        expires_at = case
          when public.get_setting_int('points_validity_months', 24) > 0
            then now() + (public.get_setting_int('points_validity_months', 24) || ' months')::interval
          else null
        end
    where t.status = 'pending'
      and t.type = 'earn_workshop'
      and t.booking_id in (
        select bi.booking_id from public.booking_invoices bi where bi.invoice_id = p_invoice
      )
    returning 1
  )
  select count(*) into v_count from released;

  return v_count;
end;
$function$;

drop function if exists public.loyalty_owner_points(uuid, uuid);
drop index if exists public.loyalty_transactions_owner_idx;

commit;
