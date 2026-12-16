"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/form";
import type { NamensSchoolState } from "@/app/admin/cjp-tegoed/actions";
import type { AanvraagVoorstel } from "@/lib/tegoed/voorstel";
import { WeborderMailVinkje } from "@/components/admin/weborder-mail-vinkje";

const begin: NamensSchoolState = { status: "idle" };

function Opslaan() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending ? "Bezig…" : "Bijschrijven"}
    </Button>
  );
}

/**
 * CJP-tegoed bijschrijven namens een school. De velden zijn voorgevuld met
 * wat bekend is van de school; alles blijft aan te passen. De knop wordt
 * tijdens het opslaan uitgezet, en de server laat maar één open aanvraag per
 * locatie toe, dus dubbelklikken schrijft niet twee keer bij.
 */
export function CjpNamensSchoolForm({
  organizationId,
  voorstel,
  action,
}: {
  organizationId: string;
  voorstel: AanvraagVoorstel;
  action: (prev: NamensSchoolState, formData: FormData) => Promise<NamensSchoolState>;
}) {
  const [state, formAction] = useActionState(action, begin);
  const fout = state.errors ?? {};

  return (
    <form action={formAction} className="space-y-5">
      <input type="hidden" name="organization_id" value={organizationId} />

      {state.status === "error" && state.message ? <Alert tone="danger">{state.message}</Alert> : null}

      <Field
        label="Bedrag"
        htmlFor="amount"
        required
        hint="In euro's. Dit wordt eurotegoed, geen punten."
        error={fout.amount}
      >
        <Input id="amount" name="amount" inputMode="decimal" autoComplete="off" placeholder="1850,00" required />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Schoolnaam" htmlFor="school_name" required error={fout.schoolName}>
          <Input id="school_name" name="school_name" defaultValue={voorstel.schoolName} required />
        </Field>
        <Field label="CJP-schoolnummer" htmlFor="cjp_school_number" required error={fout.cjpSchoolNumber}>
          <Input id="cjp_school_number" name="cjp_school_number" defaultValue={voorstel.cjpSchoolNumber} required />
        </Field>
        <Field label="Naam budgethouder" htmlFor="holder_name" required error={fout.holderName}>
          <Input id="holder_name" name="holder_name" defaultValue={voorstel.holderName} required />
        </Field>
        <Field label="E-mail budgethouder" htmlFor="holder_email" required error={fout.holderEmail}>
          <Input
            id="holder_email"
            name="holder_email"
            type="email"
            defaultValue={voorstel.holderEmail}
            required
          />
        </Field>
        <Field label="Telefoon" htmlFor="holder_phone" error={fout.holderPhone}>
          <Input id="holder_phone" name="holder_phone" type="tel" defaultValue={voorstel.holderPhone} />
        </Field>
      </div>

      <Field
        label="Waarvoor"
        htmlFor="purpose"
        hint="Zichtbaar voor de school. Bijvoorbeeld: cultuurdag klas 3, voorjaar 2027."
        error={fout.purpose}
      >
        <Input id="purpose" name="purpose" maxLength={300} autoComplete="off" />
      </Field>

      <Field
        label="Interne notitie"
        htmlFor="internal_note"
        hint="Alleen voor Skool Workshop, de school ziet dit niet. Bijvoorbeeld: telefonisch doorgegeven door de conrector."
      >
        <Textarea id="internal_note" name="internal_note" rows={3} maxLength={1000} />
      </Field>

      <Field
        label="CJP-webordernummer"
        htmlFor="weborder_number"
        hint="Staat in de mail aan de budgethouder, zodat die de juiste weborder herkent."
      >
        <Input id="weborder_number" name="weborder_number" maxLength={100} autoComplete="off" />
      </Field>

      <WeborderMailVinkje id="mail_weborder" />

      <p className="text-sm text-muted">
        Het tegoed wordt meteen bijgeschreven bij deze school. Er hoeft niets meer bevestigd te worden.
      </p>

      <Opslaan />
    </form>
  );
}
