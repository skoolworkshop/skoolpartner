import type { Aanwezigheid } from "@/lib/inschrijving/cellen";
import type { LijstDeelnemer, LijstGegevens } from "@/lib/inschrijving/lijsten";

/** Zelfde regel als op de lijsten, hier los zodat de browser geen pdf-code meelaadt. */
function aanwezigheidVan(deelnemer: LijstDeelnemer, rondeId: string): Aanwezigheid | null {
  const rij = deelnemer.aanwezigheid?.[rondeId];
  return rij && rij.sessieId === deelnemer.keuzes[rondeId] ? rij.status : null;
}

/**
 * De digitale presentielijst, uitgerekend uit dezelfde gegevens als de
 * klassen- en workshoplijsten.
 *
 * WAT EEN WORKSHOPINDELING IS
 *
 *   Een workshop met een groepsnaam. "Workshop Graffiti" met "Groep 1" en
 *   "Workshop Graffiti" met "Groep 2" zijn twee indelingen met elk hun eigen
 *   docent en leerlingen, ook al heten ze hetzelfde. Een workshop zonder
 *   groepen is één indeling. In elke ronde hoort bij een indeling hooguit één
 *   uitvoering; samen zijn dat de rondes die achter één presentielink zitten.
 *
 *   Er is dus geen nieuw planningssysteem: de indeling is precies wat er nu
 *   al in het rooster staat.
 *
 * DIT REKENT ALLEEN
 *
 *   Geen database en geen klok. De tijd van nu wordt meegegeven, zodat dit
 *   met een verzonnen dag te testen is.
 */

export interface PresentieDeelnemer {
  id: string;
  naam: string;
  klas: string;
  status: Aanwezigheid | null;
}

export interface Telling {
  totaal: number;
  aanwezig: number;
  afwezig: number;
  open: number;
}

export interface PresentieRonde {
  rondeId: string;
  sessieId: string;
  /** Het rondenummer van de dag: 1, 2, 3, pauzes niet meegeteld. */
  nummer: number;
  label: string;
  tijd: string;
  begin: string;
  eind: string;
  workshop: string;
  ruimte: string | null;
  maximum: number;
  deelnemers: PresentieDeelnemer[];
  telling: Telling;
}

export type Stand = "volledig" | "gedeeltelijk" | "niet";

export interface PresentieIndeling {
  sleutel: string;
  workshopId: string;
  labelKey: string;
  /** Zoals hij op de lijsten staat: "Workshop Graffiti · Groep 1". */
  naam: string;
  rondes: PresentieRonde[];
  telling: Telling;
  stand: Stand;
}

/** De groepsnaam zoals de database hem vergelijkt: zonder spaties eromheen, in kleine letters. */
export function labelSleutel(label: string | null | undefined): string {
  return (label ?? "").trim().toLowerCase();
}

/** Een indeling als één tekst, voor in een adres of een formulier. */
export function indelingSleutel(workshopId: string, labelKey: string): string {
  return labelKey ? `${workshopId}~${encodeURIComponent(labelKey)}` : workshopId;
}

export function leesIndelingSleutel(sleutel: string): { workshopId: string; labelKey: string } | null {
  const [workshopId, label = ""] = sleutel.split("~");
  if (!/^[0-9a-f-]{36}$/i.test(workshopId ?? "")) return null;
  try {
    return { workshopId, labelKey: labelSleutel(decodeURIComponent(label)) };
  } catch {
    return null;
  }
}

/**
 * De sleutel uit een adres, ongeacht hoe vaak hij onderweg is gecodeerd.
 * Geeft de vaste vorm terug, of null als het geen indeling kan zijn.
 */
export function sleutelUitAdres(ruw: string): string | null {
  let waarde = ruw;
  for (let poging = 0; poging < 3 && /%[0-9a-f]{2}/i.test(waarde); poging += 1) {
    try {
      waarde = decodeURIComponent(waarde);
    } catch {
      break;
    }
  }
  const [workshopId, label = ""] = waarde.split("~");
  if (!/^[0-9a-f-]{36}$/i.test(workshopId ?? "")) return null;
  return indelingSleutel(workshopId, labelSleutel(label));
}

export function tel(deelnemers: { status: Aanwezigheid | null }[]): Telling {
  const aanwezig = deelnemers.filter((deelnemer) => deelnemer.status === "aanwezig").length;
  const afwezig = deelnemers.filter((deelnemer) => deelnemer.status === "afwezig").length;
  return { totaal: deelnemers.length, aanwezig, afwezig, open: deelnemers.length - aanwezig - afwezig };
}

/** Volledig als iedereen is afgetekend, niet als nog niemand is afgetekend. */
export function standVan(telling: Telling): Stand {
  if (telling.totaal > 0 && telling.open === 0) return "volledig";
  if (telling.aanwezig + telling.afwezig === 0) return "niet";
  return "gedeeltelijk";
}

function telOp(tellingen: Telling[]): Telling {
  return tellingen.reduce(
    (som, t) => ({
      totaal: som.totaal + t.totaal,
      aanwezig: som.aanwezig + t.aanwezig,
      afwezig: som.afwezig + t.afwezig,
      open: som.open + t.open,
    }),
    { totaal: 0, aanwezig: 0, afwezig: 0, open: 0 },
  );
}

