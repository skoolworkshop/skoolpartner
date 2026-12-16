import "server-only";

import { recordAudit } from "@/lib/audit";
import { GmailClient } from "@/lib/integrations/gmail/client";
import { huisstijlBericht } from "@/lib/mail/huisstijl";
import { integrationMode, serverEnv } from "@/lib/env";
import { formatCentsPlain } from "@/lib/tegoed/regels";
import { weborderMailInhoud, weborderOntvangers } from "@/lib/tegoed/weborder-tekst";
import { getSettingsWithServiceRole } from "@/lib/settings";
import { createServiceSupabase } from "@/lib/supabase/server";
import type { CjpParkingRequestRow } from "@/lib/types/database";

/**
 * Meldt een nieuwe CJP-aanvraag intern bij Skool Workshop.
 *
 * Dit is een bericht van ons aan onszelf. Er gaat niets naar de klant en niets
 * naar een derde. Het adres komt uit de instelling cjp_notify_email, en als
 * die leeg is uit support_email. Er staat dus nergens een persoonlijk
 * e-mailadres in de code.
 *
 * De melding mag de aanvraag nooit tegenhouden: als er geen Gmail gekoppeld is
 * of het versturen mislukt, blijft de aanvraag gewoon staan en blijft
 * notified_at leeg. In het adminscherm is dan te zien dat er nog geen melding
 * uit is gegaan.
 */
export async function notifyNewParkingRequest(
  request: CjpParkingRequestRow,
  organizationName: string
): Promise<{ sent: boolean; reason?: string }> {
  const supabase = createServiceSupabase();

  try {
    const settings = await getSettingsWithServiceRole();
    const ontvanger = (settings.cjp_notify_email || settings.support_email || "").trim();

    if (!ontvanger) {
      return { sent: false, reason: "Er is geen adres ingesteld om de melding naartoe te sturen." };
    }

    const onderwerp = `Nieuwe aanvraag CJP-tegoed: ${organizationName} (${formatCentsPlain(request.amount_cents)})`;
    const regels = [
      `${organizationName} wil CJP-tegoed parkeren bij Skool Workshop.`,
      "",
      `Bedrag: € ${formatCentsPlain(request.amount_cents)}`,
      `CJP-schoolnummer: ${request.cjp_school_number}`,
      `School: ${request.school_name}`,
      `Budgethouder: ${request.holder_name}`,
      `E-mail: ${request.holder_email}`,
      ...(request.holder_phone ? [`Telefoon: ${request.holder_phone}`] : []),
      ...(request.requested_by_email ? [`Ingediend door: ${request.requested_by_email}`] : []),
      "",
      "De aanvraag staat op Aangevraagd. Er is nog geen tegoed bijgeschreven. Dat gebeurt pas zodra jij hem in SkoolPartner bevestigt.",
      "",
      "Bekijken: Admin > CJP-tegoed",
    ];

    if (integrationMode("gmail") === "mock") {
      console.info("[cjp] melding (testmodus) naar", ontvanger, "-", onderwerp);
      await markeerGemeld(request.id);
      return { sent: true };
    }

    const client = await GmailClient.create();
    if (!client) {
      return { sent: false, reason: "Gmail is nog niet gekoppeld in Admin > Integraties." };
    }

    const mailbox = serverEnv.google.mailbox;
    const portaal = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/+$/, "");
    await client.sendRaw(
      await huisstijlBericht({
        van: `Team Skool Workshop <${mailbox}>`,
        naar: [ontvanger],
        onderwerp,
        aanhefTekst: "Hoi team,",
        tekst: regels.filter((regel) => regel !== "Bekijken: Admin > CJP-tegoed").join("\n"),
        knop: portaal.startsWith("https://")
          ? { tekst: "Bekijk de aanvraag", url: `${portaal}/admin/cjp-tegoed` }
          : null,
        reden: "Interne melding uit SkoolPartner.",
      })
    );

    await markeerGemeld(request.id);
    return { sent: true };
  } catch (error) {
    // Nooit de foutmelding zelf doorgeven: daar kunnen tokens of adressen in staan.
    console.error("[cjp] melding kon niet worden verstuurd", error);
    return { sent: false, reason: "De interne melding kon niet worden verstuurd." };
  }

  async function markeerGemeld(id: string) {
    await supabase
      .from("cjp_parking_requests")
      .update({ notified_at: new Date().toISOString() })
      .eq("id", id);
  }
}

/**
 * Mailt de budgethouder dat Skool Workshop in CJP een weborder heeft
 * aangemaakt, die hij in het CJP-portaal moet goedkeuren. De contactpersonen
 * van de school in SkoolPartner krijgen een kopie.
 *
 * Alleen voor een bevestigde aanvraag, en alleen als een beheerder daarvoor
 * kiest (vinkje bij goedkeuren of bijschrijven). Het versturen houdt nooit
 * iets tegen: het tegoed staat er al. Wat er is verstuurd, komt in het
 * auditlog.
 */
