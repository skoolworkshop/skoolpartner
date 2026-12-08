-- Terugdraaien van 20261204130000_cjp_geen_minimum_of_maximum.sql.
-- Zet de oude controle (maximaal 50.000 euro) en de oude instelling terug.
-- Lukt het toevoegen van de controle niet, dan is er intussen een groter
-- bedrag geparkeerd; dat blijft dan gewoon staan.
begin;
alter table public.cjp_parking_requests
  add constraint cjp_requests_amount_sane check (amount_cents <= 5000000) not valid;
update public.app_settings
set value = '100000'::jsonb,
    label = 'Minimumbedrag om CJP-tegoed te parkeren',
    description = 'Minimaal 1.000 euro. Dit tegoed is alleen geldig binnen hetzelfde schooljaar.'
where key = 'cjp_minimum_amount_cents';
commit;
