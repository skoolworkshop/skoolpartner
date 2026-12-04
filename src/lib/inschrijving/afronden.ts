import "server-only";

import { randomBytes } from "node:crypto";

import { recordAudit } from "@/lib/audit";
import { resolveSiteUrl } from "@/lib/site-url";
import { generateToken, hashToken } from "@/lib/crypto";
import { integrationMode, serverEnv } from "@/lib/env";
import { formatShortDate, formatTime } from "@/lib/format";
import { GmailClient } from "@/lib/integrations/gmail/client";
import { maakIndeling, type IndelingVoorstel } from "@/lib/inschrijving/indeling";
import {
  bestandsnaam,
  codesPdf,
  codesXlsx,
  klassenPdf,
  klassenXlsx,
  ontbrekendOverzicht,
  workshopsPdf,
  workshopsXlsx,
  type LijstGegevens,
  type Ontbrekend,
} from "@/lib/inschrijving/lijsten";
import {
  handtekeningTekst,
  maakMailHtml,
  metDomein,
  STANDAARD_HANDTEKENING,
} from "@/lib/inschrijving/handtekening";
import { maakBericht, type Bijlage } from "@/lib/inschrijving/mail";
import { aanhef as maakAanhef } from "@/lib/mail/aanhef";
import { huisstijlBericht } from "@/lib/mail/huisstijl";
import { createServiceSupabase } from "@/lib/supabase/server";
import type {
  EnrollmentEventRow,
  EnrollmentRoundRow,
  EnrollmentSessionRow,
  EnrollmentWorkshopRow,
} from "@/lib/types/database";

/**
 * De dag afronden: indelen, lijsten maken en versturen.
 *
 * ALLES GAAT LANGS JOU
 *
 *   De indeling wordt eerst berekend en getoond, en pas na bevestigen
 *   weggeschreven. De mail wordt eerst getoond, en pas na bevestigen
 *   verstuurd. Er gaat nooit iets automatisch de deur uit.
 *
 * WEGSCHRIJVEN GAAT LANGS DEZELFDE DEUR
 *
 *   Elke automatische toewijzing loopt via enrollment_choose(), dezelfde
 *   functie waarmee een leerling zelf kiest. Daardoor gelden dezelfde regels
 *   over vol, toegestane klassen en herhaling, ook als er tijdens het
 *   bevestigen nog iemand een plek pakt.
 */

export type Soort =
  | "klassen-xlsx"
  | "workshops-xlsx"
  | "klassen-pdf"
  | "workshops-pdf"
  | "codes-xlsx"
  | "codes-pdf";

export const SOORT_LABELS: Record<Soort, string> = {
  "klassen-xlsx": "Klassenlijsten (Excel)",
  "workshops-xlsx": "Workshoplijsten (Excel)",
  "klassen-pdf": "Klassenlijsten (PDF)",
  "workshops-pdf": "Workshoplijsten (PDF)",
  "codes-xlsx": "Inschrijfcodes (Excel)",
  "codes-pdf": "Inschrijfcodes (PDF)",
};

/**
 * Welke lijsten waar mogen komen.
 *
 * De codelijst hoort bij de mentor en niet in de omgeving waar de indeling
 * rondgaat. Hij gaat dus niet mee in de mail met de indeling en staat niet in
 * de klantomgeving. Jij downloadt hem en geeft hem door.
 */
export const KLANT_SOORTEN: Soort[] = ["klassen-xlsx", "workshops-xlsx", "klassen-pdf", "workshops-pdf"];

export const ALLE_SOORTEN: Soort[] = [...KLANT_SOORTEN, "codes-xlsx", "codes-pdf"];

interface RuweDag {
  dag: EnrollmentEventRow & { organizations: { name: string } | null };
  rondes: EnrollmentRoundRow[];
  sessies: EnrollmentSessionRow[];
  workshops: EnrollmentWorkshopRow[];
  klassen: { session_id: string; group_id: string }[];
  deelnemers: {
    id: string;
    display_name: string;
    group_id: string;
    exempt: boolean;
    email: string | null;
    access_code: string;
    confirmation_sent_at: string | null;
    enrollment_groups: { name: string } | null;
    enrollment_choices: { round_id: string; session_id: string; source: string }[] | null;
  }[];
}