export async function mailWeborderGoedkeuren(params: {
  requestId: string;
  actorId: string;
  actorEmail: string;
}): Promise<{ sent: boolean; message: string }> {
  const supabase = createServiceSupabase();
  try {
    const { data } = await supabase
      .from("cjp_parking_requests")
      .select("*")
      .eq("id", params.requestId)
      .maybeSingle();
    const aanvraag = data as CjpParkingRequestRow | null;
    if (!aanvraag) return { sent: false, message: "De aanvraag bestaat niet (meer)." };
    if (aanvraag.status !== "confirmed") {
      return { sent: false, message: "De mail gaat pas uit als het tegoed is bijgeschreven." };
    }

    // Contactpersonen: wie de aanvraag via het klantportaal deed, en de
    // actieve gebruikers van de school. Nooit een beheerder van Skool Workshop.
    const { data: leden } = await supabase
      .from("organization_members")
      .select("profiles!organization_members_user_id_fkey(email, is_admin)")
      .eq("organization_id", aanvraag.organization_id)
      .eq("status", "active");
    const contacten = [
      aanvraag.source === "beheer" ? null : aanvraag.requested_by_email,
      ...((leden ?? []) as unknown as { profiles: { email: string | null; is_admin: boolean | null } | null }[])
        .filter((l) => l.profiles && !l.profiles.is_admin)
        .map((l) => l.profiles!.email),
    ];
    const { naar, kopie } = weborderOntvangers(aanvraag.holder_email, contacten);
    const inhoud = weborderMailInhoud({
      schoolName: aanvraag.school_name,
      amountCents: aanvraag.amount_cents,
      purpose: aanvraag.purpose ?? null,
      weborderNumber: aanvraag.weborder_number ?? null,
    });

    if (integrationMode("gmail") === "mock") {
      console.info("[cjp] weborder-mail (testmodus) naar", naar, "kopie", kopie);
    } else {
      const client = await GmailClient.create();
      if (!client) return { sent: false, message: "Gmail is nog niet gekoppeld in Admin > Integraties." };
      const settings = await getSettingsWithServiceRole();
      await client.sendRaw(
        await huisstijlBericht({
          van: `Team Skool Workshop <${serverEnv.google.mailbox}>`,
          naar,
          kopie,
          antwoordNaar: settings.support_email || undefined,
          onderwerp: inhoud.onderwerp,
          naam: aanvraag.holder_name,
          tekst: inhoud.tekst,
          reden: inhoud.reden,
        }),
      );
    }

    await recordAudit({
      actorId: params.actorId,
      actorEmail: params.actorEmail,
      action: "cjp_parking.weborder_mail_sent",
      entityType: "cjp_parking_request",
      entityId: aanvraag.id,
      organizationId: aanvraag.organization_id,
      after: { naar, kopie, weborder_number: aanvraag.weborder_number ?? null },
    });

    return {
      sent: true,
      message: `De budgethouder (${naar[0]}) is gemaild om de weborder goed te keuren${
        kopie.length > 0 ? `, met ${kopie.join(", ")} in kopie` : ""
      }.`,
    };
  } catch (error) {
    // Nooit de foutmelding zelf doorgeven: daar kunnen tokens of adressen in staan.
    console.error("[cjp] weborder-mail kon niet worden verstuurd", error);
    return { sent: false, message: "De mail aan de budgethouder kon niet worden verstuurd." };
  }
}

/** Legt het CJP-webordernummer vast bij de aanvraag, als het is ingevuld. */
export async function bewaarWebordernummer(params: {
  requestId: string;
  nummer: string;
  actorId: string;
  actorEmail: string;
}): Promise<void> {
  const schoon = params.nummer.trim().slice(0, 100);
  if (!schoon) return;
  const supabase = createServiceSupabase();
  const { data: voor } = await supabase
    .from("cjp_parking_requests")
    .select("organization_id, weborder_number")
    .eq("id", params.requestId)
    .maybeSingle();
  if (!voor || voor.weborder_number === schoon) return;
  const { error } = await supabase
    .from("cjp_parking_requests")
    .update({ weborder_number: schoon })
    .eq("id", params.requestId);
  if (error) return;
  await recordAudit({
    actorId: params.actorId,
    actorEmail: params.actorEmail,
    action: "cjp_parking.financial_updated",
    entityType: "cjp_parking_request",
    entityId: params.requestId,
    organizationId: voor.organization_id,
    before: { weborder_number: voor.weborder_number ?? null },
    after: { weborder_number: schoon },
  });
}
