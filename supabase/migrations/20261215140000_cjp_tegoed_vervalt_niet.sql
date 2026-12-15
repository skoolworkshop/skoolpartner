-- =============================================================================
-- SkoolPartner - 053 - Geparkeerd CJP-tegoed vervalt niet
-- =============================================================================
-- Bedrijfsregel: CJP-tegoed dat Skool Workshop heeft bevestigd, blijft
-- beschikbaar totdat het wordt gebruikt of met een correctie of terugboeking
-- wordt aangepast. Het einde van een schooljaar verandert daar niets aan.
--
-- WAT ER VERANDERT
--   1. cjp_credit_balances telt alle regels van de locatie op, van elk
--      schooljaar. Tot nu toe telde alleen het lopende schooljaar mee, zodat
--      tegoed op 1 september uit beeld verdween.
--   2. spend_cjp_credit() controleert het saldo over alle regels, zodat
--      afboeken na de zomer ook gewoon kan.
--   3. confirm_cjp_parking() boekt het tegoed bij op het moment van bevestigen,
--      met het schooljaar van dat moment. Een aanvraag van 28 augustus die op
--      3 september wordt bevestigd, staat dus gewoon in het saldo. De aanvraag
--      zelf houdt haar eigen datum en schooljaar.
--   4. Nieuw: cjp_credit_ledger, het grootboek met per regel het saldo na die
--      regel, berekend over het hele grootboek van de locatie. Zo klopt het
--      saldo per regel ook als je maar een deel van de regels opvraagt.
--
-- WAT ER NIET VERANDERT
--   Geen enkele bestaande regel wordt aangepast of verwijderd. Het schooljaar
--   blijft bij elke aanvraag en elke regel staan, als historische informatie.
--   Er komt geen los opgeslagen saldo: het saldo is altijd de som van het
--   grootboek. De rechten blijven zoals ze waren: een school ziet alleen haar
--   eigen locatie. Geen CJP-bonus (migratie 052 blijft gelden).
--
-- TERUGDRAAIEN
--   supabase/terugdraaien/20261215140000_cjp_tegoed_vervalt_niet_terugdraaien.sql
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Het saldo over het hele grootboek
-- -----------------------------------------------------------------------------
create or replace view public.cjp_credit_balances
with (security_invoker = true)
as
select
  o.id as organization_id,
  coalesce(sum(t.amount_cents), 0)::integer as available_cents,
  coalesce(sum(t.amount_cents) filter (where t.amount_cents > 0), 0)::integer as added_cents,
  coalesce(-sum(t.amount_cents) filter (where t.amount_cents < 0), 0)::integer as spent_cents,
  max(t.occurred_at) as last_movement_at
from public.organizations o
left join public.cjp_credit_transactions t on t.organization_id = o.id
group by o.id;

comment on view public.cjp_credit_balances is
  'Het CJP-tegoed in eurocenten, altijd berekend uit het hele grootboek van de locatie, ongeacht schooljaar. Los van SkoolPoints.';

-- -----------------------------------------------------------------------------
-- 2. Afboeken: nooit meer dan er in totaal staat
-- -----------------------------------------------------------------------------
create or replace function public.spend_cjp_credit(
  p_org uuid, p_amount_cents integer, p_booking uuid default null,
  p_invoice_number text default null, p_actor uuid default null, p_note text default null
)
returns public.cjp_credit_transactions
language plpgsql security definer set search_path = public
as $$
declare
  v_lock uuid; v_saldo integer; v_booking public.bookings;
  v_row public.cjp_credit_transactions; v_omschrijving text := 'CJP-tegoed gebruikt';
begin
  if p_amount_cents is null or p_amount_cents <= 0 then raise exception 'Vul een bedrag groter dan nul in'; end if;
  -- Het slot op de organisatie: twee afboekingen tegelijk kunnen samen nooit
  -- meer afboeken dan er staat.
  select id into v_lock from public.organizations where id = p_org for update;
  if v_lock is null then raise exception 'Deze organisatie bestaat niet'; end if;
  select coalesce(sum(amount_cents), 0)::integer into v_saldo
  from public.cjp_credit_transactions where organization_id = p_org;
  if p_amount_cents > v_saldo then raise exception 'Onvoldoende tegoed: % beschikbaar, % gevraagd', v_saldo, p_amount_cents; end if;
  if p_booking is not null then
    select * into v_booking from public.bookings where id = p_booking;
    if v_booking.id is null then raise exception 'Deze boeking bestaat niet'; end if;
    if v_booking.organization_id <> p_org then raise exception 'Deze boeking hoort niet bij deze organisatie'; end if;
    v_omschrijving := v_booking.workshop_name;
  end if;
  insert into public.cjp_credit_transactions
    (organization_id, amount_cents, type, description, booking_id, invoice_number,
     created_by, note, school_year)
  values (p_org, -p_amount_cents, 'spend', v_omschrijving, p_booking,
    p_invoice_number, p_actor, p_note, public.cjp_school_year(now()))
  returning * into v_row;
  return v_row;
