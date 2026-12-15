import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Inschrijvingen in het klantportaal.
 *
 * WAT HIER VASTLIGT
 *
 *   Een school ziet dit onderdeel alleen als ze het inschrijfsysteem gebruikt:
 *   zodra er voor haar locatie een dag open staat, gesloten is of is
 *   afgerond. Een dag op concept is werk van Skool Workshop en blijft weg.
 *   Een school ziet nooit de dag van een andere school, ook niet door het
 *   nummer in te typen of een downloadlink na te maken. Codelijsten zijn
 *   vanuit het portaal niet op te halen.
 */

const mocks = vi.hoisted(() => ({
  dagen: [] as { id: string; organization_id: string; name: string; event_date: string; location: string | null; status: string; purge_after: string | null; closes_at: string | null }[],
  getLijstGegevens: vi.fn(),
  maakBestand: vi.fn(),
  sessie: { activeOrganizationId: "" },
}));

vi.mock("server-only", () => ({}));

/** Een nep-Supabase die eq en in echt toepast op de lijst met dagen. */
vi.mock("@/lib/supabase/server", () => ({
  createServiceSupabase: () => ({
    from: () => {
      let rijen = [...mocks.dagen];
      const keten = {
        select: () => keten,
        eq: (kolom: string, waarde: unknown) => {
          rijen = rijen.filter((rij) => (rij as Record<string, unknown>)[kolom] === waarde);
          return keten;
        },
        in: (kolom: string, waarden: unknown[]) => {
          rijen = rijen.filter((rij) => waarden.includes((rij as Record<string, unknown>)[kolom]));
          return keten;
        },
        order: () => keten,
        then: (klaar: (waarde: unknown) => unknown) =>
          Promise.resolve({ data: rijen, count: rijen.length, error: null }).then(klaar),
      };
      return keten;
    },
  }),
}));

vi.mock("@/lib/inschrijving/afronden", () => ({
  getLijstGegevens: mocks.getLijstGegevens,
  maakBestand: mocks.maakBestand,
  KLANT_SOORTEN: ["klassen-xlsx", "workshops-xlsx", "klassen-pdf", "workshops-pdf"],
}));

vi.mock("@/lib/auth/session", () => ({
  requireMember: async () => mocks.sessie,
}));

import { GET } from "@/app/(portal)/inschrijvingen/[id]/bestand/[soort]/route";
import { navVoor } from "@/components/portal/nav-items";
import { getKlantDag, getKlantDagen, heeftInschrijfdagen } from "@/lib/inschrijving/klantportaal";
import { aantalOpenPlekken, berekenVoortgang } from "@/lib/inschrijving/voortgang";
import type { LijstGegevens } from "@/lib/inschrijving/lijsten";
import { formatDateTime } from "@/lib/format";

const NOORD = "11111111-1111-4111-8111-111111111111";
const ZUID = "22222222-2222-4222-8222-222222222222";
const DAG_NOORD = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CONCEPT_NOORD = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const DAG_ZUID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

function dag(id: string, organisatie: string, status: string) {
  return {
    id,
    organization_id: organisatie,
    name: `Cultuurdag ${status}`,
    event_date: "2026-12-14",
    location: "Teststad",
    status,
    purge_after: "2027-01-13",
    closes_at: null,
  };
}

const gegevens: LijstGegevens = {
  dag: { naam: "Cultuurdag", datumTekst: "14 dec", organisatie: "Noord", locatie: null },
  rondes: [
    { id: "r1", label: "Workshopronde 1", tijd: "", pauze: false },
    { id: "p", label: "Pauze", tijd: "", pauze: true },
    { id: "r2", label: "Workshopronde 2", tijd: "", pauze: false },
  ],
  uitvoeringen: [],
  deelnemers: [
    { id: "1", naam: "Anna", groepNaam: "1A", vrijgesteld: false, code: "X", keuzes: { r1: "s1", r2: "s2" } },
    { id: "2", naam: "Bram", groepNaam: "1A", vrijgesteld: false, code: "X", keuzes: { r1: "s1" } },
    { id: "3", naam: "Carla", groepNaam: "1B", vrijgesteld: false, code: "X", keuzes: {} },
    { id: "4", naam: "Dirk", groepNaam: "1B", vrijgesteld: true, code: "X", keuzes: {} },
  ],
} as unknown as LijstGegevens;

beforeEach(() => {
  mocks.dagen = [dag(DAG_NOORD, NOORD, "open"), dag(CONCEPT_NOORD, NOORD, "concept"), dag(DAG_ZUID, ZUID, "afgerond")];
  mocks.getLijstGegevens.mockReset().mockResolvedValue(gegevens);
  mocks.maakBestand.mockReset().mockResolvedValue({ naam: "lijst.pdf", type: "application/pdf", data: new Uint8Array([1]) });
  mocks.sessie = { activeOrganizationId: NOORD };
});

