-- =============================================================================
-- SkoolPartner - 054 - SkoolPoints per docent, met een gezamenlijk schoolsaldo
-- =============================================================================
-- WAAROM
--
--   Iedere docent spaart voortaan zijn eigen SkoolPoints. Daarnaast heeft elke
--   schoollocatie een gezamenlijk schoolsaldo. Daar komen de punten die aan de
--   school zelf zijn toegekend (zoals de historische CJP-bonus) en de punten
--   van docenten die vertrekken of hun account opzeggen.
--
-- WIE IS DE EIGENAAR VAN EEN REGEL
--
--   De kolom user_id van loyalty_transactions. Een docent: zijn persoonlijke
--   saldo. Leeg: het gezamenlijke schoolsaldo. Dat was in het grootboek al zo
--   vastgelegd; deze migratie verandert daarom geen enkele bestaande regel.
--   De historische CJP-bonus van Curio Effent heeft al geen user_id en staat
--   dus vanzelf op het schoolsaldo.
--
-- WAT DIT DOET
--
--   1. Een nieuw regeltype 'transfer' voor overdrachten naar het schoolsaldo.
--      Een overdracht is altijd een paar: min bij de docent, plus bij de school,
--      met de oorspronkelijke vervaldatum van de punten.
--   2. Saldo per eigenaar (docent of school) in een functie en een weergave.
--      De weergave per locatie blijft voor het beheer, maar telt overdrachten
--      niet dubbel mee als gespaard.
--   3. Leesrechten: een docent ziet zijn eigen regels en die van het
--      schoolsaldo, nooit die van een collega. Inwisselverzoeken idem.
--   4. Inwisselen kan van het eigen saldo of van het schoolsaldo. Het
--      schoolsaldo alleen voor actieve medewerkers van een gecontroleerde
--      locatie. Eén slot per locatie, zodat twee verzoeken tegelijk nooit samen
--      meer reserveren dan er is.
--   5. Intrekken kan alleen de aanvrager zelf, of het beheer.
--   6. Verval rekent per eigenaar.
--   7. Vertrekt een docent (lidmaatschap niet meer actief of verwijderd), dan
--      gaan zijn beschikbare punten naar het schoolsaldo. Punten die pas later
--      vrijkomen, na betaling van een factuur, volgen dezelfde weg.
--
-- WAT DIT NIET DOET
--
--   Geen bestaande regel verandert of verdwijnt. De puntwaarde, de berekening,
--   de geldigheidsduur, de inwisselvoorwaarden, de welkomstbonus (één per
--   locatie) en de reviewbonus blijven zoals ze waren. CJP-tegoed wordt niet
--   geraakt.
--
-- CONTROLE
--
--   Aan het eind wordt nagerekend dat per locatie en per status precies
--   evenveel regels en punten bestaan als vooraf. Klopt dat niet, dan stopt de
--   migratie en verandert er niets.
--
-- TERUGDRAAIEN
--
--   supabase/terugdraaien/20261215160000_punten_per_docent_terugdraaien.sql

-- Het nieuwe regeltype eerst, buiten de rest om: een nieuwe enumwaarde mag in
-- dezelfde transactie nog niet in een controle of index worden gebruikt. In de
-- functies hieronder staat hij alleen in plpgsql, dat pas bij uitvoeren leest.
alter type public.loyalty_transaction_type add value if not exists 'transfer';

begin;

-- -----------------------------------------------------------------------------
-- 0. Vooraf: hoe ziet het grootboek eruit?
-- -----------------------------------------------------------------------------
create temporary table _punten_voor on commit drop as
select organization_id, status::text as status, count(*)::int as aantal, coalesce(sum(points), 0)::int as punten
from public.loyalty_transactions
group by organization_id, status;

-- -----------------------------------------------------------------------------
-- 1. Kolommen
-- -----------------------------------------------------------------------------
alter table public.redemption_requests
  add column if not exists bron text not null default 'eigen';
