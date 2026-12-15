import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Het klantportaal en het beheerportaal spreken de gebruiker aan met je/jij.
 * Deze test zoekt naar teksten die nog in de u-vorm staan.
 *
 * Uitzonderingen:
 * - het herkennen van een databasefout via message.includes(...);
 * - een variabele die u heet, zoals (u) => u.id;
 * - commentaar in de code.
 */
const MAPPEN = [
  "src/app/(portal)",
  "src/app/(auth)",
  "src/app/auth",
  "src/components/portal",
  "src/components/skoolpartner",
  "src/app/admin",
  "src/components/admin",
  "src/lib/admin",
  "src/lib/tegoed",
];
const LOSSE_BESTANDEN = [
  "src/app/not-found.tsx",
  "src/app/layout.tsx",
  "src/lib/account.ts",
  "src/lib/greeting.ts",
  "src/lib/settings.ts",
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
      if (regel.includes(".includes(")) return false;
      if (/\(u\)|\bu\./.test(regel)) return false;
      return U_VORM.test(regel);
    })
    .map(({ regel, nr }) => `${pad}:${nr}: ${regel.trim()}`);
}

describe("aanspreekvorm klant- en beheerportaal", () => {
  it("gebruikt nergens meer u of uw", () => {
    const alles = [...MAPPEN.flatMap(bestanden), ...LOSSE_BESTANDEN];
    expect(alles.flatMap(overtredingen)).toEqual([]);
  });
});
