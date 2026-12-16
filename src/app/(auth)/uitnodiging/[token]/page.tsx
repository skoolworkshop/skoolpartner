import type { Metadata } from "next";

import { Alert } from "@/components/ui/feedback";
import { Button, ButtonLink } from "@/components/ui/button";
import { getSessionContext } from "@/lib/auth/session";
import { zoekUitnodiging } from "@/lib/organizations/uitnodiging";

import { activeerUitnodigingAction } from "./actions";
import { Activeren } from "./activeren";

export const metadata: Metadata = { title: "Account activeren" };

const BERICHT: Record<string, { titel: string; tekst: string }> = {
  onbekend: {
    titel: "Deze uitnodiging is niet geldig",
    tekst: "Controleer of je de hele link uit de mail gebruikt. Lukt het niet, mail ons dan.",
  },
  ingetrokken: {
    titel: "Deze uitnodiging is ingetrokken",
    tekst: "Neem contact op met Skool Workshop als je wel toegang nodig hebt.",
  },
  gebruikt: {
    titel: "Je account is al actief",
    tekst: "Deze uitnodiging is al gebruikt. Log in met je e-mailadres; je krijgt dan een code per mail.",
  },
  verlopen: {
    titel: "Deze uitnodiging is verlopen",
    tekst: "Een uitnodiging is 14 dagen geldig. Vraag Skool Workshop om een nieuwe.",
  },
};

/**
 * De link uit de uitnodigingsmail. De pagina zelf verandert niets; het
 * activeren gebeurt met een POST zodra de pagina in de browser open is.
 */
export default async function UitnodigingPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const gevonden = await zoekUitnodiging(token);

  if (gevonden.status !== "geldig" || !gevonden.invite || !gevonden.organisatie) {
    const bericht = BERICHT[gevonden.status];
    return (
      <div className="space-y-6">
        <h1 className="text-[28px]">{bericht.titel}</h1>
        <p className="text-[15px] text-muted">{bericht.tekst}</p>
        <ButtonLink href="/inloggen" variant={gevonden.status === "gebruikt" ? "primary" : "secondary"}>
          Naar inloggen
        </ButtonLink>
      </div>
    );
  }

  const sessie = await getSessionContext();
  const anderAccount =
    sessie && sessie.email.toLowerCase() !== gevonden.invite.email.toLowerCase() ? sessie.email : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px]">Welkom bij SkoolPartner</h1>
        <p className="mt-2 text-[15px] text-muted">
          Je bent uitgenodigd voor <strong className="text-ink">{gevonden.organisatie.name}</strong>.
        </p>
      </div>

      {anderAccount ? (
        <>
          <Alert tone="warning">
            Je bent nu ingelogd als <strong>{anderAccount}</strong>. Deze uitnodiging is voor een ander
            e-mailadres. Log uit, dan gaan we meteen verder met activeren.
          </Alert>
          <form action="/auth/uitloggen" method="post">
            <input type="hidden" name="volgende" value={`/uitnodiging/${token}`} />
            <Button type="submit">Uitloggen en activeren</Button>
          </form>
        </>
      ) : (
        <Activeren action={activeerUitnodigingAction.bind(null, token)} />
      )}
    </div>
  );
}