alter table public.redemption_requests drop constraint if exists redemption_requests_bron_check;
alter table public.redemption_requests add constraint redemption_requests_bron_check
  check (bron in ('eigen', 'school'));
comment on column public.redemption_requests.bron is
  'Van welk saldo de punten komen: eigen (de aanvrager) of school (het gezamenlijke schoolsaldo).';

alter table public.loyalty_transactions
  add column if not exists transfer_from_user_id uuid;
alter table public.loyalty_transactions drop constraint if exists loyalty_transactions_transfer_from_user_id_fkey;
alter table public.loyalty_transactions add constraint loyalty_transactions_transfer_from_user_id_fkey
  foreign key (transfer_from_user_id) references public.profiles(id) on delete set null;
comment on column public.loyalty_transactions.transfer_from_user_id is
  'Bij een overdracht naar het schoolsaldo: van welke docent de punten kwamen. Alleen zichtbaar voor het beheer.';

create index if not exists loyalty_transactions_owner_idx
  on public.loyalty_transactions (organization_id, user_id, status);

-- -----------------------------------------------------------------------------
-- 2. Saldo per eigenaar
-- -----------------------------------------------------------------------------
-- p_user leeg = het schoolsaldo.
create or replace function public.loyalty_owner_points(p_org uuid, p_user uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(points), 0)::integer
  from public.loyalty_transactions
  where organization_id = p_org
    and user_id is not distinct from p_user
    and status in ('available', 'reserved', 'redeemed', 'expired');
$$;
revoke all on function public.loyalty_owner_points(uuid, uuid) from public, anon, authenticated;
grant execute on function public.loyalty_owner_points(uuid, uuid) to service_role;

-- Het saldo per locatie blijft bestaan voor het beheer. Een overdracht is een
-- verschuiving binnen de locatie: die telt niet als gespaard.
create or replace view public.loyalty_balances
with (security_invoker = true)
as
with locaties as (
  select a.organization_id, min(a.enrolled_at) as enrolled_at, bool_or(a.is_active) as is_active
  from public.loyalty_accounts a
  group by a.organization_id
),
totalen as (
  select t.organization_id,
    coalesce(sum(t.points) filter (where t.status in ('available', 'reserved', 'redeemed', 'expired')), 0)::integer as available_points,
    coalesce(sum(t.points) filter (where t.status = 'pending'), 0)::integer as pending_points,
    coalesce(-sum(t.points) filter (where t.status = 'reserved'), 0)::integer as reserved_points,
    coalesce(-sum(t.points) filter (where t.status = 'redeemed'), 0)::integer as redeemed_points,
    coalesce(-sum(t.points) filter (where t.status = 'expired' and t.points < 0), 0)::integer as expired_points,
    coalesce(sum(t.points) filter (where t.points > 0 and t.type::text <> 'transfer'
      and t.status in ('available', 'reserved', 'redeemed', 'expired')), 0)::integer as lifetime_earned_points,
    max(t.occurred_at) filter (where t.points > 0 and t.type::text <> 'transfer') as last_earned_at
  from public.loyalty_transactions t
  where t.status not in ('reversed', 'cancelled')
  group by t.organization_id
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

-- Per eigenaar: een regel per docent en een regel voor de school (user_id leeg).
-- Onder Row Level Security ziet een docent alleen zijn eigen regel en die van
-- de school; het beheer ziet alles.
create or replace view public.loyalty_owner_balances
with (security_invoker = true)
as
select t.organization_id,
  t.user_id,
  (t.user_id is null) as is_school,
  coalesce(sum(t.points) filter (where t.status in ('available', 'reserved', 'redeemed', 'expired')), 0)::integer as available_points,
  coalesce(sum(t.points) filter (where t.status = 'pending'), 0)::integer as pending_points,
  coalesce(-sum(t.points) filter (where t.status = 'reserved'), 0)::integer as reserved_points,
  coalesce(-sum(t.points) filter (where t.status = 'redeemed'), 0)::integer as redeemed_points,
  coalesce(-sum(t.points) filter (where t.status = 'expired' and t.points < 0), 0)::integer as expired_points,
  coalesce(sum(t.points) filter (where t.points > 0 and t.type::text <> 'transfer'
    and t.status in ('available', 'reserved', 'redeemed', 'expired')), 0)::integer as lifetime_earned_points,
  coalesce(sum(t.points) filter (where t.type::text = 'transfer' and t.points > 0), 0)::integer as transferred_in_points,
  coalesce(-sum(t.points) filter (where t.type::text = 'transfer' and t.points < 0), 0)::integer as transferred_out_points,
  max(t.occurred_at) filter (where t.points > 0 and t.type::text <> 'transfer') as last_earned_at
from public.loyalty_transactions t
where t.status not in ('reversed', 'cancelled')
group by t.organization_id, t.user_id;

comment on view public.loyalty_owner_balances is
  'SkoolPoints per eigenaar: een docent (user_id) of het gezamenlijke schoolsaldo (user_id leeg).';
revoke all on public.loyalty_owner_balances from public, anon;
grant select on public.loyalty_owner_balances to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. Leesrechten
-- -----------------------------------------------------------------------------
drop policy if exists loyalty_transactions_select on public.loyalty_transactions;
create policy loyalty_transactions_select on public.loyalty_transactions
  for select to authenticated
  using (
    public.is_admin()
    or (public.has_organization_access(organization_id) and (user_id = auth.uid() or user_id is null))
  );

drop policy if exists loyalty_transaction_events_select on public.loyalty_transaction_events;
create policy loyalty_transaction_events_select on public.loyalty_transaction_events
  for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.loyalty_transactions t
      where t.id = loyalty_transaction_events.transaction_id
        and public.has_organization_access(t.organization_id)
        and (t.user_id = auth.uid() or t.user_id is null)
    )
  );

