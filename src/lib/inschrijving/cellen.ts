/**
 * Losse delen van een cel op de klassenlijst. Apart van lijsten.ts, zodat een
 * scherm in de browser dit kan gebruiken zonder de pdf- en Excel-code mee te
 * laden.
 */
/**
 * Wat een leerling in één ronde heeft, in losse delen. Zo kan een scherm de
 * workshop en het lokaal netjes onder elkaar zetten. perRonde blijft de tekst
 * zoals die al jaren op de lijsten staat.
 */
export interface RondeCel {
  soort: "workshop" | "open" | "vrijgesteld";
  workshop: string | null;
  ruimte: string | null;
  /** Digitaal afgetekend in deze ronde. Leeg of weg: nog niet afgetekend. */
  aanwezig?: Aanwezigheid | null;
}

/** De enige twee keuzes bij het aftekenen. Niets gekozen is niet afwezig. */
export type Aanwezigheid = "aanwezig" | "afwezig";

/**
 * De cellen van een regel. Ontbreken ze, bijvoorbeeld bij gegevens van
 * buitenaf, dan worden ze uit de tekst gehaald: "Workshop Graffiti (Aula)".
 */
export function cellenVan(regel: { perRonde: string[]; cellen?: RondeCel[] }): RondeCel[] {
  if (regel.cellen) return regel.cellen;
  return regel.perRonde.map((tekst): RondeCel => {
    if (tekst === "Nog niet ingedeeld") return { soort: "open", workshop: null, ruimte: null };
    if (tekst === "Vrijgesteld") return { soort: "vrijgesteld", workshop: "Vrijgesteld", ruimte: null };
    const delen = tekst.match(/^(.*\S)\s+\(([^()]+)\)$/);
    return delen
      ? { soort: "workshop", workshop: delen[1], ruimte: delen[2] }
      : { soort: "workshop", workshop: tekst, ruimte: null };
  });
}