async function haalDag(dagId: string): Promise<RuweDag | null> {
  const supabase = createServiceSupabase();

  const [{ data: dag }, { data: rondes }, { data: sessies }, { data: workshops }, { data: klassen }, { data: deelnemers }] =
    await Promise.all([
      supabase.from("enrollment_events").select("*, organizations ( name )").eq("id", dagId).maybeSingle(),
      supabase.from("enrollment_rounds").select("*").eq("event_id", dagId).order("position"),
      supabase.from("enrollment_sessions").select("*").eq("event_id", dagId).order("position"),
      supabase.from("enrollment_workshops").select("*").eq("event_id", dagId).order("position"),
      supabase.from("enrollment_session_groups").select("session_id, group_id").eq("event_id", dagId),
      supabase
        .from("enrollment_participants")
        .select(
          "id, display_name, group_id, exempt, email, access_code, confirmation_sent_at, enrollment_groups ( name ), enrollment_choices ( round_id, session_id, source )",
        )
        .eq("event_id", dagId)
        .limit(5000),
    ]);

  if (!dag) return null;

  return {
    dag: dag as unknown as RuweDag["dag"],
    rondes: (rondes ?? []) as unknown as EnrollmentRoundRow[],
    sessies: (sessies ?? []) as unknown as EnrollmentSessionRow[],
    workshops: (workshops ?? []) as unknown as EnrollmentWorkshopRow[],
    klassen: klassen ?? [],
    deelnemers: (deelnemers ?? []) as unknown as RuweDag["deelnemers"],
  };
}

function tijdVan(ronde: EnrollmentRoundRow): string {
  return `${formatTime(ronde.starts_at)} tot ${formatTime(ronde.ends_at)}`;
}

/** Alles wat de lijsten nodig hebben, in de vorm die ze verwachten. */
export async function getLijstGegevens(dagId: string): Promise<LijstGegevens | null> {
  const ruw = await haalDag(dagId);
  if (!ruw) return null;
  const aanwezigheid = await haalAanwezigheid(ruw.rondes.map((ronde) => ronde.id));

  const workshopNaam = new Map(ruw.workshops.map((workshop) => [workshop.id, workshop.name]));

  return {
    dag: {
      naam: ruw.dag.name,
      datumTekst: formatShortDate(ruw.dag.event_date),
      organisatie: ruw.dag.organizations?.name ?? "Onbekende organisatie",
      locatie: ruw.dag.location,
    },
    rondes: ruw.rondes.map((ronde) => ({
      id: ronde.id,
      label: ronde.label,
      tijd: tijdVan(ronde),
      pauze: ronde.kind === "pauze",
      begin: formatTime(ronde.starts_at),
      eind: formatTime(ronde.ends_at),
    })),
    uitvoeringen: ruw.sessies
      .filter((sessie) => sessie.is_active)
      .map((sessie) => ({
        id: sessie.id,
        rondeId: sessie.round_id,
        workshopId: sessie.workshop_id,
        workshopNaam: workshopNaam.get(sessie.workshop_id) ?? "Workshop",
        label: sessie.label,
        ruimte: sessie.room,
        docent: sessie.teacher,
        maximum: sessie.capacity,
      })),
    deelnemers: ruw.deelnemers.map((deelnemer) => ({
      id: deelnemer.id,
      naam: deelnemer.display_name,
      groepNaam: deelnemer.enrollment_groups?.name ?? "",
      vrijgesteld: deelnemer.exempt,
      code: deelnemer.access_code,
      keuzes: Object.fromEntries(
        (deelnemer.enrollment_choices ?? []).map((keuze) => [keuze.round_id, keuze.session_id]),
      ),
      aanwezigheid: aanwezigheid.get(deelnemer.id),
    })),
  };
}

/**
 * De digitale aanwezigheid van een dag, per leerling en ronde.
 *
 * Lukt het lezen niet, bijvoorbeeld omdat de tabel er op deze omgeving nog
 * niet is, dan is er gewoon niets afgetekend. De lijsten werken dan precies
 * zoals voorheen, met lege vakjes.
 */