describe("wanneer de school het onderdeel ziet", () => {
  it("ziet een school met een open dag het onderdeel", async () => {
    expect(await heeftInschrijfdagen(NOORD)).toBe(true);
  });

  it("ziet een school met alleen een dag op concept het niet", async () => {
    mocks.dagen = [dag(CONCEPT_NOORD, NOORD, "concept")];
    expect(await heeftInschrijfdagen(NOORD)).toBe(false);
  });

  it("ziet een school zonder inschrijfdag het niet", async () => {
    expect(await heeftInschrijfdagen("33333333-3333-4333-8333-333333333333")).toBe(false);
  });

  it("toont open, gesloten en afgeronde dagen, maar geen concept", async () => {
    mocks.dagen.push(dag("dddddddd-dddd-4ddd-8ddd-dddddddddddd", NOORD, "gesloten"));
    mocks.dagen.push(dag("eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", NOORD, "afgerond"));
    const statussen = (await getKlantDagen(NOORD)).map((regel) => regel.status).sort();
    expect(statussen).toEqual(["afgerond", "gesloten", "open"]);
  });

  it("zet het menu-item na Boekingen, en alleen als het nodig is", () => {
    expect(navVoor(false).map((item) => item.href)).not.toContain("/inschrijvingen");
    const metDag = navVoor(true).map((item) => item.href);
    expect(metDag.indexOf("/inschrijvingen")).toBe(metDag.indexOf("/boekingen") + 1);
    // Berichten is vervallen; CJP-tegoed staat er sinds december 2026 bij.
    expect(metDag).toHaveLength(8);
    expect(metDag).not.toContain("/berichten");
  });
});

describe("alleen de eigen dagen", () => {
  it("opent de eigen open dag", async () => {
    const gevonden = await getKlantDag(NOORD, DAG_NOORD);
    expect(gevonden?.dag.id).toBe(DAG_NOORD);
  });

  it("geeft niets voor de dag van een andere school", async () => {
    expect(await getKlantDag(NOORD, DAG_ZUID)).toBeNull();
    expect(mocks.getLijstGegevens).not.toHaveBeenCalled();
  });

  it("geeft niets voor een eigen dag die nog op concept staat", async () => {
    expect(await getKlantDag(NOORD, CONCEPT_NOORD)).toBeNull();
  });

  it("geeft niets voor een nummer dat geen nummer is", async () => {
    expect(await getKlantDag(NOORD, "../admin")).toBeNull();
  });
});

describe("lijsten downloaden vanuit het portaal", () => {
  async function haal(id: string, soort: string) {
    return GET(new Request("https://voorbeeld.nl"), { params: Promise.resolve({ id, soort }) });
  }

  it("geeft de klassenlijst van de eigen dag", async () => {
    const antwoord = await haal(DAG_NOORD, "klassen-pdf");
    expect(antwoord.status).toBe(200);
    expect(antwoord.headers.get("Cache-Control")).toBe("no-store");
    expect(mocks.maakBestand).toHaveBeenCalledWith(DAG_NOORD, "klassen-pdf");
  });

  it("weigert de lijst van een andere school", async () => {
    const antwoord = await haal(DAG_ZUID, "klassen-pdf");
    expect(antwoord.status).toBe(404);
    expect(mocks.maakBestand).not.toHaveBeenCalled();
  });

  it("geeft nooit de codelijst, ook niet van de eigen dag", async () => {
    for (const soort of ["codes-pdf", "codes-xlsx"]) {
      const antwoord = await haal(DAG_NOORD, soort);
      expect(antwoord.status).toBe(404);
    }
    expect(mocks.maakBestand).not.toHaveBeenCalled();
  });
});

describe("de stand van de inschrijving", () => {
  it("telt wie klaar is, wie half, wie nog niets en wie niet meedoet", () => {
    expect(berekenVoortgang(gegevens)).toEqual({ totaal: 4, klaar: 1, deels: 1, nogNiets: 1, vrijgesteld: 1 });
  });

  it("telt pauzes en vrijgestelden niet mee bij de open plekken", () => {
    // Bram mist ronde 2, Carla mist er twee. Dirk doet niet mee.
    expect(aantalOpenPlekken(gegevens)).toBe(3);
  });
});

describe("tijden op het scherm", () => {
  it("toont een sluitingstijd in Nederlandse tijd, ook als de server op UTC draait", () => {
    // 16:00 UTC is in december 17:00 in Nederland, in juni 18:00.
    expect(formatDateTime("2026-12-09T16:00:00Z")).toContain("17:00");
    expect(formatDateTime("2026-06-09T16:00:00Z")).toContain("18:00");
  });
});
