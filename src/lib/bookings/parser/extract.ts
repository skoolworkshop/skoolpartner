import type { ExtractedBooking } from "./types";

/**
 * Deterministische extractie uit de tekst van een bevestigingsmail.
 *
 * Er wordt bewust géén AI gebruikt. Elk veld komt uit een expliciet patroon.
 * Kan een veld niet met zekerheid worden bepaald, dan blijft het null en gaat
 * de boeking naar de wachtrij "Controle nodig".
 */

const DUTCH_MONTHS: Record<string, number> = {
  januari: 1, jan: 1,
  februari: 2, feb: 2,
  maart: 3, mrt: 3,
  april: 4, apr: 4,
  mei: 5,
  juni: 6, jun: 6,
  juli: 7, jul: 7,
  augustus: 8, aug: 8,
  september: 9, sep: 9, sept: 9,
  oktober: 10, okt: 10,
  november: 11, nov: 11,
  december: 12, dec: 12,
};

/** Zoekt de waarde achter een label, bijvoorbeeld "Workshop: Graffiti". */
export function labelledValue(text: string, labels: string[]): string | null {
  for (const label of labels) {
    const pattern = new RegExp(
      `^[\\t \\u00a0]*${label}[\\t \\u00a0]*[:\\-–][\\t \\u00a0]*(.+)$`,
      "im"
    );
    const match = text.match(pattern);
    if (match) {
      const value = match[1].trim().replace(/\s{2,}/g, " ");
      if (value && value.length > 0 && !/^[-–—]+$/.test(value)) return value;
    }
  }
  return null;
}

export function parseDutchDate(value: string | null): string | null {
  if (!value) return null;

  // 12-03-2026 of 12/03/2026
  const numeric = value.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\b/);
  if (numeric) {
    const [, d, m, y] = numeric;
    return toIsoDate(Number(y), Number(m), Number(d));
  }

  // 2026-03-12
  const iso = value.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) return toIsoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  // 12 maart 2026 (eventueel voorafgegaan door een weekdag)
  const textual = value.match(/\b(\d{1,2})\s+([a-zA-Zé]+)\s+(\d{4})\b/);
  if (textual) {
    const month = DUTCH_MONTHS[textual[2].toLowerCase()];
    if (month) return toIsoDate(Number(textual[3]), month, Number(textual[1]));
  }

  return null;
}

function toIsoDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year.toString().padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function parseTimeRange(value: string | null): { start: string | null; end: string | null } {
  if (!value) return { start: null, end: null };
  const range = value.match(/\b(\d{1,2})[:.](\d{2})\s*(?:-|–|—|tot|t\/m)\s*(\d{1,2})[:.](\d{2})\b/);
  if (range) {
    return {
      start: normalizeTime(range[1], range[2]),
      end: normalizeTime(range[3], range[4]),
    };
  }
  const single = value.match(/\b(\d{1,2})[:.](\d{2})\b/);
  if (single) return { start: normalizeTime(single[1], single[2]), end: null };
  return { start: null, end: null };
}

