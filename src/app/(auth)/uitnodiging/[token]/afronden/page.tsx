import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { Alert } from "@/components/ui/feedback";
import { Button, ButtonLink } from "@/components/ui/button";
import { getSessionContext } from "@/lib/auth/session";
import { gegevensVoorUitnodiging, zoekUitnodiging } from "@/lib/organizations/uitnodiging";

import { rondUitnodigingAfAction } from "../actions";
import { AfrondenFormulier } from "./afronden-formulier";

export const metadata: Metadata = { title: "Account afronden" };

/**
 * Afronden van een uitnodiging als er nog gegevens ontbreken. De school staat
 * vast en alles wat al bekend is, staat er al; de gebruiker vult alleen de
 * rest aan.
 */
export default async function AfrondenPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const gevonden = await zoekUitnodiging(token);
  if (gevonden.status !== "geldig" || !gevonden.invite || !gevonden.organisatie) {
    redirect(`/uitnodiging/${encodeURIComponent(token)}`);
  }

  const sessie = await getSessionContext();
  if (!sessie) redirect(`/uitnodiging/${encodeURIComponent(token)}`);
  if (sessie.email.toLowerCase() !== gevonden.invite.email.toLowerCase()) {
    return (
      <div className="space-y-6">
        <h1 className="text-[28px]">Ander account</h1>
        <Alert tone="warning">
          Je bent ingelogd als <strong>{sessie.email}</strong>, maar deze uitnodiging is voor een ander
          e-mailadres.
        </Alert>
        <form action="/auth/uitloggen" method="post">
          <input type="hidden" name="volgende" value={`/uitnodiging/${token}`} />
          <Button type="submit">Uitloggen en activeren</Button>
        </form>
      </div>
    );
  }

  const { bekend, ontbrekend } = await gegevensVoorUitnodiging(gevonden.invite, gevonden.organisatie);
  const adres = [
    [bekend.street, bekend.houseNumber, bekend.houseNumberAddition].filter(Boolean).join(" "),
    [bekend.postalCode, bekend.city].filter(Boolean).join(" "),
  ]
    .filter(Boolean)
    .join(", ");
  const naam = [bekend.firstName, bekend.lastName].filter(Boolean).join(" ");

  const al: { label: string; waarde: string }[] = [
    { label: "School", waarde: bekend.organizationName },
    { label: "E-mailadres", waarde: sessie.email },
    ...(naam && !ontbrekend.includes("firstName") && !ontbrekend.includes("lastName") ? [{ label: "Naam", waarde: naam }] : []),
    ...(bekend.jobTitle && !ontbrekend.includes("jobTitle") ? [{ label: "Functie", waarde: bekend.jobTitle }] : []),
    ...(bekend.phone && !ontbrekend.includes("phone") ? [{ label: "Telefoon", waarde: bekend.phone }] : []),
    ...(adres &&
    !ontbrekend.some((v) => ["street", "houseNumber", "postalCode", "city"].includes(v))
      ? [{ label: "Adres", waarde: adres }]
      : []),
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px]">Nog even aanvullen</h1>
        <p className="mt-2 text-[15px] text-muted">
          Je account is bijna klaar. Vul hieronder alleen aan wat we nog niet weten.
        </p>
      </div>

      <dl className="grid gap-x-6 gap-y-2 rounded-card border border-line-soft bg-surface-2 px-4 py-3 text-sm sm:grid-cols-2">
        {al.map((r) => (
          <div key={r.label} className="flex flex-wrap gap-x-2">
            <dt className="text-muted">{r.label}</dt>
            <dd className="min-w-0 break-words font-medium">{r.waarde}</dd>
          </div>
        ))}
      </dl>

      <AfrondenFormulier
        action={rondUitnodigingAfAction.bind(null, token)}
        ontbrekend={ontbrekend}
        bekend={bekend}
      />

      <p className="text-sm text-muted">
        Klopt de school niet? <ButtonLink href="mailto:boekingen@skoolworkshop.nl" variant="ghost" size="sm">Mail ons</ButtonLink>
      </p>
    </div>
  );
}
