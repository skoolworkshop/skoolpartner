/**
 * De automatische processen van SkoolPartner en hoe we beoordelen of ze goed
 * draaien. Los van de database, zodat het te testen is.
 *
 * De tijden komen uit vercel.json (UTC). Vercel start een dagelijkse taak
 * ergens binnen het opgegeven uur, dus een taak die 26 uur niet liep, is
 * echt een keer overgeslagen.
 */

export type ProcesSleutel = "sync" | "verval-punten" | "opruimen-resultaten" | "opruimen-inschrijvingen";

export interface Proces {
  sleutel: ProcesSleutel | "moneybird-webhook";
  naam: string;
  schema: string;
  /** Na zoveel uur zonder uitvoering is de taak gemist. Leeg: geen vaste planning. */
  maxUren: number | null;
}

export const PROCESSEN: (Proces & { sleutel: ProcesSleutel; maxUren: number })[] = [
  { sleutel: "sync", naam: "Gmail- en Moneybird-synchronisatie", schema: "Elke dag rond 06:00 (zomertijd 07:00)", maxUren: 26 },
  { sleutel: "verval-punten", naam: "SkoolPoints laten vervallen", schema: "Elke dag rond 04:00 (zomertijd 05:00)", maxUren: 26 },
  { sleutel: "opruimen-resultaten", naam: "Workshopresultaten opruimen", schema: "Elke dag rond 05:00 (zomertijd 06:00)", maxUren: 26 },
  { sleutel: "opruimen-inschrijvingen", naam: "Leerlinggegevens opruimen", schema: "Elke dag rond 05:30 (zomertijd 06:30)", maxUren: 26 },
];

export type Oordeel = "ok" | "mislukt" | "gemist" | "nooit" | "bezig";

export interface ProcesStand extends Proces {
  laatsteUitvoering: string | null;
  laatsteSucces: string | null;
  laatsteFout: string | null;
  laatsteFoutOp: string | null;
  aantal: number | null;
  oordeel: Oordeel;
}

/**
 * Sinds wanneer de bewaking draait. Een taak die vanaf dat moment nog nooit
 * heeft gedraaid, telt na zijn termijn als gemist. Zonder dit ijkpunt zou een
 * taak die helemaal nooit start eeuwig op "nog niet gedraaid" blijven staan,
 * en zou de externe controle dat niet opmerken.
 */
export const BEWAKING_ACTIEF_SINDS = "2026-12-15T16:00:00Z";

export function beoordeelProces(
  rij: { status: string | null; laatsteUitvoering: string | null; laatsteSucces: string | null; laatsteFoutOp: string | null },
  maxUren: number,
  nu: Date,
  actiefSinds: string = BEWAKING_ACTIEF_SINDS,
): Oordeel {
  if (!rij.laatsteUitvoering) {
    const urenSindsStart = (nu.getTime() - new Date(actiefSinds).getTime()) / 3600_000;
    return urenSindsStart > maxUren ? "gemist" : "nooit";
  }
  const urenGeleden = (nu.getTime() - new Date(rij.laatsteUitvoering).getTime()) / 3600_000;
  if (urenGeleden > maxUren) return "gemist";
  if (rij.status === "running") {
    // Een taak die na een uur nog op "bezig" staat, is halverwege gestopt.
    return urenGeleden > 1 ? "mislukt" : "bezig";
  }
  if (rij.status === "error") return "mislukt";
  return "ok";
}

export function processenInOrde(standen: { oordeel: Oordeel }[]): boolean {
  return standen.every((stand) => stand.oordeel === "ok" || stand.oordeel === "bezig");
}
