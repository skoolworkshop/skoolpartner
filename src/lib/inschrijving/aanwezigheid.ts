import "server-only";

import { recordAudit } from "@/lib/audit";
import { decryptSecret, encryptSecret, generateToken, hashToken } from "@/lib/crypto";
import { getLijstGegevens } from "@/lib/inschrijving/afronden";
import type { Aanwezigheid } from "@/lib/inschrijving/cellen";
import {
  indelingSleutel,
  leesIndelingSleutel,
  presentieIndelingen,
  type PresentieIndeling,
} from "@/lib/inschrijving/presentie";
import { createServiceSupabase } from "@/lib/supabase/server";
import type { EnrollmentAttendanceLinkRow, EnrollmentAttendanceVia } from "@/lib/types/database";

/**
 * Digitale aanwezigheid: de presentielinks en het aftekenen.
 *
 * GEEN ACCOUNT, WEL EEN SLEUTEL
 *
 *   Wie de link heeft, kan de lijst van die ene workshopindeling bekijken en
 *   aftekenen. Meer niet: geen andere workshops, geen andere dagen, geen
 *   klantgegevens. Het token is 32 willekeurige bytes, dus raden heeft geen
 *   zin. Bij elke vraag en elke wijziging controleert de server opnieuw of
 *   de link nog geldt en of de leerling echt in deze indeling zit.
 *
 * HOE HET TOKEN WORDT BEWAARD
 *
 *   Als SHA-256 om de link terug te vinden, en versleuteld met de sleutel van
 *   de applicatie zodat de organisator hem later opnieuw kan kopiëren. Wie
 *   alleen bij de database kan, heeft dus geen werkende link.
 *
 * HOE LANG EEN LINK WERKT
 *
 *   Tot en met twee dagen na de activiteit. Daarna kan alleen de organisator
 *   of Skool Workshop nog iets zien of corrigeren, ingelogd.
 */

export const DAGEN_GELDIG_NA_ACTIVITEIT = 2;

/** Einde van de geldigheid: 23:59 Nederlandse tijd, twee dagen na de activiteit. */
export function verloopVan(datum: string): string {
  const dag = new Date(`${datum}T12:00:00Z`);
  dag.setUTCDate(dag.getUTCDate() + DAGEN_GELDIG_NA_ACTIVITEIT);
  const iso = dag.toISOString().slice(0, 10);
  // Zomer- of wintertijd: het verschil met UTC op die dag in Nederland.
  const offset =
    new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Amsterdam", timeZoneName: "shortOffset" })
      .formatToParts(dag)
      .find((deel) => deel.type === "timeZoneName")
      ?.value.replace("GMT", "") || "+1";
  const delen = offset.match(/^([+-])(\d{1,2})(?::(\d{2}))?$/);
  const zone = delen ? `${delen[1]}${delen[2].padStart(2, "0")}:${delen[3] ?? "00"}` : "+01:00";
  return new Date(`${iso}T23:59:59${zone}`).toISOString();
}

export function presentiePad(token: string): string {
  return `/presentie/${token}`;
}

export interface PresentieLink {
  id: string;
  /** Het adres zonder domein, of null als het token niet meer te lezen is. */
  pad: string | null;
  verlooptOp: string;
  laatstGezien: string | null;
}

type LinkRij = Pick<
  EnrollmentAttendanceLinkRow,
  "id" | "workshop_id" | "label_key" | "token_secret" | "expires_at" | "last_seen_at" | "revoked_at"
>;

function naarLink(rij: LinkRij): PresentieLink {
  let pad: string | null = null;
  try {
    pad = presentiePad(decryptSecret(rij.token_secret));
  } catch {
    pad = null;
  }
  return { id: rij.id, pad, verlooptOp: rij.expires_at, laatstGezien: rij.last_seen_at };
}

