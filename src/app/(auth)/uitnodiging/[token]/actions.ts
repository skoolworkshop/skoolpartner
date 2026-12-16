"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect, RedirectType } from "next/navigation";

import { ACTIVE_ORGANIZATION_COOKIE, getSessionContext } from "@/lib/auth/session";
import {
  gegevensVoorUitnodiging,
  logInMetUitnodiging,
  voltooiUitnodiging,
  zoekUitnodiging,
} from "@/lib/organizations/uitnodiging";
import { vulAan } from "@/lib/organizations/uitnodiging-gegevens";
import { validateRegistration, type FieldName, type RegistrationInput } from "@/lib/registration";

export interface UitnodigingState {
  status: "idle" | "error";
  message?: string;
  errors?: Partial<Record<FieldName, string>>;
  input?: Partial<RegistrationInput>;
}

const BERICHT: Record<string, string> = {
  onbekend: "Deze uitnodiging is niet geldig. Controleer of je de hele link uit de mail gebruikt.",
  ingetrokken: "Deze uitnodiging is ingetrokken. Neem contact op met Skool Workshop.",
  gebruikt: "Deze uitnodiging is al gebruikt. Je account is actief: log in met je e-mailadres.",
  verlopen: "Deze uitnodiging is verlopen. Vraag Skool Workshop om een nieuwe.",
};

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
 * gegevens bekend zijn. Anders gaat hij naar de pagina om af te ronden.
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

  const { bekend, ontbrekend } = await gegevensVoorUitnodiging(invite, gevonden.organisatie);
  if (ontbrekend.length > 0) redirect(`/uitnodiging/${encodeURIComponent(token)}/afronden`);

  const check = validateRegistration(bekend);
  if (!check.ok || !check.values) redirect(`/uitnodiging/${encodeURIComponent(token)}/afronden`);

  const klaar = await voltooiUitnodiging({ token, invite, userId, values: check.values });
  if (!klaar.ok) return { status: "error", message: klaar.message };
  return naarDashboard(klaar.organizationId);
}

/** Afronden met alleen de ontbrekende gegevens. */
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
  const ingevuld: Partial<RegistrationInput> = {
    firstName: veld("first_name"),
    lastName: veld("last_name"),
    jobTitle: veld("job_title"),
    phone: veld("phone"),
    street: veld("street"),
    houseNumber: veld("house_number"),
    houseNumberAddition: veld("house_number_addition"),
    postalCode: veld("postal_code"),
    city: veld("city"),
    hasCjp: veld("has_cjp"),
    cjpSchoolNumber: veld("cjp_school_number"),
  };

  const { bekend } = await gegevensVoorUitnodiging(invite, gevonden.organisatie);
  const samen = vulAan(bekend, ingevuld);
  const check = validateRegistration(samen);
  if (!check.ok || !check.values) {
    return {
      status: "error",
      message: "Er ontbreekt nog iets. Kijk de gemarkeerde velden na.",
      errors: check.errors,
      input: ingevuld,
    };
  }

  const klaar = await voltooiUitnodiging({ token, invite, userId: sessie.userId, values: check.values });
  if (!klaar.ok) return { status: "error", message: klaar.message, input: ingevuld };
  return naarDashboard(klaar.organizationId);
}
