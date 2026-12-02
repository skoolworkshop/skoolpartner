/**
 * Bij welke schoollocatie hoort deze factuur of boeking?
 *
 * MEERDERE WEGEN, EEN BESLISSING
 *
 *   Een factuur gaat lang niet altijd naar het adres van de contactpersoon.
 *   Bij een overkoepelende stichting staat er facturen@ of administratie@
 *   op, en soms heeft iemand zich met een ander adres aangemeld dan waarop
 *   wij hem kennen. Daarom kijken we naar alles wat er is:
 *
 *     handmatige koppeling met het Moneybird-contact        100
 *     e-mailadres van de contactpersoon op dit stuk          90
 *     postcode en huisnummer                                 70
 *     algemeen e-mailadres of een andere contactpersoon      60
 *     volledige naam van de contactpersoon                   50
 *     schoolnaam, precies gelijk                             40
 *     schoolnaam, de een bevat de ander                      30
 *     plaats                                                 10
 *
 *   Een locatie komt in aanmerking vanaf 60 punten. Een naam alleen is dus
 *   nooit genoeg, maar naam van de school plus naam van de contactpersoon wel.
 *
 * GEEN GOKWERK
 *
 *   Komen er twee locaties in aanmerking, dan moet de beste duidelijk beter
 *   zijn: minstens 30 punten verschil. Anders is het twijfel, en dan beslist
 *   een mens. Een e-maildomein telt nooit mee: verschillende locaties van
 *   hetzelfde bestuur delen vaak een domein.
 */

export interface KandidaatLocatie {
  id: string;
  naam: string;
  postcode: string | null;
  huisnummer: string | null;
  plaats: string | null;
  /** Geverifieerde contactpersonen en actieve leden. */
  emails: string[];
  /** Volledige namen van contactpersonen en leden. */
  personen: string[];
  /** Handmatig gekoppelde Moneybird-contacten. */
  moneybirdContacten: string[];
}

export interface Bewijs {
  moneybirdContactId?: string | null;
  /** Het persoonlijke adres van de contactpersoon op dit stuk. */
  sterkeEmails?: (string | null | undefined)[];
  /** Algemene adressen of andere contactpersonen bij dezelfde klant. */
  zwakkeEmails?: (string | null | undefined)[];
  personen?: (string | null | undefined)[];
  organisatieNamen?: (string | null | undefined)[];
  adressen?: { postcode: string | null | undefined; huisnummer: string | null | undefined }[];
  plaatsen?: (string | null | undefined)[];
}

export type Herkenning =
  | { soort: "gevonden"; organisatieId: string; score: number; redenen: string[] }
  | { soort: "twijfel"; organisaties: string[]; redenen: string[] }
  | { soort: "geen"; suggestie: string | null; suggestieScore: number; redenen: string[] };

export const DREMPEL = 60;
export const MARGE = 30;

