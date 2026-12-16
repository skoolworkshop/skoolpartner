-- =============================================================================
-- SkoolPartner - 060 - CJP: een bijschrijving aanpassen of verwijderen
-- =============================================================================
-- Een ingevoerde CJP-aanvraag of bijschrijving moet te herstellen zijn als er
-- iets verkeerd is ingevuld: gegevens en bedrag aanpassen, of de hele
-- bijschrijving verwijderen alsof hij er nooit was.
--
-- WAT ER VERANDERT
--   1. wijzig_cjp_aanvraag(): past school, CJP-schoolnummer, budgethouder en
--      bedrag van een aanvraag aan. Is de aanvraag al bijgeschreven, dan
--      verandert het bedrag van die grootboekregel mee.
--   2. verwijder_cjp_aanvraag(): verwijdert de aanvraag, en als die al was
--      bijgeschreven ook de bijbehorende grootboekregel.
--   3. De bewaking van het grootboek (migratie 057) laat deze twee functies,
--      en alleen deze, de bijschrijvingsregel wijzigen of verwijderen.
--
-- VOORWAARDEN
--   Het bedrag van een bijgeschreven aanvraag wijzigen of hem verwijderen kan
--   alleen zolang er bij die school sinds de bijschrijving nog niets is
--   afgeboekt, gecorrigeerd of teruggeboekt. Daarna blijft de weg via een
--   correctie. Het saldo kan nooit onder nul komen. Beide functies zetten
--   eerst een slot op de school. Wat er stond, legt de server vast in het
--   auditlog.
--
-- WAT ER NIET VERANDERT
--   Afboekingen, correcties en terugboekingen blijven onveranderlijk. Een
--   bijschrijving waar al iets op volgde, blijft ook onveranderlijk.
--
-- TERUGDRAAIEN
--   supabase/terugdraaien/20261216130000_cjp_bijschrijving_aanpassen_terugdraaien.sql
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. De bewaking kent een uitzondering voor de beheerfuncties
-- -----------------------------------------------------------------------------
create or replace function public.cjp_credit_onveranderlijk()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Alleen wijzig_cjp_aanvraag() en verwijder_cjp_aanvraag() zetten deze
  -- vlag, en alleen binnen hun eigen transactie. Zij controleren zelf dat het
  -- om een bijschrijving gaat waar nog niets op volgde.
  if current_setting('skoolpartner.cjp_aanvraag_herstel', true) = 'aan'
     and old.type = 'parking' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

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

-- -----------------------------------------------------------------------------
-- 2. Hulp: mag de bijschrijving van deze aanvraag nog veranderen?
-- -----------------------------------------------------------------------------
-- Geeft de bijschrijvingsregel terug, of een fout met uitleg. Verwacht dat het
-- slot op de school al staat.
create or replace function public.cjp_bijschrijving_vrij(p_request public.cjp_parking_requests)
returns public.cjp_credit_transactions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_regel public.cjp_credit_transactions;
begin
  select * into v_regel
  from public.cjp_credit_transactions
  where organization_id = p_request.organization_id
    and type = 'parking'
    and (id = p_request.credit_transaction_id
         or external_reference = 'request:' || p_request.id::text)
  limit 1;

  if v_regel.id is null then
    return null;
  end if;

  if exists (
    select 1 from public.cjp_credit_transactions t
    where t.organization_id = p_request.organization_id
      and t.type <> 'parking'
      and (t.occurred_at, t.created_at) >= (v_regel.occurred_at, v_regel.created_at)
  ) then
    raise exception 'Van dit tegoed is al afgeboekt of het is al gecorrigeerd. Pas het aan met een correctie.';
  end if;

  return v_regel;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Aanpassen
