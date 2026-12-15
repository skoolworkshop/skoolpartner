import "server-only";

import { GmailClient } from "@/lib/integrations/gmail/client";
import { integrationMode, serverEnv } from "@/lib/env";
import { huisstijlBericht } from "@/lib/mail/huisstijl";
import { getSettingsWithServiceRole } from "@/lib/settings";
import { createServiceSupabase } from "@/lib/supabase/server";
import type { Json } from "@/lib/types/database";

import { beoordeelProces, PROCESSEN, type ProcesSleutel, type ProcesStand } from "./regels";

/**
 * Bewaking van de automatische processen.
 *
 * Er komt geen nieuwe tabel bij. Elke taak schrijft zijn laatste uitvoering
 * weg in integration_sync_state, waar de Gmail- en Moneybird-synchronisatie
 * dat al deden, onder de sleutel "taak:<naam>". Zo staat per taak vast
 * wanneer hij liep, of het lukte, hoeveel er is verwerkt en welke fout er was.
 *
 * Na elke taak kijkt de bewaking naar alle taken. Is er een mislukt of al te
 * lang niet gedraaid, dan gaat er één melding per probleem naar het team.
 */

// integration_sync_state kent alleen vaste koppelingen; de taken vallen
// onder "supabase", de eigen omgeving van SkoolPartner.
const BRON = "supabase" as const;
const sleutelVan = (proces: ProcesSleutel) => `taak:${proces}`;

interface Rij {
  key: string;
  status: string;
  last_run_at: string | null;
  last_success_at: string | null;
  last_error_at: string | null;
  last_error: string | null;
  items_processed: number;
  metadata: Json;
}

function metadataVan(rij: Rij | undefined): Record<string, unknown> {
  const m = rij?.metadata;
  return m && typeof m === "object" && !Array.isArray(m) ? (m as Record<string, unknown>) : {};
}

async function leesRij(proces: ProcesSleutel): Promise<Rij | undefined> {
  const supabase = createServiceSupabase();
  const { data } = await supabase
    .from("integration_sync_state")
    .select("key, status, last_run_at, last_success_at, last_error_at, last_error, items_processed, metadata")
    .eq("integration", BRON)
    .eq("key", sleutelVan(proces))
    .maybeSingle();
  return (data as Rij | null) ?? undefined;
}

async function schrijf(proces: ProcesSleutel, velden: Record<string, unknown>) {
  const supabase = createServiceSupabase();
  await supabase
    .from("integration_sync_state")
    .upsert({ integration: BRON, key: sleutelVan(proces), ...velden }, { onConflict: "integration,key" });
}

/**
 * Voert een taak uit en legt de uitkomst vast. De taak geeft terug hoeveel er
 * is verwerkt, en eventueel een fout die geen exceptie is (bijvoorbeeld een
 * opruiming die bij één dag niet lukte).
 */
export async function draaiProces<T extends { aantal: number; fout?: string | null; details?: Record<string, unknown> }>(
  proces: ProcesSleutel,
  taak: () => Promise<T>,
): Promise<T> {
  const vorige = metadataVan(await leesRij(proces));
  await schrijf(proces, { status: "running", last_run_at: new Date().toISOString(), metadata: vorige as Json });

  try {
    const uitkomst = await taak();
    if (uitkomst.fout) {
      await schrijf(proces, {
        status: "error",
        last_error_at: new Date().toISOString(),
        last_error: uitkomst.fout.slice(0, 500),
        items_processed: uitkomst.aantal,
        metadata: { ...vorige, details: uitkomst.details ?? null } as Json,
      });
    } else {
      await schrijf(proces, {
        status: "ok",
        last_success_at: new Date().toISOString(),
        last_error: null,
        items_processed: uitkomst.aantal,
        metadata: { ...vorige, details: uitkomst.details ?? null } as Json,
      });
    }
    return uitkomst;
  } catch (error) {
    const bericht = error instanceof Error ? error.message : String(error);
    await schrijf(proces, {
      status: "error",
      last_error_at: new Date().toISOString(),
      last_error: bericht.slice(0, 500),
      metadata: vorige as Json,
    });
    throw error;
  } finally {
    // De bewaking mag een taak nooit laten mislukken.
    await meldProblemen().catch((fout) => console.error("[processen] melden mislukt", fout));
  }
}

