-- =============================================================================
-- SkoolPartner - 057 - CJP: correcties, terugboekingen en financiële
--                      administratie
-- =============================================================================
-- WAT ER VERANDERT
--   Grootboek (cjp_credit_transactions)
--   1. Nieuwe kolom reverses_transaction_id: een terugboeking wijst naar de
--      afboeking die zij (deels) terugdraait.
--   2. Een terugboeking heeft, net als een correctie, altijd een reden en
--      altijd een afboeking waar zij bij hoort.
--   3. Regels zijn onveranderlijk. Bedrag, soort, locatie, datum, reden,
--      omschrijving, kenmerk en verwijzing kunnen niet meer worden gewijzigd,
--      en een regel kan niet los worden verwijderd. Alleen het verwijderen van
--      een hele organisatie neemt haar regels nog mee (dat bestond al). Een
--      fout herstel je dus met een nieuwe regel.
--   4. correct_cjp_credit(): een correctie, plus of min, met verplichte reden.
--      Een min-correctie brengt het saldo nooit onder nul.
--   5. refund_cjp_credit(): een terugboeking op een bestaande afboeking, nooit
--      meer dan wat er van die afboeking nog niet is teruggeboekt.
--      Beide vergrendelen eerst de locatie, zodat gelijktijdige handelingen
--      elkaar niet kunnen inhalen, en beide weigeren een tweede verwerking van
--      hetzelfde formulier (vaste sleutel per formulier).
--   6. cjp_credit_ledger krijgt de kolommen reverses_transaction_id en
--      created_by erbij, achteraan.
--
--   Aanvragen (cjp_parking_requests), financiële administratie
--   7. Nieuwe kolommen: weborder_number, holder_approved_at,
--      financial_status (aanvraag, weborder_goedgekeurd, ontvangen),
--      received_at en moneybird_invoice_number. De bestaande internal_note
--      blijft de interne notitie.
--   8. Controles: een goedgekeurde weborder heeft een nummer en een
--      goedkeuringsdatum; ontvangen geld heeft ook een ontvangstdatum, die niet
--      voor de goedkeuring ligt.
--
-- WAT ER NIET VERANDERT
--   Bevestigen en bijschrijven (confirm_cjp_parking) en afboeken
--   (spend_cjp_credit) werken precies als voorheen. De financiële status is
--   een aparte administratieve stap en schrijft zelf geen tegoed bij. Er gaat
--   niets naar Moneybird. Bestaande regels worden niet aangepast.
--
-- TERUGDRAAIEN
--   supabase/terugdraaien/20261215200000_cjp_correcties_en_financiele_administratie_terugdraaien.sql
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1 en 2. Terugboeking hoort bij een afboeking en heeft een reden
-- -----------------------------------------------------------------------------
alter table public.cjp_credit_transactions
  add column if not exists reverses_transaction_id uuid
    references public.cjp_credit_transactions (id) on delete cascade;

create index if not exists cjp_credit_reverses_idx
  on public.cjp_credit_transactions (reverses_transaction_id)
  where reverses_transaction_id is not null;

alter table public.cjp_credit_transactions
  drop constraint if exists cjp_credit_refund_needs_note,
  drop constraint if exists cjp_credit_refund_needs_source,
  drop constraint if exists cjp_credit_reverses_only_refund;

alter table public.cjp_credit_transactions
  add constraint cjp_credit_refund_needs_note
    check (type <> 'refund' or (note is not null and length(trim(note)) > 2)),
  add constraint cjp_credit_refund_needs_source
    check (type <> 'refund' or reverses_transaction_id is not null),
  add constraint cjp_credit_reverses_only_refund
    check (reverses_transaction_id is null or type = 'refund');

