import { describe, expect, it } from "vitest";

import { ombreek } from "@/lib/inschrijving/pdf-maken";

/**
 * Tekst in een PDF-tabel wordt niet meer afgekapt met een puntje, maar loopt
 * door op de volgende regel. Zo staat de hele naam van een workshop of ronde
 * op de lijst.
 */

describe("tekst ombreken in een kolom", () => {
  it("laat korte tekst op één regel", () => {
    expect(ombreek("Ghetto Drums", 120, 9)).toEqual(["Ghetto Drums"]);
  });

  it("breekt lange tekst af op hele woorden en verliest niets", () => {
    const tekst = "Workshopronde 1 (09:15 tot 10:15)";
    const regels = ombreek(tekst, 80, 9);
    expect(regels.length).toBeGreaterThan(1);
    expect(regels.join(" ")).toBe(tekst);
    for (const regel of regels) expect(regel.length).toBeLessThanOrEqual(Math.floor((80 - 6) / 4.5));
  });

  it("houdt een harde regelovergang aan", () => {
    expect(ombreek("Workshopronde 1\n09:15 tot 10:15", 120, 9)).toEqual(["Workshopronde 1", "09:15 tot 10:15"]);
  });

  it("verdeelt een heel lang woord over regels", () => {
    expect(ombreek("Cultuurdagprogrammaonderdeel", 60, 9).join("")).toBe("Cultuurdagprogrammaonderdeel");
  });

  it("geeft bij lege tekst één lege regel", () => {
    expect(ombreek("", 60, 9)).toEqual([""]);
  });
});