/** De stand van alle taken en de Moneybird-meldingen, voor het beheer. */
export async function standVanProcessen(nu: Date = new Date()): Promise<ProcesStand[]> {
  const supabase = createServiceSupabase();
  const { data } = await supabase
    .from("integration_sync_state")
    .select("key, status, last_run_at, last_success_at, last_error_at, last_error, items_processed, metadata")
    .eq("integration", BRON);
  const rijen = (data ?? []) as Rij[];

  const standen: ProcesStand[] = PROCESSEN.map((proces) => {
    const rij = rijen.find((r) => r.key === sleutelVan(proces.sleutel));
    return {
      ...proces,
      laatsteUitvoering: rij?.last_run_at ?? null,
      laatsteSucces: rij?.last_success_at ?? null,
      laatsteFout: rij?.last_error ?? null,
      laatsteFoutOp: rij?.last_error_at ?? null,
      aantal: rij?.items_processed ?? null,
      oordeel: beoordeelProces(
        {
          status: rij?.status ?? null,
          laatsteUitvoering: rij?.last_run_at ?? null,
          laatsteSucces: rij?.last_success_at ?? null,
          laatsteFoutOp: rij?.last_error_at ?? null,
        },
        proces.maxUren,
        nu,
      ),
    };
  });

  // Moneybird-meldingen: geen geplande taak, wel automatisch. Een melding die
  // na een uur nog niet is verwerkt, telt als probleem (behalve verwijderde
  // concepten, zie hieronder).
  const sindsGisteren = new Date(nu.getTime() - 24 * 3600 * 1000).toISOString();
  const uurGeleden = new Date(nu.getTime() - 3600 * 1000).toISOString();
  const [{ data: laatste }, { count: blijvenHangen }] = await Promise.all([
    supabase
      .from("webhook_events")
      .select("received_at")
      .eq("provider", "moneybird")
      .order("received_at", { ascending: false })
      .limit(1),
    supabase
      .from("webhook_events")
      .select("id", { count: "exact", head: true })
      .eq("provider", "moneybird")
      .in("status", ["received", "failed"])
      // Een verwijderd concept bestaat niet meer bij Moneybird en kan dus niet
      // worden opgehaald. Die melding blijft op "ontvangen" staan en is geen fout.
      .neq("event_type", "SalesInvoice.sales_invoice_destroyed")
      .gte("received_at", sindsGisteren)
      .lte("received_at", uurGeleden),
  ]);
  const laatsteMelding = (laatste as { received_at: string }[] | null)?.[0]?.received_at ?? null;
  standen.push({
    sleutel: "moneybird-webhook",
    naam: "Moneybird-meldingen (webhook)",
    schema: "Direct bij elke nieuwe of gewijzigde factuur",
    maxUren: null,
    laatsteUitvoering: laatsteMelding,
    laatsteSucces: null,
    laatsteFout:
      (blijvenHangen ?? 0) > 0
        ? `${blijvenHangen} melding(en) van het afgelopen etmaal zijn na een uur nog niet verwerkt.`
        : null,
    laatsteFoutOp: null,
    aantal: null,
    oordeel: (blijvenHangen ?? 0) > 0 ? "mislukt" : laatsteMelding ? "ok" : "nooit",
  });

  return standen;
}

/**
 * Stuurt per probleem één melding naar het team. Een probleem dat al gemeld
 * is, wordt niet opnieuw gemeld tot het is opgelost en daarna weer optreedt.
 */
export async function meldProblemen(nu: Date = new Date()): Promise<number> {
  const standen = await standVanProcessen(nu);
  let gemeld = 0;

  for (const stand of standen) {
    if (stand.oordeel !== "mislukt" && stand.oordeel !== "gemist") continue;
    if (stand.sleutel === "moneybird-webhook") continue; // geen eigen rij; staat wel in het beheer

    const rij = await leesRij(stand.sleutel as ProcesSleutel);
    const meta = metadataVan(rij);
    // Hetzelfde probleem herkennen we aan de fouttijd, of bij een gemiste
    // uitvoering aan de laatste keer dat hij wel liep.
    const kenmerk = `${stand.oordeel}:${stand.oordeel === "mislukt" ? stand.laatsteFoutOp : stand.laatsteUitvoering ?? "nooit"}`;
    if (meta.gemeld_voor === kenmerk) continue;

    const verstuurd = await verstuurMelding(stand);
    if (verstuurd) {
      await schrijf(stand.sleutel as ProcesSleutel, { metadata: { ...meta, gemeld_voor: kenmerk, gemeld_op: nu.toISOString() } as Json });
      gemeld += 1;
    }
  }
  return gemeld;
}

async function verstuurMelding(stand: ProcesStand): Promise<boolean> {
  const settings = await getSettingsWithServiceRole();
  const ontvanger = (settings.support_email || "").trim();
  if (!ontvanger) return false;

  const wat = stand.oordeel === "mislukt" ? "is mislukt" : "heeft niet gedraaid";
  const onderwerp = `SkoolPartner: ${stand.naam} ${wat}`;
  const regels = [
    `De automatische taak "${stand.naam}" ${wat}.`,
    "",
    `Planning: ${stand.schema}`,
    `Laatste uitvoering: ${stand.laatsteUitvoering ? new Date(stand.laatsteUitvoering).toLocaleString("nl-NL", { timeZone: "Europe/Amsterdam" }) : "nog nooit"}`,
    ...(stand.laatsteFout ? [`Foutmelding: ${stand.laatsteFout}`] : []),
    "",
    "In het beheer staat onder Integraties, Automatische processen, de stand van alle taken.",
  ];

  if (integrationMode("gmail") === "mock") {
    console.info("[processen] melding (testmodus) naar", ontvanger, "-", onderwerp);
    return true;
  }

  try {
    const client = await GmailClient.create();
    if (!client) {
      console.error("[processen] geen Gmail-koppeling voor de melding:", onderwerp);
      return false;
    }
    const portaal = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/+$/, "");
    await client.sendRaw(
      await huisstijlBericht({
        van: `Team Skool Workshop <${serverEnv.google.mailbox}>`,
        naar: [ontvanger],
        onderwerp,
        aanhefTekst: "Hoi team,",
        tekst: regels.join("\n"),
        knop: portaal.startsWith("https://")
          ? { tekst: "Bekijk de processen", url: `${portaal}/admin/integraties` }
          : null,
        reden: "Interne melding uit SkoolPartner.",
      }),
    );
    return true;
  } catch (fout) {
    console.error("[processen] melding versturen mislukt", fout);
    return false;
  }
}
