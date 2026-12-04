-- =============================================================================
-- SkoolPartner - 050 - Digitale aanwezigheidsregistratie
-- =============================================================================
-- Een workshopdocent of leerkracht tekent tijdens de dag op zijn telefoon af
-- wie er is. Zonder account: via een presentielink per workshopindeling.
--
-- WAT ERBIJ KOMT
--
--   1. enrollment_attendance_links  de presentielinks. Per workshop en groep
--                                   (Graffiti 1, Graffiti 2) één actieve link,
--                                   voor alle rondes van die indeling.
--   2. enrollment_attendance        de centrale registratie: per leerling en
--                                   ronde aanwezig of afwezig. Geen rij is
--                                   "nog niet afgetekend", niet afwezig.
--   3. enrollment_attendance_log    wie wat wanneer veranderde, en via welke
--                                   link of ingelogde omgeving.
--   4. enrollment_attendance_set()  één leerling aftekenen, met een controle
--                                   op gelijktijdige wijzigingen.
--   5. enrollment_attendance_rest() de rest van een uitvoering aanwezig zetten,
--                                   zonder een afwezige te overschrijven.
--
-- WAT ER NIET IN KOMT
--
--   Redenen van afwezigheid, te laat, ziek of andere statussen. Alleen
--   aanwezig of afwezig. Dit is aanwezigheid tijdens onze activiteit, geen
--   verzuimregistratie.
--
-- WELKE BESTAANDE DATA WORDT GERAAKT
--
--   Geen. Alleen nieuwe tabellen en functies. Rondes, workshops, uitvoeringen,
--   leerlingen en keuzes blijven zoals ze zijn.
--
-- BEWAARTERMIJN
--
--   Alles hangt aan de leerling en de dag, met on delete cascade. Ruimt de
--   bestaande opschoning een dag of leerling op, dan gaat de aanwezigheid
--   met de rest mee. Er komt geen aparte bewaartermijn bij.
-- =============================================================================

begin;


-- -----------------------------------------------------------------------------
-- 1. De presentielinks
-- -----------------------------------------------------------------------------
-- Een workshopindeling is een workshop met een groepsnaam: "Graffiti" met
-- "Groep 1" is een andere indeling dan "Graffiti" met "Groep 2", ook al heten
-- ze hetzelfde. label_key is de groepsnaam in kleine letters, leeg als de
-- workshop geen groepen heeft. Zo valt dezelfde groep in elke ronde onder
-- dezelfde link, net zoals de uitvoeringen nu al per ronde gekoppeld zijn.
--
-- Het token zelf staat er niet leesbaar in. token_hash is de SHA-256 om de
-- link terug te vinden; token_secret is het token versleuteld met de sleutel
-- van de applicatie, zodat de organisator de link later nog eens kan
-- kopiëren. Wie alleen de database heeft, heeft geen werkende link.

create table if not exists public.enrollment_attendance_links (
  id           uuid primary key default gen_random_uuid(),
  event_id     uuid not null,
  workshop_id  uuid not null,
  label_key    text not null default '',
  token_hash   text not null,
  token_secret text not null,
  expires_at   timestamptz not null,
  revoked_at   timestamptz,
  last_seen_at timestamptz,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),

  constraint enrollment_attendance_links_hash_check check (token_hash ~ '^[0-9a-f]{64}$'),
  constraint enrollment_attendance_links_label_check check (label_key = lower(btrim(label_key))),
  constraint enrollment_attendance_links_workshop_fk
    foreign key (workshop_id, event_id)
    references public.enrollment_workshops (id, event_id) on delete cascade
);

create unique index if not exists enrollment_attendance_links_token_key
  on public.enrollment_attendance_links (token_hash);
-- Per indeling maar één werkende link. Vernieuwen trekt de oude eerst in.
create unique index if not exists enrollment_attendance_links_actief_key
  on public.enrollment_attendance_links (workshop_id, label_key)
  where revoked_at is null;
create index if not exists enrollment_attendance_links_event_idx
  on public.enrollment_attendance_links (event_id);


-- -----------------------------------------------------------------------------
-- 2. De registratie
-- -----------------------------------------------------------------------------
-- Eén rij per leerling per ronde, hoeveel links of mensen er ook meekijken.
-- session_id legt vast in welke uitvoering de leerling zat toen hij werd
-- afgetekend. Wordt een leerling daarna naar een andere workshop verplaatst,
-- dan geldt die oude registratie niet voor de nieuwe lijst.

