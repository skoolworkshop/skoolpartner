import "server-only";

import { recordAudit } from "@/lib/audit";
import { awardWelcomeBonus, kenRecenteBoekingenToe } from "@/lib/loyalty/ledger";
import { createServiceSupabase } from "@/lib/supabase/server";
import { emailDomain, slugify } from "@/lib/utils";
import type { RegistrationValues } from "@/lib/registration";
import type { RegistrationDetails } from "@/lib/types/database";
import { bewaarGeverifieerdContact } from "@/lib/organizations/contacten";

/**
 * Registratie afronden.
 *
 * Hier valt de belangrijkste bedrijfsregel van SkoolPartner: deelname begint
 * op het moment dat een organisatie voor het eerst actief lid krijgt, en geen
 * seconde eerder. Dat moment staat in loyalty_accounts.enrolled_at en dat is
 * de enige bron. Alles wat van vóór dat moment dateert telt niet mee.
 *
 * Twee wegen, met opzet verschillend:
 *
 *   Nieuwe organisatie   Deze persoon is de eerste. Er hangen nog geen
 *                        boekingen, facturen of punten aan, dus er valt niets
 *                        te beschermen. Hij komt meteen binnen en SkoolPartner
 *                        begint nu.
 *
 *   Bestaande organisatie Een geverifieerd organisatieadres of een
 *                        geverifieerd schooldomein geeft direct toegang. Een
 *                        onbekend adres gaat langs een beheerder. Zo komt een
 *                        echte collega na afronden meteen in het klantportaal,
 *                        zonder organisatiegegevens voor buitenstaanders open
 *                        te zetten.
 */

export type RegistrationOutcome =
  | { ok: true; state: "active"; organizationId: string }
  | { ok: true; state: "pending"; organizationId: string; organizationName: string }
  | { ok: false; message: string; technicalReason?: string };

function detailsFrom(values: RegistrationValues): RegistrationDetails {
  return {
    organization_name: values.organizationName,
    street: values.street,
    house_number: values.houseNumber,
    house_number_addition: values.houseNumberAddition ?? undefined,
    postal_code: values.postalCode,
    city: values.city,
    phone: values.phone,
    job_title: values.jobTitle,
  };
}

/**
 * Laat een succesvolle registratie pas door wanneer de gegevens die de
 * route-guard direct daarna nodig heeft ook echt terug te lezen zijn.
 * Hiervoor wordt bewust een nieuwe service-client gebruikt: nooit de aan het
 * begin van de Server Action gecachete sessiecontext.
 */
async function verifyActiveRegistration(params: {
  userId: string;
  organizationId: string;
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  const supabase = createServiceSupabase();
  const [profileResult, membershipResult, organizationResult] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, full_name, email, phone")
      .eq("id", params.userId)
      .maybeSingle(),
    supabase
      .from("organization_members")
      .select("id, status")
      .eq("organization_id", params.organizationId)
      .eq("user_id", params.userId)
      .maybeSingle(),
    supabase
      .from("organizations")
      .select("id, status")
      .eq("id", params.organizationId)
      .maybeSingle(),
  ]);

  const technicalError =
    profileResult.error?.message ??
    membershipResult.error?.message ??
    organizationResult.error?.message;
  if (technicalError) return { ok: false, reason: technicalError };

  const profile = profileResult.data;
  if (!profile?.full_name?.trim() || !profile.email?.trim() || !profile.phone?.trim()) {
    return { ok: false, reason: "Het opgeslagen profiel is nog niet compleet." };
  }
  if (membershipResult.data?.status !== "active") {
    return { ok: false, reason: "Het organisatielidmaatschap is nog niet actief." };
  }
  if (organizationResult.data?.status !== "active") {
    return { ok: false, reason: "De organisatie is nog niet actief." };
  }

  return { ok: true };
}

