import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * CJP-tegoed: de school vraagt zelf aan, of Skool Workshop doet het namens haar.
 *
 * WAT HIER VASTLIGT
 *
 *   Twee ingangen, één systeem. Een aanvraag uit het klantportaal en een
 *   aanvraag uit het beheer komen in dezelfde tabel, worden met dezelfde
 *   databasefunctie bevestigd en schrijven in hetzelfde grootboek. Het enige
 *   verschil is de bron, en die staat bij de aanvraag en in het logboek.
 *
 *   Een bedrag blijft een bedrag in euro's: € 1.850 parkeren is € 1.850
 *   tegoed. Parkeren levert geen SkoolPoints op, ook niet bij bevestigen
 *   (migratie 052). Eerder toegekende bonuspunten blijven staan.
 *
 *   Dubbelklikken, opnieuw bevestigen of twee verzoeken tegelijk leveren nooit
 *   dubbel tegoed of dubbele regels op. Een school ziet en
 *   wijzigt niets van een andere school, leest de interne notitie niet, en kan
 *   zich niet voordoen als beheerder.
 *
 * Alles draait tegen de echte migraties. Alle namen zijn verzonnen.
 */

const STUBS = `
create role anon; create role authenticated; create role service_role;
create schema if not exists auth; create schema if not exists extensions;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(), email text,
  raw_user_meta_data jsonb default '{}'::jsonb, created_at timestamptz not null default now());
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create or replace function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon') $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
`;

const gedeeld = vi.hoisted(() => ({
  db: null as unknown,
  sessie: null as null | { userId: string; email: string; isAdmin: boolean; activeOrganizationId: string },
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: async () => {
    throw new Error("geen request");
  },
}));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  },
}));
vi.mock("@/lib/tegoed/notify", () => ({
  notifyNewParkingRequest: vi.fn(async () => ({ sent: true })),
  bewaarWebordernummer: vi.fn(async () => undefined),
  mailWeborderGoedkeuren: vi.fn(async () => ({ sent: true, message: "" })),
}));
vi.mock("@/lib/supabase/server", async () => {
  const { pgliteSupabase } = await import("./helpers/pglite-supabase");
  return {
    createServiceSupabase: () => pgliteSupabase(gedeeld.db as PGlite),
    createServerSupabase: async () => pgliteSupabase(gedeeld.db as PGlite),
  };
});
vi.mock("@/lib/settings", async () => {
  // De echte waarden uit de database, zodat de test de bestaande regels volgt
  // en niet een eigen minimum of bonus verzint.
  async function lees() {
    const db = gedeeld.db as PGlite;
    const r = await db.query<{ key: string; value: unknown }>(
      "select key, value from public.app_settings where key like 'cjp_%'",
    );
    const waarden = Object.fromEntries(r.rows.map((rij) => [rij.key, rij.value]));
    return {
      cjp_parking_enabled: waarden.cjp_parking_enabled ?? true,
    };
  }
  return { getSettings: lees, getSettingsWithServiceRole: lees };
});
vi.mock("@/lib/auth/session", () => ({
  requireMember: async () => {
    if (!gedeeld.sessie) throw new Error("niet ingelogd");
    return { ...gedeeld.sessie, customerPreview: null };
  },
  requireAdmin: async () => {
    if (!gedeeld.sessie?.isAdmin) throw Object.assign(new Error("NEXT_REDIRECT"), { url: "/geen-toegang" });
    return gedeeld.sessie;
  },
}));

import { maakAanvraagNamensSchoolAction } from "@/app/admin/cjp-tegoed/actions";
import { submitParkingRequest } from "@/app/(portal)/skoolpartner/cjp-tegoed/actions";
import { confirmParkingRequest, createParkingRequest } from "@/lib/tegoed/mutations";
import { getAanvraagGegevens } from "@/lib/tegoed/queries";
import { stelAanvraagVoor } from "@/lib/tegoed/voorstel";
import { validateParkingInput } from "@/lib/tegoed/regels";

