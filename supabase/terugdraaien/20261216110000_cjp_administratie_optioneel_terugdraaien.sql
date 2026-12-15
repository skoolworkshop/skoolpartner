-- Terugdraaien van migratie 20261216110000_cjp_administratie_optioneel.
-- De controles komen terug als NOT VALID: ze gelden voor nieuwe wijzigingen,
-- zonder dat regels die intussen los zijn ingevuld de terugdraai blokkeren.
begin;

alter table public.cjp_parking_requests
  add constraint cjp_requests_weborder_compleet
    check (financial_status = 'aanvraag'
           or (weborder_number is not null and length(trim(weborder_number)) > 0
               and holder_approved_at is not null)) not valid,
  add constraint cjp_requests_ontvangen_compleet
    check ((financial_status = 'ontvangen') = (received_at is not null)) not valid;

comment on column public.cjp_parking_requests.financial_status is
  'Administratief: aanvraag, weborder_goedgekeurd of ontvangen. Staat los van het bijschrijven van tegoed (status).';

notify pgrst, 'reload schema';
commit;
