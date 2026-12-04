-- =============================================================================
-- SkoolPartner - 051 - CJP-budget parkeren: geen minimum en geen maximum
-- =============================================================================
-- Een school mag elk bedrag groter dan nul parkeren. Er gold nog een
-- controle in de database tot 50.000 euro, en in de instellingen stond nog
-- een minimumbedrag dat de applicatie al niet meer gebruikte.
--
-- WAT ER VERANDERT
--   1. De controle cjp_requests_amount_sane (maximaal 50.000 euro) vervalt.
--      De controle "groter dan nul" blijft.
--   2. De instelling cjp_minimum_amount_cents gaat naar 0, met een label dat
--      zegt dat er geen minimum is. Zo staat er in Instellingen niets meer
--      dat niet klopt.
--
-- WAT ER NIET VERANDERT
--   Bestaande aanvragen, tegoeden en saldi. De eenmalige CJP-bonus en het
--   bedrag waarvanaf die geldt (cjp_bonus_minimum_amount_cents) blijven zoals
--   ze zijn: dat is een regel voor de bonus, niet voor het parkeren.
-- =============================================================================

begin;

alter table public.cjp_parking_requests drop constraint if exists cjp_requests_amount_sane;

update public.app_settings
set value = '0'::jsonb,
    label = 'Geen minimumbedrag om CJP-tegoed te parkeren',
    description = 'Niet meer gebruikt. Scholen kunnen elk bedrag groter dan nul parkeren, zonder minimum of maximum.'
where key = 'cjp_minimum_amount_cents';

commit;