drop policy if exists redemption_requests_select on public.redemption_requests;
create policy redemption_requests_select on public.redemption_requests
  for select to authenticated
  using (
    public.is_admin()
    or (public.has_organization_access(organization_id) and (requested_by = auth.uid() or bron = 'school'))
  );

-- -----------------------------------------------------------------------------
-- 4. Inwisselen, van het eigen saldo of van het schoolsaldo
-- -----------------------------------------------------------------------------
create or replace function public.request_redemption(
  p_org uuid,
  p_points integer,
  p_booking_id uuid,
  p_booking_reference text,
  p_note text,
  p_bron text
)
returns public.redemption_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_account uuid;
  v_available integer;
  v_min integer;
  v_max integer;
  v_value integer;
  v_eigenaar uuid;
  v_booking public.bookings;
  v_request public.redemption_requests;
  v_tx uuid;
begin
  if auth.uid() is null then raise exception 'Niet ingelogd'; end if;
  if p_bron is null or p_bron not in ('eigen', 'school') then raise exception 'Kies van welk saldo de punten komen'; end if;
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

  -- Eén slot per locatie, voor beide saldi. Twee verzoeken tegelijk komen hier
  -- na elkaar doorheen, en de tweede ziet de reservering van de eerste al.
  perform 1 from public.organizations where id = p_org for update;

  if not exists (
    select 1 from public.loyalty_accounts where organization_id = p_org and is_active
  ) then
    raise exception 'Uw organisatie neemt nog niet deel aan SkoolPartner';
  end if;

  if p_bron = 'school' then
    -- Het schoolsaldo is voor actieve medewerkers van een gecontroleerde locatie.
    if not exists (select 1 from public.organizations where id = p_org and verified_at is not null) then
      raise exception 'Het schoolsaldo is pas te gebruiken als de school is gecontroleerd';
    end if;
    v_eigenaar := null;
  else
    v_eigenaar := auth.uid();
  end if;

  -- Het account van de aanvrager legt vast wie het verzoek deed.
  v_account := public.ensure_loyalty_account(p_org, auth.uid());

  v_available := public.loyalty_owner_points(p_org, v_eigenaar);
  if p_points > v_available then
    raise exception 'Onvoldoende saldo: % beschikbaar, % gevraagd', v_available, p_points;
  end if;

  insert into public.redemption_requests (
    organization_id, requested_by, points, value_cents, point_value_cents_per_100,
    booking_id, booking_reference, note, status, bron
  )
  values (
    p_org, auth.uid(), p_points, (p_points * v_value) / 100, v_value, p_booking_id,
    coalesce(nullif(trim(coalesce(p_booking_reference, '')), ''), v_booking.reference),
    nullif(trim(coalesce(p_note, '')), ''), 'requested', p_bron
  )
  returning * into v_request;

  insert into public.loyalty_transactions (
    organization_id, user_id, account_id, type, status, points, point_value_cents_per_100,
    description, source, redemption_id, booking_id, created_by
  )
  values (
    p_org, v_eigenaar, v_account, 'redemption_reserve', 'reserved', -p_points, v_value,
    coalesce('Gereserveerd voor ' || v_booking.workshop_name, 'Gereserveerd voor inwisselverzoek'),
    'portal', v_request.id, p_booking_id, auth.uid()
  )
  returning id into v_tx;

  update public.redemption_requests
     set reserve_transaction_id = v_tx
   where id = v_request.id
  returning * into v_request;

  return v_request;
