import "server-only";

import { hashToken } from "@/lib/crypto";
import { acceptInvite } from "@/lib/organizations/service";
import {
  leesDetails,
  ontbrekendeVelden,
  samengevoegdeGegevens,
  type BekendProfiel,
  type BekendeOrganisatie,
} from "@/lib/organizations/uitnodiging-gegevens";
import type { RegistrationInput, RegistrationValues } from "@/lib/registration";
import { createServerSupabase, createServiceSupabase } from "@/lib/supabase/server";
import type { FieldName } from "@/lib/registration";
import type { OrganizationInviteRow, OrganizationRow } from "@/lib/types/database";

/**
 * Het uitnodigings- en activatieproces.
 *
 * De uitnodiging gaat per mail naar het adres van de genodigde. De lange,
 * willekeurige sleutel in de link bewijst dus dat de genodigde bij dat
 * postvak kan, net als een inlogcode. Daarom is er bij activeren geen
 * aparte inlogcode nodig: de link zelf logt in.
 *
 * Een uitnodiging werkt één keer en hooguit 14 dagen. Daarna logt de
 * gebruiker gewoon in met zijn e-mailadres en een code.
 *
 * Het inloggen gebeurt pas bij een POST (de knop, of automatisch door de
 * browser zodra de pagina open is). Virusscanners in mailprogramma's openen
 * links vaak vooraf; die maken zo geen account actief.
 */

export type UitnodigingStatus = "geldig" | "onbekend" | "ingetrokken" | "gebruikt" | "verlopen";

export interface GevondenUitnodiging {
  status: UitnodigingStatus;
  invite?: OrganizationInviteRow;
  organisatie?: BekendeOrganisatie & { id: string };
}

export async function zoekUitnodiging(token: string): Promise<GevondenUitnodiging> {
  if (!token || token.length < 16 || token.length > 200) return { status: "onbekend" };
  const supabase = createServiceSupabase();
  const { data } = await supabase
    .from("organization_invites")
    .select("*")
    .eq("token_hash", hashToken(token))
    .maybeSingle();
  const invite = data as OrganizationInviteRow | null;
  if (!invite) return { status: "onbekend" };

  const { data: org } = await supabase
    .from("organizations")
    .select("id, name, street, house_number, house_number_addition, postal_code, city, has_cjp, cjp_school_number")
    .eq("id", invite.organization_id)
    .maybeSingle();
  const organisatie = (org as (BekendeOrganisatie & { id: string }) | null) ?? undefined;

  if (invite.revoked_at) return { status: "ingetrokken", invite, organisatie };
  if (invite.accepted_at) return { status: "gebruikt", invite, organisatie };
  if (new Date(invite.expires_at) < new Date()) return { status: "verlopen", invite, organisatie };
  if (!organisatie) return { status: "onbekend" };
  return { status: "geldig", invite, organisatie };
}

/** Het account dat bij dit e-mailadres hoort, als het er al is. */
export async function zoekAccount(email: string): Promise<
  (BekendProfiel & { id: string; is_admin: boolean | null; is_blocked: boolean | null }) | null
> {
  const supabase = createServiceSupabase();
  const { data } = await supabase
    .from("profiles")
    .select("id, first_name, last_name, full_name, job_title, phone, is_admin, is_blocked")
    .ilike("email", email.trim())
    .maybeSingle();
  return (data as (BekendProfiel & { id: string; is_admin: boolean | null; is_blocked: boolean | null }) | null) ?? null;
}

/** Alles wat we al weten, en welke velden er nog ontbreken. */
export async function gegevensVoorUitnodiging(
  invite: OrganizationInviteRow,
  organisatie: BekendeOrganisatie,
): Promise<{ bekend: RegistrationInput; ontbrekend: FieldName[] }> {
  const profiel = await zoekAccount(invite.email);
  const bekend = samengevoegdeGegevens({ profiel, details: leesDetails(invite.details), organisatie });
  return { bekend, ontbrekend: ontbrekendeVelden(bekend) };
}

/**
 * Logt de genodigde in op grond van de uitnodiging. Bestaat er nog geen
 * account, dan maken we het aan met een bevestigd e-mailadres. Beheerders en
 * geblokkeerde accounts loggen nooit via een uitnodiging in.
 */