end;
$$;

revoke all on function public.spend_cjp_credit(uuid, integer, uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.spend_cjp_credit(uuid, integer, uuid, text, uuid, text) to service_role;

-- -----------------------------------------------------------------------------
-- 3. Bevestigen: bijschrijven op het moment van bevestigen
-- -----------------------------------------------------------------------------
create or replace function public.confirm_cjp_parking(
  p_request uuid, p_actor uuid default null, p_note text default null
)
returns public.cjp_parking_requests
language plpgsql security definer set search_path = public
as $$
declare
  v_request public.cjp_parking_requests;
  v_credit uuid;
begin
  -- Het slot op de aanvraag: een tweede aanroep wacht en ziet daarna de
  -- nieuwe status. Zo levert dubbel bevestigen nooit dubbel tegoed op.
  select * into v_request from public.cjp_parking_requests where id = p_request for update;
  if v_request.id is null then raise exception 'Deze aanvraag bestaat niet'; end if;
  if v_request.status = 'confirmed' then return v_request; end if;
  if v_request.status = 'rejected' then raise exception 'Deze aanvraag is afgewezen en kan niet meer worden bevestigd'; end if;

  -- Bijgeschreven op het moment van bevestigen (occurred_at = now()), met het
  -- schooljaar van dat moment. De aanvraag houdt haar eigen datum en schooljaar.
  insert into public.cjp_credit_transactions
    (organization_id, amount_cents, type, description, request_id,
     external_reference, created_by, note, school_year)
  values (v_request.organization_id, v_request.amount_cents, 'parking',
    'CJP-tegoed bijgeschreven',
    v_request.id, 'request:' || v_request.id::text, p_actor, p_note, public.cjp_school_year(now()))
  returning id into v_credit;

  -- Geen SkoolPoints: CJP-tegoed is eurotegoed (migratie 052).
  update public.cjp_parking_requests set status = 'confirmed', decided_by = p_actor,
    decided_at = now(), decision_note = coalesce(p_note, decision_note),
    credit_transaction_id = v_credit
  where id = v_request.id returning * into v_request;
  return v_request;
end;
$$;

revoke all on function public.confirm_cjp_parking(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.confirm_cjp_parking(uuid, uuid, text) to service_role;

-- -----------------------------------------------------------------------------
-- 4. Het grootboek met het saldo na elke regel
-- -----------------------------------------------------------------------------
-- Het saldo per regel is een lopende som over het hele grootboek van de
-- locatie, in de volgorde waarin het geld bij- en afging. Wie alleen de
-- nieuwste 25 regels opvraagt, krijgt dus toch het juiste saldo bij elke
-- regel, ook als er duizenden regels zijn.
--
-- security_invoker: de rechten van wie het opvraagt gelden. Een school ziet
-- via Row Level Security alleen haar eigen regels en boekingen.
create or replace view public.cjp_credit_ledger
with (security_invoker = true)
as
select
  t.id,
  t.organization_id,
  t.amount_cents,
  t.type,
  t.description,
  t.request_id,
  t.booking_id,
  t.invoice_number,
  t.note,
  t.school_year,
  t.occurred_at,
  t.created_at,
  (sum(t.amount_cents) over (
    partition by t.organization_id
    order by t.occurred_at, t.created_at, t.id
    rows between unbounded preceding and current row
  ))::integer as saldo_na_cents,
  b.workshop_name as booking_workshop_name,
  b.scheduled_date as booking_scheduled_date,
  b.reference as booking_reference
from public.cjp_credit_transactions t
left join public.bookings b on b.id = t.booking_id;

comment on view public.cjp_credit_ledger is
  'Het CJP-grootboek per regel, met het saldo na die regel over het hele grootboek van de locatie.';

-- Alleen lezen. Supabase geeft nieuwe weergaven standaard meer rechten; die
-- trekken wij eerst in.
revoke all on public.cjp_credit_ledger from public, anon, authenticated;
grant select on public.cjp_credit_ledger to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