let db: PGlite;
let noord: string;
let zuid: string;
let west: string;
let anna: string;
let bram: string;
let beheerder: string;

async function een<T>(sql: string, params: unknown[] = []): Promise<T> {
  const r = await db.query<T>(sql, params);
  return r.rows[0];
}

async function aantal(sql: string, params: unknown[] = []): Promise<number> {
  return Number((await een<{ n: number }>(sql, params)).n);
}

async function gebruiker(mail: string, naam: string, extra: { is_admin?: boolean; phone?: string } = {}) {
  const u = await een<{ id: string }>("insert into auth.users (email) values ($1) returning id", [mail]);
  await db.query(
    "insert into public.profiles (id, email, full_name, phone, is_admin) values ($1, $2, $3, $4, $5) on conflict (id) do update set full_name = excluded.full_name, phone = excluded.phone, is_admin = excluded.is_admin",
    [u.id, mail, naam, extra.phone ?? null, extra.is_admin ?? false],
  );
  return u.id;
}

async function lid(organisatie: string, gebruikerId: string) {
  await db.query(
    "insert into public.organization_members (organization_id, user_id, role, status, source) values ($1, $2, 'beheerder', 'active', 'admin_manual')",
    [organisatie, gebruikerId],
  );
  await db.query("select public.ensure_loyalty_account($1::uuid, $2::uuid)", [organisatie, gebruikerId]);
}

function formulier(velden: Record<string, string>): FormData {
  const data = new FormData();
  for (const [sleutel, waarde] of Object.entries(velden)) data.set(sleutel, waarde);
  return data;
}

const AANVRAAG = {
  school_name: "Testschool",
  cjp_school_number: "CJP-12345",
  holder_name: "Test Budgethouder",
  holder_email: "budget@school.test",
  holder_phone: "0612345678",
};

/** Een serveractie die eindigt met redirect: geeft het adres terug. */
async function metRedirect(werk: Promise<unknown>): Promise<string | null> {
  try {
    await werk;
    return null;
  } catch (fout) {
    const url = (fout as { url?: string }).url;
    if (url) return url;
    throw fout;
  }
}

async function als<T>(gebruikerId: string, werk: () => Promise<T>): Promise<T> {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${gebruikerId}', false);`);
  try {
    return await werk();
  } finally {
    await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);");
  }
}

beforeAll(async () => {
  db = await PGlite.create();
  gedeeld.db = db;
  await db.exec(STUBS);
  const map = path.join(process.cwd(), "supabase", "migrations");
  for (const bestand of (await readdir(map)).filter((naam) => naam.endsWith(".sql")).sort()) {
    await db.exec(await readFile(path.join(map, bestand), "utf8"));
  }

  noord = (await een<{ id: string }>(
    "insert into public.organizations (name, slug, cjp_school_number) values ('De Linde, locatie Noord', 'linde-noord', 'CJP-11111') returning id",
  )).id;
  zuid = (await een<{ id: string }>(
    "insert into public.organizations (name, slug, cjp_school_number, phone) values ('De Linde, locatie Zuid', 'linde-zuid', 'CJP-22222', '0101234567') returning id",
  )).id;
  west = (await een<{ id: string }>(
    "insert into public.organizations (name, slug) values ('De Linde, locatie West', 'linde-west') returning id",
  )).id;

  anna = await gebruiker("anna@noord.test", "Anna Noord");
  bram = await gebruiker("bram@zuid.test", "Bram Zuid", { phone: "0687654321" });
  beheerder = await gebruiker("beheer@skoolworkshop.test", "Beheerder", { is_admin: true });
  await lid(noord, anna);
  await lid(zuid, bram);
}, 120_000);

let aanvraagNoord: string;
let aanvraagZuid: string;

