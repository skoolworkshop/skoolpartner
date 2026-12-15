import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * CJP-tegoed vervalt niet (migratie 053).
 *
 * WAT HIER VASTLIGT
 *
 *   Het saldo is de som van het hele grootboek van een locatie, ongeacht
 *   schooljaar. Tegoed van vóór 1 september blijft daarna gewoon staan, en
 *   afboeken in een nieuw schooljaar kan tot het volledige saldo.
 *
 *   Een aanvraag van eind augustus die in september wordt bevestigd, wordt
 *   bijgeschreven op het moment van bevestigen en telt gewoon mee. De aanvraag
 *   houdt haar eigen datum en schooljaar.
 *
 *   Het saldo na elke regel komt uit de database, over het hele grootboek. Dat
 *   klopt dus ook als er meer dan 50 regels zijn en maar een deel wordt
 *   opgehaald.
 *
 *   Een school ziet niets van een andere school, ook niet via het grootboek.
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

const gedeeld = vi.hoisted(() => ({ db: null as unknown }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", async () => {
  const { pgliteSupabase } = await import("./helpers/pglite-supabase");
  return {
    createServiceSupabase: () => pgliteSupabase(gedeeld.db as PGlite),
    createServerSupabase: async () => pgliteSupabase(gedeeld.db as PGlite),
  };
});

import { getCreditBalance, getCreditLedger } from "@/lib/tegoed/queries";

let db: PGlite;
let zon: string;
let maan: string;
let lisa: string;
let beheerder: string;

async function een<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, params)).rows[0];
}

async function saldo(organisatie: string): Promise<number> {
  return Number((await een<{ n: number }>("select available_cents as n from public.cjp_credit_balances where organization_id = $1", [organisatie])).n);
}

async function bij(organisatie: string, centen: number, wanneer: string, schooljaar: string) {
  await db.query(
    `insert into public.cjp_credit_transactions (organization_id, amount_cents, type, description, occurred_at, school_year)
     values ($1, $2, 'parking', 'CJP-tegoed bijgeschreven', $3, $4)`,
    [organisatie, centen, wanneer, schooljaar],
  );
}

async function af(organisatie: string, centen: number, wanneer: string, schooljaar: string, factuur: string | null = null) {
  await db.query(
    `insert into public.cjp_credit_transactions (organization_id, amount_cents, type, description, occurred_at, school_year, invoice_number)
     values ($1, $2, 'spend', 'CJP-tegoed gebruikt', $3, $4, $5)`,
    [organisatie, -centen, wanneer, schooljaar, factuur],
  );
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
  zon = (await een<{ id: string }>("insert into public.organizations (name, slug) values ('Basisschool De Zon', 'de-zon') returning id")).id;
  maan = (await een<{ id: string }>("insert into public.organizations (name, slug) values ('Basisschool De Maan', 'de-maan') returning id")).id;
  const u = await een<{ id: string }>("insert into auth.users (email) values ('lisa@zon.test') returning id");
  lisa = u.id;
  await db.query("insert into public.profiles (id, email, full_name) values ($1, 'lisa@zon.test', 'Lisa Zon') on conflict (id) do nothing", [lisa]);
  await db.query(
    "insert into public.organization_members (organization_id, user_id, role, status, source) values ($1, $2, 'beheerder', 'active', 'admin_manual')",
    [zon, lisa],
  );
  const b = await een<{ id: string }>("insert into auth.users (email) values ('beheer@skoolworkshop.test') returning id");
  beheerder = b.id;
  await db.query("insert into public.profiles (id, email, full_name, is_admin) values ($1, 'beheer@skoolworkshop.test', 'Beheer', true) on conflict (id) do nothing", [beheerder]);
}, 120_000);

