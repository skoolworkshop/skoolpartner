import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Het klantportaal spreekt de klant aan met je/jij. Deze test zoekt in de
 * klantgerichte bestanden naar teksten die nog in de u-vorm staan.
 *
 * Uitzonderingen:
 * - meldingen die alleen een beheerder in de klantweergave ziet (verwijzen naar het beheerportaal);
 * - het herkennen van een databasefout via message.includes(...);
 * - commentaar in de code.
 */
const MAPPEN = [
  "src/app/(portal)",
  "src/app/(auth)",
  "src/app/auth",
  "src/components/portal",
  "src/components/skoolpartner",
];
const LOSSE_BESTANDEN = [
  "src/app/not-found.tsx",
  "src/lib/account.ts",
  "src/lib/greeting.ts",
  "src/lib/phone.ts",
  "src/lib/registration.ts",
  "src/lib/organizations/registration.ts",
  "src/lib/organizations/service.ts",
  "src/lib/organizations/address-lookup.ts",
  "src/lib/results/service.ts",
  "src/lib/integrations/gmail/reply.ts",
];

function bestanden(map: string): string[] {
  return readdirSync(map).flatMap((naam) => {
    const pad = join(map, naam);
    if (statSync(pad).isDirectory()) return bestanden(pad);
    return /\.(ts|tsx)$/.test(naam) ? [pad] : [];
  });
}

const U_VORM = /\b(u|uw|U|Uw)\b/;

function overtredingen(pad: string): string[] {
  return readFileSync(pad, "utf8")
    .split(/\r?\n/)
    .map((regel, i) => ({ regel, nr: i + 1 }))
    .filter(({ regel }) => {
      const t = regel.trim();
      if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*") || t.startsWith("{/*")) return false;
      if (regel.includes("beheerportaal")) return false;
      if (regel.includes(".includes(")) return false;
      return U_VORM.test(regel);
    })
    .map(({ regel, nr }) => `${pad}:${nr}: ${regel.trim()}`);
}

describe("aanspreekvorm klantportaal", () => {
  it("gebruikt nergens meer u of uw in klantteksten", () => {
    const alles = [...MAPPEN.flatMap(bestanden), ...LOSSE_BESTANDEN];
    expect(alles.flatMap(overtredingen)).toEqual([]);
  });
});