export async function logInMetUitnodiging(
  invite: OrganizationInviteRow,
): Promise<{ ok: true; userId: string } | { ok: false; message: string }> {
  const service = createServiceSupabase();
  const email = invite.email.trim().toLowerCase();
  const details = leesDetails(invite.details);

  let account = await zoekAccount(email);
  if (account?.is_admin) {
    return { ok: false, message: "Dit adres hoort bij een beheerder. Log in via het inlogscherm." };
  }
  if (account?.is_blocked) {
    return { ok: false, message: "Dit account is geblokkeerd. Neem contact op met Skool Workshop." };
  }

  if (!account) {
    const naam = [details.firstName, details.lastName].filter(Boolean).join(" ");
    const { error } = await service.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: naam
        ? { full_name: naam, first_name: details.firstName ?? null, last_name: details.lastName ?? null }
        : {},
    });
    if (error && !/already|registered|exists/i.test(error.message)) {
      console.error("[uitnodiging] account aanmaken mislukt", error.message);
      return { ok: false, message: "Je account kon niet worden aangemaakt. Probeer het opnieuw." };
    }
    account = await zoekAccount(email);
    if (!account) return { ok: false, message: "Je account kon niet worden aangemaakt. Probeer het opnieuw." };
  }

  // Een eenmalige inloglink aanmaken (er gaat geen mail uit) en die meteen
  // hier gebruiken. Zo staat de sessie in de cookies van deze browser.
  const { data: link, error: linkError } = await service.auth.admin.generateLink({ type: "magiclink", email });
  const tokenHash = link?.properties?.hashed_token;
  if (linkError || !tokenHash) {
    console.error("[uitnodiging] inloglink maken mislukt", linkError?.message);
    return { ok: false, message: "Inloggen lukte niet. Probeer het opnieuw." };
  }

  const server = await createServerSupabase();
  const { data: sessie, error: verifyError } = await server.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
  if (verifyError || sessie.user?.id !== account.id) {
    console.error("[uitnodiging] inloggen mislukt", verifyError?.message);
    return { ok: false, message: "Inloggen lukte niet. Probeer het opnieuw." };
  }

  return { ok: true, userId: account.id };
}

/**
 * Rondt de uitnodiging af met complete gegevens: profiel bijwerken, lege
 * adresvelden van de school aanvullen (nooit overschrijven) en het
 * lidmaatschap actief maken via acceptInvite, met alles wat daarbij hoort
 * (startmoment, welkomstbonus, recente boekingen, auditlog).
 */
export async function voltooiUitnodiging(params: {
  token: string;
  invite: OrganizationInviteRow;
  userId: string;
  values: RegistrationValues;
}): Promise<{ ok: true; organizationId: string } | { ok: false; message: string }> {
  const supabase = createServiceSupabase();
  const { values } = params;

  const { error: profielFout } = await supabase
    .from("profiles")
    .update({
      first_name: values.firstName,
      last_name: values.lastName,
      full_name: values.fullName,
      job_title: values.jobTitle,
      phone: values.phone,
    })
    .eq("id", params.userId);
  if (profielFout) return { ok: false, message: "Je gegevens konden niet worden opgeslagen. Probeer het opnieuw." };

  const { data: org } = await supabase
    .from("organizations")
    .select("street, house_number, house_number_addition, postal_code, city, has_cjp, cjp_school_number")
    .eq("id", params.invite.organization_id)
    .maybeSingle();
  if (org) {
    const leeg = (v: unknown) => v === null || v === undefined || (typeof v === "string" && v.trim() === "");
    const aanvulling: Partial<OrganizationRow> = {};
    if (leeg(org.street)) aanvulling.street = values.street;
    if (leeg(org.house_number)) {
      aanvulling.house_number = values.houseNumber;
      aanvulling.house_number_addition = values.houseNumberAddition;
    }
    if (leeg(org.postal_code)) aanvulling.postal_code = values.postalCode;
    if (leeg(org.city)) aanvulling.city = values.city;
    if (org.has_cjp === null && values.hasCjp !== null) aanvulling.has_cjp = values.hasCjp;
    if (leeg(org.cjp_school_number) && values.cjpSchoolNumber) aanvulling.cjp_school_number = values.cjpSchoolNumber;
    if (Object.keys(aanvulling).length > 0) {
      await supabase.from("organizations").update(aanvulling).eq("id", params.invite.organization_id);
    }
  }

  const resultaat = await acceptInvite({
    token: params.token,
    userId: params.userId,
    userEmail: params.invite.email,
  });
  if (!resultaat.ok || !resultaat.organizationId) {
    return { ok: false, message: resultaat.message ?? "De uitnodiging kon niet worden verwerkt." };
  }
  return { ok: true, organizationId: resultaat.organizationId };
}
