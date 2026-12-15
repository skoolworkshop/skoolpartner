import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Wie krijgt de punten van een boeking? (punten per docent)
 *
 * De punten gaan naar de docent wiens e-mailadres op de definitieve
 * boekingsbevestiging staat. Heeft die nog geen account, dan tellen de punten
 * pas vanaf registratie, tenzij hij zich binnen zeven dagen na de boeking
 * registreert.
 *
 * Draait de echte toekenningscode (awardPointsForBooking en
 * kenRecenteBoekingenToe) tegen de echte migraties in PGlite.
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

import { awardPointsForBooking, kenRecenteBoekingenToe } from "@/lib/loyalty/ledger";
import { bookingQualifiesForDocent, REGISTRATIE_TERMIJN_DAGEN } from "@/lib/loyalty/period";

let db: PGlite;
let school: string;

const DAG = 24 * 60 * 60 * 1000;

async function een<T>(sql: string, params: unknown[] = []): Promise<T> {
  const r = await db.query<T>(sql, params);
  expect(r.rows.length).toBeGreaterThan(0);
  return r.rows[0];
}

async function saldo(gebruiker: string | null): Promise<number> {
  const rij = await een<{ punten: number }>(
    "select public.loyalty_owner_points($1::uuid, $2::uuid) as punten",
    [school, gebruiker],
  );
  return rij.punten;
}

/** Een docent die zich registreert op een bepaald moment. */
async function registreer(mail: string, geregistreerdOp: Date): Promise<string> {
  const gebruiker = await een<{ id: string }>("insert into auth.users (email) values ($1) returning id", [mail]);
  await db.query("insert into public.profiles (id, email) values ($1, $2) on conflict (id) do nothing", [gebruiker.id, mail]);
  await db.query(
    "insert into public.organization_members (organization_id, user_id, role, status, source) values ($1, $2, 'beheerder', 'active', 'admin_manual')",
    [school, gebruiker.id],
  );
  await db.query("select public.ensure_loyalty_account($1::uuid, $2::uuid)", [school, gebruiker.id]);
  await db.query("update public.loyalty_accounts set enrolled_at = $3 where organization_id = $1 and user_id = $2", [
    school,
    gebruiker.id,
    geregistreerdOp.toISOString(),
  ]);
  return gebruiker.id;
}

/** Een definitieve boeking van 2 x 90 minuten, geboekt op een bepaald moment. */
async function boek(mail: string, geboektOp: Date, naam: string): Promise<string> {
  const rij = await een<{ id: string }>(
    `insert into public.bookings
       (organization_id, workshop_name, workshop_count, minutes_per_workshop, scheduled_date,
        status, origin, contact_email, contact_name, booked_at)
     values ($1, $2, 2, 90, current_date + 14, 'confirmed', 'email_parser', $3, $3, $4)
     returning id`,
    [school, naam, mail, geboektOp.toISOString()],
  );
  return rij.id;
}

beforeAll(async () => {
  db = await PGlite.create();
  gedeeld.db = db;
  await db.exec(STUBS);
  const map = path.join(process.cwd(), "supabase", "migrations");
  for (const bestand of (await readdir(map)).filter((naam) => naam.endsWith(".sql")).sort()) {
    await db.exec(await readFile(path.join(map, bestand), "utf8"));
  }
  school = (
    await een<{ id: string }>(
      "insert into public.organizations (name, slug, verified_at) values ('Testschool', 'testschool', now()) returning id",
    )
  ).id;
}, 120_000);