describe("tegoed vervalt niet bij een nieuw schooljaar", () => {
  it("€ 1.500 in juni, € 400 in juli: € 1.100", async () => {
    await bij(zon, 150000, "2025-06-10T10:00:00Z", "2024/2025");
    await af(zon, 40000, "2025-07-02T10:00:00Z", "2024/2025", "20250088");
    expect(await saldo(zon)).toBe(110000);
  });

  it("na 1 september staat er nog steeds € 1.100", async () => {
    // Het lopende schooljaar is inmiddels een ander dan 2024/2025: dit is
    // precies de situatie waarin het tegoed vroeger uit beeld verdween.
    const nu = await een<{ jaar: string }>("select public.cjp_school_year(now()) as jaar");
    expect(nu.jaar).not.toBe("2024/2025");
    expect(await saldo(zon)).toBe(110000);
  });

  it("€ 600 erbij in het nieuwe schooljaar: € 1.700", async () => {
    await bij(zon, 60000, "2025-09-15T10:00:00Z", "2025/2026");
    expect(await saldo(zon)).toBe(170000);
  });

  it("€ 700 afboeken met de echte afboekfunctie: € 1.000, over schooljaren heen", async () => {
    await db.query("select public.spend_cjp_credit($1::uuid, 70000, null, '20260190', $2::uuid, null)", [zon, beheerder]);
    expect(await saldo(zon)).toBe(100000);
  });

  it("weigert meer af te boeken dan er in totaal staat, en laat dan alles ongemoeid", async () => {
    await expect(db.query("select public.spend_cjp_credit($1::uuid, 100001, null, null, $2::uuid, null)", [zon, beheerder])).rejects.toThrow(/Onvoldoende tegoed/);
    expect(await saldo(zon)).toBe(100000);
  });

  it("telt totaal geparkeerd en totaal gebruikt ook over alle schooljaren", async () => {
    const r = await een<{ added_cents: number; spent_cents: number }>(
      "select added_cents, spent_cents from public.cjp_credit_balances where organization_id = $1",
      [zon],
    );
    expect(r).toEqual({ added_cents: 210000, spent_cents: 110000 });
  });
});

describe("aanvraag eind augustus, bevestiging in september", () => {
  it("wordt bijgeschreven op het moment van bevestigen en telt gewoon mee", async () => {
    const voor = await saldo(zon);
    const aanvraag = await een<{ id: string }>(
      `insert into public.cjp_parking_requests
         (organization_id, school_name, cjp_school_number, holder_name, holder_email, amount_cents, created_at, school_year)
       values ($1, 'Basisschool De Zon', 'CJP-4711', 'Lisa Zon', 'lisa@zon.test', 25000, '2025-08-28T09:00:00Z', '2024/2025')
       returning id`,
      [zon],
    );
    await db.query("select public.confirm_cjp_parking($1::uuid, $2::uuid, null)", [aanvraag.id, beheerder]);
    expect(await saldo(zon)).toBe(voor + 25000);

    // De aanvraag houdt haar eigen datum en schooljaar; de bijschrijving is
    // van het moment van bevestigen.
    const a = await een<{ created_at: string; school_year: string; status: string; decided_at: string }>(
      "select created_at::text, school_year, status, decided_at::text from public.cjp_parking_requests where id = $1",
      [aanvraag.id],
    );
    expect(a.created_at.startsWith("2025-08-28")).toBe(true);
    expect(a.school_year).toBe("2024/2025");
    expect(a.status).toBe("confirmed");
    const t = await een<{ occurred_at: string; school_year: string; nu_jaar: string; na_aanvraag: boolean }>(
      `select t.occurred_at::text, t.school_year, public.cjp_school_year(now()) as nu_jaar, t.occurred_at > r.created_at as na_aanvraag
       from public.cjp_credit_transactions t join public.cjp_parking_requests r on r.id = t.request_id where r.id = $1`,
      [aanvraag.id],
    );
    expect(t.na_aanvraag).toBe(true);
    expect(t.school_year).toBe(t.nu_jaar);

    // Nog een keer bevestigen levert niets extra op.
    await db.query("select public.confirm_cjp_parking($1::uuid, $2::uuid, null)", [aanvraag.id, beheerder]);
    expect(await saldo(zon)).toBe(voor + 25000);
    // En geen SkoolPoints.
    expect(Number((await een<{ n: number }>("select count(*)::int as n from public.loyalty_transactions where organization_id = $1", [zon])).n)).toBe(0);
  });
});

