import { ChevronDown } from "lucide-react";

import { ActionForm } from "@/components/admin/action-form";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { saveCjpFinancieelAction } from "@/app/admin/actions";
import { formatDate } from "@/lib/format";
import {
  FINANCIELE_STATUS_LABELS,
  FINANCIELE_STATUS_UITLEG,
  type FinancieleStatus,
} from "@/lib/tegoed/regels";
import type { CjpParkingRequestRow } from "@/lib/types/database";

const TOON: Record<FinancieleStatus, BadgeTone> = {
  aanvraag: "neutral",
  weborder_goedgekeurd: "info",
  ontvangen: "success",
};

export function FinancieleStatusBadge({ status }: { status: FinancieleStatus | undefined }) {
  const s = status ?? "aanvraag";
  return <Badge tone={TOON[s]}>{FINANCIELE_STATUS_LABELS[s]}</Badge>;
}

/**
 * De financiële administratie van één CJP-aanvraag: wat er is vastgelegd en
 * een formulier om het bij te werken. Staat los van het bijschrijven van
 * tegoed; hier gaat geen geld heen of weer en er gaat niets naar Moneybird.
 */
export function CjpFinancieel({ aanvraag }: { aanvraag: CjpParkingRequestRow }) {
  // De velden krijgen een sleutel met hun opgeslagen waarde. Na opslaan zet
  // het formulier zich terug; zo tonen de velden dan de nieuwe waarde en niet
  // de oude, zodat een tweede keer opslaan nooit per ongeluk terugzet.
  const status = aanvraag.financial_status ?? "aanvraag";
  const id = aanvraag.id;

  return (
    <div className="space-y-3 rounded-card border border-line-soft px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold">Financiële verwerking</span>
        <FinancieleStatusBadge status={status} />
      </div>
      <p className="text-sm text-muted">{FINANCIELE_STATUS_UITLEG[status]}</p>

      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <Regel label="CJP-webordernummer" waarde={aanvraag.weborder_number} />
        <Regel label="Goedgekeurd door budgethouder" waarde={aanvraag.holder_approved_at ? formatDate(aanvraag.holder_approved_at) : null} />
        <Regel label="Geld ontvangen op" waarde={aanvraag.received_at ? formatDate(aanvraag.received_at) : null} />
        <Regel label="Moneybird-factuurnummer" waarde={aanvraag.moneybird_invoice_number} />
      </dl>

      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 text-sm font-semibold underline underline-offset-4">
          Financiële gegevens bijwerken
          <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180" />
        </summary>
        <div className="pt-3">
          <ActionForm action={saveCjpFinancieelAction} submitLabel="Financiële gegevens opslaan">
            <input type="hidden" name="request_id" value={id} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Financiële status" htmlFor={`fin-status-${id}`} required>
                <Select key={`s-${status}`} id={`fin-status-${id}`} name="financial_status" defaultValue={status}>
                  {(Object.keys(FINANCIELE_STATUS_LABELS) as FinancieleStatus[]).map((s) => (
                    <option key={s} value={s}>
                      {FINANCIELE_STATUS_LABELS[s]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="CJP-webordernummer" htmlFor={`fin-weborder-${id}`}>
                <Input key={`w-${aanvraag.weborder_number ?? ""}`} id={`fin-weborder-${id}`} name="weborder_number" maxLength={100} defaultValue={aanvraag.weborder_number ?? ""} />
              </Field>
              <Field label="Datum goedkeuring budgethouder" htmlFor={`fin-goedgekeurd-${id}`}>
                <Input key={`g-${aanvraag.holder_approved_at ?? ""}`} id={`fin-goedgekeurd-${id}`} name="holder_approved_at" type="date" defaultValue={aanvraag.holder_approved_at ?? ""} />
              </Field>
              <Field label="Datum ontvangst" htmlFor={`fin-ontvangen-${id}`} hint="Alleen bij Geld ontvangen.">
                <Input key={`o-${aanvraag.received_at ?? ""}`} id={`fin-ontvangen-${id}`} name="received_at" type="date" defaultValue={aanvraag.received_at ?? ""} />
              </Field>
              <Field label="Moneybird-factuurnummer" htmlFor={`fin-factuur-${id}`} hint="Alleen als verwijzing. Er gaat niets naar Moneybird.">
                <Input key={`f-${aanvraag.moneybird_invoice_number ?? ""}`} id={`fin-factuur-${id}`} name="moneybird_invoice_number" maxLength={100} defaultValue={aanvraag.moneybird_invoice_number ?? ""} />
              </Field>
              <Field label="Interne notitie" htmlFor={`fin-notitie-${id}`} className="sm:col-span-2">
                <Textarea key={`n-${aanvraag.internal_note ?? ""}`} id={`fin-notitie-${id}`} name="internal_note" rows={2} maxLength={1000} defaultValue={aanvraag.internal_note ?? ""} />
              </Field>
            </div>
          </ActionForm>
        </div>
      </details>
    </div>
  );
}

function Regel({ label, waarde }: { label: string; waarde: string | null | undefined }) {
  return (
    <div className="flex flex-wrap gap-x-2">
      <dt className="text-muted">{label}</dt>
      <dd className="font-medium">{waarde || <span className="font-normal text-muted">nog niet ingevuld</span>}</dd>
    </div>
  );
}