-- -----------------------------------------------------------------------------
-- 3. Onveranderlijk grootboek
-- -----------------------------------------------------------------------------
create or replace function public.cjp_credit_onveranderlijk()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    -- pg_trigger_depth() is hier 1 bij een losse DELETE en groter wanneer de
    -- regel meegaat met het verwijderen van de organisatie (cascade).
    if pg_trigger_depth() > 1 then
      return old;
    end if;
    raise exception 'Een regel in het CJP-grootboek kan niet worden verwijderd. Herstel een fout met een correctie of terugboeking.';
  end if;

  if new.organization_id is distinct from old.organization_id
     or new.amount_cents is distinct from old.amount_cents
     or new.type is distinct from old.type
     or new.occurred_at is distinct from old.occurred_at
     or new.note is distinct from old.note
     or new.description is distinct from old.description
     or new.external_reference is distinct from old.external_reference
     or new.reverses_transaction_id is distinct from old.reverses_transaction_id then
    raise exception 'Een regel in het CJP-grootboek kan niet worden gewijzigd. Herstel een fout met een correctie of terugboeking.';
  end if;
  return new;
end;
$$;

revoke execute on function public.cjp_credit_onveranderlijk() from public, anon, authenticated;

drop trigger if exists cjp_credit_onveranderlijk on public.cjp_credit_transactions;
create trigger cjp_credit_onveranderlijk
  before update or delete on public.cjp_credit_transactions
  for each row execute function public.cjp_credit_onveranderlijk();

-- -----------------------------------------------------------------------------
-- 4. Correctie
-- -----------------------------------------------------------------------------
create or replace function public.correct_cjp_credit(
  p_org uuid,
  p_amount_cents integer,
  p_reason text,
  p_actor uuid,
  p_key text
)
returns public.cjp_credit_transactions
language plpgsql security definer set search_path = public
as $$
declare
  v_lock uuid; v_saldo integer; v_row public.cjp_credit_transactions;
  v_kenmerk text;
begin
  if p_amount_cents is null or p_amount_cents = 0 then
    raise exception 'Vul een bedrag in dat niet nul is';
  end if;
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'Geef een reden van minimaal drie tekens';
  end if;
  if p_key is null or length(trim(p_key)) < 8 then
    raise exception 'Formuliersleutel ontbreekt';
  end if;
  v_kenmerk := 'correctie:' || trim(p_key);

  select id into v_lock from public.organizations where id = p_org for update;
  if v_lock is null then raise exception 'Deze organisatie bestaat niet'; end if;

  if exists (select 1 from public.cjp_credit_transactions
             where organization_id = p_org and type = 'correction'
               and external_reference = v_kenmerk) then
    raise exception 'Deze correctie is al verwerkt';
  end if;

  select coalesce(sum(amount_cents), 0)::integer into v_saldo
  from public.cjp_credit_transactions where organization_id = p_org;
  if v_saldo + p_amount_cents < 0 then
    raise exception 'Onvoldoende tegoed: % beschikbaar, correctie van %', v_saldo, p_amount_cents;
  end if;

  insert into public.cjp_credit_transactions
    (organization_id, amount_cents, type, description, external_reference,
     created_by, note, school_year)
  values (p_org, p_amount_cents, 'correction', 'Correctie', v_kenmerk,
    p_actor, trim(p_reason), public.cjp_school_year(now()))
  returning * into v_row;
  return v_row;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Terugboeking
-- -----------------------------------------------------------------------------
create or replace function public.refund_cjp_credit(
  p_transaction uuid,
  p_amount_cents integer,
  p_reason text,
  p_actor uuid,
  p_key text
)
returns public.cjp_credit_transactions
language plpgsql security definer set search_path = public
as $$
declare
  v_lock uuid; v_bron public.cjp_credit_transactions; v_al integer;
  v_row public.cjp_credit_transactions; v_kenmerk text;
