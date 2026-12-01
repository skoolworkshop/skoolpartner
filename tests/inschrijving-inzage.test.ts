import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Online inzage voor een school zonder account.
 *
 *   - De link is de korte naam van de dag: /indeling/school-dag.
 *   - Met de goede code kom je binnen, met een andere niet.
 *   - Een ingetrokken of verlopen toegang werkt niet meer.
 *   - Zonder geldig e-mailadres wordt er niets aangemaakt.
 *   - De code bevat geen tekens die op elkaar lijken.
 *
 * Tegen de echte migraties, met verzonnen gegevens. Er gaat geen mail weg.
 */

const STUBS = `
create role anon; create role authenticated; create role service_role;
create schema if not exists auth; create schema if not exists extensions;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(), email text,
  raw_user_meta_data jsonb default '{}'::jsonb, created_at timestamptz not null default now());
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create or replace function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon') $$;
`;

const gedeeld = vi.hoisted(() => ({ db: null as unknown }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn(async () => undefined) }));
vi.mock("@/lib/site-url", () => ({ resolveSiteUrl: async () => "https://mijn.skoolworkshop.nl" }));
vi.mock("@/lib/env", async (origineel) => ({
  ...(await origineel<typeof import("@/lib/env")>()),
  integrationMode: () => "mock",
}));
vi.mock("@/lib/supabase/server", async () => {
  const { pgliteSupabase: maak } = await import("./helpers/pglite-supabase");
  return { createServiceSupabase: () => maak(gedeeld.db as PGlite) };
});

import { leesToegang, maakToegang, trekToegangIn } from "@/lib/inschrijving/afronden";

let db: PGlite;
let dagId: string;
const BEHEERDER = "11111111-1111-1111-1111-111111111111";

beforeAll(async () => {
  db = await PGlite.create();
  gedeeld.db = db;
  await db.exec(STUBS);
  const map = path.join(process.cwd(), "supabase", "migrations");
  for (const bestand of (await readdir(map)).filter((naam) => naam.endsWith(".sql")).sort()) {
    await db.exec(await readFile(path.join(map, bestand), "utf8"));
  }
  const org = await db.query<{ id: string }>(
    "insert into public.organizations (name, slug) values ('Testcollege Inzage', 'testcollege-inzage') returning id",
  );
  const dag = await db.query<{ id: string }>(
    `insert into public.enrollment_events (organization_id, name, event_date, status, slug)
     values ($1, 'Cultuurdag', '2099-05-31', 'gesloten', 'testcollege-inzage-cultuurdag') returning id`,
    [org.rows[0].id],
  );
  dagId = dag.rows[0].id;
  // Een beheerder die de toegang aanmaakt.
  await db.query("insert into auth.users (id, email) values ($1, 'beheer@voorbeeld.test')", [BEHEERDER]);
  await db.query(
    "insert into public.profiles (id, email) values ($1, 'beheer@voorbeeld.test') on conflict (id) do nothing",
    [BEHEERDER],
  );
}, 120_000);

async function nieuweToegang() {
  const uitkomst = await maakToegang({
    dagId,
    label: "Heleen Testers",
    email: "heleen@voorbeeld.test",
    dagenGeldig: 30,
    doorId: BEHEERDER,
  });
  if (!uitkomst.ok) throw new Error(uitkomst.fout);
  return uitkomst;
}

describe("online inzage met de korte link", () => {
  it("geeft de korte link van de dag en een leesbare code", async () => {
    const toegang = await nieuweToegang();
    expect(toegang.link).toBe("https://mijn.skoolworkshop.nl/indeling/testcollege-inzage-cultuurdag");
    expect(toegang.code).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
    expect(toegang.mail).toBe("uit");
  });

  it("laat binnen met de goede code, ook in kleine letters", async () => {
    const toegang = await nieuweToegang();
    const binnen = await leesToegang({ token: "testcollege-inzage-cultuurdag", code: toegang.code.toLowerCase() });
    expect(binnen?.dagId).toBe(dagId);
    expect(binnen?.label).toBe("Heleen Testers");
  });

  it("laat niet binnen met een verkeerde code of een andere link", async () => {
    const toegang = await nieuweToegang();
    expect(await leesToegang({ token: "testcollege-inzage-cultuurdag", code: "ZZZZZZ" })).toBeNull();
    expect(await leesToegang({ token: "andere-school-cultuurdag", code: toegang.code })).toBeNull();
  });

  it("werkt niet meer na intrekken", async () => {
    const toegang = await nieuweToegang();
    const rij = await db.query<{ id: string }>(
      "select id from public.enrollment_access where event_id = $1 order by created_at desc limit 1",
      [dagId],
    );
    await trekToegangIn(rij.rows[0].id);
    expect(await leesToegang({ token: "testcollege-inzage-cultuurdag", code: toegang.code })).toBeNull();
  });

  it("maakt niets aan zonder geldig e-mailadres", async () => {
    const uitkomst = await maakToegang({
      dagId,
      label: "Heleen",
      email: "geen-adres",
      dagenGeldig: 30,
      doorId: BEHEERDER,
    });
    expect(uitkomst).toEqual({ ok: false, fout: "Vul een geldig e-mailadres in." });
  });
});