describe("de school vraagt zelf aan", () => {
  it("komt binnen als aanvraag uit het klantportaal, bij haar eigen locatie", async () => {
    gedeeld.sessie = { userId: anna, email: "anna@noord.test", isAdmin: false, activeOrganizationId: noord };
    const uitkomst = await submitParkingRequest({ status: "idle" }, formulier({ ...AANVRAAG, amount: "1.250,00" }));
    expect(uitkomst.status).toBe("ok");

    const rij = await een<{ id: string; organization_id: string; source: string; requested_by: string; status: string; amount_cents: number }>(
      "select id, organization_id, source, requested_by, status, amount_cents from public.cjp_parking_requests where organization_id = $1",
      [noord],
    );
    aanvraagNoord = rij.id;
    expect(rij).toMatchObject({ organization_id: noord, source: "klantportaal", requested_by: anna, status: "requested", amount_cents: 125000 });
  });

  it("levert bij het aanvragen nog geen tegoed en geen SkoolPoints op", async () => {
    expect(await aantal("select count(*)::int as n from public.cjp_credit_transactions where organization_id = $1", [noord])).toBe(0);
    expect(await aantal("select count(*)::int as n from public.loyalty_transactions where organization_id = $1", [noord])).toBe(0);
  });

  it("kan zich niet voordoen als beheerder: een veld 'source' of notitie in het formulier telt niet", async () => {
    // Eerst de vorige afwijzen, anders staat er al een aanvraag open.
    await db.query("update public.cjp_parking_requests set status = 'rejected' where id = $1", [aanvraagNoord]);
    gedeeld.sessie = { userId: anna, email: "anna@noord.test", isAdmin: false, activeOrganizationId: noord };
    const uitkomst = await submitParkingRequest(
      { status: "idle" },
      formulier({ ...AANVRAAG, amount: "1000", source: "beheer", internal_note: "ik ben beheerder" }),
    );
    expect(uitkomst.status).toBe("ok");
    const rij = await een<{ id: string; source: string; internal_note: string | null }>(
      "select id, source, internal_note from public.cjp_parking_requests where organization_id = $1 and status = 'requested'",
      [noord],
    );
    aanvraagNoord = rij.id;
    expect(rij.source).toBe("klantportaal");
    expect(rij.internal_note).toBeNull();
  });

  it("kan als klant de beheeractie niet gebruiken", async () => {
    gedeeld.sessie = { userId: anna, email: "anna@noord.test", isAdmin: false, activeOrganizationId: noord };
    const voor = await aantal("select count(*)::int as n from public.cjp_parking_requests");
    const url = await metRedirect(
      maakAanvraagNamensSchoolAction({ status: "idle" }, formulier({ ...AANVRAAG, amount: "5000", organization_id: zuid })),
    );
    expect(url).toBe("/geen-toegang");
    expect(await aantal("select count(*)::int as n from public.cjp_parking_requests")).toBe(voor);
  });
});