describe("saldo na elke regel, ook bij meer dan 50 regels", () => {
  it("klopt per regel met een eigen optelling over het hele grootboek", async () => {
    // 60 regels erbij, afwisselend bij en af, verspreid over drie schooljaren.
    for (let i = 0; i < 60; i += 1) {
      const maand = String((i % 12) + 1).padStart(2, "0");
      const jaar = 2023 + Math.floor(i / 20);
      const wanneer = `${jaar}-${maand}-${String((i % 27) + 1).padStart(2, "0")}T08:00:00Z`;
      const schooljaar = Number(maand) >= 9 ? `${jaar}/${jaar + 1}` : `${jaar - 1}/${jaar}`;
      if (i % 3 === 2) await af(maan, 1000 + i, wanneer, schooljaar);
      else await bij(maan, 5000 + i * 10, wanneer, schooljaar);
    }

    const alles = await db.query<{ amount_cents: number; saldo_na_cents: number }>(
      "select amount_cents, saldo_na_cents from public.cjp_credit_ledger where organization_id = $1 order by occurred_at, created_at, id",
      [maan],
    );
    expect(alles.rows).toHaveLength(60);
    let lopend = 0;
    for (const rij of alles.rows) {
      lopend += Number(rij.amount_cents);
      expect(Number(rij.saldo_na_cents)).toBe(lopend);
    }
    // Het saldo na de nieuwste regel is het actuele saldo.
    expect(lopend).toBe(await saldo(maan));
  });

  it("geeft bij alleen de nieuwste 25 regels (en daarna 50) hetzelfde saldo per regel", async () => {
    const volledig = await db.query<{ id: string; saldo_na_cents: number }>(
      "select id, saldo_na_cents from public.cjp_credit_ledger where organization_id = $1 order by occurred_at desc, created_at desc, id desc",
      [maan],
    );
    const verwacht = new Map(volledig.rows.map((r) => [r.id, Number(r.saldo_na_cents)]));

    const eerste = await getCreditLedger(maan, 25);
    expect(eerste.rijen).toHaveLength(25);
    expect(eerste.meer).toBe(true);
    expect(eerste.rijen[0].saldo_na_cents).toBe(await saldo(maan));
    for (const rij of eerste.rijen) expect(rij.saldo_na_cents).toBe(verwacht.get(rij.id));

    const meer = await getCreditLedger(maan, 50);
    expect(meer.rijen).toHaveLength(50);
    expect(meer.rijen.slice(0, 25).map((r) => r.id)).toEqual(eerste.rijen.map((r) => r.id));
    for (const rij of meer.rijen) expect(rij.saldo_na_cents).toBe(verwacht.get(rij.id));

    const rest = await getCreditLedger(maan, 75);
    expect(rest.rijen).toHaveLength(60);
    expect(rest.meer).toBe(false);
  });

  it("geeft het actuele saldo ook via de query van het portaal", async () => {
    expect((await getCreditBalance(maan)).available_cents).toBe(await saldo(maan));
  });
});

describe("wat een school van een andere school ziet", () => {
  it("ziet in het grootboek en het saldo alleen de eigen locatie", async () => {
    const regels = await als(lisa, () =>
      db.query<{ organization_id: string }>("select organization_id from public.cjp_credit_ledger"),
    );
    expect(regels.rows.length).toBeGreaterThan(0);
    expect(regels.rows.every((r) => r.organization_id === zon)).toBe(true);

    const vreemd = await als(lisa, () =>
      db.query("select * from public.cjp_credit_ledger where organization_id = $1", [maan]),
    );
    expect(vreemd.rows).toHaveLength(0);

    const saldi = await als(lisa, () =>
      db.query<{ organization_id: string; available_cents: number }>(
        "select organization_id, available_cents from public.cjp_credit_balances where available_cents <> 0",
      ),
    );
    expect(saldi.rows.map((r) => r.organization_id)).toEqual([zon]);
  });

  it("kan het grootboek als bezoeker zonder account niet lezen", async () => {
    await db.exec("set role anon;");
    try {
      await expect(db.query("select * from public.cjp_credit_ledger")).rejects.toThrow(/permission denied/);
    } finally {
      await db.exec("reset role;");
    }
  });
});
