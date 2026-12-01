-- =============================================================================
-- SkoolPartner - 049 - Korte inschrijflink
-- =============================================================================
-- De link voor leerlingen wordt de naam van de school en de naam van de dag:
--   mijn.skoolworkshop.nl/inschrijven/curio-effent-cultuurdag
-- in plaats van cultuurdag-2026-12-18-d1b0a9c5.
--
-- WAT ERBIJ KOMT
--   old_slugs      vorige links van deze dag. Die sturen door naar de huidige,
--                  zodat een link die al verstuurd is gewoon blijft werken.
--   revoked_slugs  ingetrokken links. Die werken nooit meer en worden ook
--                  nooit opnieuw uitgegeven.
--
-- BESTAANDE DAGEN
--   Krijgen nu hun korte link. De oude link gaat naar old_slugs en stuurt
--   dus door. Verder verandert er niets aan de dag, de leerlingen of de
--   keuzes.
-- =============================================================================

begin;

alter table public.enrollment_events
  add column if not exists old_slugs text[] not null default '{}',
  add column if not exists revoked_slugs text[] not null default '{}';

comment on column public.enrollment_events.old_slugs is
  'Vorige links van deze dag. Ze sturen door naar de huidige link.';
comment on column public.enrollment_events.revoked_slugs is
  'Ingetrokken links. Ze werken niet meer en worden nooit opnieuw uitgegeven.';

with basis as (
  select
    e.id,
    e.slug as oud,
    e.event_date,
    left(
      trim(both '-' from regexp_replace(
        lower(translate(
          coalesce(o.name, '') || ' ' || e.name,
          'ÀÁÂÃÄÅàáâãäåÈÉÊËèéêëÌÍÎÏìíîïÒÓÔÕÖòóôõöÙÚÛÜùúûüÝýÿÇçÑñ',
          'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuYyyCcNn'
        )),
        '[^a-z0-9]+', '-', 'g'
      )),
      56
    ) as kort
  from public.enrollment_events e
  left join public.organizations o on o.id = e.organization_id
),
genummerd as (
  select b.*, row_number() over (partition by b.kort order by b.event_date, b.id) as volgorde
  from basis b
  where length(b.kort) >= 8
)
update public.enrollment_events e
set
  old_slugs = array_append(e.old_slugs, g.oud),
  slug = trim(both '-' from left(
    case
      when g.volgorde = 1 then g.kort
      when g.volgorde = 2 then g.kort || '-' || extract(year from g.event_date)::int
      else g.kort || '-' || extract(year from g.event_date)::int || '-' || g.volgorde
    end,
    64
  ))
from genummerd g
where g.id = e.id
  and g.kort <> e.slug;

notify pgrst, 'reload schema';

commit;