create table if not exists public.enrollment_attendance (
  participant_id uuid not null references public.enrollment_participants (id) on delete cascade,
  round_id       uuid not null,
  session_id     uuid not null,
  status         text not null,
  version        integer not null default 1,
  via            text not null,
  link_id        uuid references public.enrollment_attendance_links (id) on delete set null,
  profile_id     uuid references public.profiles (id) on delete set null,
  updated_at     timestamptz not null default now(),

  primary key (participant_id, round_id),
  constraint enrollment_attendance_status_check check (status in ('aanwezig', 'afwezig')),
  constraint enrollment_attendance_via_check check (via in ('link', 'beheer', 'portaal')),
  constraint enrollment_attendance_session_fk
    foreign key (session_id, round_id)
    references public.enrollment_sessions (id, round_id) on delete cascade
);

create index if not exists enrollment_attendance_session_idx
  on public.enrollment_attendance (session_id);


-- -----------------------------------------------------------------------------
-- 3. Het logboek
-- -----------------------------------------------------------------------------
-- Via een link is niet te zeggen wie er precies achter het scherm zat. Daarom
-- staat er dan alleen welke link het was, geen naam.

create table if not exists public.enrollment_attendance_log (
  id             bigint generated always as identity primary key,
  event_id       uuid not null references public.enrollment_events (id) on delete cascade,
  participant_id uuid not null references public.enrollment_participants (id) on delete cascade,
  round_id       uuid not null,
  old_status     text,
  new_status     text,
  via            text not null,
  link_id        uuid references public.enrollment_attendance_links (id) on delete set null,
  profile_id     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now(),

  constraint enrollment_attendance_log_via_check check (via in ('link', 'beheer', 'portaal'))
);

create index if not exists enrollment_attendance_log_deelnemer_idx
  on public.enrollment_attendance_log (participant_id, round_id, created_at desc);
create index if not exists enrollment_attendance_log_event_idx
  on public.enrollment_attendance_log (event_id, created_at desc);


-- -----------------------------------------------------------------------------
-- 4. Eén leerling aftekenen
-- -----------------------------------------------------------------------------
-- p_status: 'aanwezig', 'afwezig' of null (terug naar niet afgetekend).
-- p_expected: wat het scherm liet zien voordat erop werd getikt: 'aanwezig',
-- 'afwezig' of 'leeg'. Heeft iemand anders het in de tussentijd veranderd,
-- dan schrijft deze functie niets en geeft ze de huidige stand terug. Zo
-- overschrijft niemand ongemerkt het vinkje van een collega.
--
-- De leerling moet in deze ronde echt in deze uitvoering zitten. Dat
-- controleert de database, zodat een link nooit bij een andere workshop kan.

