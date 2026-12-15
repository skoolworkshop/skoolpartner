-- Terugdraaien van 20261215140000_cjp_tegoed_vervalt_niet.sql
-- Zet het saldo terug op alleen het lopende schooljaar, afboeken idem, en de
-- bevestiging zoals in migratie 052. Verwijdert de grootboekweergave.
-- Let op: daarmee verdwijnt tegoed uit eerdere schooljaren weer uit beeld.
begin;

drop view if exists public.cjp_credit_ledger;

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
left join public.cjp_credit_transactions t
  on t.organization_id = o.id
 and t.school_year = public.cjp_school_year(now())
group by o.id;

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
  v_school_year text := public.cjp_school_year(now());
begin
  if p_amount_cents is null or p_amount_cents <= 0 then raise exception 'Vul een bedrag groter dan nul in'; end if;
  select id into v_lock from public.organizations where id = p_org for update;
  if v_lock is null then raise exception 'Deze organisatie bestaat niet'; end if;
  select coalesce(sum(amount_cents), 0)::integer into v_saldo
  from public.cjp_credit_transactions where organization_id = p_org and school_year = v_school_year;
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
    p_invoice_number, p_actor, p_note, v_school_year)
  returning * into v_row;
  return v_row;
end;
$$;

revoke all on function public.spend_cjp_credit(uuid, integer, uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.spend_cjp_credit(uuid, integer, uuid, text, uuid, text) to service_role;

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

  insert into public.cjp_credit_transactions
    (organization_id, amount_cents, type, description, request_id,
     external_reference, created_by, note, school_year)
  values (v_request.organization_id, v_request.amount_cents, 'parking',
    'CJP-tegoed toegevoegd voor schooljaar ' || v_request.school_year,
    v_request.id, 'request:' || v_request.id::text, p_actor, p_note, v_request.school_year)
  returning id into v_credit;

  -- Geen SkoolPoints: CJP-tegoed is eurotegoed. bonus_transaction_id blijft
  -- leeg en wordt niet aangeraakt.
  update public.cjp_parking_requests set status = 'confirmed', decided_by = p_actor,
    decided_at = now(), decision_note = coalesce(p_note, decision_note),
    credit_transaction_id = v_credit
  where id = v_request.id returning * into v_request;
  return v_request;
end;
$$;

revoke all on function public.confirm_cjp_parking(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.confirm_cjp_parking(uuid, uuid, text) to service_role;

notify pgrst, 'reload schema';
commit;