async function haalAanwezigheid(
  rondeIds: string[],
): Promise<Map<string, Record<string, { status: "aanwezig" | "afwezig"; sessieId: string }>>> {
  const perDeelnemer = new Map<string, Record<string, { status: "aanwezig" | "afwezig"; sessieId: string }>>();
  if (rondeIds.length === 0) return perDeelnemer;
  try {
    const supabase = createServiceSupabase();
    const { data, error } = await supabase
      .from("enrollment_attendance")
      .select("participant_id, round_id, session_id, status")
      .in("round_id", rondeIds)
      .limit(20000);
    if (error || !data) return perDeelnemer;
    for (const rij of data as unknown as { participant_id: string; round_id: string; session_id: string; status: string }[]) {
      if (rij.status !== "aanwezig" && rij.status !== "afwezig") continue;
      const lijst = perDeelnemer.get(rij.participant_id) ?? {};
      lijst[rij.round_id] = { status: rij.status, sessieId: rij.session_id };
      perDeelnemer.set(rij.participant_id, lijst);
    }
  } catch {
    // Zie hierboven: zonder aanwezigheid blijven de lijsten zoals ze waren.
  }
  return perDeelnemer;
}

export async function getOntbrekend(dagId: string): Promise<Ontbrekend | null> {
  const gegevens = await getLijstGegevens(dagId);
  return gegevens ? ontbrekendOverzicht(gegevens) : null;
}

/** Het voorstel voor de overige deelnemers. Verandert niets. */
export async function getIndelingVoorstel(dagId: string): Promise<IndelingVoorstel | null> {
  const ruw = await haalDag(dagId);
  if (!ruw) return null;

  const workshopNaam = new Map(ruw.workshops.map((workshop) => [workshop.id, workshop.name]));
  const klassenPerSessie = new Map<string, string[]>();
  for (const rij of ruw.klassen) {
    const lijst = klassenPerSessie.get(rij.session_id);
    if (lijst) lijst.push(rij.group_id);
    else klassenPerSessie.set(rij.session_id, [rij.group_id]);
  }

  const bezet = new Map<string, number>();
  for (const deelnemer of ruw.deelnemers) {
    for (const keuze of deelnemer.enrollment_choices ?? []) {
      bezet.set(keuze.session_id, (bezet.get(keuze.session_id) ?? 0) + 1);
    }
  }

  return maakIndeling({
    rondes: ruw.rondes.map((ronde) => ({ id: ronde.id, label: ronde.label, pauze: ronde.kind === "pauze" })),
    herhalingToegestaan: ruw.dag.allow_repeat,
    uitvoeringen: ruw.sessies
      .filter((sessie) => sessie.is_active)
      .map((sessie) => ({
        id: sessie.id,
        rondeId: sessie.round_id,
        workshopId: sessie.workshop_id,
        workshopNaam: workshopNaam.get(sessie.workshop_id) ?? "Workshop",
        label: sessie.label,
        maximum: sessie.capacity,
        bezet: bezet.get(sessie.id) ?? 0,
        klassen: klassenPerSessie.get(sessie.id) ?? [],
      })),
    deelnemers: ruw.deelnemers.map((deelnemer) => ({
      id: deelnemer.id,
      naam: deelnemer.display_name,
      groepId: deelnemer.group_id,
      groepNaam: deelnemer.enrollment_groups?.name ?? "",
      vrijgesteld: deelnemer.exempt,
      keuzes: Object.fromEntries(
        (deelnemer.enrollment_choices ?? []).map((keuze) => [keuze.round_id, keuze.session_id]),
      ),
    })),
  });
}

/**
 * Het voorstel uitvoeren.
 *
 * De berekening wordt opnieuw gedaan op de stand van dit moment, want tussen
 * kijken en bevestigen kan er iemand bij zijn gekomen. Daarna gaat elke
 * toewijzing langs enrollment_choose(), dus de database houdt de regels
 * alsnog aan als er iets is veranderd.
 */
