-- =============================================================================
-- SkoolPartner - 048 - Het mailadres dat een leerling zelf opgeeft
-- =============================================================================
-- Bij het inschrijven vult een leerling na zijn klas en naam ook een
-- e-mailadres in. Daar gaat de bevestiging van zijn workshops naartoe zodra
-- hij op Bevestigen drukt.
--
-- WAAROM EEN EIGEN KOLOM
--   email        komt van de school, uit de leerlingenlijst.
--   claim_email  is een adres dat met een cijfercode is bewezen.
--   contact_email is wat de leerling zelf intypt. Niet bewezen, dus het geeft
--                nergens toegang toe. Het is alleen het adres voor de
--                bevestiging.
--
-- Het adres verdwijnt samen met de leerling als de bewaartermijn van de dag
-- voorbij is. Daar hoeft niets voor te veranderen: de hele rij gaat weg.
--
-- WAT ER NIET VERANDERT
--   Bestaande leerlingen en hun keuzes. De kolom begint leeg.
-- =============================================================================

begin;

alter table public.enrollment_participants
  add column if not exists contact_email text;

alter table public.enrollment_participants
  drop constraint if exists enrollment_participants_contact_email_check;

alter table public.enrollment_participants
  add constraint enrollment_participants_contact_email_check
  check (
    contact_email is null
    or (length(contact_email) <= 254 and contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')
  );

comment on column public.enrollment_participants.contact_email is
  'Door de leerling zelf opgegeven adres voor de bevestiging. Niet geverifieerd en geeft nergens toegang toe.';

notify pgrst, 'reload schema';

commit;
