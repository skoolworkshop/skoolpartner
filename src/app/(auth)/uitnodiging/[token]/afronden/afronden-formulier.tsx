"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form";
import type { FieldName, RegistrationInput } from "@/lib/registration";

import type { UitnodigingState } from "../actions";

const VELDEN: { naam: FieldName; label: string; input: string; type?: string; hint?: string; autoComplete?: string }[] = [
  { naam: "firstName", label: "Voornaam", input: "first_name", autoComplete: "given-name" },
  { naam: "lastName", label: "Achternaam", input: "last_name", autoComplete: "family-name" },
  { naam: "jobTitle", label: "Functie", input: "job_title", hint: "Bijvoorbeeld cultuurcoördinator of docent CKV." },
  { naam: "phone", label: "Telefoonnummer", input: "phone", type: "tel", autoComplete: "tel" },
  { naam: "street", label: "Straat", input: "street", autoComplete: "address-line1" },
  { naam: "houseNumber", label: "Huisnummer", input: "house_number", hint: "Alleen cijfers." },
  { naam: "houseNumberAddition", label: "Toevoeging", input: "house_number_addition" },
  { naam: "postalCode", label: "Postcode", input: "postal_code", autoComplete: "postal-code" },
  { naam: "city", label: "Plaats", input: "city", autoComplete: "address-level2" },
  { naam: "cjpSchoolNumber", label: "CJP-schoolnummer", input: "cjp_school_number" },
];

/** Alleen de velden die nog ontbreken. Wat al bekend is, staat erboven en hoeft niet opnieuw. */
export function AfrondenFormulier({
  action,
  ontbrekend,
  bekend,
}: {
  action: (state: UitnodigingState, formData: FormData) => Promise<UitnodigingState>;
  ontbrekend: FieldName[];
  bekend: RegistrationInput;
}) {
  const [state, formAction, bezig] = useActionState(action, { status: "idle" });
  const open = new Set<FieldName>(ontbrekend);
  if (open.has("houseNumber")) open.add("houseNumberAddition");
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
              required={v.naam !== "houseNumberAddition"}
              hint={v.hint}
              error={state.errors?.[v.naam]}
            >
              <Input
                id={`afronden-${v.input}`}
                name={v.input}
                type={v.type ?? "text"}
                autoComplete={v.autoComplete}
                defaultValue={state.input?.[v.naam] ?? bekend[v.naam] ?? ""}
                required={v.naam !== "houseNumberAddition"}
              />
            </Field>
          ))}
          {open.has("cjpSchoolNumber") ? (
            <Field label="Heeft de school een CJP-schoolnummer?" htmlFor="afronden-has_cjp">
              <Select id="afronden-has_cjp" name="has_cjp" defaultValue={bekend.hasCjp || "onbekend"}>
                <option value="ja">Ja</option>
                <option value="nee">Nee</option>
                <option value="onbekend">Weet ik niet</option>
              </Select>
            </Field>
          ) : null}
        </div>
      ) : null}

      <Button type="submit" disabled={bezig}>
        {bezig ? "Bezig…" : "Afronden en naar mijn dashboard"}
      </Button>
    </form>
  );
}