function normalizeTime(hour: string, minute: string): string | null {
  const h = Number(hour);
  const m = Number(minute);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function minutesBetween(start: string | null, end: string | null): number | null {
  if (!start || !end) return null;
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  const diff = eh * 60 + em - (sh * 60 + sm);
  return diff > 0 ? diff : null;
}

/** "90 minuten", "1,5 uur", "2 uur", "90 min per workshop" */
export function parseDuration(value: string | null): number | null {
  if (!value) return null;

  const minutes = value.match(/\b(\d{2,3})\s*(?:min|minuten|minuut)\b/i);
  if (minutes) return Number(minutes[1]);

  const hours = value.match(/\b(\d{1,2})(?:[.,](\d{1,2}))?\s*(?:uur|u\b|uren)/i);
  if (hours) {
    const whole = Number(hours[1]);
    const fraction = hours[2] ? Number(`0.${hours[2]}`) : 0;
    const total = Math.round((whole + fraction) * 60);
    return total > 0 ? total : null;
  }

  return null;
}

export function parseCount(value: string | null): number | null {
  if (!value) return null;
  const digits = value.match(/\b(\d{1,3})\b/);
  if (digits) {
    const parsed = Number(digits[1]);
    return parsed > 0 ? parsed : null;
  }
  const words: Record<string, number> = {
    een: 1, één: 1, twee: 2, drie: 3, vier: 4, vijf: 5,
    zes: 6, zeven: 7, acht: 8, negen: 9, tien: 10,
  };
  const word = value.toLowerCase().match(/\b(een|één|twee|drie|vier|vijf|zes|zeven|acht|negen|tien)\b/);
  return word ? words[word[1]] : null;
}

const REFERENCE_PATTERNS = [
  /\b(SW-\d{4}-\d{3,6})\b/i,
  /\b(BOEK-\d{4,10})\b/i,
  /boekingsnummer[:\s]+([A-Z0-9-]{4,20})/i,
  /boekingsreferentie[:\s]+([A-Z0-9-]{4,20})/i,
  /referentie[:\s]+([A-Z0-9-]{4,20})/i,
];

export function extractReference(text: string): string | null {
  for (const pattern of REFERENCE_PATTERNS) {
    const match = text.match(pattern);
    if (match) return match[1].toUpperCase();
  }
  return null;
}

const EMAIL_PATTERN = /[\w.+-]+@[\w-]+\.[\w.-]+/;

/**
 * De standaard bevestigingsmail van Skool Workshop.
 *
 * Die heeft een vaste opbouw: "Naam workshop(s):", "Tijdstip workshop:",
 * "Aantal workshoprondes:", een blok "Locatie", een regel "Opdrachtgever:" en
 * een "Tijdschema" met per ronde een begin- en eindtijd. Uit dat tijdschema
 * halen we het aantal rondes en de duur per ronde.
 */
/** Eén regel uit het tijdschema, bijvoorbeeld "10:00u-11:00u Workshopronde 1 (4x Workshop Theatersport)". */
export interface SchemaRegel {
  start: string | null;
  eind: string | null;
  tekst: string;
  /** Alleen bij een workshopronde: welke workshops, en hoe vaak tegelijk. */
  workshops: { aantal: number; naam: string }[] | null;
}

/** Het tijdschema van één groep. Bij één groep is de naam leeg. */
export interface SchemaGroep {
  groep: string | null;
  regels: SchemaRegel[];
}

export interface SjabloonGegevens {
  workshopName: string | null;
  /** Het soort dag uit het onderwerp, zoals "Introductiedag" of "Workshop Graffiti". */
  dagSoort: string | null;
  programma: SchemaGroep[];
  workshopNamen: string[];
  date: string | null;
  organizationName: string | null;
  contactName: string | null;
  location: string | null;
  participants: number | null;
  workshopCount: number | null;
  minutesPerWorkshop: number | null;
  rondesVerschillen: boolean;
  startTime: string | null;
  endTime: string | null;
}

/**
 * Maakt de tekst van een mail klaar om te lezen: gewone regeleinden, geen
 * onzichtbare tekens, en geen sterretjes. De platte-tekstversie van een mail
 * zet vetgedrukte woorden tussen sterretjes, zoals "*Naam workshop(s):*".
 */
export function leesbareTekst(tekst: string): string {
  return tekst
    .replace(/\r\n/g, "\n")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .replace(/\*/g, "");
}

export function isSkoolSjabloon(text: string): boolean {
  // "Tijdschema" kan ook "Tijdschema 4VWO" zijn: één schema per groep.
  return /naam workshop\(s\)\s*:/i.test(text) && /^\s*tijdschema\b/im.test(text);
}

/** Het blok onder een kopregel zoals "Locatie", tot de volgende kopregel. */
function blokOnder(regels: string[], kop: string, stopKoppen: string[]): string[] {
  const begin = regels.findIndex((regel) => regel.trim().toLowerCase() === kop);
  if (begin === -1) return [];
  const blok: string[] = [];
  for (const regel of regels.slice(begin + 1)) {
    const schoon = regel.trim();
    const klein = schoon.toLowerCase();
    if (stopKoppen.some((stop) => klein === stop || klein.startsWith(`${stop} `))) break;
    if (schoon) blok.push(schoon);
  }
  return blok;
}

/** "4x Workshop Theatersport, 1x Workshop Graffiti" of "Vloggen". */
function workshopsInRonde(tekst: string): { aantal: number; naam: string }[] {
  return tekst
    .split(/\s*,\s*/)
    .map((deel) => deel.trim())
    .filter(Boolean)
    .map((deel) => {
      const met = deel.match(/^(\d{1,2})\s*x\s+(.+)$/i);
      return met ? { aantal: Number(met[1]), naam: met[2].trim() } : { aantal: 1, naam: deel };
    });
}

/**
 * De tijdschema's uit de mail, per groep. Een kop als "Tijdschema 4VWO" begint
 * een nieuwe groep; daaronder staan regels met een tijd ervoor.
 */
export function leesProgramma(regels: string[]): SchemaGroep[] {
  const groepen: SchemaGroep[] = [];
  let huidige: SchemaGroep | null = null;

  for (const ruw of regels) {
    const regel = ruw.trim();
    if (!regel) continue;

    const kop = regel.match(/^tijdschema\b\s*(.*)$/i);
    if (kop) {
      huidige = { groep: kop[1]?.trim() || null, regels: [] };
      groepen.push(huidige);
      continue;
    }
    if (!huidige) continue;

    const tijd = regel.match(/^(\d{1,2}[:.]\d{2})\s*u?(?:\s*[-–]\s*(\d{1,2}[:.]\d{2})\s*u?)?\s+(.+)$/i);
    if (!tijd) {
      // Een nieuwe kop zonder tijd, zoals "Benodigdheden": het schema is klaar.
      huidige = null;
      continue;
    }

    const tekst = tijd[3].trim();
    const ronde = tekst.match(/^workshopronde\b[^(]*(?:\((.+)\))?/i);
    huidige.regels.push({
      start: parseTimeRange(tijd[1]).start,
      eind: tijd[2] ? parseTimeRange(tijd[2]).start : null,
      tekst,
      workshops: ronde ? (ronde[1] ? workshopsInRonde(ronde[1]) : []) : null,
    });
  }

  return groepen.filter((groep) => groep.regels.length > 0);
}

/**
 * Alle workshops van de dag, uit de opsomming en uit het tijdschema, zonder
 * dubbelingen. Een typefout als "Carribbean" valt weg tegen "Caribbean".
 */
export function losseWorkshops(sjabloon: Pick<SjabloonGegevens, "workshopNamen" | "programma">): string[] {
  const kandidaten = [
    ...sjabloon.workshopNamen,
    ...sjabloon.programma.flatMap((groep) => groep.regels.flatMap((regel) => regel.workshops ?? []).map((w) => w.naam)),
  ];
  const gezien = new Map<string, string>();
  for (const naam of kandidaten) {
    const sleutel = vergelijkNaam(naam);
    if (sleutel && !gezien.has(sleutel)) gezien.set(sleutel, naam.trim());
  }
  return [...gezien.values()];
}

/** Voor het vergelijken van workshopnamen: kleine letters, zonder "workshop" en dubbele letters. */
export function vergelijkNaam(naam: string): string {
  return naam
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/^\s*workshops?\s+/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/([a-z])\1+/g, "$1")
    .trim();
}

export function extractSkoolSjabloon(tekst: string, subject: string | null): SjabloonGegevens {
  const regels = tekst.split("\n");

  const workshopName = labelledValue(tekst, ["naam workshop\\(s\\)", "naam workshops?"]);
  const workshopNamen = (workshopName ?? "")
    .split(/\s*(?:&|,|\s+en\s+)\s*/i)
    .map((naam) => naam.trim())
    .filter(Boolean);

  // Regels kunnen midden in een zin zijn afgebroken; voor de openingszin
  // plakken we ze aan elkaar.
  const doorlopend = tekst.replace(/\s*\n\s*/g, " ");
  const zin = doorlopend.match(/geboekte workshops?\s+op\s+(\d{1,2}-\d{1,2}-\d{4})\s+bij\s+(.+?)\.\s+hieronder/i);
  const date = parseDutchDate(zin?.[1] ?? null) ?? parseDutchDate(subject?.match(/\bop\s+(\d{1,2}-\d{1,2}-\d{4})/i)?.[1] ?? null);

  const locatie = blokOnder(regels, "locatie", ["contact", "tijdschema", "benodigdheden", "financiën", "financien"]);
  // Staat de schoolnaam onder Locatie twee keer, dan één keer tonen.
  const location = [...new Set(locatie)].join(", ") || null;

  const opdrachtgever = labelledValue(tekst, ["opdrachtgever"]);
  const contactName = opdrachtgever?.split(",")[0]?.replace(/[\d+()-]/g, "").trim() || null;

  /*
    Elke regel "10:00u-11:00u Workshopronde 1 (...)" is een ronde. Lopen er
    workshops tegelijk, dan staat dat erachter: "(4x Workshop Theatersport)"
    of "(1x Workshop Graffiti, 2x Workshop Rap)". Elke workshop telt dan
    apart. Bij een introductiedag met meerdere groepen staan er meerdere
    tijdschema's onder elkaar, en die tellen allemaal mee.
  */
  const rondes = [...tekst.matchAll(/(\d{1,2}[:.]\d{2})\s*u?\s*[-–]\s*(\d{1,2}[:.]\d{2})\s*u?\s+workshopronde([^\n]*)/gi)]
    .map((treffer) => {
      const tijd = parseTimeRange(`${treffer[1]}-${treffer[2]}`);
      const aantallen = [...(treffer[3] ?? "").matchAll(/\b(\d{1,2})\s*x\b/gi)].map((a) => Number(a[1]));
      const workshops = aantallen.length ? aantallen.reduce((som, n) => som + n, 0) : 1;
      return { ...tijd, duur: minutesBetween(tijd.start, tijd.end), workshops };
    })
    .filter((ronde) => ronde.duur && ronde.workshops > 0);

  const aantalWorkshops = rondes.reduce((som, ronde) => som + ronde.workshops, 0);
  const rondesVerschillen = new Set(rondes.map((ronde) => ronde.duur)).size > 1;
  const minutesPerWorkshop = aantalWorkshops
    ? Math.round(rondes.reduce((som, ronde) => som + (ronde.duur as number) * ronde.workshops, 0) / aantalWorkshops)
    : null;
  const starttijden = rondes.map((ronde) => ronde.start).filter(Boolean).sort();
  const eindtijden = rondes.map((ronde) => ronde.end).filter(Boolean).sort();

  // De naam van de boeking: het soort dag uit het onderwerp en de school,
  // zoals "Introductiedag - Metis Montessori Lyceum". Datum en plaats staan
  // al ergens anders, die laten we weg.
  const ruweDag = subject?.match(/^\s*bevestiging\s+(.+?)\s+op\s/i)?.[1]?.trim() ?? null;
  const dagSoort = ruweDag ? ruweDag.charAt(0).toUpperCase() + ruweDag.slice(1) : null;
  const school = zin?.[2]?.trim() ?? locatie[0] ?? null;
  const naamMetDag = dagSoort && school ? `${dagSoort} - ${school}` : dagSoort ?? workshopName;

  return {
    workshopName: naamMetDag,
    dagSoort,
    programma: leesProgramma(regels),
    workshopNamen,
    date,
    organizationName: zin?.[2]?.trim() ?? locatie[0] ?? null,
    contactName,
    location,
    participants: parseCount(labelledValue(tekst, ["aantal personen", "aantal deelnemers"])),
    workshopCount: aantalWorkshops || parseCount(labelledValue(tekst, ["aantal workshoprondes"])),
    minutesPerWorkshop,
    rondesVerschillen,
    startTime: starttijden[0] ?? parseTimeRange(labelledValue(tekst, ["tijdstip workshop"])).start,
    endTime: eindtijden.at(-1) ?? null,
  };
}

export function extractBooking(bodyText: string, subject: string | null): ExtractedBooking {
  const text = leesbareTekst(bodyText);

  if (isSkoolSjabloon(text)) {
    const sjabloon = extractSkoolSjabloon(text, subject);
    return {
      organizationName: sjabloon.organizationName,
      contactName: sjabloon.contactName,
      contactEmail: null,
      workshopName: sjabloon.workshopName?.slice(0, 120) ?? null,
      workshopCount: sjabloon.workshopCount,
      minutesPerWorkshop: sjabloon.minutesPerWorkshop,
      date: sjabloon.date,
      startTime: sjabloon.startTime,
      endTime: sjabloon.endTime,
      location: sjabloon.location?.slice(0, 200) ?? null,
      participants: sjabloon.participants,
      reference: extractReference(text) ?? (subject ? extractReference(subject) : null),
      workshops: losseWorkshops(sjabloon),
    };
  }

  const organizationName = labelledValue(text, [
    "organisatie", "school", "bedrijf", "opdrachtgever", "klant", "instelling",
  ]);
  const contactName = labelledValue(text, ["contactpersoon", "contact", "t\\.a\\.v\\."]);
  const contactRaw = labelledValue(text, ["e-mail", "email", "mailadres", "e-mailadres"]);
  const contactEmail = contactRaw?.match(EMAIL_PATTERN)?.[0]?.toLowerCase() ?? null;

  const workshopName =
    labelledValue(text, ["workshop", "workshops", "activiteit", "programma"]) ??
    (subject ? subject.replace(/^\s*(bevestiging|boekingsbevestiging)\s*[:\-–]\s*/i, "").trim() || null : null);

  const countRaw = labelledValue(text, [
    "aantal workshops", "aantal rondes", "aantal groepen", "aantal",
  ]);
  const durationRaw = labelledValue(text, [
    "duur", "duur per workshop", "workshopduur", "lengte",
  ]);
  const dateRaw = labelledValue(text, ["datum", "workshopdatum", "dag"]);
  const timeRaw = labelledValue(text, ["tijd", "tijden", "tijdstip", "van", "starttijd"]);
  const locationRaw = labelledValue(text, ["locatie", "adres", "plaats", "waar"]);
  const participantsRaw = labelledValue(text, [
    "aantal deelnemers", "deelnemers", "leerlingen", "aantal leerlingen",
  ]);

  const times = parseTimeRange(timeRaw ?? text.match(/\b\d{1,2}[:.]\d{2}\s*(?:-|–|tot)\s*\d{1,2}[:.]\d{2}\b/)?.[0] ?? null);

  let workshopCount = parseCount(countRaw);
  let minutesPerWorkshop = parseDuration(durationRaw);

  // Combinatie in één regel, bijvoorbeeld "4 x 90 minuten".
  const combined = text.match(/\b(\d{1,2})\s*(?:x|×)\s*(\d{2,3})\s*(?:min|minuten)\b/i);
  if (combined) {
    workshopCount = workshopCount ?? Number(combined[1]);
    minutesPerWorkshop = minutesPerWorkshop ?? Number(combined[2]);
  }

  return {
    organizationName,
    contactName,
    contactEmail,
    workshopName: workshopName?.slice(0, 120) ?? null,
    workshopCount,
    minutesPerWorkshop,
    date: parseDutchDate(dateRaw) ?? parseDutchDate(text.split("\n").find((l) => /datum/i.test(l)) ?? null),
    startTime: times.start,
    endTime: times.end,
    location: locationRaw?.slice(0, 200) ?? null,
    participants: parseCount(participantsRaw),
    reference: extractReference(text) ?? (subject ? extractReference(subject) : null),
  };
}