describe("Skool Workshop vraagt aan namens de school", () => {
  it("vult bekende gegevens van de school in", async () => {
    const gegevens = await getAanvraagGegevens(zuid);
    expect(gegevens).not.toBeNull();
    const voorstel = stelAanvraagVoor(gegevens!.organisatie, gegevens!.contacten);
    expect(voorstel).toMatchObject({
      schoolName: "De Linde, locatie Zuid",
      cjpSchoolNumber: "CJP-22222",
      holderName: "Bram Zuid",
      holderEmail: "bram@zuid.test",
      holderPhone: "0687654321",
      herkomst: "contactpersoon",
    });
  });

  it("valt terug op de organisatie als er nog geen contactpersoon is", () => {
    const voorstel = stelAanvraagVoor(
      { name: "Nieuwe School", cjp_school_number: null, contact_email: "info@nieuw.test", phone: "010" },
      [],
    );
    expect(voorstel).toMatchObject({ holderName: "", holderEmail: "info@nieuw.test", herkomst: "organisatie" });
  });

  it("schrijft het tegoed meteen bij de gekozen locatie bij, met bron beheer en de interne notitie", async () => {
    gedeeld.sessie = { userId: beheerder, email: "beheer@skoolworkshop.test", isAdmin: true, activeOrganizationId: noord };
    const url = await metRedirect(
      maakAanvraagNamensSchoolAction(
        { status: "idle" },
        formulier({
          ...AANVRAAG,
          school_name: "De Linde, locatie Zuid",
          amount: "1.850,00",
          organization_id: zuid,
          internal_note: "Telefonisch doorgegeven door de conrector",
        }),
      ),
    );
    expect(url).toMatch(/^\/admin\/cjp-tegoed\?bijgeschreven=/);

    const rij = await een<{ id: string; organization_id: string; source: string; internal_note: string; requested_by: string; amount_cents: number; status: string }>(
      "select id, organization_id, source, internal_note, requested_by, amount_cents, status from public.cjp_parking_requests where organization_id = $1",
      [zuid],
    );
    aanvraagZuid = rij.id;
    expect(rij).toMatchObject({
      organization_id: zuid,
      source: "beheer",
      internal_note: "Telefonisch doorgegeven door de conrector",
      requested_by: beheerder,
      amount_cents: 185000,
      // Geen aanvraag die nog bevestigd moet worden: hij is meteen bevestigd.
      status: "confirmed",
    });
    expect(
      await aantal("select coalesce(sum(amount_cents), 0)::int as n from public.cjp_credit_transactions where organization_id = $1", [zuid]),
    ).toBe(185000);
    // Niet per ongeluk bij de school waar de beheerder toevallig "actief" stond.
    expect(await aantal("select count(*)::int as n from public.cjp_parking_requests where organization_id = $1 and source = 'beheer'", [noord])).toBe(0);
  });

  it("schrijft niet bij zolang de school zelf nog een aanvraag open heeft staan", async () => {
    gedeeld.sessie = { userId: beheerder, email: "beheer@skoolworkshop.test", isAdmin: true, activeOrganizationId: noord };
    const voor = await aantal("select count(*)::int as n from public.cjp_parking_requests where organization_id = $1", [noord]);
    const uitkomst = await maakAanvraagNamensSchoolAction(
      { status: "idle" },
      formulier({ ...AANVRAAG, amount: "2000", organization_id: noord }),
    );
    expect(uitkomst.status).toBe("error");
    expect(uitkomst.message).toContain("al een CJP-aanvraag open");
    expect(await aantal("select count(*)::int as n from public.cjp_parking_requests where organization_id = $1", [noord])).toBe(voor);
  });

  it("kent geen minimumbedrag", async () => {
    gedeeld.sessie = { userId: beheerder, email: "beheer@skoolworkshop.test", isAdmin: true, activeOrganizationId: noord };
    const fout = await maakAanvraagNamensSchoolAction(
      { status: "idle" },
      formulier({ ...AANVRAAG, amount: "0", organization_id: zuid }),
    );
    // Nul kan niet, maar dat is geen minimum: alles boven nul mag.
    expect(fout.status).toBe("error");
    expect(fout.errors?.amount).toContain("groter dan nul");
  });

  it("laat bij twee verzoeken op hetzelfde moment er maar één door", async () => {
    const snapshot = {
      schoolName: "De Linde, locatie West",
      cjpSchoolNumber: "CJP-33333",
      holderName: "Test",
      holderEmail: "west@school.test",
      holderPhone: null,
      amountCents: 150000,
    };
    const bron = { soort: "beheer" as const, adminId: beheerder, adminEmail: "beheer@skoolworkshop.test", internalNote: null };
    const uitkomsten = await Promise.all([
      createParkingRequest({ organizationId: west, snapshot, bron }),
      createParkingRequest({ organizationId: west, snapshot, bron }),
    ]);
    expect(uitkomsten.filter((u) => u.ok)).toHaveLength(1);
    expect(await aantal("select count(*)::int as n from public.cjp_parking_requests where organization_id = $1", [west])).toBe(1);
  });
});