function workshopNaam(uitvoering: LijstGegevens["uitvoeringen"][number]): string {
  return uitvoering.label ? `${uitvoering.workshopNaam} · ${uitvoering.label}` : uitvoering.workshopNaam;
}

/** Alle workshopindelingen van een dag, op naam en dan groep. */
export function presentieIndelingen(gegevens: LijstGegevens): PresentieIndeling[] {
  const echteRondes = gegevens.rondes.filter((ronde) => !ronde.pauze);
  const rondeVolgorde = new Map(echteRondes.map((ronde, index) => [ronde.id, index]));

  // Per uitvoering de leerlingen die erin zitten, met hun aanwezigheid in die ronde.
  const perSessie = new Map<string, PresentieDeelnemer[]>();
  for (const deelnemer of gegevens.deelnemers) {
    if (deelnemer.vrijgesteld) continue;
    for (const [rondeId, sessieId] of Object.entries(deelnemer.keuzes)) {
      const lijst = perSessie.get(sessieId) ?? [];
      lijst.push({
        id: deelnemer.id,
        naam: deelnemer.naam,
        klas: deelnemer.groepNaam,
        status: aanwezigheidVan(deelnemer, rondeId),
      });
      perSessie.set(sessieId, lijst);
    }
  }

  const indelingen = new Map<string, PresentieIndeling>();
  for (const uitvoering of gegevens.uitvoeringen) {
    if (!uitvoering.workshopId) continue;
    const ronde = echteRondes.find((kandidaat) => kandidaat.id === uitvoering.rondeId);
    if (!ronde) continue;

    const labelKey = labelSleutel(uitvoering.label);
    const sleutel = indelingSleutel(uitvoering.workshopId, labelKey);
    const deelnemers = (perSessie.get(uitvoering.id) ?? []).sort(
      (a, b) => a.naam.localeCompare(b.naam, "nl") || a.klas.localeCompare(b.klas, "nl", { numeric: true }),
    );

    const indeling = indelingen.get(sleutel) ?? {
      sleutel,
      workshopId: uitvoering.workshopId,
      labelKey,
      naam: workshopNaam(uitvoering),
      rondes: [],
      telling: { totaal: 0, aanwezig: 0, afwezig: 0, open: 0 },
      stand: "niet" as Stand,
    };
    indeling.rondes.push({
      rondeId: ronde.id,
      sessieId: uitvoering.id,
      nummer: (rondeVolgorde.get(ronde.id) ?? 0) + 1,
      label: ronde.label,
      tijd: ronde.tijd,
      begin: ronde.begin ?? "",
      eind: ronde.eind ?? "",
      workshop: workshopNaam(uitvoering),
      ruimte: uitvoering.ruimte,
      maximum: uitvoering.maximum,
      deelnemers,
      telling: tel(deelnemers),
    });
    indelingen.set(sleutel, indeling);
  }

  return [...indelingen.values()]
    .map((indeling) => {
      const rondes = indeling.rondes.sort((a, b) => a.nummer - b.nummer);
      const telling = telOp(rondes.map((ronde) => ronde.telling));
      return { ...indeling, rondes, telling, stand: standVan(telling) };
    })
    .sort((a, b) => a.naam.localeCompare(b.naam, "nl", { numeric: true }));
}

/** Waar een ronde staat ten opzichte van nu. */
export type Fase = "straks" | "bezig" | "voorbij";

/**
 * Is de ronde bezig, moet hij nog beginnen of is hij voorbij? Op een andere
 * dag dan de activiteit is alles straks of voorbij.
 *
 * nu is de datum en tijd in Nederland, als "jjjj-mm-dd" en "uu:mm".
 */
export function faseVan(ronde: { begin: string; eind: string }, datum: string, nu: { datum: string; tijd: string }): Fase {
  if (nu.datum < datum) return "straks";
  if (nu.datum > datum) return "voorbij";
  if (ronde.begin && nu.tijd < ronde.begin) return "straks";
  if (ronde.eind && nu.tijd >= ronde.eind) return "voorbij";
  return "bezig";
}

/** De ronde waarmee de lijst opent: die nu bezig is, anders de eerste die nog niet af is. */
export function startRonde(
  rondes: PresentieRonde[],
  datum: string,
  nu: { datum: string; tijd: string },
): number {
  const bezig = rondes.findIndex((ronde) => faseVan(ronde, datum, nu) === "bezig");
  if (bezig >= 0) return bezig;
  const straks = rondes.findIndex((ronde) => faseVan(ronde, datum, nu) === "straks");
  if (straks >= 0 && nu.datum === datum) return straks;
  const nietAf = rondes.findIndex((ronde) => ronde.telling.open > 0);
  return nietAf >= 0 ? nietAf : 0;
}

/** Datum en tijd in Nederland, los van de tijdzone van de server. */
export function nuInNederland(moment: Date = new Date()): { datum: string; tijd: string } {
  const delen = new Intl.DateTimeFormat("nl-NL", {
    timeZone: "Europe/Amsterdam",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(moment);
  const deel = (type: string) => delen.find((stuk) => stuk.type === type)?.value ?? "00";
  return { datum: `${deel("year")}-${deel("month")}-${deel("day")}`, tijd: `${deel("hour")}:${deel("minute")}` };
}