end
$$;

revoke all on function public.request_redemption(uuid, integer, uuid, text, text, text) from public, anon;
grant execute on function public.request_redemption(uuid, integer, uuid, text, text, text) to authenticated, service_role;

-- De oude aanroep zonder bron blijft werken en gaat van het eigen saldo.
create or replace function public.request_redemption(
  p_org uuid,
  p_points integer,
  p_booking_id uuid default null,
  p_booking_reference text default null,
  p_note text default null
)
returns public.redemption_requests
language sql
security definer
set search_path = public
as $$
  select * from public.request_redemption(p_org, p_points, p_booking_id, p_booking_reference, p_note, 'eigen');
$$;
revoke all on function public.request_redemption(uuid, integer, uuid, text, text) from public, anon;
grant execute on function public.request_redemption(uuid, integer, uuid, text, text) to authenticated, service_role;

-- Intrekken: de aanvrager zelf of het beheer. Een collega niet meer, want die
-- ziet persoonlijke verzoeken ook niet.
create or replace function public.cancel_redemption(p_request uuid, p_reason text default null)
returns public.redemption_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_request public.redemption_requests;
begin
  select * into v_request from public.redemption_requests where id = p_request for update;
  if v_request.id is null then
    raise exception 'Verzoek niet gevonden';
  end if;

  if not (
    public.is_admin()
    or (v_request.requested_by = auth.uid() and public.has_organization_access(v_request.organization_id))
  ) then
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
$$;
revoke all on function public.cancel_redemption(uuid, text) from public, anon;
grant execute on function public.cancel_redemption(uuid, text) to authenticated, service_role;