export async function voerIndelingUit(params: {
  dagId: string;
  doorId: string;
  doorEmail: string;
}): Promise<{ ok: true; gelukt: number; mislukt: number } | { ok: false; fout: string }> {
  const voorstel = await getIndelingVoorstel(params.dagId);
  if (!voorstel) return { ok: false, fout: "Deze inschrijfdag bestaat niet meer." };
  if (voorstel.toewijzingen.length === 0) return { ok: false, fout: "Er is niemand om in te delen." };

  const supabase = createServiceSupabase();
  let gelukt = 0;
  let mislukt = 0;

  for (const toewijzing of voorstel.toewijzingen) {
    const { error } = await supabase.rpc("enrollment_choose", {
      p_participant: toewijzing.deelnemerId,
      p_session: toewijzing.sessieId,
      p_source: "automatisch",
    });
    if (error) mislukt += 1;
    else gelukt += 1;
  }

  await recordAudit({
    actorId: params.doorId,
    actorEmail: params.doorEmail,
    action: "enrollment_auto_assigned",
    entityType: "enrollment_event",
    entityId: params.dagId,
    after: { gelukt, mislukt },
  });

  return { ok: true, gelukt, mislukt };
}

export async function maakBestand(
  dagId: string,
  soort: Soort,
): Promise<{ naam: string; type: string; data: Uint8Array } | null> {
  const gegevens = await getLijstGegevens(dagId);
  if (!gegevens) return null;

  const excel = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

  switch (soort) {
    case "klassen-xlsx":
      return { naam: bestandsnaam(gegevens.dag, "Klassenlijsten", "xlsx"), type: excel, data: klassenXlsx(gegevens) };
    case "workshops-xlsx":
      return {
        naam: bestandsnaam(gegevens.dag, "Workshoplijsten", "xlsx"),
        type: excel,
        data: workshopsXlsx(gegevens),
      };
    case "klassen-pdf":
      return {
        naam: bestandsnaam(gegevens.dag, "Klassenlijsten", "pdf"),
        type: "application/pdf",
        data: klassenPdf(gegevens),
      };
    case "workshops-pdf":
      return {
        naam: bestandsnaam(gegevens.dag, "Workshoplijsten", "pdf"),
        type: "application/pdf",
        data: workshopsPdf(gegevens),
      };
    case "codes-xlsx":
      return { naam: bestandsnaam(gegevens.dag, "Inschrijfcodes", "xlsx"), type: excel, data: codesXlsx(gegevens) };
    case "codes-pdf":
      return {
        naam: bestandsnaam(gegevens.dag, "Inschrijfcodes", "pdf"),
        type: "application/pdf",
        data: codesPdf(gegevens),
      };
  }
}

/**
 * Naar wie de lijsten waarschijnlijk moeten.
 *
 * Eerst de contactpersoon die bij deze dag is ingevuld. Staat die er niet,
 * dan de bekende contactpersoon van de school uit het portaal. Wordt er
 * niemand gevonden, dan blijft het veld leeg en vult de medewerker het zelf
 * in. Er wordt nooit zomaar een adres gekozen dat toevallig in de buurt komt.
 */
export async function getVoorgesteldeOntvanger(
  dagId: string,
): Promise<{ naam: string; email: string; bron: "dag" | "organisatie" | "geen" }> {
  const supabase = createServiceSupabase();

  const { data: dag } = await supabase
    .from("enrollment_events")
    .select("organization_id, contact_name, contact_email")
    .eq("id", dagId)
    .maybeSingle();

  if (!dag) return { naam: "", email: "", bron: "geen" };
  if (dag.contact_email) {
    return { naam: dag.contact_name ?? "", email: dag.contact_email, bron: "dag" };
  }

  const { data: contacten } = await supabase
    .from("organization_contacts")
    .select("email, full_name, is_verified")
    .eq("organization_id", dag.organization_id)
    .order("is_verified", { ascending: false })
    .order("created_at")
    .limit(1);

  const contact = contacten?.[0];
  if (!contact) return { naam: dag.contact_name ?? "", email: "", bron: "geen" };

  return { naam: contact.full_name ?? "", email: contact.email, bron: "organisatie" };
}

