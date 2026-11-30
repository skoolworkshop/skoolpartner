import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * De hele leerlingenlijst verwijderen vanuit het beheer.
 *
 * Eerst een vraag met de aantallen, pas na "Ja, alles verwijderen" gaat er
 * iets weg, en dan alleen van deze ene dag. Dat de database daarbij de keuzes,
 * codes en klasbeperkingen meeneemt, staat in inschrijving-dag-leegmaken.
 */

const mocks = vi.hoisted(() => ({ deletes: [] as { tabel: string; kolom: string; waarde: unknown }[] }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createServiceSupabase: () => ({
    from: (tabel: string) => {
      let isDelete = false;
      const keten: Record<string, unknown> = {
        select: () => keten,
        in: () => keten,
        limit: () => keten,
        delete: () => {
          isDelete = true;
          return keten;
        },
        eq: (kolom: string, waarde: unknown) => {
          if (isDelete) mocks.deletes.push({ tabel, kolom, waarde });
          return keten;
        },
        then: (klaar: (waarde: unknown) => unknown) => {
          const aantallen: Record<string, number> = {
            enrollment_participants: 353,
            enrollment_groups: 65,
            enrollment_choices: 12,
          };
          const data = tabel === "enrollment_participants" ? [{ id: "a" }, { id: "b" }] : [];
          return Promise.resolve({ data, count: aantallen[tabel] ?? 0, error: null }).then(klaar);
        },
      };
      return keten;
    },
  }),
}));

import { verwijderHeleLijst } from "@/lib/inschrijving/deelnemers";

beforeEach(() => {
  mocks.deletes = [];
});

describe("de hele lijst verwijderen", () => {
  it("vraagt eerst om bevestiging, met de aantallen, en verwijdert dan nog niets", async () => {
    const uitkomst = await verwijderHeleLijst("dag-1");
    expect(uitkomst.ok).toBe(false);
    if (uitkomst.ok) return;
    expect(uitkomst.bevestig).toBe(true);
    expect(uitkomst.fout).toContain("353 leerlingen");
    expect(uitkomst.fout).toContain("65 klassen");
    expect(uitkomst.fout).toContain("12 gemaakte keuzes");
    expect(mocks.deletes).toHaveLength(0);
  });

  it("verwijdert na bevestiging de leerlingen en de klassen van alleen deze dag", async () => {
    const uitkomst = await verwijderHeleLijst("dag-1", true);
    expect(uitkomst).toEqual({ ok: true, leerlingen: 353, klassen: 65 });
    expect(mocks.deletes).toEqual([
      { tabel: "enrollment_participants", kolom: "event_id", waarde: "dag-1" },
      { tabel: "enrollment_groups", kolom: "event_id", waarde: "dag-1" },
    ]);
  });
});
