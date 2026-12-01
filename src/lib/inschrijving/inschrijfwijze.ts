import type { Toegangswijze } from "@/lib/inschrijving/toegang";

/**
 * Welke inschrijfwijze hoort bij de leerlingenlijst van een dag.
 *
 * ZO WERKT SKOOL WORKSHOP
 *
 *   Eén toegangscode van de dag voor iedereen. Daarna kiest de leerling zijn
 *   klas en zoekt hij zijn eigen naam op ("naam"). Persoonlijke codes per
 *   leerling worden niet meer uitgedeeld. Een cijfercode op het schooladres
 *   ("schoolmail") kan alleen als de lijst van de school mailadressen bevat,
 *   en is een bewuste keuze van de beheerder.
 *
 * WANNEER HET VANZELF GAAT
 *
 *   Na het inlezen van een lijst. Staat de dag dan nog op een wijze waarmee
 *   niemand binnenkomt, dan zetten we hem op "naam" en zeggen we waarom:
 *
 *   - "code": de persoonlijke codes worden niet uitgedeeld, dus met deze
 *     instelling komt er niemand binnen.
 *   - "schoolmail" terwijl er van niemand een adres in de lijst staat: dan
 *     kan er geen cijfercode verstuurd worden.
 *
 *   Een dag op "schoolmail" mét adressen blijft zoals hij is. Dat is een keuze
 *   van de beheerder die werkt, en die laten we staan.
 *
 * WANNEER HET NIET VANZELF GAAT
 *
 *   Als de lijst wordt verwijderd. Zonder lijst komt er met geen enkele wijze
 *   iemand binnen, dus omzetten helpt niets. Het beheer waarschuwt dan, en de
 *   leerlingenpagina zegt dat de inschrijving nog niet klaar is.
 */

export interface WijzeWijziging {
  van: Toegangswijze;
  naar: Toegangswijze;
  reden: string;
}

export const WIJZE_LABELS: Record<Toegangswijze, string> = {
  naam: "Door de eigen naam op te zoeken",
  schoolmail: "Met een cijfercode op het schooladres",
  code: "Met een persoonlijke code per leerling",
};

/** Na het inlezen van een lijst: moet de wijze om, en waarom? Null als alles goed staat. */
export function wijzeNaInlezen(params: {
  huidig: Toegangswijze;
  /** Leerlingen in de lijst na het opslaan. */
  leerlingen: number;
  /** Hoeveel daarvan een mailadres hebben. */
  metAdres: number;
}): WijzeWijziging | null {
  if (params.leerlingen === 0) return null;

  if (params.huidig === "code") {
    return {
      van: "code",
      naar: "naam",
      reden: "persoonlijke codes worden niet meer uitgedeeld, dus met die instelling kwam er niemand binnen",
    };
  }

  if (params.huidig === "schoolmail" && params.metAdres === 0) {
    return {
      van: "schoolmail",
      naar: "naam",
      reden: "er staat in de lijst van niemand een mailadres, dus er kan geen cijfercode verstuurd worden",
    };
  }

  return null;
}

/** De melding die de beheerder na het inlezen te zien krijgt. */
export function wijzeMelding(wijziging: WijzeWijziging): string {
  return `De inschrijfwijze staat nu op "${WIJZE_LABELS[wijziging.naar]}": ${wijziging.reden}. Je kunt dit aanpassen bij Gegevens van de dag.`;
}