export async function completeRegistration(params: {
  userId: string;
  userEmail: string;
  values: RegistrationValues;
  /** Gekozen bestaande organisatie, als de gebruiker die heeft aangeklikt. */
  organizationId?: string | null;
}): Promise<RegistrationOutcome> {
  const supabase = createServiceSupabase();
  const { values } = params;

  // 1. Het persoonlijke profiel. Het e-mailadres komt uit Supabase Auth en
  //    nooit uit het formulier.
  const { error: profileError } = await supabase
    .from("profiles")
    .upsert({
      id: params.userId,
      full_name: values.fullName,
      phone: values.phone,
      job_title: values.jobTitle,
      email: params.userEmail,
    }, { onConflict: "id" });

  if (profileError) {
    console.error("[registratie] basisprofiel opslaan mislukt", {
      userId: params.userId,
      code: profileError.code,
      message: profileError.message,
      details: profileError.details,
    });
    return {
      ok: false,
      message: "Je gegevens konden niet worden opgeslagen. Probeer het opnieuw of neem contact met ons op.",
      technicalReason: profileError.message,
    };
  }

  // De aanvullende profielvelden worden apart opgeslagen, maar moeten nu wel
  // slagen voordat onboarding als afgerond geldt. Zo kan de route-guard nooit
  // een half opgeslagen profiel aantreffen.
  const { error: extraProfileError } = await supabase
    .from("profiles")
    .update({
      first_name: values.firstName,
      last_name: values.lastName,
      has_cjp: values.hasCjp,
      cjp_school_number: values.cjpSchoolNumber,
    })
    .eq("id", params.userId);
  if (extraProfileError) {
    console.error("[registratie] aanvullende profielgegevens opslaan mislukt", {
      userId: params.userId,
      code: extraProfileError.code,
      message: extraProfileError.message,
    });
    return {
      ok: false,
      message: "Het afronden van je registratie is niet gelukt. Probeer het opnieuw.",
      technicalReason: extraProfileError.message,
    };
  }

  // 2. Welke organisatie wordt het?
  const gekozen = params.organizationId?.trim() || null;
  let organizationId = gekozen;
  let isNieuw = false;

  if (!organizationId) {
    const slug = slugify(values.organizationName);
    const { data: bestaand } = await supabase
      .from("organizations")
      .select("id")
      .eq("slug", slug)
      .maybeSingle();

    if (bestaand) {
      // Zelfde naam als een bestaande school. Nooit automatisch koppelen:
      // dit gaat langs de beheerder.
      organizationId = bestaand.id;
    } else {
      const { data: nieuw, error } = await supabase
        .from("organizations")
        .insert({
          name: values.organizationName,
          slug,
          kind: "school",
          contact_email: params.userEmail,
          phone: values.phone,
          street: values.street,
          house_number: values.houseNumber,
          house_number_addition: values.houseNumberAddition,
          postal_code: values.postalCode,
          city: values.city,
        })
        .select("id")
        .single();

      if (error || !nieuw) {
        console.error("[registratie] organisatie aanmaken mislukt", {
          naam: values.organizationName,
          slug,
          message: error?.message,
          details: error?.details,
          code: error?.code,
        });
        await recordAudit({
          actorId: params.userId,
          actorEmail: params.userEmail,
          action: "organization.create_failed",
          entityType: "organization",
          after: {
            naam: values.organizationName,
            slug,
            melding: error?.message ?? "onbekende fout",
            code: error?.code ?? null,
          },
        });
        return {
          ok: false,
          message: "Je organisatie kon niet worden aangemaakt. Neem contact met ons op.",
          technicalReason: error?.message,
        };
      }

      organizationId = nieuw.id;
      isNieuw = true;
    }
  }

  if (!organizationId) {
    return { ok: false, message: "Er ging iets mis bij het kiezen van je organisatie." };
  }

  // 3. Het lidmaatschap.
  if (isNieuw) {
    const { error } = await supabase.from("organization_members").upsert(
      {
        organization_id: organizationId,
        user_id: params.userId,
        role: "beheerder",
        status: "active",
        source: "self_request",
        approved_at: new Date().toISOString(),
      },
      { onConflict: "organization_id,user_id" }
    );

    if (error) return { ok: false, message: "Je aanmelding kon niet worden opgeslagen." };

    // Het startmoment van SkoolPartner. Hier en nergens anders.
    await supabase.rpc("ensure_loyalty_account", {
      p_org: organizationId,
      p_actor: params.userId,
    });

    // Het welkomsttegoed. Eenmalig per organisatie; de unieke index in de
    // database zorgt ervoor dat het bij een tweede poging gewoon niets doet.
    await awardWelcomeBonus({
      organizationId,
      actorId: params.userId,
      actorEmail: params.userEmail,
    });

    // Boekingen van de zeven dagen vóór deze registratie tellen alsnog mee.
    await kenRecenteBoekingenToe({ organizationId, userId: params.userId });

    await bewaarGeverifieerdContact(supabase, {
      organizationId,
      email: params.userEmail,
      fullName: values.fullName,
      userId: params.userId,
    });

    // Het e-maildomein van de eerste medewerker is een geverifieerd domein van
    // deze school. Daarmee herkennen wij collega's die zich later aanmelden.
    const domain = emailDomain(params.userEmail);
    if (domain) {
      const { data: publiek } = await supabase
        .from("public_email_domains")
        .select("domain")
        .eq("domain", domain)
        .maybeSingle();

      if (!publiek) {
        const { data: alBekend } = await supabase
          .from("organization_domains")
          .select("id")
          .eq("domain", domain)
          .maybeSingle();

        if (!alBekend) {
          await supabase.from("organization_domains").insert({
            organization_id: organizationId,
            domain,
            is_verified: true,
            verified_at: new Date().toISOString(),
          });
        }
      }
    }

    await recordAudit({
      actorId: params.userId,
      actorEmail: params.userEmail,
      actorRole: "klant",
      action: "registration.completed",
      entityType: "organization_member",
      entityId: organizationId,
      organizationId,
      after: { status: "active", organisatie: values.organizationName, nieuw: true },
    });

    const verification = await verifyActiveRegistration({
      userId: params.userId,
      organizationId,
    });
    if (!verification.ok) {
      console.error("[registratie] controle na opslaan mislukt", {
        userId: params.userId,
        organizationId,
        reason: verification.reason,
      });
      return {
        ok: false,
        message: "Het afronden van je registratie is niet gelukt. Probeer het opnieuw.",
        technicalReason: verification.reason,
      };
    }

    return { ok: true, state: "active", organizationId };
  }

  // Bestaande organisatie: een geverifieerd adres/domein kan direct door;
  // alleen een onbekende koppeling komt in de wachtrij.
  const { data: bestaandLid } = await supabase
    .from("organization_members")
    .select("id, status")
    .eq("organization_id", organizationId)
    .eq("user_id", params.userId)
    .maybeSingle();

  const normalizedEmail = params.userEmail.trim().toLowerCase();
  const domain = emailDomain(normalizedEmail);
  const [{ data: verifiedContact }, { data: verifiedDomain }] = await Promise.all([
    supabase
      .from("organization_contacts")
      .select("id")
      .eq("organization_id", organizationId)
      .ilike("email", normalizedEmail)
      .eq("is_verified", true)
      .maybeSingle(),
    domain
      ? supabase
          .from("organization_domains")
          .select("id")
          .eq("organization_id", organizationId)
          .eq("domain", domain)
          .eq("is_verified", true)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const magDirectNaarPortaal =
    bestaandLid?.status === "active" || Boolean(verifiedContact || verifiedDomain);

  if (magDirectNaarPortaal) {
    if (bestaandLid?.status !== "active") {
      const { error } = await supabase.from("organization_members").upsert(
        {
          organization_id: organizationId,
          user_id: params.userId,
          role: "lid",
          status: "active",
          source: "self_request",
          approved_at: new Date().toISOString(),
        },
        { onConflict: "organization_id,user_id" }
      );

      if (error) return { ok: false, message: "Je aanmelding kon niet worden opgeslagen." };
    }

    // Wie direct toegang krijgt, telt net zo mee als wie via een uitnodiging
    // of goedkeuring binnenkomt: een eigen regel in loyalty_accounts, zodat de
    // locatie een startmoment heeft. Is dit de eerste contactpersoon, dan
    // hoort daar het welkomsttegoed bij; per locatie kan dat maar één keer.
    await supabase.rpc("ensure_loyalty_account", {
      p_org: organizationId,
      p_actor: params.userId,
    });

    await awardWelcomeBonus({
      organizationId,
      actorId: params.userId,
      actorEmail: params.userEmail,
    });

    // Boekingen van de zeven dagen vóór deze registratie tellen alsnog mee.
    await kenRecenteBoekingenToe({ organizationId, userId: params.userId });

    await bewaarGeverifieerdContact(supabase, {
      organizationId,
      email: normalizedEmail,
      fullName: values.fullName,
      userId: params.userId,
    });

    await recordAudit({
      actorId: params.userId,
      actorEmail: params.userEmail,
      actorRole: "klant",
      action: "registration.completed",
      entityType: "organization_member",
      entityId: organizationId,
      organizationId,
      after: {
        status: "active",
        organisatie: values.organizationName,
        nieuw: false,
        directe_toegang: verifiedContact ? "contact" : verifiedDomain ? "domein" : "bestaand_lid",
      },
    });

    const verification = await verifyActiveRegistration({
      userId: params.userId,
      organizationId,
    });
    if (!verification.ok) {
      console.error("[registratie] controle na directe koppeling mislukt", {
        userId: params.userId,
        organizationId,
        reason: verification.reason,
      });
      return {
        ok: false,
        message: "Het afronden van je registratie is niet gelukt. Probeer het opnieuw.",
        technicalReason: verification.reason,
      };
    }

    return { ok: true, state: "active", organizationId };
  }

  if (bestaandLid?.status !== "active") {
    const { error } = await supabase.from("organization_members").upsert(
      {
        organization_id: organizationId,
        user_id: params.userId,
        role: "lid",
        status: "pending",
        source: "self_request",
        requested_details: detailsFrom(values),
      },
      { onConflict: "organization_id,user_id" }
    );

    if (error) return { ok: false, message: "Je aanvraag kon niet worden opgeslagen." };
  }

  const { data: organisatie } = await supabase
    .from("organizations")
    .select("name")
    .eq("id", organizationId)
    .maybeSingle();

  await recordAudit({
    actorId: params.userId,
    actorEmail: params.userEmail,
    actorRole: "klant",
    action: "registration.completed",
    entityType: "organization_member",
    entityId: organizationId,
    organizationId,
    after: {
      status: bestaandLid?.status === "active" ? "active" : "pending",
      organisatie: organisatie?.name ?? values.organizationName,
      nieuw: false,
    },
  });

  if (bestaandLid?.status === "active") {
    return { ok: true, state: "active", organizationId };
  }

  return {
    ok: true,
    state: "pending",
    organizationId,
    organizationName: organisatie?.name ?? values.organizationName,
  };
}
