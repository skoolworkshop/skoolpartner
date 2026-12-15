-- Terugdraaien van migratie 20261215200000_cjp_correcties_en_financiele_administratie.
--
-- LET OP: dit haalt de financiële velden van de aanvragen weg, met wat erin
-- staat. Maak eerst een export van cjp_parking_requests als die velden al zijn
-- gebruikt. Correcties en terugboekingen blijven als grootboekregels staan
-- (ze tellen gewoon mee in het saldo); alleen de verwijzing naar de afboeking
-- verdwijnt.

begin;

drop trigger if exists cjp_credit_onveranderlijk on public.cjp_credit_transactions;
drop function if exists public.cjp_credit_onveranderlijk();
drop function if exists public.correct_cjp_credit(uuid, integer, text, uuid, text);
drop function if exists public.refund_cjp_credit(uuid, integer, text, uuid, text);

-- De weergave eerst terug naar de vorige vorm, anders kan de kolom niet weg.
drop view if exists public.cjp_credit_ledger;
create view public.cjp_credit_ledger
with (security_invoker = true)
as
select
  t.id, t.organization_id, t.amount_cents, t.type, t.description, t.request_id,
  t.booking_id, t.invoice_number, t.note, t.school_year, t.occurred_at, t.created_at,
  (sum(t.amount_cents) over (
    partition by t.organization_id
    order by t.occurred_at, t.created_at, t.id
    rows between unbounded preceding and current row
  ))::integer as saldo_na_cents,
  b.workshop_name as booking_workshop_name,
  b.scheduled_date as booking_scheduled_date,
  b.reference as booking_reference
from public.cjp_credit_transactions t
left join public.bookings b on b.id = t.booking_id;
revoke all on public.cjp_credit_ledger from public, anon, authenticated;
grant select on public.cjp_credit_ledger to authenticated, service_role;

alter table public.cjp_credit_transactions
  drop constraint if exists cjp_credit_refund_needs_note,
  drop constraint if exists cjp_credit_refund_needs_source,
  drop constraint if exists cjp_credit_reverses_only_refund;
drop index if exists public.cjp_credit_reverses_idx;
alter table public.cjp_credit_transactions drop column if exists reverses_transaction_id;

alter table public.cjp_parking_requests
  drop constraint if exists cjp_requests_financial_status_valid,
  drop constraint if exists cjp_requests_weborder_compleet,
  drop constraint if exists cjp_requests_ontvangen_compleet,
  drop constraint if exists cjp_requests_ontvangst_na_goedkeuring,
  drop constraint if exists cjp_requests_financieel_lengte;
alter table public.cjp_parking_requests
  drop column if exists weborder_number,
  drop column if exists holder_approved_at,
  drop column if exists financial_status,
  drop column if exists received_at,
  drop column if exists moneybird_invoice_number;

notify pgrst, 'reload schema';

commit;
