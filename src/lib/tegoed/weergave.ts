/**
 * Pure hulpjes voor de CJP-pagina van de klant. Geen database en geen server,
 * zodat ze los te testen zijn.
 */
import type { CjpParkingRequestRow } from "@/lib/types/database";

/** Hoeveel grootboekregels de klant per keer ziet; "Meer laden" voegt er zoveel bij. */
export const HISTORIE_STAP = 25;
/** Een bovengrens per keer, zodat een aangepast adres de server niet laat zwoegen. */
export const HISTORIE_MAX = 1000;

/**
 * Het CJP-schoolnummer om het formulier mee te beginnen.
 *
 * Eerst wat bij de organisatie staat, dan het nummer uit de meest recente
 * aanvraag (ook als Skool Workshop die heeft ingevoerd), en pas daarna het
 * persoonlijke nummer van de contactpersoon. De klant kan het altijd nog
 * aanpassen; dat geldt dan alleen voor de nieuwe aanvraag.
 */
export function kiesCjpNummer(bronnen: {
  organisatie: string | null | undefined;
  laatsteAanvraag: string | null | undefined;
  profiel: string | null | undefined;
}): string {
  for (const kandidaat of [bronnen.organisatie, bronnen.laatsteAanvraag, bronnen.profiel]) {
    const schoon = kandidaat?.trim();
    if (schoon && schoon.length >= 3) return schoon;
  }
  return "";
}

/** Het CJP-nummer uit de meest recente aanvraag van deze locatie, afgewezen aanvragen niet meegeteld. */
export function laatsteCjpNummer(aanvragen: CjpParkingRequestRow[]): string | null {
  const bruikbaar = aanvragen
    .filter((a) => a.status !== "rejected" && a.cjp_school_number?.trim())
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  return bruikbaar[0]?.cjp_school_number.trim() ?? null;
}