export interface MailVoorbeeld {
  naar: string;
  naam: string;
  onderwerp: string;
  tekst: string;
  /** Dezelfde mail als opgemaakte HTML, met de handtekening eronder. */
  html: string;
  bijlagen: string[];
  /** Wat er nog niet klopt aan de indeling. Staat boven het voorbeeld. */
  waarschuwingen: string[];
}

/** De mail zoals hij eruit komt te zien, zonder hem te versturen. */
export async function maakMailVoorbeeld(params: {
  dagId: string;
  naar: string;
  naam: string;
  opmerking: string | null;
  soorten: Soort[];
  toegangsLink?: string | null;
}): Promise<MailVoorbeeld | null> {
  const gegevens = await getLijstGegevens(params.dagId);
  if (!gegevens) return null;

  const aanhef = maakAanhef(params.naam);

  const heeftExcel = params.soorten.some((soort) => soort.endsWith("xlsx"));

  /*
    De tekst van de mail.

    Dit is de brief die jullie al jaren sturen, alleen dan automatisch gevuld.
    Hij staat bewust als gewone tekst in het voorbeeld: dan kan de medewerker
    hem aanpassen, en wat hij typt komt er ook zo uit. De opmaak en de
    handtekening komen er bij het versturen omheen.
  */
  const kern = [
    aanhef,
    "",
    `In de bijlage vind je de workshopindeling voor ${gegevens.dag.naam.toLowerCase()} op ${gegevens.dag.datumTekst}.`,
    "",
    heeftExcel
      ? "Je ontvangt twee bestanden: de klassenlijsten met per klas de workshopkeuzes van de leerlingen, en de workshoplijsten met per workshop en per ronde de ingedeelde leerlingen."
      : "Je ontvangt de lijsten met per klas en per workshop de ingedeelde leerlingen.",
    "",
    "Het is handig om de lijsten uit te printen en op een goed zichtbare plek op te hangen. Zo kunnen de leerlingen eenvoudig zien waar ze moeten zijn.",
    ...(heeftExcel
      ? ["", "In beide Excel-bestanden vind je aparte tabbladen voor de betreffende klassen of workshops."]
      : []),
    ...(params.opmerking?.trim() ? ["", params.opmerking.trim()] : []),
  ].join("\n");

  const tekst = [
    kern,
    ...(params.toegangsLink
      ? ["", "De actuele indeling staat ook online en blijft bijgewerkt:", params.toegangsLink]
      : []),
    "",
    handtekeningTekst(),
  ].join("\n");

  const html = maakMailHtml({
    tekst: kern,
    handtekening: metDomein(STANDAARD_HANDTEKENING, await resolveSiteUrl()),
    naschrift: params.toegangsLink
      ? { tekst: "Bekijk de actuele indeling online", url: params.toegangsLink }
      : null,
    reden: `Je krijgt deze mail als contactpersoon van ${gegevens.dag.organisatie} voor ${gegevens.dag.naam.toLowerCase()}.`,
  });

  // Waar de school straks over belt, staat liever hier dan daar.
  const ontbrekend = ontbrekendOverzicht(gegevens);
  const waarschuwingen: string[] = [];
  if (ontbrekend.nietIngedeeld.length > 0) {
    waarschuwingen.push(
      `${ontbrekend.nietIngedeeld.length} ${
        ontbrekend.nietIngedeeld.length === 1 ? "leerling mist" : "leerlingen missen"
      } nog een workshop in een of meer rondes.`,
    );
  }
  if (ontbrekend.teVol.length > 0) {
    waarschuwingen.push(`${ontbrekend.teVol.length} uitvoering(en) zitten boven het maximum.`);
  }
  if (ontbrekend.leeg.length > 0) {
    waarschuwingen.push(`${ontbrekend.leeg.length} uitvoering(en) hebben nog niemand.`);
  }

  return {
    naar: params.naar,
    naam: params.naam,
    onderwerp: `Workshopindeling en klassen · ${gegevens.dag.organisatie} · ${gegevens.dag.datumTekst}`,
    tekst,
    html,
    bijlagen: params.soorten.map((soort) => SOORT_LABELS[soort]),
    waarschuwingen,
  };
}

