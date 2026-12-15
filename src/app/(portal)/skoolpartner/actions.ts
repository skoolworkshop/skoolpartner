"use server";

import { revalidatePath } from "next/cache";

import { requireMember } from "@/lib/auth/session";
import { recordAudit } from "@/lib/audit";
import { createServerSupabase } from "@/lib/supabase/server";
import { integrationMode, serverEnv } from "@/lib/env";
import { GmailClient } from "@/lib/integrations/gmail/client";
import { huisstijlBericht } from "@/lib/mail/huisstijl";
import { getSettingsWithServiceRole } from "@/lib/settings";

export interface RedemptionState {
  status: "idle" | "ok" | "error";
  message?: string;
}

/**
 * Dient een inwisselverzoek in.
 *
 * De daadwerkelijke controle (saldo, minimum, maximum, reservering) gebeurt in
 * de databasefunctie request_redemption. Die draait in één transactie met een
 * lock op het loyalty account, zodat dezelfde punten nooit twee keer kunnen
 * worden gebruikt.
 */
export async function requestRedemption(
  _prev: RedemptionState,
  formData: FormData
): Promise<RedemptionState> {
  const session = await requireMember();
  if (session.customerPreview) {
    return { status: "error", message: "Punten verwerk je vanuit het beheerportaal en niet namens de klant." };
  }
  const points = Number.parseInt(String(formData.get("points") ?? ""), 10);
  const bookingId = String(formData.get("booking_id") ?? "").trim() || null;
  const note = String(formData.get("note") ?? "").trim() || null;
  const bron = String(formData.get("bron") ?? "eigen") === "school" ? "school" : "eigen";

  if (!Number.isFinite(points) || points <= 0) {
    return { status: "error", message: "Vul een geldig aantal punten in." };
  }

  if (!bookingId) {
    return {
      status: "error",
      message: "Kies eerst de bevestigde workshop waarvoor je de punten wilt gebruiken.",
    };
  }

  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc("request_redemption", {
    p_org: session.activeOrganizationId,
    p_points: points,
    p_booking_id: bookingId,
    p_booking_reference: null,
    p_note: note,
    p_bron: bron,
  });

  if (error) {
    return { status: "error", message: vertaalDatabaseFout(error.message) };
  }

  await recordAudit({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: "klant",
    action: "redemption.requested",
    entityType: "redemption_request",
    entityId: (data as { id?: string } | null)?.id ?? null,
    organizationId: session.activeOrganizationId,
    after: { points, booking_id: bookingId, bron },
  });

  // De aanvraag is al veilig gereserveerd. Een mailfout mag dat niet terugdraaien.
  if (integrationMode("gmail") === "live") {
    try {
      const [settings, { data: organization }, { data: booking }] = await Promise.all([
        getSettingsWithServiceRole(),
        supabase.from("organizations").select("name").eq("id", session.activeOrganizationId).maybeSingle(),
        supabase.from("bookings").select("workshop_name, scheduled_date").eq("id", bookingId).maybeSingle(),
      ]);
      const client = await GmailClient.create();
      if (client) {
        const portaal = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/+$/, "");
        await client.sendRaw(await huisstijlBericht({
          van: `Team Skool Workshop <${serverEnv.google.mailbox}>`,
          naar: [settings.support_email],
          onderwerp: `Nieuw inwisselverzoek van ${organization?.name ?? session.email}`,
          aanhefTekst: "Hoi team,",
          tekst: [
            `${organization?.name ?? "Een school"} wil SkoolPoints inwisselen.`,
            "",
            `Organisatie: ${organization?.name ?? session.activeOrganizationId}`,
            `Aanvrager: ${session.email}`,
            `Punten: ${points} (${bron === "school" ? "van het gezamenlijke schoolsaldo" : "eigen punten van de docent"})`,
            `Boeking: ${booking?.workshop_name ?? bookingId}`,
            booking?.scheduled_date ? `Datum: ${booking.scheduled_date}` : null,
            note ? `Opmerking: ${note}` : null,
          ].filter(Boolean).join("\n"),
          knop: portaal.startsWith("https://")
            ? { tekst: "Bekijk het verzoek", url: `${portaal}/admin/inwisselen` }
            : null,
          reden: "Interne melding uit SkoolPartner.",
        }));
      }
    } catch (mailError) {
      console.error("[redemption] beheerdermail mislukt", mailError);
    }
  }

  revalidatePath("/skoolpartner");
  revalidatePath("/dashboard");

  return {
    status: "ok",
    message:
      "Je verzoek is binnen. We houden de punten voor je apart en verrekenen het voordeel op de factuur van deze workshop.",
  };
}

export async function cancelRedemption(
  _prev: RedemptionState,
  formData: FormData
): Promise<RedemptionState> {
  const session = await requireMember();
  if (session.customerPreview) {
    return { status: "error", message: "Punten verwerk je vanuit het beheerportaal en niet namens de klant." };
  }
  const id = String(formData.get("request_id") ?? "");
  if (!id) return { status: "error", message: "Onbekend verzoek." };

  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("cancel_redemption", {
    p_request: id,
    p_reason: "Geannuleerd door de klant",
  });

  if (error) return { status: "error", message: vertaalDatabaseFout(error.message) };

  await recordAudit({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: "klant",
    action: "redemption.cancelled",
    entityType: "redemption_request",
    entityId: id,
    organizationId: session.activeOrganizationId,
  });

  revalidatePath("/skoolpartner");
  return { status: "ok", message: "Je verzoek is geannuleerd en de punten zijn weer beschikbaar." };
}

/** Databasefouten omzetten naar begrijpelijke taal, zonder technische details. */
function vertaalDatabaseFout(message: string): string {
  if (message.includes("Onvoldoende saldo")) {
    return message.replace(/^.*Onvoldoende saldo/, "Onvoldoende saldo");
  }
  if (message.includes("Minimaal")) return message.slice(message.indexOf("Minimaal"));
  if (message.includes("Maximaal")) return message.slice(message.indexOf("Maximaal"));
  if (message.includes("niet actief")) return "SkoolPartner is op dit moment niet actief.";
  if (message.includes("schoolsaldo is pas te gebruiken")) {
    return "De schoolpunten zijn te gebruiken zodra Skool Workshop je school heeft gecontroleerd.";
  }
  if (message.includes("Kies van welk saldo")) return "Kies welke punten je wilt inzetten.";
  if (message.includes("Geen toegang")) return "Je hebt geen toegang tot deze organisatie.";
  if (message.includes("neemt nog niet deel")) {
    return "Je organisatie neemt nog niet deel aan SkoolPartner.";
  }
  if (message.includes("bevestigde workshop")) {
    return "Je kunt punten alleen gebruiken voor een bevestigde workshop.";
  }
  if (message.includes("nog moet komen")) {
    return "Je kunt punten alleen gebruiken voor een workshop die nog moet komen.";
  }
  if (message.includes("hoort niet bij uw organisatie") || message.includes("bestaat niet")) {
    return "Deze workshop staat niet op naam van je organisatie.";
  }
  return "Je verzoek kon niet worden verwerkt. Probeer het later opnieuw.";
}
