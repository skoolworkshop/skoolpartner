"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect, RedirectType } from "next/navigation";
import { after } from "next/server";

import { ACTIVE_ORGANIZATION_COOKIE, getSessionContext } from "@/lib/auth/session";
import { meldActivatieIntern } from "@/lib/organizations/activatie-melding";
import {
  bewaarContactgegevens,
  gegevensVoorUitnodiging,
  logInMetUitnodiging,
  voltooiUitnodiging,
  zoekUitnodiging,
} from "@/lib/organizations/uitnodiging";
import {
  contactFouten,
  geldigeContactwaarden,
  vulAan,
  type ContactVeld,
} from "@/lib/organizations/uitnodiging-gegevens";

export interface UitnodigingState {
  status: "idle" | "error";
  message?: string;
  errors?: Partial<Record<ContactVeld, string>>;
  input?: Partial<Record<ContactVeld, string>>;
}

const BERICHT: Record<string, string> = {
  onbekend: "Deze uitnodiging is niet geldig. Controleer of je de hele link uit de mail gebruikt.",
  ingetrokken: "Deze uitnodiging is ingetrokken. Neem contact op met Skool Workshop.",
  gebruikt: "Deze uitnodiging is al gebruikt. Je account is actief: log in met je e-mailadres.",
  verlopen: "Deze uitnodiging is verlopen. Vraag Skool Workshop om een nieuwe.",
};

/**
 * Interne mail aan Skool Workshop dat het account is geactiveerd. Na het
 * antwoord, zodat de klant er nooit op wacht.
 */
function meldNaAntwoord(
  email: string,
  contact: { firstName: string; lastName: string },
  organizationId: string,
  organizationName: string,
): void {
  after(() =>
    meldActivatieIntern({
      organizationId,
      organizationName,
      email,
      naam: [contact.firstName, contact.lastName].filter(Boolean).join(" "),
    }),
  );
}

/** Laatste stap, gelijk voor beide routes: school actief zetten en naar het dashboard. */
async function naarDashboard(organizationId: string): Promise<never> {
  const cookieStore = await cookies();
  cookieStore.set(ACTIVE_ORGANIZATION_COOKIE, organizationId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  revalidatePath("/", "layout");
  redirect("/dashboard", RedirectType.replace);
}

/**
 * Klik op "Account activeren". Logt de genodigde in op grond van de
 * uitnodiging (geen aparte code nodig) en maakt het account actief als alle
 * contactgegevens bekend zijn. Anders gaat hij naar de pagina om alleen die
 * aan te vullen. Het adres van de school speelt hier geen rol.
 */
export async function activeerUitnodigingAction(
  token: string,
  _prev: UitnodigingState,
  _formData: FormData,
): Promise<UitnodigingState> {
  const gevonden = await zoekUitnodiging(token);
  if (gevonden.status !== "geldig" || !gevonden.invite || !gevonden.organisatie) {
    return { status: "error", message: BERICHT[gevonden.status] };
  }
  const invite = gevonden.invite;

  const sessie = await getSessionContext();
  let userId: string;
  if (sessie) {
    if (sessie.email.toLowerCase() !== invite.email.toLowerCase()) {
      return {
        status: "error",
        message: `Je bent nu ingelogd als ${sessie.email}. Deze uitnodiging is voor een ander adres. Log eerst uit.`,
      };
    }
    userId = sessie.userId;
  } else {
    const inlog = await logInMetUitnodiging(invite);
    if (!inlog.ok) return { status: "error", message: inlog.message };
    userId = inlog.userId;
  }

  const { bekend, ontbrekend } = await gegevensVoorUitnodiging(invite);
  if (ontbrekend.length > 0) {
    // Wat we al weten, alvast in het profiel; dan staat het er ook als de
    // gebruiker nu afhaakt en later inlogt.
    await bewaarContactgegevens(userId, geldigeContactwaarden(bekend));
    redirect(`/uitnodiging/${encodeURIComponent(token)}/afronden`);
  }

  const klaar = await voltooiUitnodiging({ token, invite, userId, contact: bekend });
  if (!klaar.ok) return { status: "error", message: klaar.message };
  meldNaAntwoord(invite.email, bekend, klaar.organizationId, gevonden.organisatie.name);
  return naarDashboard(klaar.organizationId);
}

/** Afronden met alleen de ontbrekende contactgegevens. */
export async function rondUitnodigingAfAction(
  token: string,
  _prev: UitnodigingState,
  formData: FormData,
): Promise<UitnodigingState> {
  const sessie = await getSessionContext();
  if (!sessie) redirect(`/uitnodiging/${encodeURIComponent(token)}`);

  const gevonden = await zoekUitnodiging(token);
  if (gevonden.status !== "geldig" || !gevonden.invite || !gevonden.organisatie) {
    return { status: "error", message: BERICHT[gevonden.status] };
  }
  const invite = gevonden.invite;
  if (sessie.email.toLowerCase() !== invite.email.toLowerCase()) {
    return { status: "error", message: "Deze uitnodiging is voor een ander e-mailadres. Log eerst uit." };
  }

  const veld = (naam: string) => {
    const v = formData.get(naam);
    return typeof v === "string" ? v : undefined;
  };
  const ingevuld: Partial<Record<ContactVeld, string>> = {
    firstName: veld("first_name"),
    lastName: veld("last_name"),
    jobTitle: veld("job_title"),
    phone: veld("phone"),
  };

  const { bekend } = await gegevensVoorUitnodiging(invite);
  const samen = vulAan(bekend, ingevuld);

  // Wat al klopt, bewaren we meteen. Zo hoeft niemand iets twee keer in te
  // vullen, ook niet als er nog een veld ontbreekt.
  await bewaarContactgegevens(sessie.userId, geldigeContactwaarden(samen));

  const fouten = contactFouten(samen);
  if (Object.keys(fouten).length > 0) {
    return {
      status: "error",
      message: "Er ontbreekt nog iets. Kijk de gemarkeerde velden na.",
      errors: fouten,
      input: ingevuld,
    };
  }

  const klaar = await voltooiUitnodiging({ token, invite, userId: sessie.userId, contact: samen });
  if (!klaar.ok) return { status: "error", message: klaar.message, input: ingevuld };
  meldNaAntwoord(invite.email, samen, klaar.organizationId, gevonden.organisatie.name);
  return naarDashboard(klaar.organizationId);
}