async function maakLink(params: {
  dagId: string;
  workshopId: string;
  labelKey: string;
  datum: string;
  doorId: string | null;
}): Promise<LinkRij | null> {
  let token: string;
  let geheim: string;
  try {
    token = generateToken(32);
    geheim = encryptSecret(token);
  } catch {
    // Zonder sleutel van de applicatie geen links. De lijsten op papier werken gewoon.
    return null;
  }
  const supabase = createServiceSupabase();
  const { data, error } = await supabase
    .from("enrollment_attendance_links")
    .insert({
      event_id: params.dagId,
      workshop_id: params.workshopId,
      label_key: params.labelKey,
      token_hash: hashToken(token),
      token_secret: geheim,
      expires_at: verloopVan(params.datum),
      created_by: params.doorId,
    })
    .select("id, workshop_id, label_key, token_secret, expires_at, last_seen_at, revoked_at")
    .single();
  if (error || !data) return null;
  return data as LinkRij;
}

/**
 * De werkende presentielinks van een dag, per indeling. Heeft een indeling
 * nog nooit een link gehad en is de activiteit nog niet voorbij, dan wordt
 * hij gemaakt: zo hoeft niemand eerst op een knop te drukken. Een
 * ingetrokken link komt niet vanzelf terug. Er wordt niets verstuurd.
 */
export async function linksVoorDag(params: {
  dagId: string;
  datum: string;
  indelingen: PresentieIndeling[];
  doorId: string | null;
}): Promise<Record<string, PresentieLink>> {
  const resultaat: Record<string, PresentieLink> = {};
  if (params.indelingen.length === 0) return resultaat;

  const supabase = createServiceSupabase();
  const { data, error } = await supabase
    .from("enrollment_attendance_links")
    .select("id, workshop_id, label_key, token_secret, expires_at, last_seen_at, revoked_at")
    .eq("event_id", params.dagId);
  // Nog geen tabel op deze omgeving: dan geen links, verder werkt alles.
  if (error) return resultaat;

  const nu = new Date().toISOString();
  const rijen = (data ?? []) as LinkRij[];
  const bestaand = new Map(
    rijen.filter((rij) => !rij.revoked_at).map((rij) => [indelingSleutel(rij.workshop_id, rij.label_key), rij]),
  );
  // Is er ooit een link geweest en is die ingetrokken, dan komt er niet
  // vanzelf een nieuwe: dat doet de organisator of beheerder zelf.
  const ooit = new Set(rijen.map((rij) => indelingSleutel(rij.workshop_id, rij.label_key)));
  const nogGeldig = verloopVan(params.datum) > nu;

  for (const indeling of params.indelingen) {
    let rij = bestaand.get(indeling.sleutel) ?? null;
    if (!rij && nogGeldig && !ooit.has(indeling.sleutel)) {
      rij = await maakLink({
        dagId: params.dagId,
        workshopId: indeling.workshopId,
        labelKey: indeling.labelKey,
        datum: params.datum,
        doorId: params.doorId,
      });
      // Tegelijk door iemand anders gemaakt: die nemen we.
      if (!rij) {
        const { data: opnieuw } = await supabase
          .from("enrollment_attendance_links")
          .select("id, workshop_id, label_key, token_secret, expires_at, last_seen_at, revoked_at")
          .eq("workshop_id", indeling.workshopId)
          .eq("label_key", indeling.labelKey)
          .is("revoked_at", null)
          .maybeSingle();
        rij = (opnieuw as LinkRij | null) ?? null;
      }
    }
    if (rij) resultaat[indeling.sleutel] = naarLink(rij);
  }
  return resultaat;
}