export async function verstuurLijsten(params: {
  dagId: string;
  naar: string;
  naam: string;
  opmerking: string | null;
  soorten: Soort[];
  toegangsLink?: string | null;
  /** Bewust nog een keer versturen, ondanks de controle hieronder. */
  nogmaals?: boolean;
  doorId: string;
  doorEmail: string;
}): Promise<{ ok: true; melding: string } | { ok: false; fout: string }> {
  if (params.soorten.length === 0) return { ok: false, fout: "Kies minstens één lijst om mee te sturen." };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(params.naar)) return { ok: false, fout: "Vul een geldig e-mailadres in." };

  const voorbeeld = await maakMailVoorbeeld(params);
  if (!voorbeeld) return { ok: false, fout: "Deze inschrijfdag bestaat niet meer." };

  /*
    Twee keer op de knop drukken.

    Dat gebeurt: de knop lijkt niets te doen terwijl de bijlagen nog gemaakt
    worden. De knop zelf gaat op slot zodra je drukt, maar dat helpt niet als
    iemand het scherm ververst. Daarom kijkt de server ook: ging er in de
    afgelopen twee minuten al dezelfde mail naar hetzelfde adres, dan niet
    nog een keer, tenzij er bewust op "toch nog een keer" wordt gedrukt.
  */
  if (!params.nogmaals) {
    const sinds = new Date(Date.now() - 2 * 60 * 1000).toISOString();
    const { data: recent } = await createServiceSupabase()
      .from("enrollment_deliveries")
      .select("id, sent_at")
      .eq("event_id", params.dagId)
      .eq("to_email", params.naar)
      .gte("sent_at", sinds)
      .limit(1);

    if (recent && recent.length > 0) {
      return {
        ok: false,
        fout: `Er is net al een mail naar ${params.naar} gestuurd. Kijk eerst bij Verstuurd of hij er staat.`,
      };
    }
  }

  const bijlagen: Bijlage[] = [];
  for (const soort of params.soorten) {
    const bestand = await maakBestand(params.dagId, soort);
    if (bestand) bijlagen.push({ naam: bestand.naam, type: bestand.type, data: bestand.data });
  }

  const supabase = createServiceSupabase();

  if (integrationMode("gmail") !== "live") {
    return { ok: false, fout: "De Gmail-koppeling staat niet aan, dus er kan niets verstuurd worden." };
  }

  let messageId: string | null = null;
  try {
    const client = await GmailClient.create();
    if (!client) throw new Error("Gmail is nog niet gekoppeld");
    const antwoord = await client.sendRaw(
      maakBericht({
        // Versturen gebeurt uit de mailbox waar de koppeling op staat, en
        // antwoorden komen daar ook terug. Dat is boekingen@skoolworkshop.nl,
        // tenzij GMAIL_MAILBOX iets anders zegt.
        van: `Skool Workshop <${serverEnv.google.mailbox}>`,
        antwoordNaar: `Skool Workshop <${serverEnv.google.mailbox}>`,
        naar: [params.naar],
        onderwerp: voorbeeld.onderwerp,
        tekst: voorbeeld.tekst,
        html: voorbeeld.html,
        bijlagen,
      }),
    );
    messageId = (antwoord as { id?: string } | null)?.id ?? null;
  } catch (fout) {
    console.error("[inschrijving] lijsten versturen mislukt", fout);
    return { ok: false, fout: "De mail kon niet verstuurd worden. Kijk of de Gmail-koppeling nog werkt." };
  }

  await supabase.from("enrollment_deliveries").insert({
    event_id: params.dagId,
    to_email: params.naar,
    to_name: params.naam || null,
    formats: params.soorten,
    note: params.opmerking?.trim() || null,
    message_id: messageId,
    sent_by: params.doorId,
  });

  await recordAudit({
    actorId: params.doorId,
    actorEmail: params.doorEmail,
    action: "enrollment_lists_sent",
    entityType: "enrollment_event",
    entityId: params.dagId,
    after: { naar: params.naar, soorten: params.soorten },
  });

  return { ok: true, melding: `De lijsten zijn verstuurd naar ${params.naar}.` };
}