begin
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'Vul een bedrag groter dan nul in';
  end if;
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'Geef een reden van minimaal drie tekens';
  end if;
  if p_key is null or length(trim(p_key)) < 8 then
    raise exception 'Formuliersleutel ontbreekt';
  end if;
  v_kenmerk := 'terugboeking:' || trim(p_key);

  select * into v_bron from public.cjp_credit_transactions where id = p_transaction;
  if v_bron.id is null then raise exception 'Deze afboeking bestaat niet'; end if;
  if v_bron.type <> 'spend' then raise exception 'Alleen een afboeking kan worden teruggeboekt'; end if;

  select id into v_lock from public.organizations where id = v_bron.organization_id for update;

  if exists (select 1 from public.cjp_credit_transactions
             where organization_id = v_bron.organization_id and type = 'refund'
               and external_reference = v_kenmerk) then
    raise exception 'Deze terugboeking is al verwerkt';
  end if;

  select coalesce(sum(amount_cents), 0)::integer into v_al
  from public.cjp_credit_transactions
  where reverses_transaction_id = v_bron.id and type = 'refund';
  if p_amount_cents > (-v_bron.amount_cents) - v_al then
    raise exception 'Te veel: van deze afboeking kan nog % worden teruggeboekt', (-v_bron.amount_cents) - v_al;
  end if;

  insert into public.cjp_credit_transactions
    (organization_id, amount_cents, type, description, booking_id, invoice_number,
     external_reference, created_by, note, school_year, reverses_transaction_id)
  values (v_bron.organization_id, p_amount_cents, 'refund',
    'Terugboeking: ' || v_bron.description, v_bron.booking_id, v_bron.invoice_number,
    v_kenmerk, p_actor, trim(p_reason), public.cjp_school_year(now()), v_bron.id)
  returning * into v_row;
  return v_row;
end;
$$;

revoke all on function public.correct_cjp_credit(uuid, integer, text, uuid, text) from public, anon, authenticated;
revoke all on function public.refund_cjp_credit(uuid, integer, text, uuid, text) from public, anon, authenticated;
grant execute on function public.correct_cjp_credit(uuid, integer, text, uuid, text) to service_role;
grant execute on function public.refund_cjp_credit(uuid, integer, text, uuid, text) to service_role;

-- -----------------------------------------------------------------------------
-- 6. Grootboek met verwijzing en invoerder
-- -----------------------------------------------------------------------------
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
  b.reference as booking_reference,
  t.reverses_transaction_id,
  t.created_by
from public.cjp_credit_transactions t
left join public.bookings b on b.id = t.booking_id;

revoke all on public.cjp_credit_ledger from public, anon, authenticated;
grant select on public.cjp_credit_ledger to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 7 en 8. Financiële administratie bij de aanvraag
-- -----------------------------------------------------------------------------
alter table public.cjp_parking_requests
  add column if not exists weborder_number text,
  add column if not exists holder_approved_at date,
  add column if not exists financial_status text not null default 'aanvraag',
  add column if not exists received_at date,
  add column if not exists moneybird_invoice_number text;

alter table public.cjp_parking_requests
  drop constraint if exists cjp_requests_financial_status_valid,
  drop constraint if exists cjp_requests_weborder_compleet,
  drop constraint if exists cjp_requests_ontvangen_compleet,
  drop constraint if exists cjp_requests_ontvangst_na_goedkeuring,
  drop constraint if exists cjp_requests_financieel_lengte;

alter table public.cjp_parking_requests
  add constraint cjp_requests_financial_status_valid
    check (financial_status in ('aanvraag', 'weborder_goedgekeurd', 'ontvangen')),
  add constraint cjp_requests_weborder_compleet
    check (financial_status = 'aanvraag'
           or (weborder_number is not null and length(trim(weborder_number)) > 0
               and holder_approved_at is not null)),
  add constraint cjp_requests_ontvangen_compleet
    check ((financial_status = 'ontvangen') = (received_at is not null)),
  add constraint cjp_requests_ontvangst_na_goedkeuring
    check (received_at is null or holder_approved_at is null or received_at >= holder_approved_at),
  add constraint cjp_requests_financieel_lengte
    check (coalesce(length(weborder_number), 0) <= 100
           and coalesce(length(moneybird_invoice_number), 0) <= 100);

comment on column public.cjp_parking_requests.financial_status is
  'Administratief: aanvraag, weborder_goedgekeurd of ontvangen. Staat los van het bijschrijven van tegoed (status).';

notify pgrst, 'reload schema';

commit;
