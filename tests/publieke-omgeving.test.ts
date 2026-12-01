import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Publieke waarden moeten letterlijk in de code staan.
 *
 * Next.js zet alleen letterlijke verwijzingen als
 * process.env.NEXT_PUBLIC_SUPABASE_URL in de code die naar de browser gaat.
 * Met process.env[naam] bleef de waarde in de browser leeg. Daardoor bleef
 * het uploaden van resultaten op 0% hangen: de browser kende het adres van
 * Supabase niet. Deze test voorkomt dat het terugkomt.
 */
describe("publieke omgevingswaarden", () => {
  it("staan letterlijk in env.ts, zodat de browser ze krijgt", async () => {
    const bron = await readFile(path.join(process.cwd(), "src/lib/env.ts"), "utf8");
    const blok = bron.slice(bron.indexOf("export const publicEnv"), bron.indexOf("};", bron.indexOf("export const publicEnv")));
    for (const naam of [
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      "NEXT_PUBLIC_SITE_URL",
      "NEXT_PUBLIC_APP_NAME",
    ]) {
      expect(blok, naam).toContain(`process.env.${naam}`);
    }
    expect(blok).not.toMatch(/process\.env\[/);
  });
});