-- Voor een klant: het eigen saldo. Voor het beheer: het hele locatiesaldo.
create or replace function public.loyalty_available_points(p_org uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select case
    when public.is_admin() then public.loyalty_location_points(p_org)
    when public.has_organization_access(p_org) then public.loyalty_owner_points(p_org, auth.uid())
    else 0
  end;
$$;
revoke all on function public.loyalty_available_points(uuid) from public, anon;
grant execute on function public.loyalty_available_points(uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5. Overdracht naar het schoolsaldo
-- -----------------------------------------------------------------------------
-- Zet het beschikbare saldo van een docent over naar het schoolsaldo, per
-- partij punten met de eigen vervaldatum. De nieuwste partijen gaan eerst: wat
-- al is ingewisseld of vervallen, kwam uit de oudste. Geeft het aantal
-- overgedragen punten terug. Twee keer aanroepen doet de tweede keer niets.
create or replace function public.loyalty_transfer_to_school(
  p_org uuid,
  p_user uuid,
  p_reason text default null,
  p_actor uuid default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rest integer;
  v_lot record;
  v_deel integer;
  v_totaal integer := 0;
  v_groep uuid := gen_random_uuid();
  v_account uuid;
  v_actor uuid;
begin
  if p_org is null or p_user is null then return 0; end if;

  perform 1 from public.organizations where id = p_org for update;

  v_rest := public.loyalty_owner_points(p_org, p_user);
  if v_rest <= 0 then return 0; end if;

  select id into v_account from public.loyalty_accounts where organization_id = p_org and user_id = p_user;
  if v_account is null then
    select id into v_account from public.loyalty_accounts where organization_id = p_org order by enrolled_at, id limit 1;
  end if;
  if v_account is null then return 0; end if;

  -- Alleen een bestaand profiel als uitvoerder vastleggen.
  select id into v_actor from public.profiles where id = p_actor;

  for v_lot in
    select id, points, expires_at, point_value_cents_per_100
    from public.loyalty_transactions
    where organization_id = p_org
      and user_id = p_user
      and status = 'available'
      and points > 0
    order by expires_at desc nulls first, occurred_at desc, id
  loop
    exit when v_rest <= 0;
    v_deel := least(v_lot.points, v_rest);

    insert into public.loyalty_transactions (
      organization_id, user_id, account_id, type, status, points, point_value_cents_per_100,
      description, source, external_reference, expires_at, available_at, reason, created_by
    ) values (
      p_org, p_user, v_account, 'transfer', 'available', -v_deel, v_lot.point_value_cents_per_100,
      'Overgedragen naar het schoolsaldo', 'system',
      'transfer:' || v_groep || ':' || v_lot.id || ':uit', v_lot.expires_at, now(), p_reason, v_actor
    );
    insert into public.loyalty_transactions (
      organization_id, user_id, account_id, type, status, points, point_value_cents_per_100,
      description, source, external_reference, expires_at, available_at, reason, created_by,
      transfer_from_user_id
    ) values (
      p_org, null, v_account, 'transfer', 'available', v_deel, v_lot.point_value_cents_per_100,
      'Overgenomen van een collega die is vertrokken', 'system',
      'transfer:' || v_groep || ':' || v_lot.id || ':in', v_lot.expires_at, now(), p_reason, v_actor,
      p_user
    );

    v_rest := v_rest - v_deel;
    v_totaal := v_totaal + v_deel;
  end loop;

  -- Vangnet: een saldo dat niet uit een herkenbare partij komt, bijvoorbeeld
  -- een correctie zonder partij. Zonder vervaldatum, zoals die correctie.
  if v_rest > 0 then
    insert into public.loyalty_transactions (
      organization_id, user_id, account_id, type, status, points, point_value_cents_per_100,
      description, source, external_reference, available_at, reason, created_by
    ) values (
      p_org, p_user, v_account, 'transfer', 'available', -v_rest,
      public.get_setting_int('point_value_cents_per_100', 250),
      'Overgedragen naar het schoolsaldo', 'system',
      'transfer:' || v_groep || ':rest:uit', now(), p_reason, v_actor
    );
    insert into public.loyalty_transactions (
      organization_id, user_id, account_id, type, status, points, point_value_cents_per_100,
      description, source, external_reference, available_at, reason, created_by, transfer_from_user_id
    ) values (
      p_org, null, v_account, 'transfer', 'available', v_rest,
      public.get_setting_int('point_value_cents_per_100', 250),
      'Overgenomen van een collega die is vertrokken', 'system',
      'transfer:' || v_groep || ':rest:in', now(), p_reason, v_actor, p_user
    );
    v_totaal := v_totaal + v_rest;
  end if;

  return v_totaal;
end;
$$;
revoke all on function public.loyalty_transfer_to_school(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.loyalty_transfer_to_school(uuid, uuid, text, uuid) to service_role;

-- Vertrekt een docent, dan gaan zijn punten mee naar het schoolsaldo. Dat
-- gebeurt hier, in de database, zodat elke route meedoet: zelf vertrekken,
-- het account opzeggen of verwijderd worden door het beheer.
--
-- Wordt het hele profiel of de hele organisatie verwijderd, dan doet dit
-- niets: bij een verwijderd profiel worden zijn regels al vanzelf regels van
-- de school (user_id wordt leeg), en een verwijderde organisatie heeft geen
-- saldo meer.
create or replace function public.loyalty_member_departed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    if old.status = 'active' and new.status is distinct from 'active' then
      perform public.loyalty_transfer_to_school(old.organization_id, old.user_id, 'Docent vertrokken', auth.uid());
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.status = 'active'
       and exists (select 1 from public.profiles where id = old.user_id)
       and exists (select 1 from public.organizations where id = old.organization_id) then
      perform public.loyalty_transfer_to_school(old.organization_id, old.user_id, 'Docent vertrokken', auth.uid());
    end if;
    return old;
  end if;

  return null;
end;
$$;
revoke all on function public.loyalty_member_departed() from public, anon, authenticated;

drop trigger if exists organization_members_punten_naar_school on public.organization_members;
create trigger organization_members_punten_naar_school
  after update of status or delete on public.organization_members
  for each row execute function public.loyalty_member_departed();

-- -----------------------------------------------------------------------------
-- 6. Punten die vrijkomen na betaling
-- -----------------------------------------------------------------------------
-- Zoals voorheen, met één aanvulling: is de docent intussen vertrokken, dan
-- gaan de vrijgekomen punten meteen door naar het schoolsaldo.
create or replace function public.release_points_for_invoice(p_invoice uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_paid boolean;
  v_count integer := 0;
  v_paren jsonb;
  v_eigenaar record;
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
    returning t.organization_id, t.user_id
  )
  select count(*)::integer,
         coalesce(jsonb_agg(distinct jsonb_build_object('o', organization_id, 'u', user_id))
                  filter (where user_id is not null), '[]'::jsonb)
    into v_count, v_paren
  from released;

  for v_eigenaar in
    select (e ->> 'o')::uuid as organization_id, (e ->> 'u')::uuid as user_id
    from jsonb_array_elements(v_paren) e
  loop
    if not exists (
      select 1 from public.organization_members m
      where m.organization_id = v_eigenaar.organization_id
        and m.user_id = v_eigenaar.user_id
        and m.status = 'active'
    ) then
      perform public.loyalty_transfer_to_school(v_eigenaar.organization_id, v_eigenaar.user_id, 'Vrijgekomen na vertrek van de docent', null);
    end if;
  end loop;

  return v_count;
end;
$$;
revoke all on function public.release_points_for_invoice(uuid) from public, anon, authenticated;
grant execute on function public.release_points_for_invoice(uuid) to service_role;

-- -----------------------------------------------------------------------------
-- 7. Verval per eigenaar
-- -----------------------------------------------------------------------------
create or replace function public.expire_loyalty_points()
returns integer
language plpgsql
security definer
set search_path = public
as $$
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
    select organization_id, user_id, sum(points)::integer as expiring_points
    from public.loyalty_transactions
    where status = 'available'
      and points > 0
      and expires_at is not null
      and expires_at <= now()
    group by organization_id, user_id
  loop
    perform 1 from public.organizations where id = v_row.organization_id for update;

    v_remaining := least(v_row.expiring_points, public.loyalty_owner_points(v_row.organization_id, v_row.user_id));

    update public.loyalty_transactions
    set status = 'expired'
    where status = 'available'
      and points > 0
      and expires_at is not null
      and expires_at <= now()
      and organization_id = v_row.organization_id
      and user_id is not distinct from v_row.user_id;

    if v_remaining > 0 then
      v_account := null;
      if v_row.user_id is not null then
        select id into v_account from public.loyalty_accounts
         where organization_id = v_row.organization_id and user_id = v_row.user_id;
      end if;
      if v_account is null then
        select id into v_account
          from public.loyalty_accounts
         where organization_id = v_row.organization_id
         order by enrolled_at, id
         limit 1;
      end if;

      insert into public.loyalty_transactions (
        organization_id, user_id, account_id, type, status, points,
        point_value_cents_per_100, description, source, external_reference
      )
      values (
        v_row.organization_id, v_row.user_id, v_account, 'expiry', 'expired', -v_remaining,
        public.get_setting_int('point_value_cents_per_100', 250),
        'SkoolPoints verlopen', 'system',
        'expiry:' || v_row.organization_id::text || ':' || coalesce(v_row.user_id::text, 'school')
          || ':' || to_char(now(), 'YYYY-MM-DD')
      )
      on conflict do nothing;
      v_count := v_count + 1;
    end if;
  end loop;

  return v_count;
end;
$$;
revoke all on function public.expire_loyalty_points() from public, anon, authenticated;
grant execute on function public.expire_loyalty_points() to service_role;

-- -----------------------------------------------------------------------------
-- 8. Punten die aan de school zijn toegekend horen op het schoolsaldo
-- -----------------------------------------------------------------------------
-- De CJP-bonus was een bonus voor de school. Alle CJP-bonussen staan al zonder
-- user_id in het grootboek, dus op het schoolsaldo. Dat wordt hier gecontroleerd:
-- staat er toch een op naam van een docent, dan stopt de migratie, zodat die
-- regel eerst bewust wordt bekeken. Er wordt hier niets verplaatst.
do $$
declare
  v_aantal integer;
begin
  select count(*) into v_aantal
  from public.loyalty_transactions
  where type = 'cjp_bonus' and user_id is not null;
  if v_aantal > 0 then
    raise exception 'Migratie 054 gestopt: % CJP-bonus(sen) staan op naam van een docent in plaats van op het schoolsaldo', v_aantal;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 9. Nacontrole: niets verdwenen, niets onterecht bijgekomen
-- -----------------------------------------------------------------------------
do $$
declare
  v_verschil integer;
  v_locatie_voor bigint;
  v_locatie_na bigint;
  v_eigenaren bigint;
begin
  -- Elke locatie heeft na afloop precies hetzelfde beschikbare saldo als vooraf.
  select count(*) into v_verschil
  from (
    select organization_id, sum(punten) filter (where status in ('available', 'reserved', 'redeemed', 'expired')) as s
    from _punten_voor group by organization_id
  ) voor
  full join (
    select organization_id, sum(points) filter (where status in ('available', 'reserved', 'redeemed', 'expired')) as s
    from public.loyalty_transactions group by organization_id
  ) na using (organization_id)
  where coalesce(voor.s, 0) <> coalesce(na.s, 0);

  if v_verschil > 0 then
    raise exception 'Migratie 054 gestopt: bij % locatie(s) klopt het saldo na afloop niet', v_verschil;
  end if;

  -- Er mag geen regel bij zijn gekomen of verdwenen.
  select coalesce(sum(punten), 0) into v_locatie_voor from _punten_voor;
  select coalesce(sum(points), 0) into v_locatie_na from public.loyalty_transactions;
  if v_locatie_voor <> v_locatie_na then
    raise exception 'Migratie 054 gestopt: % punten voor, % punten na', v_locatie_voor, v_locatie_na;
  end if;
  select coalesce(sum(aantal), 0) into v_eigenaren from _punten_voor;
  if v_eigenaren <> (select count(*) from public.loyalty_transactions) then
    raise exception 'Migratie 054 gestopt: het aantal regels is veranderd';
  end if;

  -- De saldi per eigenaar tellen per locatie precies op tot het locatiesaldo.
  select count(*) into v_verschil
  from public.loyalty_balances b
  where b.available_points <> (
    select coalesce(sum(o.available_points), 0) from public.loyalty_owner_balances o where o.organization_id = b.organization_id
  );
  if v_verschil > 0 then
    raise exception 'Migratie 054 gestopt: saldi per eigenaar tellen bij % locatie(s) niet op', v_verschil;
  end if;
end;
$$;

commit;