describe("de database zelf", () => {
  it("weigert een tweede open aanvraag voor dezelfde locatie, ook buiten de applicatie om", async () => {
    // PGlite voert verzoeken na elkaar uit; daarom hier rechtstreeks de regel
    // die bij echte gelijktijdigheid het laatste woord heeft.
    await expect(
      db.query(
        "insert into public.cjp_parking_requests (organization_id, school_name, cjp_school_number, holder_name, holder_email, amount_cents) values ($1, 'x', 'CJP-1', 'x', 'x@x.test', 100000)",
        [west],
      ),
    ).rejects.toThrow(/cjp_requests_een_open_per_locatie/);
  });

  it("zet een aanvraag zonder bron op klantportaal", async () => {
    const r = await een<{ source: string }>(
      "select source from public.cjp_parking_requests where organization_id = $1 order by created_at limit 1",
      [noord],
    );
    expect(r.source).toBe("klantportaal");
  });
});

describe("bevestigen", () => {
  it("schrijft precies het bedrag in euro's bij, en geeft geen SkoolPoints", async () => {
    const puntenVoor = await aantal("select count(*)::int as n from public.loyalty_transactions where organization_id = $1", [zuid]);
    const uitkomst = await confirmParkingRequest({
      requestId: aanvraagZuid,
      actorId: beheerder,
      actorEmail: "beheer@skoolworkshop.test",
      note: null,
    });
    expect(uitkomst.ok).toBe(true);

    const tegoed = await een<{ n: number; som: number }>(
      "select count(*)::int as n, coalesce(sum(amount_cents), 0)::int as som from public.cjp_credit_transactions where organization_id = $1",
      [zuid],
    );
    expect(tegoed).toEqual({ n: 1, som: 185000 });

    // Geen enkele puntenregel erbij, en de aanvraag verwijst naar geen bonus.
    expect(await aantal("select count(*)::int as n from public.loyalty_transactions where organization_id = $1", [zuid])).toBe(puntenVoor);
    expect(await aantal("select count(*)::int as n from public.cjp_bonus_awards where organization_id = $1", [zuid])).toBe(0);
    const aanvraag = await een<{ bonus_transaction_id: string | null }>(
      "select bonus_transaction_id from public.cjp_parking_requests where id = $1",
      [aanvraagZuid],
    );
    expect(aanvraag.bonus_transaction_id).toBeNull();

    const status = await een<{ status: string; decided_by: string }>(
      "select status, decided_by from public.cjp_parking_requests where id = $1",
      [aanvraagZuid],
    );
    expect(status).toEqual({ status: "confirmed", decided_by: beheerder });
  });

  it("levert bij opnieuw bevestigen niets extra op, ook niet rechtstreeks in de database", async () => {
    const nogEens = await confirmParkingRequest({
      requestId: aanvraagZuid,
      actorId: beheerder,
      actorEmail: "beheer@skoolworkshop.test",
      note: null,
    });
    expect(nogEens.ok).toBe(true);
    await db.query("select public.confirm_cjp_parking($1::uuid, $2::uuid, null)", [aanvraagZuid, beheerder]);

    expect(await aantal("select count(*)::int as n from public.cjp_credit_transactions where organization_id = $1", [zuid])).toBe(1);
    expect(await aantal("select coalesce(sum(amount_cents), 0)::int as n from public.cjp_credit_transactions where organization_id = $1", [zuid])).toBe(185000);
    expect(await aantal("select count(*)::int as n from public.loyalty_transactions where organization_id = $1 and type = 'cjp_bonus'", [zuid])).toBe(0);
  });

  it("levert bij twee keer tegelijk bevestigen ook maar één keer tegoed op", async () => {
    await Promise.all([
      confirmParkingRequest({ requestId: aanvraagNoord, actorId: beheerder, actorEmail: "beheer@skoolworkshop.test", note: null }),
      confirmParkingRequest({ requestId: aanvraagNoord, actorId: beheerder, actorEmail: "beheer@skoolworkshop.test", note: null }),
    ]);
    expect(await aantal("select count(*)::int as n from public.cjp_credit_transactions where organization_id = $1", [noord])).toBe(1);
  });

  it("geeft bij een volgende aanvraag van dezelfde locatie gewoon weer tegoed, en geen punten", async () => {
    gedeeld.sessie = { userId: beheerder, email: "beheer@skoolworkshop.test", isAdmin: true, activeOrganizationId: noord };
    // Een tweede keer bijschrijven kan gewoon: er staat niets meer open.
    await metRedirect(
      maakAanvraagNamensSchoolAction({ status: "idle" }, formulier({ ...AANVRAAG, amount: "1500", organization_id: zuid })),
    );

    const tegoed = await een<{ n: number; som: number }>(
      "select count(*)::int as n, sum(amount_cents)::int as som from public.cjp_credit_transactions where organization_id = $1",
      [zuid],
    );
    expect(tegoed).toEqual({ n: 2, som: 335000 });
    expect(await aantal("select count(*)::int as n from public.loyalty_transactions where organization_id = $1 and type = 'cjp_bonus'", [zuid])).toBe(0);
  });
});

