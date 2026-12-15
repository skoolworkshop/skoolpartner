import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * De CJP-pagina van de klant, gerenderd met en zonder tegoed. Alleen de
 * opbouw wordt getest. Het saldo per regel komt uit de database (de weergave
 * cjp_credit_ledger, getest in cjp-tegoed-grootboek.test.ts); hier rekent de
 * nep-database het op dezelfde manier uit.
 */

const mocks = vi.hoisted(() => ({
  saldo: { available_cents: 0, added_cents: 0, spent_cents: 0, last_movement_at: null as string | null },
  mutaties: [] as unknown[],
  aanvragen: [] as unknown[],
  parkerenAan: true,
  meer: false,
  gevraagdAantal: 0,
  orgNummer: null as string | null,
  profielNummer: null as string | null,
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) =>
    createElement("a", { href, ...rest }, children),
}));
vi.mock("@/lib/auth/session", () => ({
  requireMember: async () => ({
    activeOrganizationId: "org-a",
    activeMembership: { organization: { name: "Testschool", cjp_school_number: mocks.orgNummer } },
    profile: { first_name: "Test", last_name: "Persoon", full_name: "Test Persoon", cjp_school_number: mocks.profielNummer, phone: null },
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
vi.mock("@/lib/tegoed/queries", () => {
  return {
    heeftOpenAanvraag: (rijen: { status: string }[]) =>
      rijen.find((r) => r.status === "requested" || r.status === "in_review") ?? null,
    getCreditBalance: async (organization_id: string) => ({ organization_id, ...mocks.saldo }),
    getParkingRequests: async () => mocks.aanvragen,
    // Net als de database: het saldo na elke regel over het hele grootboek.
    getCreditLedger: async (_org: string, aantal: number) => {
      mocks.gevraagdAantal = aantal;
      const rijen = mocks.mutaties as {
        id: string; amount_cents: number; bookings: { workshop_name: string; scheduled_date: string | null } | null;
      }[];
      let lopend = 0;
      const metSaldo = [...rijen].reverse().map((rij) => {
        lopend += rij.amount_cents;
        return {
          ...rij,
          saldo_na_cents: lopend,
          booking_workshop_name: rij.bookings?.workshop_name ?? null,
          booking_scheduled_date: rij.bookings?.scheduled_date ?? null,
        };
      }).reverse();
      return { rijen: metSaldo.slice(0, aantal), meer: mocks.meer };
    },
  };
});
vi.mock("@/app/(portal)/skoolpartner/cjp-tegoed/parking-form", () => ({
  ParkingForm: ({ prefill }: { prefill: { cjpSchoolNumber: string } }) =>
    createElement("div", null, `formulier cjp-nummer:[${prefill.cjpSchoolNumber}]`),
}));

import CjpTegoedPage from "@/app/(portal)/skoolpartner/cjp-tegoed/page";
import { ParkingSummary } from "@/app/(portal)/skoolpartner/cjp-tegoed/parking-summary";

async function render(regels?: string) {
  return renderToStaticMarkup(await CjpTegoedPage({ searchParams: Promise.resolve(regels ? { regels } : {}) }));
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
  mocks.meer = false;
  mocks.gevraagdAantal = 0;
  mocks.orgNummer = null;
  mocks.profielNummer = null;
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
    expect(t).not.toMatch(/€ ?[\d.,]+ beschikbaar/);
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
    expect(t).toContain("Je hebt al een aanvraag lopen");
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
    expect(t).toContain("Het bedrag staat op je tegoed");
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
    expect(t).toContain("los van je SkoolPoints");
  });

  it("toont geen springknop als parkeren uit staat", async () => {
    mocks.parkerenAan = false;
    mocks.saldo = { available_cents: 100, added_cents: 100, spent_cents: 0, last_movement_at: null };
    mocks.mutaties = [regel("1", "parking", 100, "2026-12-12")];
    const html = await render();
    expect(html).not.toContain('href="#cjp-budget-parkeren"');
    expect(tekst(html)).toContain("Tijdelijk niet beschikbaar");
  });

  it("legt uit dat de school parkeert en dat we binnen hetzelfde schooljaar inplannen, zoals op de website", async () => {
    const leeg = tekst(await render());
    expect(leeg).toContain(
      "Parkeer je resterende CJP-budget bij Skool Workshop. De workshops of cultuurdag plannen we samen met jou in, binnen hetzelfde schooljaar. In SkoolPartner zie je hoeveel tegoed beschikbaar is en hoeveel er al is gebruikt.",
    );
    // Geen tekst dat het tegoed vervalt of een looptijd heeft.
    expect(leeg).not.toMatch(/vervalt|looptijd|totdat (u|je) het gebruikt/i);
  });

  it("noemt overal dezelfde voorwaarden: geen minimum of maximum, geen punten, verwerking namens de school, los van SkoolPoints", async () => {
    const leeg = tekst(await render());
    expect(leeg).toContain("Er geldt geen minimum- of maximumbedrag en parkeren levert geen SkoolPoints op.");
    expect(leeg).toContain("dan verwerken wij de aanvraag namens je school");

    mocks.saldo = { available_cents: 100, added_cents: 100, spent_cents: 0, last_movement_at: null };
    mocks.mutaties = [regel("1", "parking", 100, "2026-12-12")];
    const met = tekst(await render());
    expect(met).toContain("staat volledig los van je SkoolPoints");
    expect(met).toContain("Parkeren levert geen SkoolPoints op.");
  });

  it("laadt de historie per 25 regels en biedt 'Meer laden' aan als er meer is", async () => {
    mocks.saldo = { available_cents: 3000, added_cents: 3000, spent_cents: 0, last_movement_at: null };
    mocks.mutaties = Array.from({ length: 30 }, (_, i) => regel(String(30 - i), "parking", 100, `2026-11-${String(30 - i).padStart(2, "0")}T10:00:00Z`));
    mocks.meer = true;
    const html = await render();
    expect(mocks.gevraagdAantal).toBe(25);
    expect(tekst(html)).toContain("Meer laden");
    expect(html).toContain('href="?regels=50#historie"');
    // De bovenste regel heeft het actuele saldo.
    expect(tekst(html)).toMatch(/Saldo € ?30,00/);

    mocks.meer = false;
    const meer = await render("50");
    expect(mocks.gevraagdAantal).toBe(50);
    expect(tekst(meer)).not.toContain("Meer laden");
  });

  it("vult het CJP-nummer van de organisatie vooraf in", async () => {
    mocks.orgNummer = "ORG-123";
    mocks.profielNummer = "PROF-999";
    mocks.aanvragen = [aanvraag("confirmed", 100000, { cjp_school_number: "AANVR-555" })];
    expect(tekst(await render())).toContain("cjp-nummer:[ORG-123]");
  });

  it("herkent zonder nummer bij de organisatie het nummer uit een aanvraag die het beheer invoerde", async () => {
    mocks.aanvragen = [
      aanvraag("rejected", 5000, { cjp_school_number: "FOUT-000", created_at: "2027-03-05T10:00:00Z" }),
      aanvraag("confirmed", 100000, { cjp_school_number: "30489", source: "beheer", created_at: "2026-12-01T10:00:00Z" }),
    ];
    expect(tekst(await render())).toContain("cjp-nummer:[30489]");
  });

  it("valt pas daarna terug op het persoonlijke nummer, en laat anders het veld leeg", async () => {
    mocks.profielNummer = "PROF-999";
    expect(tekst(await render())).toContain("cjp-nummer:[PROF-999]");
    mocks.profielNummer = null;
    expect(tekst(await render())).toContain("cjp-nummer:[]");
  });

  it("spreekt de school overal aan met je en jij, niet met u of jullie", async () => {
    mocks.aanvragen = [aanvraag("in_review", 75000), aanvraag("confirmed", 100000), aanvraag("rejected", 5000)];
    mocks.saldo = { available_cents: 100000, added_cents: 100000, spent_cents: 0, last_movement_at: null };
    mocks.mutaties = [regel("1", "parking", 100000, "2027-03-02")];
    for (const html of [await render(), await (async () => { mocks.aanvragen = []; return render(); })()]) {
      const t = tekst(html);
      expect(t).not.toMatch(/\b(u|uw|U|Uw|jullie|Jullie)\b/);
    }
  });

  it("controlescherm: inplannen binnen hetzelfde schooljaar, in je/jij-vorm, zonder 'totdat je het gebruikt'", () => {
    const t = tekst(
      renderToStaticMarkup(
        createElement(ParkingSummary, {
          snapshot: { schoolName: "Testschool", cjpSchoolNumber: "CJP-1", holderName: "Test", holderEmail: "t@voorbeeld.test", holderPhone: null, amountCents: 125000 },
        }),
      ),
    );
    expect(t).toContain("De workshops of cultuurdag plannen we samen met jou in, binnen hetzelfde schooljaar.");
    expect(t).toContain("Je verstuurt nu een aanvraag.");
    expect(t).not.toMatch(/totdat|vervalt|\b(u|uw|U|Uw)\b/);
  });
});