export async function getVerzendingen(dagId: string) {
  const supabase = createServiceSupabase();
  const { data } = await supabase
    .from("enrollment_deliveries")
    .select("id, to_email, to_name, formats, sent_at")
    .eq("event_id", dagId)
    .order("sent_at", { ascending: false })
    .limit(20);
  return data ?? [];
}


// -----------------------------------------------------------------------------
// Tijdelijke toegang voor de school
// -----------------------------------------------------------------------------

/**
 * Online inzage voor een school: een korte link, een code, en een mail.
 *
 * De link is dezelfde korte naam als de inschrijflink, maar dan onder
 * /indeling: bijvoorbeeld /indeling/curio-effent-cultuurdag. Wie hem opent,
 * ziet alleen een codeveld. De code hoort bij precies deze toegang en staat
 * alleen versleuteld in de database. Kwijt is kwijt: dan maak je een nieuwe
 * aan en trek je de oude in.
 *
 * De mail gaat in de huisstijl naar het opgegeven adres, met de link en de
 * code. Lukt de mail niet, dan staat de toegang er wel en zie je link en code
 * in het beheer.
 */
export async function maakToegang(params: {
  dagId: string;
  label: string;
  email: string;
  dagenGeldig: number;
  doorId: string;
}): Promise<
  | { ok: true; link: string; code: string; mail: "verstuurd" | "uit" | "mislukt" }
  | { ok: false; fout: string }
> {
  if (params.label.trim().length < 2) return { ok: false, fout: "Geef aan voor wie deze toegang is." };
  const email = params.email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, fout: "Vul een geldig e-mailadres in." };

  const supabase = createServiceSupabase();
  const { data: dag } = await supabase
    .from("enrollment_events")
    .select("id, name, slug, event_date, organizations ( name )")
    .eq("id", params.dagId)
    .maybeSingle();
  if (!dag) return { ok: false, fout: "Deze inschrijfdag bestaat niet meer." };
  const dagRij = dag as unknown as {
    name: string;
    slug: string;
    event_date: string;
    organizations: { name: string } | null;
  };

  // Het token blijft bestaan voor links die al eerder zijn verstuurd. Nieuwe
  // links gebruiken de korte naam van de dag.
  const token = generateToken(24);
  // Zes tekens zonder lettertekens die op elkaar lijken.
  const code = Array.from(randomBytes(6), (byte) => CODE_TEKENS[byte % CODE_TEKENS.length]).join("");

  const verloopt = new Date();
  verloopt.setDate(verloopt.getDate() + Math.min(Math.max(params.dagenGeldig, 1), 180));

  const { error } = await supabase.from("enrollment_access").insert({
    event_id: params.dagId,
    label: params.label.trim(),
    token_hash: hashToken(token),
    code_hash: hashToken(code),
    expires_at: verloopt.toISOString(),
    created_by: params.doorId,
  });
  if (error) return { ok: false, fout: error.message };

  const link = `${(await resolveSiteUrl()).replace(/\/+$/, "")}/indeling/${dagRij.slug}`;
  const school = dagRij.organizations?.name ?? "jullie school";
  const geldigTot = formatShortDate(verloopt.toISOString());

  if (integrationMode("gmail") !== "live") return { ok: true, link, code, mail: "uit" };

  try {
    const client = await GmailClient.create();
    if (!client) return { ok: true, link, code, mail: "uit" };
    await client.sendRaw(
      await huisstijlBericht({
        van: `Team Skool Workshop <${serverEnv.google.mailbox}>`,
        naar: [email],
        onderwerp: `Indeling ${dagRij.name.toLowerCase()} ${school}`,
        naam: params.label,
        tekst: [
          `Hier kun je de indeling van ${dagRij.name.toLowerCase()} op ${formatShortDate(dagRij.event_date)} bekijken, met de klassen- en workshoplijsten om te downloaden en te printen.`,
          "",
          `Je inlogcode is: ${code}`,
          "",
          `De toegang is geldig tot en met ${geldigTot}.`,
        ].join("\n"),
        knop: { tekst: "Bekijk de indeling", url: link },
        reden: `Je krijgt deze mail als contactpersoon van ${school}.`,
      }),
    );
    return { ok: true, link, code, mail: "verstuurd" };
  } catch (fout) {
    console.error("[inschrijving] mail met inzage mislukt", fout);
    return { ok: true, link, code, mail: "mislukt" };
  }
}