describe("een locatie zonder contactpersoon", () => {
  it("krijgt het tegoed, zonder punten", async () => {
    // West heeft nog geen contactpersoon en dus nog geen deelname aan
    // SkoolPartner. Skool Workshop kan wel een aanvraag namens West doen.
    const open = await een<{ id: string }>(
      "select id from public.cjp_parking_requests where organization_id = $1 and status = 'requested'",
      [west],
    );
    const uitkomst = await confirmParkingRequest({
      requestId: open.id,
      actorId: beheerder,
      actorEmail: "beheer@skoolworkshop.test",
      note: null,
    });
    expect(uitkomst.ok).toBe(true);
    expect(await aantal("select coalesce(sum(amount_cents), 0)::int as n from public.cjp_credit_transactions where organization_id = $1", [west])).toBe(150000);
    expect(await aantal("select count(*)::int as n from public.loyalty_transactions where organization_id = $1", [west])).toBe(0);
    expect(await aantal("select count(*)::int as n from public.cjp_bonus_awards where organization_id = $1", [west])).toBe(0);
  });

  it("krijgt ook met een contactpersoon en € 1.000 of meer geen bonus meer", async () => {
    const carla = await gebruiker("carla@west.test", "Carla West");
    await lid(west, carla);
    const snapshot = {
      schoolName: "De Linde, locatie West",
      cjpSchoolNumber: "CJP-33333",
      holderName: "Carla West",
      holderEmail: "carla@west.test",
      holderPhone: null,
      amountCents: 100000,
    };
    const nieuw = await createParkingRequest({
      organizationId: west,
      snapshot,
      bron: { soort: "beheer", adminId: beheerder, adminEmail: "beheer@skoolworkshop.test", internalNote: null },
    });
    expect(nieuw.ok).toBe(true);
    await confirmParkingRequest({ requestId: nieuw.request!.id, actorId: beheerder, actorEmail: "beheer@skoolworkshop.test", note: null });

    expect(await aantal("select count(*)::int as n from public.loyalty_transactions where organization_id = $1 and type = 'cjp_bonus'", [west])).toBe(0);
    expect(await aantal("select count(*)::int as n from public.cjp_bonus_awards where organization_id = $1", [west])).toBe(0);
    expect(await aantal("select coalesce(sum(amount_cents), 0)::int as n from public.cjp_credit_transactions where organization_id = $1", [west])).toBe(250000);
  });
});

