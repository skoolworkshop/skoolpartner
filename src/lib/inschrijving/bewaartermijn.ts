/**
 * Hoe lang we leerlinggegevens bewaren.
 *
 * TOT DE DAG VOORBIJ IS
 *
 *   De nacht na de cultuurdag gaan de namen, de klassen, de e-mailadressen,
 *   de codes en de gemaakte keuzes weg. Wat blijft staan is de dag zelf met
 *   zijn rooster en workshops, want dat is ons eigen werk en er staat geen
 *   kind in.
 *
 * GEEN EIGEN DATUM MEER PER DAG
 *
 *   Vroeger kon je per dag een andere bewaardatum zetten. Dat veld is weg en
 *   een oude datum in de database telt niet meer: voor elke dag geldt
 *   hetzelfde. Zo is er nooit een dag die per ongeluk langer blijft staan.
 *
 * REKENWERK ZONDER DATABASE
 *
 *   Alles hier is datumrekenen. Het opruimen zelf staat in opruimen.ts.
 */

/** De termijn, in dagen na de cultuurdag. Nul: weg zodra de dag voorbij is. */
export const BEWAARDAGEN = 0;

/** Een datum als jjjj-mm-dd, in de tijdzone van de datum zelf. */
function alsDatum(waarde: string | Date): string {
  if (waarde instanceof Date) return waarde.toISOString().slice(0, 10);
  return String(waarde).slice(0, 10);
}

/**
 * Tot wanneer de leerlinggegevens van deze dag bewaard worden: tot en met de
 * dag zelf. Een eigen datum in purge_after telt niet meer mee.
 */
export function bewaartTot(dag: { event_date: string; purge_after?: string | null }): string {
  return standaardBewaardatum(dag.event_date);
}

/** De datum tot en met wanneer er bewaard wordt: de dag van de cultuurdag zelf. */
export function standaardBewaardatum(datum: string, dagen = BEWAARDAGEN): string {
  const moment = new Date(`${alsDatum(datum)}T00:00:00Z`);
  moment.setUTCDate(moment.getUTCDate() + dagen);
  return moment.toISOString().slice(0, 10);
}

/** Is de termijn voorbij op dit moment? */
export function isVerlopen(
  dag: { event_date: string; purge_after?: string | null },
  vandaag: string | Date = new Date(),
): boolean {
  return bewaartTot(dag) < alsDatum(vandaag);
}

/** Hoeveel dagen er nog te gaan zijn. Negatief als het al voorbij is. */
export function dagenTeGaan(
  dag: { event_date: string; purge_after?: string | null },
  vandaag: string | Date = new Date(),
): number {
  const einde = Date.parse(`${bewaartTot(dag)}T00:00:00Z`);
  const nu = Date.parse(`${alsDatum(vandaag)}T00:00:00Z`);
  return Math.round((einde - nu) / 86_400_000);
}

/**
 * Wat er in het scherm komt te staan.
 *
 * Eén zin die Anne zonder uitleg begrijpt, en die duidelijk maakt dat het
 * vanzelf gebeurt en niet iets is wat zij moet onthouden.
 */
export function bewaarUitleg(
  dag: { event_date: string; purge_after?: string | null },
  vandaag: string | Date = new Date(),
): string {
  const dagen = dagenTeGaan(dag, vandaag);
  const datum = new Date(`${bewaartTot(dag)}T00:00:00Z`).toLocaleDateString("nl-NL", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  if (dagen < 0) return `De leerlinggegevens van deze dag hadden op ${datum} verwijderd moeten zijn.`;
  if (dagen === 0) return `De leerlinggegevens van deze dag worden vannacht verwijderd.`;
  if (dagen === 1) return `De leerlinggegevens van deze dag worden morgen verwijderd.`;
  return `De leerlinggegevens van deze dag worden op ${datum} verwijderd, over ${dagen} dagen.`;
}