create or replace function public.enrollment_attendance_set(
  p_participant uuid,
  p_session uuid,
  p_status text,
  p_expected text,
  p_via text,
  p_link uuid default null,
  p_profile uuid default null
)
returns table (resultaat text, huidige text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_round   uuid;
  v_event   uuid;
  v_keuze   uuid;
  v_exempt  boolean;
  v_oud     text;
  v_oud_sessie uuid;
begin
  if p_status is not null and p_status not in ('aanwezig', 'afwezig') then
    raise exception 'enrollment_attendance_status' using errcode = '22023';
  end if;

  select s.round_id, s.event_id into v_round, v_event
  from public.enrollment_sessions s where s.id = p_session;
  if v_round is null then
    return query select 'onbekend'::text, null::text;
    return;
  end if;

  select c.session_id, p.exempt into v_keuze, v_exempt
  from public.enrollment_participants p
  left join public.enrollment_choices c on c.participant_id = p.id and c.round_id = v_round
  where p.id = p_participant and p.event_id = v_event;

  if v_keuze is distinct from p_session or coalesce(v_exempt, true) then
    return query select 'niet_in_workshop'::text, null::text;
    return;
  end if;

  -- Een slot op deze leerling in deze ronde, ook als er nog geen rij is.
  perform pg_advisory_xact_lock(hashtextextended(p_participant::text || v_round::text, 0));

  select a.status, a.session_id into v_oud, v_oud_sessie
  from public.enrollment_attendance a
  where a.participant_id = p_participant and a.round_id = v_round
  for update;

  -- Een registratie uit een andere uitvoering telt hier als leeg.
  if v_oud_sessie is distinct from p_session then
    v_oud := null;
  end if;

  if coalesce(v_oud, 'leeg') is distinct from coalesce(p_expected, 'leeg') then
    return query select 'conflict'::text, coalesce(v_oud, 'leeg');
    return;
  end if;

  if coalesce(v_oud, 'leeg') = coalesce(p_status, 'leeg') then
    return query select 'ok'::text, coalesce(v_oud, 'leeg');
    return;
  end if;

  if p_status is null then
    delete from public.enrollment_attendance
    where participant_id = p_participant and round_id = v_round;
  else
    insert into public.enrollment_attendance
      (participant_id, round_id, session_id, status, via, link_id, profile_id, updated_at)
    values (p_participant, v_round, p_session, p_status, p_via, p_link, p_profile, now())
    on conflict (participant_id, round_id) do update
      set session_id = excluded.session_id,
          status = excluded.status,
          via = excluded.via,
          link_id = excluded.link_id,
          profile_id = excluded.profile_id,
          version = public.enrollment_attendance.version + 1,
          updated_at = now();
  end if;

  insert into public.enrollment_attendance_log
    (event_id, participant_id, round_id, old_status, new_status, via, link_id, profile_id)
  values (v_event, p_participant, v_round, v_oud, p_status, p_via, p_link, p_profile);

  return query select 'ok'::text, coalesce(p_status, 'leeg');
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. Overige leerlingen aanwezig
-- -----------------------------------------------------------------------------
-- Alleen wie in deze uitvoering zit, niet vrijgesteld is en nog niet is
-- afgetekend. Een afwezige blijft afwezig. Geeft het aantal terug dat erbij
-- kwam.

create or replace function public.enrollment_attendance_rest(
  p_session uuid,
  p_via text,
  p_link uuid default null,
  p_profile uuid default null
)
returns table (aantal integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_round uuid;
  v_event uuid;
  v_aantal integer := 0;
begin
  select s.round_id, s.event_id into v_round, v_event
  from public.enrollment_sessions s where s.id = p_session;
  if v_round is null then
    return query select 0;
    return;
  end if;

  with kandidaten as (
    select c.participant_id
    from public.enrollment_choices c
    join public.enrollment_participants p on p.id = c.participant_id
    left join public.enrollment_attendance a
      on a.participant_id = c.participant_id and a.round_id = v_round
    where c.session_id = p_session
      and not p.exempt
      and (a.participant_id is null or a.session_id <> p_session)
  ),
  gezet as (
    insert into public.enrollment_attendance
      (participant_id, round_id, session_id, status, via, link_id, profile_id, updated_at)
    select k.participant_id, v_round, p_session, 'aanwezig', p_via, p_link, p_profile, now()
    from kandidaten k
    on conflict (participant_id, round_id) do update
      set session_id = excluded.session_id,
          status = excluded.status,
          via = excluded.via,
          link_id = excluded.link_id,
          profile_id = excluded.profile_id,
          version = public.enrollment_attendance.version + 1,
          updated_at = now()
      -- Is er tussendoor toch iemand in deze uitvoering afgetekend, dan blijft dat staan.
      where public.enrollment_attendance.session_id <> excluded.session_id
    returning participant_id
  ),
  gelogd as (
    insert into public.enrollment_attendance_log
      (event_id, participant_id, round_id, old_status, new_status, via, link_id, profile_id)
    select v_event, g.participant_id, v_round, null, 'aanwezig', p_via, p_link, p_profile
    from gezet g
    returning 1
  )
  select count(*)::integer into v_aantal from gelogd;

  return query select v_aantal;
end;
$$;


-- -----------------------------------------------------------------------------
-- 6. Toegang tot de tabellen
-- -----------------------------------------------------------------------------
-- Zoals bij de rest van de inschrijvingen: niemand leest of schrijft hier
-- rechtstreeks. Alles loopt via de server, die bij elke vraag de link of de
-- ingelogde gebruiker controleert.

alter table public.enrollment_attendance_links enable row level security;
alter table public.enrollment_attendance       enable row level security;
alter table public.enrollment_attendance_log   enable row level security;

alter table public.enrollment_attendance_links force row level security;
alter table public.enrollment_attendance       force row level security;
alter table public.enrollment_attendance_log   force row level security;

revoke all on public.enrollment_attendance_links from anon, authenticated;
revoke all on public.enrollment_attendance       from anon, authenticated;
revoke all on public.enrollment_attendance_log   from anon, authenticated;

grant select, insert, update, delete on public.enrollment_attendance_links to service_role;
grant select, insert, update, delete on public.enrollment_attendance       to service_role;
grant select, insert, update, delete on public.enrollment_attendance_log   to service_role;

revoke all on function public.enrollment_attendance_set(uuid, uuid, text, text, text, uuid, uuid) from public;
revoke all on function public.enrollment_attendance_set(uuid, uuid, text, text, text, uuid, uuid) from anon, authenticated;
grant execute on function public.enrollment_attendance_set(uuid, uuid, text, text, text, uuid, uuid) to service_role;

revoke all on function public.enrollment_attendance_rest(uuid, text, uuid, uuid) from public;
revoke all on function public.enrollment_attendance_rest(uuid, text, uuid, uuid) from anon, authenticated;
grant execute on function public.enrollment_attendance_rest(uuid, text, uuid, uuid) to service_role;

commit;
