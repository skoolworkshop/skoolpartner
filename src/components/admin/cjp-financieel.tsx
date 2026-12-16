import { ChevronDown } from "lucide-react";

import { ActionForm } from "@/components/admin/action-form";
import { Field, Input } from "@/components/ui/form";
import { saveCjpFinancieelAction, stuurWeborderMailAction } from "@/app/admin/actions";
import { formatDate } from "@/lib/format";
import type { CjpParkingRequestRow } from "@/lib/types/database";

/**
 * Interne administratie bij een CJP-aanvraag, uitsluitend voor Skool Workshop.
 *
 * De weborder zelf regelt de school in de omgeving van CJP en de budgethouder
 * keurt hem daar goed. Hier leggen wij er desgewenst een paar gegevens van
 * vast. Alles is optioneel, er is geen verplichte stap, en het tegoed van de
 * school verandert er niet door.
 */
export function CjpFinancieel({ aanvraag }: { aanvraag: CjpParkingRequestRow }) {
  const id = aanvraag.id;
  const ingevuld = [
    aanvraag.weborder_number ? { label: "CJP-webordernummer", waarde: aanvraag.weborder_number } : null,
    aanvraag.holder_approved_at
      ? { label: "Goedgekeurd in CJP op", waarde: formatDate(aanvraag.holder_approved_at) }
      : null,
    aanvraag.received_at ? { label: "Ontvangen op", waarde: formatDate(aanvraag.received_at) } : null,
    aanvraag.moneybird_invoice_number ? { label: "Moneybird-factuur", waarde: aanvraag.moneybird_invoice_number } : null,
  ].filter((r): r is { label: string; waarde: string } => r !== null);

  return (
    <details className="group rounded-card border border-line-soft px-4 py-3">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold">
        <span>
          Interne administratie <span className="font-normal text-muted">(optioneel)</span>
        </span>
        <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180" />
      </summary>

      {ingevuld.length > 0 ? (
        <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          {ingevuld.map((r) => (
            <div key={r.label} className="flex flex-wrap gap-x-2">
              <dt className="text-muted">{r.label}</dt>
              <dd className="font-medium">{r.waarde}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      <div className="pt-3">
        <p className="mb-3 text-sm text-muted">
          Alleen voor onze eigen administratie. De weborder regelt de school zelf bij CJP; hier gaat niets naar CJP of
          Moneybird en het tegoed verandert niet. Een interne notitie zet je bij Aanpassen.
        </p>
        <ActionForm action={saveCjpFinancieelAction} submitLabel="Opslaan" variant="secondary">
          <input type="hidden" name="request_id" value={id} />
          {/*
            Elk veld heeft een sleutel met zijn opgeslagen waarde: na opslaan
            zet het formulier zich terug en toont het dan de nieuwe waarde.
          */}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="CJP-webordernummer" htmlFor={`fin-weborder-${id}`}>
              <Input key={`w-${aanvraag.weborder_number ?? ""}`} id={`fin-weborder-${id}`} name="weborder_number" maxLength={100} defaultValue={aanvraag.weborder_number ?? ""} />
            </Field>
            <Field label="Goedgekeurd in CJP op" htmlFor={`fin-goedgekeurd-${id}`}>
              <Input key={`g-${aanvraag.holder_approved_at ?? ""}`} id={`fin-goedgekeurd-${id}`} name="holder_approved_at" type="date" defaultValue={aanvraag.holder_approved_at ?? ""} />
            </Field>
            <Field label="Ontvangen op" htmlFor={`fin-ontvangen-${id}`}>
              <Input key={`o-${aanvraag.received_at ?? ""}`} id={`fin-ontvangen-${id}`} name="received_at" type="date" defaultValue={aanvraag.received_at ?? ""} />
            </Field>
            <Field label="Moneybird-factuurnummer" htmlFor={`fin-factuur-${id}`}>
              <Input key={`f-${aanvraag.moneybird_invoice_number ?? ""}`} id={`fin-factuur-${id}`} name="moneybird_invoice_number" maxLength={100} defaultValue={aanvraag.moneybird_invoice_number ?? ""} />
            </Field>
          </div>
        </ActionForm>

        {aanvraag.status === "confirmed" ? (
          <div className="mt-4 border-t border-line-soft pt-4">
            <ActionForm
              action={stuurWeborderMailAction}
              submitLabel="Budgethouder mailen: weborder goedkeuren"
              variant="secondary"
            >
              <input type="hidden" name="request_id" value={id} />
              <p className="text-sm text-muted">
                Stuurt de budgethouder ({aanvraag.holder_email}) een mail dat de CJP-weborder klaarstaat om goed te
                keuren, met de contactpersonen van de school in kopie. Vul eerst hierboven het webordernummer in als
                je dat hebt.
              </p>
            </ActionForm>
          </div>
        ) : null}
      </div>
    </details>
  );
}
