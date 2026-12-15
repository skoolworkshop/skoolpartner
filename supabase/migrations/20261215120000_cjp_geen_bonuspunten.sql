-- =============================================================================
-- SkoolPartner - 052 - CJP-budget parkeren levert geen SkoolPoints meer op
-- =============================================================================
-- Skool Workshop geeft geen bonuspunten meer voor het parkeren van
-- CJP-budget. CJP-tegoed is eurotegoed en staat helemaal los van SkoolPoints.
--
-- WAT ER VERANDERT
--   1. confirm_cjp_parking() schrijft alleen nog het tegoed bij en zet de
--      aanvraag op Bevestigd. Het deel dat bonuspunten toekende is eruit. Er
--      is dus geen instelling meer die de bonus weer kan aanzetten.
--   2. De instellingen van de bonus gaan uit en verhuizen naar de groep
--      'vervallen', zodat ze niet meer in Instellingen staan. Datzelfde geldt
--      voor het oude minimumbedrag om te parkeren, dat al op 0 stond.
--
-- WAT ER NIET VERANDERT
--   Bestaande SkoolPoints, ook eerder toegekende CJP-bonussen, blijven staan.
--   De tabel cjp_bonus_awards, de soort 'cjp_bonus' in het puntensysteem en
--   de kolom bonus_transaction_id blijven bestaan: die beschrijven de
--   historie. Het tegoed, de controles bij het bevestigen en het slot tegen
--   dubbel bevestigen blijven precies zoals ze waren. Er wordt niets
--   verwijderd.
--
-- TERUGDRAAIEN
--   supabase/terugdraaien/20261215120000_cjp_geen_bonuspunten_terugdraaien.sql
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Bevestigen zonder bonus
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

-- -----------------------------------------------------------------------------
-- 2. De oude instellingen uit en uit beeld
-- -----------------------------------------------------------------------------
update public.app_settings
set value = 'false'::jsonb,
    label = 'Vervallen: bonus bij CJP-tegoed',
    description = 'Niet meer gebruikt sinds december 2026. CJP-budget parkeren levert geen SkoolPoints meer op.',
    group_name = 'vervallen'
where key = 'cjp_bonus_enabled';

update public.app_settings
set label = 'Vervallen: ' || label,
    description = 'Niet meer gebruikt sinds december 2026. CJP-budget parkeren levert geen SkoolPoints meer op.',
    group_name = 'vervallen'
where key in ('cjp_bonus_points', 'cjp_bonus_minimum_amount_cents', 'cjp_bonus_cooldown_days')
  and label not like 'Vervallen:%';

update public.app_settings
set group_name = 'vervallen'
where key = 'cjp_minimum_amount_cents';

notify pgrst, 'reload schema';

commit;