describe("de registratietermijn van zeven dagen", () => {
  it("is zeven dagen", () => {
    expect(REGISTRATIE_TERMIJN_DAGEN).toBe(7);
  });

  it("telt een boeking tot en met zeven dagen vóór de registratie mee, en een oudere niet", () => {
    const registratie = "2026-12-15T10:00:00Z";
    expect(bookingQualifiesForDocent({ booked_at: "2026-12-08T10:00:00Z", created_at: "x" }, registratie)).toBe(true);
    expect(bookingQualifiesForDocent({ booked_at: "2026-12-08T09:59:00Z", created_at: "x" }, registratie)).toBe(false);
    expect(bookingQualifiesForDocent({ booked_at: "2026-12-20T10:00:00Z", created_at: "x" }, registratie)).toBe(true);
    expect(bookingQualifiesForDocent({ booked_at: null, created_at: "2026-12-10T00:00:00Z" }, registratie)).toBe(true);
    expect(bookingQualifiesForDocent({ booked_at: "2026-12-14T10:00:00Z", created_at: "x" }, null)).toBe(false);
  });
});

describe("punten gaan naar de docent van de bevestiging", () => {
  let anna: string;
  let bram: string;

  it("krijgt Anna de punten van haar eigen boeking, en Bram niet", async () => {
    anna = await registreer("anna@school.test", new Date(Date.now() - 30 * DAG));
    bram = await registreer("bram@school.test", new Date(Date.now() - 30 * DAG));
    const boeking = await boek("anna@school.test", new Date(Date.now() - 2 * DAG), "Workshop Hiphop");

    const uitkomst = await awardPointsForBooking(boeking);
    expect(uitkomst.ok).toBe(true);
    // 2 x 90 minuten = 3 uur, 100 punten per uur.
    expect(uitkomst.points).toBe(300);

    const regel = await een<{ user_id: string; status: string }>(
      "select user_id, status from public.loyalty_transactions where booking_id = $1",
      [boeking],
    );
    expect(regel).toEqual({ user_id: anna, status: "pending" });
    expect(await saldo(bram)).toBe(0);
  });

  it("geeft een boeking geen tweede keer punten", async () => {
    const boeking = await een<{ id: string }>("select id from public.bookings where workshop_name = 'Workshop Hiphop'");
    const nogmaals = await awardPointsForBooking(boeking.id);
    expect(nogmaals.ok).toBe(false);
  });

  it("slaat een boeking over als de docent nog geen account heeft", async () => {
    const boeking = await boek("carla@school.test", new Date(Date.now() - 3 * DAG), "Workshop Dans");
    const uitkomst = await awardPointsForBooking(boeking);
    expect(uitkomst).toMatchObject({ ok: false, skipped: "Contactpersoon heeft nog geen account" });
  });

  it("telt die boeking alsnog als Carla zich binnen zeven dagen registreert", async () => {
    const carla = await registreer("carla@school.test", new Date());
    const aantal = await kenRecenteBoekingenToe({ organizationId: school, userId: carla });
    expect(aantal).toBe(1);
    const regel = await een<{ user_id: string; points: number }>(
      "select t.user_id, t.points from public.loyalty_transactions t join public.bookings b on b.id = t.booking_id where b.workshop_name = 'Workshop Dans'",
    );
    expect(regel).toEqual({ user_id: carla, points: 300 });
  });

  it("telt een boeking van meer dan zeven dagen vóór de registratie niet", async () => {
    const oud = await boek("dirk@school.test", new Date(Date.now() - 9 * DAG), "Workshop Graffiti");
    const dirk = await registreer("dirk@school.test", new Date());
    expect(await kenRecenteBoekingenToe({ organizationId: school, userId: dirk })).toBe(0);
    const uitkomst = await awardPointsForBooking(oud);
    expect(uitkomst.ok).toBe(false);
    expect(uitkomst.skipped).toMatch(/registratie van de docent/);
    expect(await saldo(dirk)).toBe(0);
  });

  it("verwart een e-mailadres met een liggend streepje niet met een ander adres", async () => {
    await boek("e_f@school.test", new Date(Date.now() - 1 * DAG), "Workshop Rap");
    const exf = await registreer("exf@school.test", new Date());
    expect(await kenRecenteBoekingenToe({ organizationId: school, userId: exf })).toBe(0);
  });
});
