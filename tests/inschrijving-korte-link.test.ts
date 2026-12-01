import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * De korte inschrijflink.
 *
 *   - De link is de naam van de school en de naam van de dag.
 *   - Bestaat die al, dan komt het jaartal erachter, daarna een volgnummer.
 *   - Een ingetrokken of vorige link wordt nooit opnieuw uitgegeven.
 *   - Een oude link stuurt door naar de nieuwe.
 *   - Na de dag werkt de link niet meer.
 *   - De migratie zet bestaande dagen om en bewaart hun oude link.
 *
 * Tegen de echte migraties. Alle scholen en dagen zijn verzonnen.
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
vi.mock("@/lib/supabase/server", async () => {
  const { pgliteSupabase: maak } = await import("./helpers/pglite-supabase");
  return { createServiceSupabase: () => maak(gedeeld.db as PGlite) };
});

import { linkBasis, linkDeel, linkVerlopen, vandaagInNederland, vrijeLink } from "@/lib/inschrijving/korte-link";
import { maakDag, nieuweLink } from "@/lib/inschrijving/dagen";
import { getPubliekeDag, huidigeLinkVoor } from "@/lib/inschrijving/publiek";

describe("de link zelf", () => {
  it("is school en dag, zonder rare tekens", () => {
    expect(linkBasis("Curio Effent", "Cultuurdag")).toBe("curio-effent-cultuurdag");
    expect(linkBasis("Over-Y College", "Cultuurdag & Sport")).toBe("over-y-college-cultuurdag-en-sport");
    expect(linkDeel("Sint-Jozefschool Ëindhoven!")).toBe("sint-jozefschool-eindhoven");
  });

  it("zet de school er niet twee keer in", () => {
    expect(linkBasis("Curio", "Curio cultuurdag")).toBe("curio-cultuurdag");
  });

  it("is altijd lang genoeg en nooit te lang", () => {
    expect(linkBasis("", "Dag").length).toBeGreaterThanOrEqual(8);
    expect(vrijeLink({ school: "X".repeat(80), dag: "Y".repeat(80), datum: "2027-01-01", bezet: [] }).length)
      .toBeLessThanOrEqual(64);
  });

  it("krijgt het jaar en daarna een nummer als de naam al bezet is", () => {
    const basis = { school: "Curio Effent", dag: "Cultuurdag", datum: "2027-12-18" };
    expect(vrijeLink({ ...basis, bezet: [] })).toBe("curio-effent-cultuurdag");
    expect(vrijeLink({ ...basis, bezet: ["curio-effent-cultuurdag"] })).toBe("curio-effent-cultuurdag-2027");
    expect(vrijeLink({ ...basis, bezet: ["curio-effent-cultuurdag", "curio-effent-cultuurdag-2027"] })).toBe(
      "curio-effent-cultuurdag-2027-2",
    );
  });
});

describe("na de dag", () => {
  it("werkt de link op de dag zelf nog en de dag erna niet meer", () => {
    // 18 december 2026, 23:30 in Nederland (22:30 UTC).
    const laatAvond = new Date("2026-12-18T22:30:00Z");
    expect(vandaagInNederland(laatAvond)).toBe("2026-12-18");
    expect(linkVerlopen("2026-12-18", laatAvond)).toBe(false);
    // 19 december, 00:30 in Nederland.
    const nacht = new Date("2026-12-18T23:30:00Z");
    expect(linkVerlopen("2026-12-18", nacht)).toBe(true);
  });
});

