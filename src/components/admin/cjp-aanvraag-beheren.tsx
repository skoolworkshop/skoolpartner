import { ChevronDown } from "lucide-react";

import { ActionForm } from "@/components/admin/action-form";
import { Field, Input, Textarea } from "@/components/ui/form";
import { verwijderCjpAanvraagAction, wijzigCjpAanvraagAction } from "@/app/admin/actions";
import { amountFieldValue } from "@/lib/tegoed/regels";
import type { CjpParkingRequestRow } from "@/lib/types/database";

/**
 * Een CJP-aanvraag of bijschrijving aanpassen of verwijderen, voor als er
 * iets verkeerd is ingevuld, of om er later het doel of een interne notitie bij te zetten. Bij een bijschrijving kan dat zolang er nog
 * niets van is afgeboekt of gecorrigeerd; daarna gaat het met een correctie.
 */
export function CjpAanvraagBeheren({ aanvraag }: { aanvraag: CjpParkingRequestRow }) {
  const id = aanvraag.id;
  const bijgeschreven = aanvraag.status === "confirmed";

  return (
    <details className="group rounded-card border border-line-soft px-4 py-3">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold">
        Aanpassen of verwijderen
        <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180" />
      </summary>

      <div className="space-y-5 pt-3">
        {bijgeschreven ? (
          <p className="text-sm text-muted">
            Een ander bedrag past ook het tegoed van de school aan. Dat kan zolang er nog niets van is afgeboekt of
            gecorrigeerd; daarna gebruik je een correctie.
          </p>
        ) : null}

        <ActionForm action={wijzigCjpAanvraagAction} submitLabel="Wijzigingen opslaan" variant="secondary">
          <input type="hidden" name="request_id" value={id} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Bedrag" htmlFor={`wijzig-bedrag-${id}`} required>
              <Input key={`b-${aanvraag.amount_cents}`} id={`wijzig-bedrag-${id}`} name="amount" inputMode="decimal" defaultValue={amountFieldValue(aanvraag.amount_cents)} required />
            </Field>
            <Field label="Schoolnaam" htmlFor={`wijzig-school-${id}`} required>
              <Input key={`s-${aanvraag.school_name}`} id={`wijzig-school-${id}`} name="school_name" defaultValue={aanvraag.school_name} required />
            </Field>
            <Field label="CJP-schoolnummer" htmlFor={`wijzig-cjp-${id}`} required>
              <Input key={`c-${aanvraag.cjp_school_number}`} id={`wijzig-cjp-${id}`} name="cjp_school_number" defaultValue={aanvraag.cjp_school_number} required />
            </Field>
            <Field label="Naam budgethouder" htmlFor={`wijzig-houder-${id}`} required>
              <Input key={`h-${aanvraag.holder_name}`} id={`wijzig-houder-${id}`} name="holder_name" defaultValue={aanvraag.holder_name} required />
            </Field>
            <Field label="E-mail budgethouder" htmlFor={`wijzig-mail-${id}`} required>
              <Input key={`m-${aanvraag.holder_email}`} id={`wijzig-mail-${id}`} name="holder_email" type="email" defaultValue={aanvraag.holder_email} required />
            </Field>
            <Field label="Telefoon budgethouder" htmlFor={`wijzig-tel-${id}`}>
              <Input key={`t-${aanvraag.holder_phone ?? ""}`} id={`wijzig-tel-${id}`} name="holder_phone" defaultValue={aanvraag.holder_phone ?? ""} />
            </Field>
            <Field
              label="Waarvoor"
              htmlFor={`wijzig-waarvoor-${id}`}
              hint="Zichtbaar voor de school. Bijvoorbeeld: cultuurdag klas 3, voorjaar 2027."
              className="sm:col-span-2"
            >
              <Input key={`w-${aanvraag.purpose ?? ""}`} id={`wijzig-waarvoor-${id}`} name="purpose" maxLength={300} autoComplete="off" defaultValue={aanvraag.purpose ?? ""} />
            </Field>
            <Field
              label="Interne notitie"
              htmlFor={`wijzig-notitie-${id}`}
              hint="Alleen voor Skool Workshop, de school ziet dit niet."
              className="sm:col-span-2"
            >
              <Textarea key={`n-${aanvraag.internal_note ?? ""}`} id={`wijzig-notitie-${id}`} name="internal_note" rows={2} maxLength={1000} defaultValue={aanvraag.internal_note ?? ""} />
            </Field>
          </div>
        </ActionForm>

        <div className="border-t border-line-soft pt-4">
          <ActionForm action={verwijderCjpAanvraagAction} submitLabel="Definitief verwijderen" variant="danger">
            <input type="hidden" name="request_id" value={id} />
            <Field
              label="Typ verwijderen om te bevestigen"
              htmlFor={`verwijder-${id}`}
              showOptional={false}
              hint={
                bijgeschreven
                  ? "De aanvraag en de bijschrijving verdwijnen, ook uit het overzicht van de school. Het auditlog bewaart wat er stond."
                  : "De aanvraag verdwijnt. Het auditlog bewaart wat er stond."
              }
            >
              <Input id={`verwijder-${id}`} name="bevestiging" autoComplete="off" placeholder="verwijderen" />
            </Field>
          </ActionForm>
        </div>
      </div>
    </details>
  );
}