/** Een link intrekken. Wie hem nog heeft, kan er niets meer mee. */
export async function trekLinkIn(params: {
  dagId: string;
  sleutel: string;
  doorId: string;
  doorEmail?: string | null;
}): Promise<boolean> {
  const delen = leesIndelingSleutel(params.sleutel);
  if (!delen) return false;
  const supabase = createServiceSupabase();
  const { error } = await supabase
    .from("enrollment_attendance_links")
    .update({ revoked_at: new Date().toISOString() })
    .eq("event_id", params.dagId)
    .eq("workshop_id", delen.workshopId)
    .eq("label_key", delen.labelKey)
    .is("revoked_at", null);
  if (error) return false;
  await recordAudit({
    actorId: params.doorId,
    actorEmail: params.doorEmail ?? null,
    action: "enrollment_attendance_link_revoked",
    entityType: "enrollment_event",
    entityId: params.dagId,
    after: { indeling: params.sleutel },
  });
  return true;
}

/** Een nieuwe link: de oude werkt daarna niet meer. */
export async function vernieuwLink(params: {
  dagId: string;
  datum: string;
  sleutel: string;
  doorId: string;
  doorEmail?: string | null;
}): Promise<PresentieLink | null> {
  const delen = leesIndelingSleutel(params.sleutel);
  if (!delen) return null;
  await trekLinkIn(params);
  const rij = await maakLink({
    dagId: params.dagId,
    workshopId: delen.workshopId,
    labelKey: delen.labelKey,
    datum: params.datum,
    doorId: params.doorId,
  });
  if (!rij) return null;
  await recordAudit({
    actorId: params.doorId,
    actorEmail: params.doorEmail ?? null,
    action: "enrollment_attendance_link_renewed",
    entityType: "enrollment_event",
    entityId: params.dagId,
    after: { indeling: params.sleutel },
  });
  return naarLink(rij);
}

export interface PresentieContext {
  linkId: string | null;
  dag: { id: string; naam: string; datum: string; organisatie: string; locatie: string | null };
  indeling: PresentieIndeling;
}

/** De dag en de indeling bij een indeling-sleutel. Ook voor beheer en portaal. */
export async function presentieVoorIndeling(dagId: string, sleutel: string): Promise<PresentieContext | null> {
  const supabase = createServiceSupabase();
  const { data: dag } = await supabase
    .from("enrollment_events")
    .select("id, name, event_date, location, organizations ( name )")
    .eq("id", dagId)
    .maybeSingle();
  if (!dag) return null;
  const gegevens = await getLijstGegevens(dagId);
  if (!gegevens) return null;
  const indeling = presentieIndelingen(gegevens).find((kandidaat) => kandidaat.sleutel === sleutel);
  if (!indeling) return null;
  const rij = dag as unknown as {
    id: string;
    name: string;
    event_date: string;
    location: string | null;
    organizations: { name: string } | null;
  };
  return {
    linkId: null,
    dag: {
      id: rij.id,
      naam: rij.name,
      datum: rij.event_date,
      organisatie: rij.organizations?.name ?? "",
      locatie: rij.location,
    },
    indeling,
  };
}

/**
 * Wat er achter een presentielink zit, of null. Null voor een onbekende,
 * ingetrokken of verlopen link, en ook als de indeling niet meer bestaat.
 * Bewust zonder onderscheid: wie de link niet (meer) heeft, leert niets.
 */
export async function presentieVoorToken(token: string): Promise<PresentieContext | null> {
  if (!/^[A-Za-z0-9_-]{32,64}$/.test(token)) return null;
  const supabase = createServiceSupabase();
  const { data, error } = await supabase
    .from("enrollment_attendance_links")
    .select("id, event_id, workshop_id, label_key, expires_at, revoked_at, last_seen_at")
    .eq("token_hash", hashToken(token))
    .maybeSingle();
  if (error || !data) return null;
  const link = data as Pick<
    EnrollmentAttendanceLinkRow,
    "id" | "event_id" | "workshop_id" | "label_key" | "expires_at" | "revoked_at" | "last_seen_at"
  >;
  if (link.revoked_at || new Date(link.expires_at).getTime() <= Date.now()) return null;

  const context = await presentieVoorIndeling(link.event_id, indelingSleutel(link.workshop_id, link.label_key));
  if (!context) return null;

  // Bijhouden wanneer de link voor het laatst is gebruikt, hooguit eens per vijf minuten.
  const vijfMinutenGeleden = new Date(Date.now() - 5 * 60_000).toISOString();
  if (!link.last_seen_at || new Date(link.last_seen_at).getTime() < new Date(vijfMinutenGeleden).getTime()) {
    await supabase
      .from("enrollment_attendance_links")
      .update({ last_seen_at: new Date().toISOString() })
      .eq("id", link.id);
  }
  return { ...context, linkId: link.id };
}

