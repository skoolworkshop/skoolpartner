"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form";
import type { ContactGegevens, ContactVeld } from "@/lib/organizations/uitnodiging-gegevens";

import type { UitnodigingState } from "../actions";

const VELDEN: { naam: ContactVeld; label: string; input: string; type?: string; hint?: string; autoComplete?: string }[] = [
  { naam: "firstName", label: "Voornaam", input: "first_name", autoComplete: "given-name" },
  { naam: "lastName", label: "Achternaam", input: "last_name", autoComplete: "family-name" },
  { naam: "jobTitle", label: "Functie", input: "job_title", hint: "Bijvoorbeeld cultuurcoördinator of docent CKV.", autoComplete: "organization-title" },
  { naam: "phone", label: "Telefoonnummer", input: "phone", type: "tel", autoComplete: "tel" },
];

/** Alleen de contactgegevens die nog ontbreken. Wat al bekend is, staat erboven en hoeft niet opnieuw. */
export function AfrondenFormulier({
  action,
  ontbrekend,
  bekend,
}: {
  action: (state: UitnodigingState, formData: FormData) => Promise<UitnodigingState>;
  ontbrekend: ContactVeld[];
  bekend: ContactGegevens;
}) {
  const [state, formAction, bezig] = useActionState(action, { status: "idle" });
  const open = new Set<ContactVeld>(ontbrekend);
  const zichtbaar = VELDEN.filter((v) => open.has(v.naam));

  return (
    <form action={formAction} className="space-y-5">
      {state.status === "error" && state.message ? <Alert tone="danger">{state.message}</Alert> : null}

      {zichtbaar.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {zichtbaar.map((v) => (
            <Field
              key={v.naam}
              label={v.label}
              htmlFor={`afronden-${v.input}`}
              required
              hint={v.hint}
              error={state.errors?.[v.naam]}
            >
              <Input
                id={`afronden-${v.input}`}
                name={v.input}
                type={v.type ?? "text"}
                autoComplete={v.autoComplete}
                defaultValue={state.input?.[v.naam] ?? bekend[v.naam] ?? ""}
                required
              />
            </Field>
          ))}
        </div>
      ) : null}

      <Button type="submit" disabled={bezig}>
        {bezig ? "Bezig…" : "Afronden en naar mijn dashboard"}
      </Button>
    </form>
  );
}
