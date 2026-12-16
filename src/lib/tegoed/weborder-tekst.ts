/**
 * De mail aan de budgethouder: Skool Workshop heeft in CJP een weborder
 * aangemaakt, en die moet de budgethouder in het CJP-portaal goedkeuren.
 *
 * Puur tekstwerk zonder server, zodat het los te testen is. Er staat bewust
 * geen link naar CJP in: we noemen alleen waar de budgethouder moet zijn.
 */
import { formatCentsPlain } from "@/lib/tegoed/regels";

export interface WeborderMailGegevens {
  schoolName: string;
  amountCents: number;
  purpose?: string | null;
  weborderNumber?: string | null;
}

export function weborderMailInhoud(g: WeborderMailGegevens): { onderwerp: string; tekst: string; reden: string } {
  const school = g.schoolName.trim();
  const nummer = g.weborderNumber?.trim();
  const waarvoor = g.purpose?.trim();

  const tekst = [
    `Het CJP-budget van ${school} is bij Skool Workshop geparkeerd: € ${formatCentsPlain(g.amountCents)}.`,
    ...(waarvoor ? [`Waarvoor: ${waarvoor}`] : []),
    "",
    nummer
      ? `Hiervoor hebben wij in CJP een weborder aangemaakt, met nummer ${nummer}.`
      : "Hiervoor hebben wij in CJP een weborder aangemaakt.",
    "",
    "Wil jij deze weborder goedkeuren? Log daarvoor in bij CJP, in de omgeving waar je als budgethouder weborders goedkeurt. Daar staat de weborder van Skool Workshop voor je klaar.",
    "",
    `Het geparkeerde bedrag staat op het CJP-tegoed van ${school} in SkoolPartner, het klantportaal van Skool Workshop.`,
    "",
    "Vragen? Beantwoord gerust deze mail.",
  ].join("\n");

  return {
    onderwerp: nummer
      ? `Graag goedkeuren: CJP-weborder ${nummer} van Skool Workshop`
      : `Graag goedkeuren: CJP-weborder van Skool Workshop voor ${school}`,
    tekst,
    reden: `Je krijgt deze mail omdat je budgethouder bent van het CJP-budget van ${school}.`,
  };
}

/** Wie de mail krijgt: de budgethouder, en de contactpersonen in kopie. Nooit dubbel. */
export function weborderOntvangers(budgethouder: string, contacten: (string | null | undefined)[]): {
  naar: string[];
  kopie: string[];
} {
  const naar = budgethouder.trim().toLowerCase();
  const gezien = new Set([naar]);
  const kopie: string[] = [];
  for (const c of contacten) {
    const adres = (c ?? "").trim().toLowerCase();
    if (!adres || !adres.includes("@") || gezien.has(adres)) continue;
    gezien.add(adres);
    kopie.push(adres);
  }
  return { naar: [naar], kopie: kopie.slice(0, 3) };
}
