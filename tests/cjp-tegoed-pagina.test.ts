import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * De CJP-pagina van de klant, gerenderd met en zonder tegoed. Alleen de
 * opbouw wordt getest; de saldoberekening zelf zit in de database en blijft
 * ongemoeid.
 */

const mocks = vi.hoisted(() => ({
  saldo: { available_cents: 0, added_cents: 0, spent_cents: 0, last_movement_at: null as string | null },
  mutaties: [] as unknown[],
  aanvragen: [] as unknown[],
  parkerenAan: true,
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) =>
    createElement("a", { href, ...rest }, children),
}));
vi.mock("@/lib/auth/session", () => ({
  requireMember: async () => ({
    activeOrganizationId: "org-a",
    activeMembership: { organization: { name: "Testschool", cjp_school_number: null } },
    profile: { first_name: "Test", last_name: "Persoon", full_name: "Test Persoon", cjp_school_number: null, phone: null },
    email: "test@voorbeeld.test",
  }),
}));
vi.mock("@/lib/settings", () => ({
  getSettings: async () => ({
    cjp_parking_enabled: mocks.parkerenAan,
    cjp_bonus_enabled: true,
    cjp_bonus_points: 1000,
    cjp_bonus_minimum_amount_cents: 100000,
    points_name: "SkoolPoints",
    program_name: "SkoolPartner",
    support_email: "boekingen@skoolworkshop.nl",
  }),
}));
vi.mock("@/lib/tegoed/queries", () => ({
  getCreditBalance: async (organization_id: string) => ({ organization_id, ...mocks.saldo }),
  getParkingRequests: async () => mocks.aanvragen,
  getCreditTransactions: async () => mocks.mutaties,
  heeftOpenAanvraag: () => null,
}));
vi.mock("@/app/(portal)/skoolpartner/cjp-tegoed/parking-form", () => ({
  ParkingForm: () => createElement("div", null, "formulier"),
}));

import CjpTegoedPage from "@/app/(portal)/skoolpartner/cjp-tegoed/page";

async function render() {
  return renderToStaticMarkup(await CjpTegoedPage());
}

function tekst(html: string) {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&nbsp;|\u00a0/g, " ")
    .replace(/\s+/g, " ");
}

beforeEach(() => {
  mocks.saldo = { available_cents: 0, added_cents: 0, spent_cents: 0, last_movement_at: null };
  mocks.mutaties = [];
  mocks.aanvragen = [];
  mocks.parkerenAan = true;
});

describe("CJP-pagina van de klant", () => {
  it("zonder tegoed: zegt dat er nog niets staat en biedt CJP-budget parkeren aan", async () => {
    const html = await render();
    const t = tekst(html);
    expect(t).toContain("CJP-tegoed");
    expect(t).toContain("Nog geen CJP-tegoed");
    expect(html).toContain('href="#cjp-budget-parkeren"');
    expect(html).toContain('id="cjp-budget-parkeren"');
    expect(t).not.toContain("Tegoedhistorie");
    expect(t).not.toContain("beschikbaar Totaal");
  });

  it("met tegoed: bovenaan beschikbaar, daaronder geparkeerd en gebruikt, dan historie en formulier", async () => {
    mocks.saldo = { available_cents: 125000, added_cents: 200000, spent_cents: 75000, last_movement_at: null };
    mocks.mutaties = [
      { id: "2", amount_cents: -75000, type: "spend", description: "Workshop", occurred_at: "2026-11-02", bookings: null, invoice_number: null },
      { id: "1", amount_cents: 200000, type: "parking", description: "CJP-tegoed toegevoegd", occurred_at: "2026-10-01", bookings: null, invoice_number: null },
    ];
    const t = tekst(await render());
    expect(t).toMatch(/€ ?1\.250,00 beschikbaar/);
    expect(t).toMatch(/Totaal geparkeerd € ?2\.000,00/);
    expect(t).toMatch(/Totaal gebruikt € ?750,00/);
    expect(t).not.toContain("Nog geen CJP-tegoed");
    // Volgorde: saldo, knop, historie, formulier.
    const plek = (woord: string) => t.indexOf(woord);
    expect(plek("beschikbaar")).toBeLessThan(plek("CJP-budget parkeren"));
    expect(plek("Tegoedhistorie")).toBeGreaterThan(plek("Totaal gebruikt"));
    expect(t.lastIndexOf("CJP-budget parkeren")).toBeGreaterThan(plek("Tegoedhistorie"));
    expect(t).toMatch(/daarna € ?1\.250,00/);
  });

  it("noemt het bedrag in euro's en los van SkoolPoints", async () => {
    mocks.saldo = { available_cents: 100, added_cents: 100, spent_cents: 0, last_movement_at: null };
    const t = tekst(await render());
    expect(t).toContain("bedrag in euro's");
    expect(t).toContain("los van uw SkoolPoints");
  });

  it("toont de knop niet als parkeren uit staat", async () => {
    mocks.parkerenAan = false;
    const html = await render();
    expect(html).not.toContain('href="#cjp-budget-parkeren"');
    expect(tekst(html)).toContain("Tijdelijk niet beschikbaar");
  });
});
