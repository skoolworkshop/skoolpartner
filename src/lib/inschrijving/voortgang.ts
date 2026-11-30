import type { LijstGegevens } from "@/lib/inschrijving/lijsten";

/**
 * De rekensommen achter het overzicht in het klantportaal. Zonder database,
 * zodat ze los te toetsen zijn en de visuele controle ze kan gebruiken.
 */

export const ZICHTBARE_STATUSSEN = ["open", "gesloten", "afgerond"] as const;

export interface KlantDag {
  id: string;
  naam: string;
  datum: string;
  locatie: string | null;
  status: (typeof ZICHTBARE_STATUSSEN)[number];
  bewaarTot: string | null;
  sluitOp: string | null;
}

export interface Voortgang {
  totaal: number;
  klaar: number;
  deels: number;
  nogNiets: number;
  vrijgesteld: number;
}

/** Hoeveel leerlingen zijn klaar, half, of nog nergens aan begonnen. */
export function berekenVoortgang(gegevens: LijstGegevens): Voortgang {
  const echteRondes = gegevens.rondes.filter((ronde) => !ronde.pauze);
  const voortgang: Voortgang = { totaal: 0, klaar: 0, deels: 0, nogNiets: 0, vrijgesteld: 0 };

  for (const deelnemer of gegevens.deelnemers) {
    voortgang.totaal += 1;
    if (deelnemer.vrijgesteld) {
      voortgang.vrijgesteld += 1;
      continue;
    }
    const gekozen = echteRondes.filter((ronde) => deelnemer.keuzes[ronde.id]).length;
    if (echteRondes.length > 0 && gekozen === echteRondes.length) voortgang.klaar += 1;
    else if (gekozen === 0) voortgang.nogNiets += 1;
    else voortgang.deels += 1;
  }

  return voortgang;
}

/** Plekken die nog niet zijn ingevuld, zonder vrijgestelden. */
export function aantalOpenPlekken(gegevens: LijstGegevens): number {
  const echteRondes = gegevens.rondes.filter((ronde) => !ronde.pauze);
  return gegevens.deelnemers.reduce((totaal, deelnemer) => {
    if (deelnemer.vrijgesteld) return totaal;
    return totaal + echteRondes.filter((ronde) => !deelnemer.keuzes[ronde.id]).length;
  }, 0);
}