export type AftekenUitkomst =
  | { ok: true; status: Aanwezigheid | null }
  | { ok: false; reden: "conflict"; status: Aanwezigheid | null }
  | { ok: false; reden: "niet_toegestaan" | "fout" };

function leesStatus(waarde: string | null | undefined): Aanwezigheid | null {
  return waarde === "aanwezig" || waarde === "afwezig" ? waarde : null;
}

/**
 * Eén leerling aftekenen, terugzetten of corrigeren. verwacht is wat het
 * scherm liet zien; is dat intussen door iemand anders veranderd, dan wordt
 * er niets geschreven en komt de huidige stand terug.
 */
export async function tekenAf(params: {
  context: PresentieContext;
  sessieId: string;
  deelnemerId: string;
  status: Aanwezigheid | null;
  verwacht: Aanwezigheid | null;
  via: EnrollmentAttendanceVia;
  profielId?: string | null;
}): Promise<AftekenUitkomst> {
  // Alleen uitvoeringen van deze indeling. De database controleert daarna nog
  // of de leerling in deze ronde echt in deze uitvoering zit.
  const ronde = params.context.indeling.rondes.find((kandidaat) => kandidaat.sessieId === params.sessieId);
  if (!ronde) return { ok: false, reden: "niet_toegestaan" };

  const supabase = createServiceSupabase();
  const { data, error } = await supabase.rpc("enrollment_attendance_set", {
    p_participant: params.deelnemerId,
    p_session: params.sessieId,
    p_status: params.status,
    p_expected: params.verwacht ?? "leeg",
    p_via: params.via,
    p_link: params.context.linkId,
    p_profile: params.profielId ?? null,
  });
  if (error) return { ok: false, reden: "fout" };
  const rij = (Array.isArray(data) ? data[0] : data) as { resultaat?: string; huidige?: string | null } | undefined;
  if (rij?.resultaat === "ok") return { ok: true, status: leesStatus(rij.huidige) };
  if (rij?.resultaat === "conflict") return { ok: false, reden: "conflict", status: leesStatus(rij.huidige) };
  if (rij?.resultaat === "niet_in_workshop") return { ok: false, reden: "niet_toegestaan" };
  return { ok: false, reden: "fout" };
}

/** Iedereen in deze ronde die nog open staat, aanwezig. Een afwezige blijft afwezig. */
export async function restAanwezig(params: {
  context: PresentieContext;
  sessieId: string;
  via: EnrollmentAttendanceVia;
  profielId?: string | null;
}): Promise<{ ok: true; aantal: number } | { ok: false }> {
  const ronde = params.context.indeling.rondes.find((kandidaat) => kandidaat.sessieId === params.sessieId);
  if (!ronde) return { ok: false };
  const supabase = createServiceSupabase();
  const { data, error } = await supabase.rpc("enrollment_attendance_rest", {
    p_session: params.sessieId,
    p_via: params.via,
    p_link: params.context.linkId,
    p_profile: params.profielId ?? null,
  });
  if (error) return { ok: false };
  const rij = (Array.isArray(data) ? data[0] : data) as { aantal?: number } | undefined;
  return { ok: true, aantal: Number(rij?.aantal ?? 0) };
}