export function normaliseer(waarde: string | null | undefined): string {
  return (waarde ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[​-‍﻿]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function normaliseerEmail(waarde: string | null | undefined): string {
  return (waarde ?? "").trim().toLowerCase();
}

export function normaliseerPostcode(waarde: string | null | undefined): string {
  return (waarde ?? "").replace(/\s+/g, "").toUpperCase();
}

/** Alleen het getal: "58", "58A" en "58-2" zijn voor de vergelijking allemaal 58. */
export function normaliseerHuisnummer(waarde: string | null | undefined): string {
  return (waarde ?? "").match(/\d+/)?.[0] ?? "";
}

/** Bevat de ene naam de andere, als hele woorden? Korte namen tellen niet. */
function naamBevat(a: string, b: string): boolean {
  const [kort, lang] = a.length <= b.length ? [a, b] : [b, a];
  if (kort.length < 5) return false;
  return ` ${lang} `.includes(` ${kort} `);
}

function uniek<T>(lijst: T[]): T[] {
  return [...new Set(lijst)];
}

export function scoreVoor(
  bewijs: Bewijs,
  kandidaat: KandidaatLocatie
): { score: number; redenen: string[] } {
  let score = 0;
  const redenen: string[] = [];

  const contactId = bewijs.moneybirdContactId ? String(bewijs.moneybirdContactId) : null;
  if (contactId && kandidaat.moneybirdContacten.map(String).includes(contactId)) {
    score += 100;
    redenen.push("gekoppeld Moneybird-contact");
  }

  const eigenEmails = new Set(kandidaat.emails.map(normaliseerEmail).filter(Boolean));
  const sterk = uniek((bewijs.sterkeEmails ?? []).map(normaliseerEmail).filter(Boolean));
  const zwak = uniek((bewijs.zwakkeEmails ?? []).map(normaliseerEmail).filter(Boolean));
  if (sterk.some((email) => eigenEmails.has(email))) {
    score += 90;
    redenen.push("e-mailadres van de contactpersoon");
  } else if (zwak.some((email) => eigenEmails.has(email))) {
    score += 60;
    redenen.push("e-mailadres bij dezelfde klant");
  }

  const postcode = normaliseerPostcode(kandidaat.postcode);
  const huisnummer = normaliseerHuisnummer(kandidaat.huisnummer);
  if (
    postcode &&
    huisnummer &&
    (bewijs.adressen ?? []).some(
      (adres) =>
        normaliseerPostcode(adres.postcode) === postcode &&
        normaliseerHuisnummer(adres.huisnummer) === huisnummer
    )
  ) {
    score += 70;
    redenen.push("postcode en huisnummer");
  }

  const eigenPersonen = new Set(kandidaat.personen.map(normaliseer).filter((naam) => naam.includes(" ")));
  if ((bewijs.personen ?? []).map(normaliseer).some((naam) => eigenPersonen.has(naam))) {
    score += 50;
    redenen.push("naam van de contactpersoon");
  }

  const schoolnaam = normaliseer(kandidaat.naam);
  const namen = (bewijs.organisatieNamen ?? []).map(normaliseer).filter(Boolean);
  if (schoolnaam && namen.some((naam) => naam === schoolnaam)) {
    score += 40;
    redenen.push("schoolnaam");
  } else if (schoolnaam && namen.some((naam) => naamBevat(naam, schoolnaam))) {
    score += 30;
    redenen.push("schoolnaam (deels)");
  }

  const plaats = normaliseer(kandidaat.plaats);
  if (plaats.length >= 3 && (bewijs.plaatsen ?? []).map(normaliseer).some((p) => p === plaats)) {
    score += 10;
    redenen.push("plaats");
  }

  return { score, redenen };
}

export function herkenLocatie(bewijs: Bewijs, kandidaten: KandidaatLocatie[]): Herkenning {
  const scores = kandidaten
    .map((kandidaat) => ({ kandidaat, ...scoreVoor(bewijs, kandidaat) }))
    .filter((rij) => rij.score > 0)
    .sort((a, b) => b.score - a.score);

  const geschikt = scores.filter((rij) => rij.score >= DREMPEL);

  if (geschikt.length === 0) {
    return {
      soort: "geen",
      suggestie: scores[0]?.kandidaat.id ?? null,
      suggestieScore: scores[0]?.score ?? 0,
      redenen: scores[0]
        ? [`Niet zeker genoeg: alleen ${scores[0].redenen.join(", ")} komt overeen`]
        : ["Geen enkele schoollocatie komt overeen"],
    };
  }

  const [beste, tweede] = geschikt;
  if (!tweede || beste.score - tweede.score >= MARGE) {
    return {
      soort: "gevonden",
      organisatieId: beste.kandidaat.id,
      score: beste.score,
      redenen: beste.redenen,
    };
  }

  return {
    soort: "twijfel",
    organisaties: geschikt.map((rij) => rij.kandidaat.id),
    redenen: ["Meerdere schoollocaties komen even goed overeen"],
  };
}

/**
 * Haalt postcode en huisnummer uit een vrije adresregel, bijvoorbeeld
 * "Sportlaan 8, 5671 GR Nuenen". Geeft niets terug als het niet eenduidig is.
 */
export function adresUitTekst(tekst: string | null | undefined): {
  postcode: string | null;
  huisnummer: string | null;
  plaats: string | null;
} {
  const waarde = (tekst ?? "").replace(/[​-‍﻿]/g, "");
  const postcode = waarde.match(/\b(\d{4})\s?([A-Za-z]{2})\b/);
  const huisnummer = waarde.match(/[A-Za-zÀ-ÿ.'-]+\s+(\d{1,5})(?:\s?[A-Za-z]{1,2}\b|[-/]\d+)?\s*(?:,|\n|$|\s+\d{4}\s?[A-Za-z]{2})/);
  const plaats = postcode
    ? waarde.slice((postcode.index ?? 0) + postcode[0].length).match(/^\s*([A-Za-zÀ-ÿ' -]{2,40})/)?.[1]?.trim() ?? null
    : null;
  return {
    postcode: postcode ? `${postcode[1]}${postcode[2].toUpperCase()}` : null,
    huisnummer: huisnummer?.[1] ?? null,
    plaats: plaats || null,
  };
}
