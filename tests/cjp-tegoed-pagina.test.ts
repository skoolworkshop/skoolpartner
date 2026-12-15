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
    points_name: "SkoolPoints",
    program_name: "SkoolPartner",
    support_email: "boekingen@skoolworkshop.nl",
  }),
}));
vi.mock("@/lib/tegoed/queries", () => ({
  getCreditBalance: async (organization_id: string) => ({ organization_id, ...mocks.saldo }),
  getParkingRequests: async () => mocks.aanvragen,
  getCreditTransactions: async () => mocks.mutaties,
  heeftOpenAanvraag: (rijen: { status: string }[]) =>
    rijen.find((r) => r.status === "requested" || r.status === "in_review") ?? null,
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

function aanvraag(status: string, bedrag: number, extra: Record<string, unknown> = {}) {
  return {
    id: `a-${status}-${bedrag}`,
    status,
    amount_cents: bedrag,
    created_at: "2027-03-01T10:00:00Z",
    decided_at: status === "confirmed" ? "2027-03-02T10:00:00Z" : null,
    holder_name: "Test Budgethouder",
    cjp_school_number: "CJP-1",
    decision_note: null,
    ...extra,
  };
}

function regel(id: string, type: string, bedrag: number, datum: string, extra: Record<string, unknown> = {}) {
  return { id, type, amount_cents: bedrag, occurred_at: datum, description: "CJP-tegoed toegevoegd voor schooljaar 2026/2027", bookings: null, invoice_number: null, ...extra };
}

describe("CJP-pagina van de klant", () => {
  it("lege historie: geen overzicht en geen blok 'Nog geen CJP-tegoed', direct door naar parkeren", async () => {
    const html = await render();
    const t = tekst(html);
    expect(t).toContain("CJP-tegoed");
    expect(t).not.toContain("Nog geen CJP-tegoed");
    expect(t).not.toContain("beschikbaar");
    expect(t).not.toContain("Totaal geparkeerd");
    expect(t).not.toContain("Historie");
    expect(t).toContain("CJP-budget parkeren");
    expect(t).toContain("formulier");
    // Geen knop die naar beneden springt: het formulier staat er al direct.
    expect(html).not.toContain('href="#cjp-budget-parkeren"');
  });

  it("noemt nergens bonuspunten of een puntenbeloning", async () => {
    for (const saldo of [
      { available_cents: 0, added_cents: 0, spent_cents: 0, last_movement_at: null },
      { available_cents: 100000, added_cents: 100000, spent_cents: 0, last_movement_at: null },
    ]) {
      mocks.saldo = saldo;
      mocks.mutaties = saldo.added_cents ? [regel("1", "parking", 100000, "2026-12-12")] : [];
      const t = tekst(await render()).toLowerCase();
      expect(t).not.toMatch(/bonus|1\.000 skoolpoints|eenmalig/);
    }
  });

  it("openstaande aanvraag zonder bevestigd tegoed: status zichtbaar, en duidelijk nog geen tegoed", async () => {
    mocks.aanvragen = [aanvraag("in_review", 75000)];
    const t = tekst(await render());
    expect(t).toContain("In behandeling");
    expect(t).toContain("Nog niet beschikbaar als tegoed");
    expect(t).not.toContain("Totaal geparkeerd");
    expect(t).toContain("U heeft al een aanvraag lopen");
  });

  it("toont de statussen Aangevraagd, Bevestigd en Afgewezen", async () => {
    mocks.aanvragen = [
      aanvraag("requested", 25000),
      aanvraag("confirmed", 100000),
      aanvraag("rejected", 5000, { decision_note: "Geen CJP-nummer gevonden." }),
    ];
    mocks.saldo = { available_cents: 100000, added_cents: 100000, spent_cents: 0, last_movement_at: null };
    mocks.mutaties = [regel("1", "parking", 100000, "2027-03-02")];
    const t = tekst(await render());
    expect(t).toContain("Aangevraagd");
    expect(t).toContain("Bevestigd");
    expect(t).toContain("Afgewezen");
    expect(t).toContain("Er loopt nog een aanvraag van € 250,00");
    expect(t).toContain("Het bedrag staat op uw tegoed");
    expect(t).toContain("Geen CJP-nummer gevonden.");
  });

  it("met historie: overzicht bovenaan en elke regel met datum, wat, bedrag, soort, workshop, factuur en saldo", async () => {
    mocks.saldo = { available_cents: 135000, added_cents: 175000, spent_cents: 40000, last_movement_at: null };
    mocks.mutaties = [
      regel("3", "parking", 75000, "2027-03-03T10:00:00Z"),
      regel("2", "spend", -40000, "2027-01-15T10:00:00Z", {
        description: "Workshop Graffiti",
        bookings: { workshop_name: "Workshop Graffiti", scheduled_date: "2027-01-14", reference: null },
        invoice_number: "20270012",
      }),
      regel("1", "parking", 100000, "2026-12-12T10:00:00Z"),
    ];
    const t = tekst(await render());

    expect(t).toMatch(/€ ?1\.350,00 beschikbaar/);
    expect(t).toMatch(/Totaal geparkeerd € ?1\.750,00/);
    expect(t).toMatch(/Totaal gebruikt € ?400,00/);

    // Nieuwste bovenaan, met het saldo na elke regel. Dat sluit aan op het
    // beschikbare bedrag bovenaan.
    expect(t).toMatch(/3 mrt\.? 2027 CJP-budget geparkeerd Bijschrijving \+€ ?750,00 Saldo € ?1\.350,00/);
    expect(t).toMatch(
      /15 jan\.? 2027 Gebruikt voor een workshop Afboeking · Workshop Graffiti, 14 januari 2027 · Factuur 20270012 −€ ?400,00 Saldo € ?600,00/,
    );
    expect(t).toMatch(/12 dec\.? 2026 CJP-budget geparkeerd Bijschrijving \+€ ?1\.000,00 Saldo € ?1\.000,00/);

    // Volgorde: overzicht, knop, historie, formulier.
    const plek = (woord: string) => t.indexOf(woord);
    expect(plek("beschikbaar")).toBeLessThan(plek("Historie"));
    expect(plek("Historie")).toBeLessThan(t.lastIndexOf("CJP-budget parkeren"));
  });

  it("noemt het bedrag in euro's en los van SkoolPoints", async () => {
    mocks.saldo = { available_cents: 100, added_cents: 100, spent_cents: 0, last_movement_at: null };
    mocks.mutaties = [regel("1", "parking", 100, "2026-12-12")];
    const t = tekst(await render());
    expect(t).toContain("bedrag in euro's");
    expect(t).toContain("los van uw SkoolPoints");
  });

  it("toont geen springknop als parkeren uit staat", async () => {
    mocks.parkerenAan = false;
    mocks.saldo = { available_cents: 100, added_cents: 100, spent_cents: 0, last_movement_at: null };
    mocks.mutaties = [regel("1", "parking", 100, "2026-12-12")];
    const html = await render();
    expect(html).not.toContain('href="#cjp-budget-parkeren"');
    expect(tekst(html)).toContain("Tijdelijk niet beschikbaar");
  });
});
