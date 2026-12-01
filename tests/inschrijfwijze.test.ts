import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { pgliteSupabase } from "./helpers/pglite-supabase";

/**
 * Hoe meldt een leerling zich aan: de standaard volgt de leerlingenlijst.
 *
 * WAT HIER VASTLIGT
 *
 *   Skool Workshop werkt met één toegangscode van de dag en daarna de eigen
 *   naam. Persoonlijke codes per leerling worden niet meer uitgedeeld.
 *
 *   - Een nieuwe dag staat meteen op "eigen naam".
 *   - Zonder lijst blijft de instelling staan; er kan dan met geen enkele
 *     wijze iemand binnen, en de leerlingenpagina zegt dat.
 *   - Wordt er een lijst ingelezen terwijl de dag op een wijze staat waarmee
 *     niemand binnenkomt (persoonlijke code, of schoolmail zonder adressen),
 *     dan gaat hij vanzelf naar "eigen naam", met de reden erbij.
 *   - Schoolmail mét adressen is een werkende keuze van de beheerder en
 *     blijft staan.
 *   - Wordt de lijst verwijderd, dan verandert de instelling niet, maar gaat
 *     de leerlingenpagina dicht met "nog niet klaar".
 *
 * Alles draait tegen de echte migraties, via dezelfde bibliotheekfuncties als
 * het beheer. Alle namen zijn verzonnen.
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

import { bewaarLijst, verwijderHeleLijst } from "@/lib/inschrijving/deelnemers";
import { maakDag } from "@/lib/inschrijving/dagen";
import { wijzeNaInlezen, wijzeMelding } from "@/lib/inschrijving/inschrijfwijze";
import { getPubliekeDag, metLijst } from "@/lib/inschrijving/publiek";

let db: PGlite;
let organisatie: string;

const LIJST = ["Naam\tKlas\tE-mail\tLeerjaar", "Fenna Testers\t1A\t\t", "Daan Proef\t1A\t\t", "Mila Voorbeeld\t1B\t\t"].join(
  "\n",
);
const LIJST_MET_ADRES = [
  "Naam\tKlas\tE-mail\tLeerjaar",
  "Fenna Testers\t1A\tfenna@school.test\t",
  "Daan Proef\t1A\tdaan@school.test\t",
].join("\n");

async function wijze(dagId: string): Promise<string> {
  const r = await db.query<{ access_mode: string }>("select access_mode from public.enrollment_events where id = $1", [
    dagId,
  ]);
  return r.rows[0].access_mode;
}

async function nieuweDag(naam: string): Promise<string> {
  const uitkomst = await maakDag({
    organisatieId: organisatie,
    naam,
    datum: "2027-03-14",
    locatie: "Teststad",
    audience: "school",
    doorId: "00000000-0000-0000-0000-000000000000",
    doorEmail: "beheer@voorbeeld.test",
  });
  if (!uitkomst.ok) throw new Error(uitkomst.fout);
  return uitkomst.id;
}

async function zetOpen(dagId: string) {
  await db.query("update public.enrollment_events set status = 'open', opens_at = now() - interval '1 hour' where id = $1", [
    dagId,
  ]);
}

async function slugVan(dagId: string): Promise<string> {
  const r = await db.query<{ slug: string }>("select slug from public.enrollment_events where id = $1", [dagId]);
  return r.rows[0].slug;
}

beforeAll(async () => {
  db = await PGlite.create();
  gedeeld.db = db;
  await db.exec(STUBS);
  const map = path.join(process.cwd(), "supabase", "migrations");
  for (const bestand of (await readdir(map)).filter((naam) => naam.endsWith(".sql")).sort()) {
    await db.exec(await readFile(path.join(map, bestand), "utf8"));
  }
  const org = await db.query<{ id: string }>(
    "insert into public.organizations (name, slug) values ('Testschool Inschrijfwijze', 'testschool-inschrijfwijze') returning id",
  );
  organisatie = org.rows[0].id;
  // Zelfde helper als hierboven, zodat ook de test zelf hem gebruikt.
  expect(pgliteSupabase(db)).toBeTruthy();
}, 120_000);

describe("een dag zonder leerlingenlijst", () => {
  it("staat meteen op eigen naam", async () => {
    const dagId = await nieuweDag("Cultuurdag zonder lijst");
    expect(await wijze(dagId)).toBe("naam");
  });

  it("laat geen leerling binnen, ook niet als hij openstaat, en zegt dat", async () => {
    const dagId = await nieuweDag("Cultuurdag open zonder lijst");
    await zetOpen(dagId);
    const dag = await getPubliekeDag(await slugVan(dagId));
    expect(dag?.open).toBe(false);
    expect(dag?.reden).toBe("De inschrijving is nog niet klaar. Probeer het later nog eens.");
  });
});

describe("een dag met leerlingenlijst", () => {
  it("blijft op eigen naam, zonder melding", async () => {
    const dagId = await nieuweDag("Cultuurdag met lijst");
    const uitkomst = await bewaarLijst({ dagId, tekst: LIJST, maakGroepen: true });
    expect(uitkomst.ok).toBe(true);
    if (!uitkomst.ok) return;
    expect(uitkomst.uitkomst.toegevoegd).toBe(3);
    expect(uitkomst.uitkomst.wijze).toBeNull();
    expect(await wijze(dagId)).toBe("naam");
  });

  it("is open te bezoeken zodra de dag openstaat", async () => {
    const dagId = await nieuweDag("Cultuurdag met lijst open");
    await bewaarLijst({ dagId, tekst: LIJST, maakGroepen: true });
    await zetOpen(dagId);
    const dag = await getPubliekeDag(await slugVan(dagId));
    expect(dag?.open).toBe(true);
  });
});

describe("de lijst later toevoegen", () => {
  it("zet een oude dag op persoonlijke code om naar eigen naam, met de reden", async () => {
    const dagId = await nieuweDag("Oude dag op codes");
    await db.query("update public.enrollment_events set access_mode = 'code' where id = $1", [dagId]);

    const uitkomst = await bewaarLijst({ dagId, tekst: LIJST, maakGroepen: true });
    expect(uitkomst.ok).toBe(true);
    if (!uitkomst.ok) return;
    expect(uitkomst.uitkomst.wijze).toMatchObject({ van: "code", naar: "naam" });
    expect(await wijze(dagId)).toBe("naam");
    expect(wijzeMelding(uitkomst.uitkomst.wijze!)).toContain("Gegevens van de dag");
  });

  it("zet schoolmail om naar eigen naam als er in de lijst geen enkel adres staat", async () => {
    const dagId = await nieuweDag("Schoolmail zonder adressen");
    await db.query("update public.enrollment_events set access_mode = 'schoolmail' where id = $1", [dagId]);

    const uitkomst = await bewaarLijst({ dagId, tekst: LIJST, maakGroepen: true });
    expect(uitkomst.ok && uitkomst.uitkomst.wijze).toMatchObject({ van: "schoolmail", naar: "naam" });
    expect(await wijze(dagId)).toBe("naam");
  });

  it("laat een bewuste keuze voor schoolmail staan als de lijst adressen heeft", async () => {
    const dagId = await nieuweDag("Schoolmail met adressen");
    await db.query("update public.enrollment_events set access_mode = 'schoolmail' where id = $1", [dagId]);

    const uitkomst = await bewaarLijst({ dagId, tekst: LIJST_MET_ADRES, maakGroepen: true });
    expect(uitkomst.ok && uitkomst.uitkomst.wijze).toBeNull();
    expect(await wijze(dagId)).toBe("schoolmail");
  });
});

describe("de lijst later verwijderen", () => {
  it("laat de instelling staan, maar de leerlingenpagina gaat dicht met 'nog niet klaar'", async () => {
    const dagId = await nieuweDag("Verkeerde lijst");
    await bewaarLijst({ dagId, tekst: LIJST, maakGroepen: true });
    await zetOpen(dagId);
    expect((await getPubliekeDag(await slugVan(dagId)))?.open).toBe(true);

    const weg = await verwijderHeleLijst(dagId, true);
    expect(weg).toMatchObject({ ok: true, leerlingen: 3, klassen: 2 });

    expect(await wijze(dagId)).toBe("naam");
    const dag = await getPubliekeDag(await slugVan(dagId));
    expect(dag?.open).toBe(false);
    expect(dag?.reden).toContain("nog niet klaar");
  });

  it("gaat weer open zodra de goede lijst erin staat", async () => {
    const dagId = await nieuweDag("Goede lijst erna");
    await bewaarLijst({ dagId, tekst: LIJST, maakGroepen: true });
    await zetOpen(dagId);
    await verwijderHeleLijst(dagId, true);
    await bewaarLijst({ dagId, tekst: LIJST_MET_ADRES, maakGroepen: true });

    expect(await wijze(dagId)).toBe("naam");
    expect((await getPubliekeDag(await slugVan(dagId)))?.open).toBe(true);
  });
});

describe("de regels los", () => {
  it("doet niets zonder leerlingen", () => {
    expect(wijzeNaInlezen({ huidig: "code", leerlingen: 0, metAdres: 0 })).toBeNull();
    expect(wijzeNaInlezen({ huidig: "schoolmail", leerlingen: 0, metAdres: 0 })).toBeNull();
  });

  it("laat eigen naam altijd staan", () => {
    expect(wijzeNaInlezen({ huidig: "naam", leerlingen: 10, metAdres: 10 })).toBeNull();
  });

  it("houdt een gesloten dag gesloten, ook met leerlingen", () => {
    expect(metLijst({ open: false, reden: "De inschrijving is gesloten." }, 25)).toEqual({
      open: false,
      reden: "De inschrijving is gesloten.",
    });
  });
});