/** Tekens voor de inlogcode: geen 0, O, 1, I of L, die lijken te veel op elkaar. */
const CODE_TEKENS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export async function trekToegangIn(id: string): Promise<{ ok: boolean }> {
  const supabase = createServiceSupabase();
  const { error } = await supabase
    .from("enrollment_access")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id);
  return { ok: !error };
}

export interface ToegangRegel {
  id: string;
  label: string;
  expires_at: string;
  revoked_at: string | null;
  last_seen_at: string | null;
  /** Of de geldigheid voorbij is. Wordt hier bepaald, niet tijdens het tekenen. */
  verlopen: boolean;
}

export async function getToegangen(dagId: string): Promise<ToegangRegel[]> {
  const supabase = createServiceSupabase();
  const { data } = await supabase
    .from("enrollment_access")
    .select("id, label, expires_at, revoked_at, last_seen_at, created_at")
    .eq("event_id", dagId)
    .order("created_at", { ascending: false });

  const nu = Date.now();
  return (data ?? []).map((rij) => ({
    id: rij.id,
    label: rij.label,
    expires_at: rij.expires_at,
    revoked_at: rij.revoked_at,
    last_seen_at: rij.last_seen_at,
    verlopen: Date.parse(rij.expires_at) < nu,
  }));
}

/**
 * Hoort deze link met deze code bij een geldige toegang?
 *
 * De link is de korte naam van de dag, of bij een oude link het lange token.
 * Bij de korte naam zoeken we de toegang van die dag waar de code bij hoort.
 * Pogingen worden geteld: tien foute codes in tien minuten en het is even
 * wachten.
 */
export async function leesToegang(params: {
  token: string;
  code: string;
  vanaf?: string;
}): Promise<{ dagId: string; label: string } | null> {
  if (!params.token || !params.code) return null;

  const supabase = createServiceSupabase();
  const codeHash = hashToken(params.code.trim().toUpperCase());
  type Rij = { id: string; event_id: string; label: string; code_hash: string; expires_at: string; revoked_at: string | null };

  let rij: Rij | null = null;

  const { data: viaToken } = await supabase
    .from("enrollment_access")
    .select("id, event_id, label, code_hash, expires_at, revoked_at")
    .eq("token_hash", hashToken(params.token))
    .maybeSingle();

  if (viaToken) {
    rij = (viaToken as Rij).code_hash === codeHash ? (viaToken as Rij) : null;
  } else {
    const { data: dag } = await supabase.from("enrollment_events").select("id").eq("slug", params.token).maybeSingle();
    if (!dag) return null;

    if (params.vanaf) {
      const { data: magNog } = await supabase.rpc("enrollment_poging", {
        p_event: (dag as { id: string }).id,
        p_bucket: `inzage:${params.vanaf}`,
        p_max: 10,
        p_seconden: 600,
      });
      if (magNog === false) return null;
    }

    const { data: toegangen } = await supabase
      .from("enrollment_access")
      .select("id, event_id, label, code_hash, expires_at, revoked_at")
      .eq("event_id", (dag as { id: string }).id)
      .eq("code_hash", codeHash)
      .limit(1);
    rij = ((toegangen ?? []) as Rij[])[0] ?? null;
  }

  if (!rij) return null;
  if (rij.revoked_at) return null;
  if (Date.parse(rij.expires_at) < Date.now()) return null;

  await supabase
    .from("enrollment_access")
    .update({ last_seen_at: new Date().toISOString() })
    .eq("id", rij.id);

  return { dagId: rij.event_id, label: rij.label };
}