-- -----------------------------------------------------------------------------
create or replace function public.wijzig_cjp_aanvraag(
  p_request uuid,
  p_amount_cents integer,
  p_school_name text,
  p_cjp_school_number text,
  p_holder_name text,
  p_holder_email text,
  p_holder_phone text
)
returns public.cjp_parking_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_aanvraag public.cjp_parking_requests;
  v_regel public.cjp_credit_transactions;
  v_saldo integer;
begin
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'Vul een bedrag groter dan nul in';
  end if;

  select * into v_aanvraag from public.cjp_parking_requests where id = p_request;
  if v_aanvraag.id is null then raise exception 'Deze aanvraag bestaat niet'; end if;

  perform 1 from public.organizations where id = v_aanvraag.organization_id for update;
  select * into v_aanvraag from public.cjp_parking_requests where id = p_request for update;

  if v_aanvraag.status = 'confirmed' and p_amount_cents <> v_aanvraag.amount_cents then
    v_regel := public.cjp_bijschrijving_vrij(v_aanvraag);
    if v_regel.id is not null then
      select coalesce(sum(amount_cents), 0)::integer into v_saldo
      from public.cjp_credit_transactions where organization_id = v_aanvraag.organization_id;
      if v_saldo - v_regel.amount_cents + p_amount_cents < 0 then
        raise exception 'Dan komt het tegoed onder nul. Pas het aan met een correctie.';
      end if;
      perform set_config('skoolpartner.cjp_aanvraag_herstel', 'aan', true);
      update public.cjp_credit_transactions set amount_cents = p_amount_cents where id = v_regel.id;
      perform set_config('skoolpartner.cjp_aanvraag_herstel', '', true);
    end if;
  end if;

  update public.cjp_parking_requests
  set amount_cents = p_amount_cents,
      school_name = p_school_name,
      cjp_school_number = p_cjp_school_number,
      holder_name = p_holder_name,
      holder_email = p_holder_email,
      holder_phone = p_holder_phone
  where id = p_request
  returning * into v_aanvraag;

  return v_aanvraag;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Verwijderen
-- -----------------------------------------------------------------------------
create or replace function public.verwijder_cjp_aanvraag(p_request uuid)
returns public.cjp_parking_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_aanvraag public.cjp_parking_requests;
  v_regel public.cjp_credit_transactions;
  v_saldo integer;
begin
  select * into v_aanvraag from public.cjp_parking_requests where id = p_request;
  if v_aanvraag.id is null then raise exception 'Deze aanvraag bestaat niet'; end if;

  perform 1 from public.organizations where id = v_aanvraag.organization_id for update;
  select * into v_aanvraag from public.cjp_parking_requests where id = p_request for update;

  v_regel := public.cjp_bijschrijving_vrij(v_aanvraag);
  if v_regel.id is not null then
    select coalesce(sum(amount_cents), 0)::integer into v_saldo
    from public.cjp_credit_transactions where organization_id = v_aanvraag.organization_id;
    if v_saldo - v_regel.amount_cents < 0 then
      raise exception 'Dan komt het tegoed onder nul. Pas het aan met een correctie.';
    end if;
    perform set_config('skoolpartner.cjp_aanvraag_herstel', 'aan', true);
    delete from public.cjp_credit_transactions where id = v_regel.id;
    perform set_config('skoolpartner.cjp_aanvraag_herstel', '', true);
  end if;

  delete from public.cjp_parking_requests where id = p_request;
  return v_aanvraag;
end;
$$;

revoke all on function public.cjp_bijschrijving_vrij(public.cjp_parking_requests) from public, anon, authenticated;
revoke all on function public.wijzig_cjp_aanvraag(uuid, integer, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.verwijder_cjp_aanvraag(uuid) from public, anon, authenticated;
grant execute on function public.cjp_bijschrijving_vrij(public.cjp_parking_requests) to service_role;
grant execute on function public.wijzig_cjp_aanvraag(uuid, integer, text, text, text, text, text) to service_role;
grant execute on function public.verwijder_cjp_aanvraag(uuid) to service_role;

notify pgrst, 'reload schema';

commit;
