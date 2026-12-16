import "server-only";

import { hashToken } from "@/lib/crypto";
import { acceptInvite } from "@/lib/organizations/service";
import {
  exactEmailPatroon,
  geldigeContactwaarden,
  leesDetails,
  metadataAlsBron,
  ontbrekendeVelden,
  profielAlsBron,
  samengevoegdeContactgegevens,
  splitsNaam,
  type BekendProfiel,
  type Contactbron,
  type ContactGegevens,
  type ContactVeld,
} from "@/lib/organizations/uitnodiging-gegevens";
import { createServerSupabase, createServiceSupabase } from "@/lib/supabase/server";
import type { OrganizationInviteRow, ProfileRow } from "@/lib/types/database";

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

export interface GevondenOrganisatie {
  id: string;
  name: string;
}

export interface GevondenUitnodiging {
  status: UitnodigingStatus;
  invite?: OrganizationInviteRow;
  organisatie?: GevondenOrganisatie;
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
    .select("id, name")
    .eq("id", invite.organization_id)
    .maybeSingle();
  const organisatie = (org as GevondenOrganisatie | null) ?? undefined;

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
    .ilike("email", exactEmailPatroon(email))
    .maybeSingle();
  return (data as (BekendProfiel & { id: string; is_admin: boolean | null; is_blocked: boolean | null }) | null) ?? null;
}

/**
 * Alles wat we over dit e-mailadres al weten, als bronnen in volgorde van
 * voorrang: het eigen profiel, wat de persoon bij het aanmaken van zijn
 * account opgaf, wat Skool Workshop bij deze uitnodiging invulde, eerdere
 * uitnodigingen, contactpersonen van scholen en CJP-budgethouders.
 */
export async function contactbronnen(invite: OrganizationInviteRow): Promise<Contactbron[]> {
  const supabase = createServiceSupabase();
  const patroon = exactEmailPatroon(invite.email);
  const profiel = await zoekAccount(invite.email);

  const [meta, andereUitnodigingen, contacten, budgethouders] = await Promise.all([
    profiel
      ? supabase.auth.admin.getUserById(profiel.id).then(({ data }) => data?.user?.user_metadata ?? null)
      : Promise.resolve(null),
    supabase
      .from("organization_invites")
      .select("details")
      .ilike("email", patroon)
      .neq("id", invite.id)
      .order("created_at", { ascending: false })
      .limit(10),
    supabase
      .from("organization_contacts")
      .select("full_name")
      .ilike("email", patroon)
      .order("updated_at", { ascending: false })
      .limit(10),
    supabase
      .from("cjp_parking_requests")
      .select("holder_name, holder_phone")
      .ilike("holder_email", patroon)
      .order("created_at", { ascending: false })
      .limit(10),
  ]);

  return [
    profielAlsBron(profiel),
    metadataAlsBron(meta),
    leesDetails(invite.details),
    ...(andereUitnodigingen.data ?? []).map((r) => leesDetails((r as { details: unknown }).details)),
    ...(contacten.data ?? []).map((r) => splitsNaam((r as { full_name: string | null }).full_name)),
    ...(budgethouders.data ?? []).map((r) => {
      const rij = r as { holder_name: string | null; holder_phone: string | null };
      return { ...splitsNaam(rij.holder_name), phone: rij.holder_phone };
    }),
  ];
}

/** Alles wat we al weten, en welke contactgegevens er nog ontbreken. */
export async function gegevensVoorUitnodiging(
  invite: OrganizationInviteRow,
): Promise<{ bekend: ContactGegevens; ontbrekend: ContactVeld[] }> {
  const bekend = samengevoegdeContactgegevens(await contactbronnen(invite));
  return { bekend, ontbrekend: ontbrekendeVelden(bekend) };
}

/**
 * Zet kloppende contactgegevens in het profiel, maar alleen in velden die
 * daar nog leeg zijn. Bestaande gegevens worden nooit overschreven.
 */
export async function bewaarContactgegevens(userId: string, waarden: Partial<ContactGegevens>): Promise<boolean> {
  const supabase = createServiceSupabase();
  const { data } = await supabase
    .from("profiles")
    .select("first_name, last_name, full_name, job_title, phone")
    .eq("id", userId)
    .maybeSingle();
  if (!data) return false;
  const huidig = data as BekendProfiel;
  const leeg = (v: string | null | undefined) => !v || !v.trim();

  const aanvulling: Partial<Pick<ProfileRow, "first_name" | "last_name" | "full_name" | "job_title" | "phone">> = {};
  if (leeg(huidig.first_name) && waarden.firstName) aanvulling.first_name = waarden.firstName;
  if (leeg(huidig.last_name) && waarden.lastName) aanvulling.last_name = waarden.lastName;
  if (leeg(huidig.job_title) && waarden.jobTitle) aanvulling.job_title = waarden.jobTitle;
  if (leeg(huidig.phone) && waarden.phone) aanvulling.phone = waarden.phone;
  // De volledige naam vullen we aan als hij leeg is, of als er alleen de
  // voornaam in staat (zo maakt een account aan als alleen die bekend is).
  const voor = huidig.first_name?.trim() || aanvulling.first_name;
  const achter = huidig.last_name?.trim() || aanvulling.last_name;
  const volledig = huidig.full_name?.trim() ?? "";
  if (voor && achter && (!volledig || volledig.toLowerCase() === voor.toLowerCase())) {
    aanvulling.full_name = `${voor} ${achter}`;
  }
  if (Object.keys(aanvulling).length === 0) return true;

  const { error } = await supabase.from("profiles").update(aanvulling).eq("id", userId);
  if (error) {
    console.error("[uitnodiging] contactgegevens bewaren mislukt", error.message);
    return false;
  }
  return true;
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
 * Rondt de uitnodiging af met complete contactgegevens: lege profielvelden
 * aanvullen (nooit overschrijven) en het lidmaatschap actief maken via
 * acceptInvite, met alles wat daarbij hoort (startmoment, welkomstbonus,
 * recente boekingen, auditlog). De school zelf blijft ongemoeid; het adres
 * vult Skool Workshop aan vanuit het beheerdersportaal.
 */
export async function voltooiUitnodiging(params: {
  token: string;
  invite: OrganizationInviteRow;
  userId: string;
  contact: ContactGegevens;
}): Promise<{ ok: true; organizationId: string } | { ok: false; message: string }> {
  const bewaard = await bewaarContactgegevens(params.userId, geldigeContactwaarden(params.contact));
  if (!bewaard) return { ok: false, message: "Je gegevens konden niet worden opgeslagen. Probeer het opnieuw." };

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
