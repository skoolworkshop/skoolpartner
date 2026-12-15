import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Elke route waarlangs een contactpersoon bij een locatie komt, geeft de
 * locatie een startmoment en, als het de eerste is, de welkomstbonus.
 *
 * WAAROM DEZE TEST ER IS
 *
 *   Er zijn vier routes: zelf een nieuwe school aanmelden, een aanvraag die de
 *   beheerder goedkeurt, een uitnodiging accepteren, en zelf aansluiten bij een
 *   bestaande locatie met een adres of domein dat al geverifieerd is. De eerste
 *   twee deden het goed. Een uitnodiging gaf geen welkomstbonus, en wie direct
 *   aansloot kreeg helemaal geen regel in loyalty_accounts. Was dat de eerste
 *   contactpersoon, dan had de locatie geen startmoment en spaarde zij niets.
 *
 *   Dat de bonus per locatie maar één keer kan, ligt vast in de database en
 *   wordt getoetst in punten-per-locatie.test.ts. Hier gaat het erom dat elke
 *   route het ook echt vraagt.
 */

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  awardWelcomeBonus: vi.fn(),
  antwoorden: new Map<string, unknown[]>(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn(async () => undefined) }));
vi.mock("@/lib/loyalty/ledger", () => ({ awardWelcomeBonus: mocks.awardWelcomeBonus, kenRecenteBoekingenToe: vi.fn(async () => 0) }));
vi.mock("@/lib/organizations/contacten", () => ({ bewaarGeverifieerdContact: vi.fn(async () => undefined) }));
vi.mock("@/lib/crypto", () => ({ hashToken: (token: string) => `hash-${token}` }));

/**
 * Een nep-Supabase die per tabel de antwoorden op volgorde teruggeeft. Het
 * laatste antwoord blijft daarna gelden. Elke keten van select, eq, upsert en
 * update eindigt in hetzelfde antwoord.
 */
function antwoordVoor(tabel: string): { data: unknown; error: null } {
  const lijst = mocks.antwoorden.get(tabel) ?? [null];
  const data = lijst.length > 1 ? lijst.shift() : lijst[0];
  return { data, error: null };
}

function bouwer(tabel: string) {
  let antwoord: { data: unknown; error: null } | null = null;
  const krijg = () => (antwoord ??= antwoordVoor(tabel));
  const keten: Record<string, unknown> = {};
  for (const naam of ["select", "eq", "ilike", "upsert", "update", "insert", "order", "limit"]) {
    keten[naam] = () => keten;
  }
  keten.maybeSingle = async () => krijg();
  keten.single = async () => krijg();
  keten.then = (klaar: (waarde: unknown) => unknown, fout?: (reden: unknown) => unknown) =>
    Promise.resolve(krijg()).then(klaar, fout);
  return keten;
}

vi.mock("@/lib/supabase/server", () => ({
  createServiceSupabase: () => ({
    from: (tabel: string) => bouwer(tabel),
    rpc: mocks.rpc,
    auth: { admin: { getUserById: async () => ({ data: { user: null } }) } },
  }),
}));

import { acceptInvite } from "@/lib/organizations/service";
import { completeRegistration } from "@/lib/organizations/registration";
import type { RegistrationValues } from "@/lib/registration";

const LOCATIE = "11111111-1111-1111-1111-111111111111";
const ANNA = "22222222-2222-2222-2222-222222222222";

const waarden = {
  fullName: "Anna Test",
  firstName: "Anna",
  lastName: "Test",
  phone: "0612345678",
  jobTitle: "Docent",
  hasCjp: false,
  cjpSchoolNumber: null,
  organizationName: "De Linde, locatie Noord",
} as unknown as RegistrationValues;

beforeEach(() => {
  mocks.rpc.mockReset().mockResolvedValue({ data: null, error: null });
  mocks.awardWelcomeBonus.mockReset().mockResolvedValue({ ok: true });
  mocks.antwoorden.clear();
});

function startmomentGevraagd() {
  return mocks.rpc.mock.calls.some(
    ([naam, args]) => naam === "ensure_loyalty_account" && args?.p_org === LOCATIE && args?.p_actor === ANNA,
  );
}