describe("de vervallen CJP-bonus", () => {
  it("laat eerder toegekende bonuspunten en de historie staan", async () => {
    // Een bonus uit de tijd dat die nog bestond, zoals er op productie één staat.
    const account = await een<{ id: string }>(
      "select id from public.loyalty_accounts where organization_id = $1 and is_active limit 1",
      [noord],
    );
    const oud = await een<{ id: string }>(
      `insert into public.loyalty_transactions
         (organization_id, account_id, type, status, points, point_value_cents_per_100, description, source, external_reference, available_at)
       values ($1, $2, 'cjp_bonus', 'available', 1000, 250, 'Eenmalige bonus bij minimaal € 1.000 geparkeerd CJP-tegoed', 'portal', 'cjp:historisch', now())
       returning id`,
      [noord, account.id],
    );
    await db.query("insert into public.cjp_bonus_awards (organization_id, transaction_id) values ($1, $2)", [noord, oud.id]);

    // Een nieuwe bevestiging verandert daar niets aan en voegt niets toe.
    const nieuw = await createParkingRequest({
      organizationId: noord,
      snapshot: { schoolName: "De Linde, locatie Noord", cjpSchoolNumber: "CJP-11111", holderName: "Anna Noord", holderEmail: "anna@noord.test", holderPhone: null, amountCents: 1000000 },
      bron: { soort: "beheer", adminId: beheerder, adminEmail: "beheer@skoolworkshop.test", internalNote: null },
    });
    expect(nieuw.ok).toBe(true);
    await confirmParkingRequest({ requestId: nieuw.request!.id, actorId: beheerder, actorEmail: "beheer@skoolworkshop.test", note: null });

    const bonussen = await db.query<{ id: string; points: number; status: string }>(
      "select id, points, status from public.loyalty_transactions where organization_id = $1 and type = 'cjp_bonus'",
      [noord],
    );
    expect(bonussen.rows).toEqual([{ id: oud.id, points: 1000, status: "available" }]);
    expect(await aantal("select count(*)::int as n from public.cjp_bonus_awards where organization_id = $1", [noord])).toBe(1);
  });

  it("staat uit en buiten beeld in de instellingen, zonder dat er iets is verwijderd", async () => {
    const r = await db.query<{ key: string; value: unknown; group_name: string }>(
      "select key, value, group_name from public.app_settings where key in ('cjp_bonus_enabled', 'cjp_bonus_points', 'cjp_bonus_minimum_amount_cents', 'cjp_bonus_cooldown_days', 'cjp_minimum_amount_cents') order by key",
    );
    expect(r.rows).toHaveLength(5);
    expect(r.rows.every((rij) => rij.group_name === "vervallen")).toBe(true);
    expect(r.rows.find((rij) => rij.key === "cjp_bonus_enabled")?.value).toBe(false);
  });

  it("komt ook niet terug als iemand de oude instelling weer aanzet", async () => {
    await db.query("update public.app_settings set value = 'true'::jsonb where key = 'cjp_bonus_enabled'");
    try {
      const nieuw = await createParkingRequest({
        organizationId: zuid,
        snapshot: { schoolName: "De Linde, locatie Zuid", cjpSchoolNumber: "CJP-22222", holderName: "Bram Zuid", holderEmail: "bram@zuid.test", holderPhone: null, amountCents: 500000 },
        bron: { soort: "beheer", adminId: beheerder, adminEmail: "beheer@skoolworkshop.test", internalNote: null },
      });
      await confirmParkingRequest({ requestId: nieuw.request!.id, actorId: beheerder, actorEmail: "beheer@skoolworkshop.test", note: null });
      expect(await aantal("select count(*)::int as n from public.loyalty_transactions where organization_id = $1 and type = 'cjp_bonus'", [zuid])).toBe(0);
    } finally {
      await db.query("update public.app_settings set value = 'false'::jsonb where key = 'cjp_bonus_enabled'");
    }
  });
});

