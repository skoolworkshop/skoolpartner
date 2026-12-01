-- =============================================================================
-- SkoolPartner - 046 - CJP-aanvraag namens een school
-- =============================================================================
-- Skool Workshop kan nu ook zelf een CJP-aanvraag invoeren namens een school,
-- naast de school die het via het klantportaal doet. Beide routes gebruiken
-- dezelfde tabel, dezelfde bevestiging (confirm_cjp_parking) en hetzelfde
-- grootboek. Er komt geen tweede systeem bij.
--
-- WAT ERBIJ KOMT
--   1. source          'klantportaal' of 'beheer': waar de aanvraag vandaan kwam
--   2. internal_note   een notitie voor Skool Workshop zelf
--   3. één open aanvraag per locatie, nu ook in de database afgedwongen
--   4. een klant mag de interne notitie niet lezen
--
-- WAT ER NIET VERANDERT
--   Bedragen, minimumbedrag, bonuspunten, geldigheid, puntwaarde en de
--   bevestiging zelf. Bestaande aanvragen krijgen de bron 'klantportaal', want
--   tot nu toe kon alleen de school een aanvraag doen.
--
-- VOORAF CONTROLEREN
--   Staan er bij één locatie al twee aanvragen tegelijk open, dan weigert
--   deze migratie en verandert er niets. Handel die eerst af.
-- =============================================================================

begin;

do $$
declare
  v_dubbel text;
begin
  select string_agg(organization_id::text, ', ') into v_dubbel
  from (
    select organization_id
    from public.cjp_parking_requests
    where status in ('requested', 'in_review')
    group by organization_id
    having count(*) > 1
  ) d;

  if v_dubbel is not null then
    raise exception 'Bij deze locaties staan meerdere CJP-aanvragen tegelijk open: %. Handel die eerst af.', v_dubbel;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 1 en 2. Bron en interne notitie
-- -----------------------------------------------------------------------------
alter table public.cjp_parking_requests
  add column if not exists source text not null default 'klantportaal',
  add column if not exists internal_note text;

alter table public.cjp_parking_requests
  drop constraint if exists cjp_requests_source_valid;
alter table public.cjp_parking_requests
  add constraint cjp_requests_source_valid check (source in ('klantportaal', 'beheer'));

comment on column public.cjp_parking_requests.source is
  'Waar de aanvraag is aangemaakt: klantportaal (door de school) of beheer (door Skool Workshop namens de school).';
comment on column public.cjp_parking_requests.internal_note is
  'Notitie voor Skool Workshop. Niet zichtbaar voor de school.';

-- -----------------------------------------------------------------------------
-- 3. Eén open aanvraag per locatie
-- -----------------------------------------------------------------------------
-- De applicatie controleerde dit al vooraf. Twee verzoeken op precies hetzelfde
-- moment, bijvoorbeeld een dubbelklik, konden daar samen doorheen. De database
-- houdt dat nu tegen.
create unique index if not exists cjp_requests_een_open_per_locatie
  on public.cjp_parking_requests (organization_id)
  where status in ('requested', 'in_review');

-- -----------------------------------------------------------------------------
-- 4. De interne notitie blijft intern
-- -----------------------------------------------------------------------------
-- Een klant leest zijn eigen aanvragen via Row Level Security. Dat blijft zo,
-- maar dan zonder de interne notitie: lezen mag alleen nog per kolom.
revoke select on public.cjp_parking_requests from anon, authenticated;
grant select (
  id, organization_id, school_name, cjp_school_number, holder_name, holder_email,
  holder_phone, amount_cents, status, requested_by, requested_by_email, decided_by,
  decided_at, decision_note, credit_transaction_id, bonus_transaction_id,
  notified_at, created_at, updated_at, school_year, source
) on public.cjp_parking_requests to authenticated;

notify pgrst, 'reload schema';

commit;