describe("een uitnodiging accepteren", () => {
  it("geeft de locatie een startmoment en vraagt de welkomstbonus aan", async () => {
    mocks.antwoorden.set("organization_invites", [
      {
        id: "uitnodiging",
        organization_id: LOCATIE,
        email: "anna@school.nl",
        role: "beheerder",
        created_by: null,
        revoked_at: null,
        accepted_at: null,
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      },
    ]);

    const uitkomst = await acceptInvite({ token: "abc", userId: ANNA, userEmail: "anna@school.nl" });

    expect(uitkomst.ok).toBe(true);
    expect(startmomentGevraagd()).toBe(true);
    expect(mocks.awardWelcomeBonus).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: LOCATIE, actorId: ANNA }),
    );
  });

  it("vraagt de bonus pas aan nadat het startmoment er is", async () => {
    const volgorde: string[] = [];
    mocks.rpc.mockImplementation(async (naam: string) => {
      volgorde.push(naam);
      return { data: null, error: null };
    });
    mocks.awardWelcomeBonus.mockImplementation(async () => {
      volgorde.push("welkomstbonus");
      return { ok: true };
    });
    mocks.antwoorden.set("organization_invites", [
      {
        id: "uitnodiging",
        organization_id: LOCATIE,
        email: "anna@school.nl",
        role: "beheerder",
        created_by: null,
        revoked_at: null,
        accepted_at: null,
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      },
    ]);

    await acceptInvite({ token: "abc", userId: ANNA, userEmail: "anna@school.nl" });

    expect(volgorde).toEqual(["ensure_loyalty_account", "welkomstbonus"]);
  });

  it("doet niets met punten als de uitnodiging verlopen is", async () => {
    mocks.antwoorden.set("organization_invites", [
      {
        id: "uitnodiging",
        organization_id: LOCATIE,
        email: "anna@school.nl",
        revoked_at: null,
        accepted_at: null,
        expires_at: new Date(Date.now() - 1000).toISOString(),
      },
    ]);

    const uitkomst = await acceptInvite({ token: "abc", userId: ANNA, userEmail: "anna@school.nl" });

    expect(uitkomst.ok).toBe(false);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.awardWelcomeBonus).not.toHaveBeenCalled();
  });
});

describe("zelf aansluiten bij een bestaande locatie", () => {
  function locatieIsActief() {
    mocks.antwoorden.set("profiles", [{ id: ANNA, full_name: "Anna Test", email: "anna@school.nl", phone: "0612345678" }]);
    mocks.antwoorden.set("organizations", [{ id: LOCATIE, status: "active" }]);
  }

  it("met een geverifieerd adres: krijgt de locatie een startmoment en de welkomstbonus", async () => {
    locatieIsActief();
    // Eerst: nog geen lid. Daarna, bij de controle: actief lid.
    mocks.antwoorden.set("organization_members", [null, null, { id: "lid", status: "active" }]);
    mocks.antwoorden.set("organization_contacts", [{ id: "contact" }]);
    mocks.antwoorden.set("organization_domains", [null]);

    const uitkomst = await completeRegistration({
      userId: ANNA,
      userEmail: "anna@school.nl",
      values: waarden,
      organizationId: LOCATIE,
    });

    expect(uitkomst).toMatchObject({ ok: true, state: "active" });
    expect(startmomentGevraagd()).toBe(true);
    expect(mocks.awardWelcomeBonus).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: LOCATIE, actorId: ANNA }),
    );
  });

  it("met een geverifieerd domein: precies hetzelfde", async () => {
    locatieIsActief();
    mocks.antwoorden.set("organization_members", [null, null, { id: "lid", status: "active" }]);
    mocks.antwoorden.set("organization_contacts", [null]);
    mocks.antwoorden.set("organization_domains", [{ id: "domein" }]);

    const uitkomst = await completeRegistration({
      userId: ANNA,
      userEmail: "anna@school.nl",
      values: waarden,
      organizationId: LOCATIE,
    });

    expect(uitkomst).toMatchObject({ ok: true, state: "active" });
    expect(startmomentGevraagd()).toBe(true);
    expect(mocks.awardWelcomeBonus).toHaveBeenCalledOnce();
  });

  it("zonder geverifieerd adres of domein: wachten op goedkeuring, nog geen punten", async () => {
    locatieIsActief();
    mocks.antwoorden.set("organization_members", [null]);
    mocks.antwoorden.set("organization_contacts", [null]);
    mocks.antwoorden.set("organization_domains", [null]);

    const uitkomst = await completeRegistration({
      userId: ANNA,
      userEmail: "anna@school.nl",
      values: waarden,
      organizationId: LOCATIE,
    });

    expect(uitkomst).toMatchObject({ ok: true, state: "pending" });
    expect(startmomentGevraagd()).toBe(false);
    expect(mocks.awardWelcomeBonus).not.toHaveBeenCalled();
  });
});