describe("in de database", () => {
  let db: PGlite;
  let organisatie: string;

  async function een<T>(sql: string, waarden: unknown[] = []): Promise<T> {
    return (await db.query<T>(sql, waarden)).rows[0];
  }

  beforeAll(async () => {
    db = await PGlite.create();
    gedeeld.db = db;
    await db.exec(STUBS);
    const map = path.join(process.cwd(), "supabase", "migrations");
    const bestanden = (await readdir(map)).filter((naam) => naam.endsWith(".sql")).sort();

    // Eerst alles tot de korte link, dan een dag met de oude, lange link,
    // en dan de migratie zelf. Zo toetsen we de omzetting zoals hij live ging.
    const voor = bestanden.filter((naam) => naam < "20261201150000");
    const na = bestanden.filter((naam) => naam >= "20261201150000");
    for (const bestand of voor) await db.exec(await readFile(path.join(map, bestand), "utf8"));

    organisatie = (await een<{ id: string }>(
      "insert into public.organizations (name, slug) values ('Testcollege Één', 'testcollege-een') returning id",
    )).id;
    await db.query(
      `insert into public.enrollment_events (organization_id, name, event_date, status, slug)
       values ($1, 'Cultuurdag', '2099-05-31', 'open', 'cultuurdag-2099-05-31-a1b2c3d4')`,
      [organisatie],
    );

    for (const bestand of na) await db.exec(await readFile(path.join(map, bestand), "utf8"));
  }, 120_000);

  it("zet een bestaande dag om en bewaart de oude link", async () => {
    const rij = await een<{ slug: string; old_slugs: string[] }>(
      "select slug, old_slugs from public.enrollment_events where name = 'Cultuurdag'",
    );
    expect(rij.slug).toBe("testcollege-een-cultuurdag");
    expect(rij.old_slugs).toEqual(["cultuurdag-2099-05-31-a1b2c3d4"]);
  });

  it("stuurt de oude link door naar de nieuwe", async () => {
    expect(await huidigeLinkVoor("cultuurdag-2099-05-31-a1b2c3d4")).toBe("testcollege-een-cultuurdag");
    expect(await huidigeLinkVoor("bestaat-niet-12345678")).toBeNull();
  });

  it("geeft een nieuwe dag van dezelfde school een link met het jaar", async () => {
    const uitkomst = await maakDag({
      organisatieId: organisatie,
      naam: "Cultuurdag",
      datum: "2100-05-31",
      locatie: null,
      audience: "school",
      doorId: "00000000-0000-0000-0000-000000000000",
      doorEmail: "beheer@voorbeeld.test",
    });
    expect(uitkomst.ok).toBe(true);
    if (!uitkomst.ok) return;
    const rij = await een<{ slug: string }>("select slug from public.enrollment_events where id = $1", [uitkomst.id]);
    expect(rij.slug).toBe("testcollege-een-cultuurdag-2100");
  });

  it("laat een ingetrokken link nooit meer werken, ook niet als doorverwijzing", async () => {
    const dag = await een<{ id: string }>("select id from public.enrollment_events where slug = 'testcollege-een-cultuurdag'");
    const uitkomst = await nieuweLink({ dagId: dag.id, bevestigd: true });
    expect(uitkomst.ok).toBe(true);

    const rij = await een<{ slug: string; old_slugs: string[]; revoked_slugs: string[] }>(
      "select slug, old_slugs, revoked_slugs from public.enrollment_events where id = $1",
      [dag.id],
    );
    expect(rij.slug).not.toBe("testcollege-een-cultuurdag");
    expect(rij.revoked_slugs).toEqual(
      expect.arrayContaining(["testcollege-een-cultuurdag", "cultuurdag-2099-05-31-a1b2c3d4"]),
    );
    expect(rij.old_slugs).toEqual([]);
    expect(await huidigeLinkVoor("cultuurdag-2099-05-31-a1b2c3d4")).toBeNull();
    expect(await getPubliekeDag("testcollege-een-cultuurdag")).toBeNull();
  });

  it("sluit de link na de dag", async () => {
    await db.query(
      `insert into public.enrollment_events (organization_id, name, event_date, status, slug)
       values ($1, 'Oude dag', '2020-01-15', 'open', 'testcollege-een-oude-dag')`,
      [organisatie],
    );
    expect(await getPubliekeDag("testcollege-een-oude-dag")).toBeNull();
  });
});