describe("wat een school van een andere school ziet", () => {
  it("ziet alleen de eigen aanvragen", async () => {
    const rijen = await als(anna, () =>
      db.query<{ organization_id: string }>("select organization_id from public.cjp_parking_requests"),
    );
    expect(rijen.rows.length).toBeGreaterThan(0);
    expect(rijen.rows.every((rij) => rij.organization_id === noord)).toBe(true);
  });

  it("kan een aanvraag van een andere school niet wijzigen", async () => {
    await expect(
      als(anna, () =>
        db.query("update public.cjp_parking_requests set amount_cents = 1 where id = $1", [aanvraagZuid]),
      ),
    ).rejects.toThrow();
    expect(Number((await een<{ amount_cents: number }>("select amount_cents from public.cjp_parking_requests where id = $1", [aanvraagZuid])).amount_cents)).toBe(185000);
  });

  it("kan de interne notitie niet lezen, ook niet van de eigen school", async () => {
    await expect(
      als(anna, () => db.query("select internal_note from public.cjp_parking_requests")),
    ).rejects.toThrow(/permission denied/);
  });

  it("kan geen aanvraag zelf in de tabel zetten of zelf bevestigen", async () => {
    await expect(
      als(anna, () =>
        db.query(
          "insert into public.cjp_parking_requests (organization_id, school_name, cjp_school_number, holder_name, holder_email, amount_cents, source) values ($1, 'x', 'CJP-1', 'x', 'x@x.test', 100000, 'beheer')",
          [noord],
        ),
      ),
    ).rejects.toThrow();
    await expect(
      als(anna, () => db.query("select public.confirm_cjp_parking($1::uuid, $2::uuid, null)", [aanvraagZuid, anna])),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("het logboek", () => {
  it("legt bij een aanvraag uit het portaal de klant vast, met bron klantportaal", async () => {
    const regel = await een<{ actor_id: string; actor_role: string; organization_id: string; after_state: Record<string, unknown> }>(
      "select actor_id, actor_role, organization_id, after_state from public.audit_logs where action = 'cjp_parking.requested' and organization_id = $1 order by created_at limit 1",
      [noord],
    );
    expect(regel).toMatchObject({ actor_id: anna, actor_role: "klant", organization_id: noord });
    expect(regel.after_state).toMatchObject({ bron: "klantportaal", namens_school: false, amount_cents: 125000 });
  });

  it("legt bij een aanvraag uit het beheer de beheerder vast, met bron beheer, bedrag en notitie", async () => {
    const regel = await een<{ actor_id: string; actor_role: string; organization_id: string; reason: string; after_state: Record<string, unknown>; created_at: string }>(
      "select actor_id, actor_role, organization_id, reason, after_state, created_at from public.audit_logs where action = 'cjp_parking.requested' and entity_id = $1",
      [aanvraagZuid],
    );
    expect(regel).toMatchObject({ actor_id: beheerder, actor_role: "admin", organization_id: zuid });
    expect(regel.reason).toBe("Telefonisch doorgegeven door de conrector");
    expect(regel.after_state).toMatchObject({ bron: "beheer", namens_school: true, amount_cents: 185000 });
    expect(regel.created_at).toBeTruthy();
  });

  it("legt vast wie bevestigde, en maar één keer", async () => {
    const r = await db.query<{ actor_id: string }>(
      "select actor_id from public.audit_logs where action = 'cjp_parking.confirmed' and entity_id = $1",
      [aanvraagZuid],
    );
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].actor_id).toBe(beheerder);
  });
});

describe("waarvoor het CJP-tegoed bedoeld is", () => {
  const basis = {
    schoolName: "Kandinsky College",
    cjpSchoolNumber: "8115",
    holderName: "Budget Houder",
    holderEmail: "budget@school.nl",
    holderPhone: "",
    amount: "100",
  };

  it("is optioneel", () => {
    expect(validateParkingInput(basis).snapshot?.purpose).toBeNull();
    expect(validateParkingInput({ ...basis, purpose: "   " }).snapshot?.purpose).toBeNull();
  });

  it("bewaart de tekst netjes", () => {
    expect(validateParkingInput({ ...basis, purpose: "  Cultuurdag   klas 3 " }).snapshot?.purpose).toBe(
      "Cultuurdag klas 3",
    );
  });

  it("weigert een te lange tekst", () => {
    const controle = validateParkingInput({ ...basis, purpose: "x".repeat(301) });
    expect(controle.ok).toBe(false);
    expect(controle.errors.purpose).toBeTruthy();
  });
});
