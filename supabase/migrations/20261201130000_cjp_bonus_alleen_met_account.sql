-- =============================================================================
-- SkoolPartner - 047 - CJP-bonus alleen claimen als hij ook geboekt kan worden
-- =============================================================================
-- Sinds 046 kan Skool Workshop een CJP-aanvraag doen namens een locatie die
-- nog geen contactpersoon heeft. Bij het bevestigen werd de eenmalige bonus
-- dan wel als gegeven vastgelegd in cjp_bonus_awards, maar er was geen actief
-- account om de punten op te boeken. De locatie kreeg dus nooit een bonus.
--
-- Nu wordt de bonus alleen geclaimd als er een actief account is. Komt er
-- later een contactpersoon, dan levert de volgende bevestigde aanvraag van
-- minimaal het bonusbedrag de bonus alsnog op. Eenmalig per locatie, zoals
-- het was.
--
-- WAT ER NIET VERANDERT
--   Het tegoed, het minimumbedrag, het aantal punten, de geldigheid en de
--   rest van de bevestiging. Bestaande gegevens worden niet aangeraakt.
-- =============================================================================

begin;

create or replace function public.confirm_cjp_parking(
  p_request uuid, p_actor uuid default null, p_note text default null
)
returns public.cjp_parking_requests
language plpgsql security definer set search_path = public
as $$
declare
  v_request public.cjp_parking_requests;
  v_credit uuid; v_bonus uuid; v_points integer; v_waarde integer;
  v_bonus_claimed boolean := false;
begin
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

  -- Alleen als de locatie meedoet aan SkoolPartner: er moet een actief account
  -- zijn om de punten op te boeken. Zonder die voorwaarde werd de eenmalige
  -- bonus wel als "gegeven" vastgelegd, maar kwamen er geen punten bij.
  if public.get_setting_bool('cjp_bonus_enabled', true)
     and v_request.amount_cents >= public.get_setting_int('cjp_bonus_minimum_amount_cents', 100000)
     and exists (
       select 1 from public.loyalty_accounts a
       where a.organization_id = v_request.organization_id and a.is_active
     ) then
    insert into public.cjp_bonus_awards (organization_id, request_id)
    values (v_request.organization_id, v_request.id)
    on conflict (organization_id) do nothing
    returning true into v_bonus_claimed;
  end if;

  if coalesce(v_bonus_claimed, false) then
    v_points := public.get_setting_int('cjp_bonus_points', 1000);
    v_waarde := public.get_setting_int('point_value_cents_per_100', 250);
    insert into public.loyalty_transactions
      (organization_id, account_id, type, status, points, point_value_cents_per_100,
       description, source, external_reference, available_at, expires_at, created_by)
    select v_request.organization_id, a.id, 'cjp_bonus', 'available', v_points, v_waarde,
      'Eenmalige bonus bij minimaal € 1.000 geparkeerd CJP-tegoed', 'portal',
      'cjp:' || v_request.id::text, now(),
      now() + (public.get_setting_int('points_validity_months', 24) || ' months')::interval,
      p_actor
    from public.loyalty_accounts a
    where a.organization_id = v_request.organization_id and a.is_active
    order by a.enrolled_at, a.id
    limit 1
    returning id into v_bonus;
    update public.cjp_bonus_awards set transaction_id = v_bonus where organization_id = v_request.organization_id;
  end if;

  update public.cjp_parking_requests set status = 'confirmed', decided_by = p_actor,
    decided_at = now(), decision_note = coalesce(p_note, decision_note),
    credit_transaction_id = v_credit, bonus_transaction_id = v_bonus
  where id = v_request.id returning * into v_request;
  return v_request;
end;
$$;

revoke all on function public.confirm_cjp_parking(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.confirm_cjp_parking(uuid, uuid, text) to service_role;

notify pgrst, 'reload schema';

commit;
