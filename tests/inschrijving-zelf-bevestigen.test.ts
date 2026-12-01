import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Een leerling drukt op Bevestigen.
 *
 * WAT HIER VASTLIGT
 *
 *   - Zonder geldig e-mailadres gaat het niet, op een dag waar je je naam
 *     opzoekt.
 *   - Pas als elke ronde met aanbod een keuze heeft, kan er bevestigd worden.
 *     Een ronde waarin niets voor jouw klas draait, houdt je niet tegen.
 *   - Het adres dat de leerling intypt komt in contact_email, nooit in het
 *     adres van de school en nooit in het bewezen adres.
 *   - Op een schoolmaildag gaat de mail naar het schooladres, wat er ook
 *     ingetypt wordt.
 *   - Twee keer drukken is één mail.
 *   - Zonder het bewijs van de leerling (claim) gebeurt er niets.
 *   - De mail begint met "Hoi" en de voornaam en heeft de huisstijl.
 *
 * Tegen de echte migraties. Alle namen en adressen zijn verzonnen; er gaat
 * geen echte mail de deur uit.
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

const gedeeld = vi.hoisted(() => ({
  db: null as unknown,
  modus: "live" as "live" | "mock",
  verstuurd: [] as string[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn(async () => undefined) }));
vi.mock("@/lib/site-url", () => ({ resolveSiteUrl: async () => "https://mijn.skoolworkshop.nl" }));
vi.mock("@/lib/supabase/server", async () => {
  const { pgliteSupabase: maak } = await import("./helpers/pglite-supabase");
  return { createServiceSupabase: () => maak(gedeeld.db as PGlite) };
});
vi.mock("@/lib/env", async (origineel) => ({
  ...(await origineel<typeof import("@/lib/env")>()),
  integrationMode: () => gedeeld.modus,
  serverEnv: { google: { mailbox: "boekingen@voorbeeld.test" } },
}));
vi.mock("@/lib/integrations/gmail/client", () => ({
  GmailClient: {
    create: async () => ({
      sendRaw: async (raw: string) => {
        gedeeld.verstuurd.push(raw);
        return { id: "bericht" };
      },
    }),
  },
}));
// De planning zelf heeft een geneste opvraging die de testhelper niet kent.
// Wat hier getoetst wordt is het bevestigen, dus die staat vast.
vi.mock("@/lib/inschrijving/publiek", async (origineel) => ({
  ...(await origineel<typeof import("@/lib/inschrijving/publiek")>()),
  getBevestiging: async () => ({
    deelnemer: "Fenna Testers",
    groep: "1A",
    organisatie: "Testschool Bevestigen",
    dagNaam: "Cultuurdag",
    datum: "2027-03-14",
    locatie: "Teststad",
    openRondes: 0,
    rondes: [
      {
        label: "Workshopronde 1",
        begin: "09:15:00",
        eind: "10:15:00",
        pauze: false,
        workshop: "Workshop Hiphop",
        uitvoering: null,
        ruimte: "Aula",
        docent: null,
        app: null,
        spullen: null,
      },
    ],
  }),
}));

import { bevestigZelf, geldigMailadres, rondesZonderKeuze } from "@/lib/inschrijving/zelf-bevestigen";

let db: PGlite;
let dagId: string;
let klas: string;
let sessie: string;

async function een<T>(sql: string, waarden: unknown[] = []): Promise<T> {
  const r = await db.query<T>(sql, waarden);
  return r.rows[0];
}

async function leerling(naam: string, email: string | null = null) {
  return een<{ id: string; claim_token: string }>(
    `insert into public.enrollment_participants
       (event_id, group_id, display_name, search_key, flat_key, email, claim_token, access_code)
     values ($1, $2, $3, $4, $4, $5, $6, $7) returning id, claim_token`,
    [
      dagId,
      klas,
      naam,
      naam.toLowerCase(),
      email,
      `claim-${naam.replace(/\s/g, "-").toLowerCase()}-0123456789`,
      `ABCD${Math.floor(Math.random() * 9000 + 1000)}`.replace(/[ILOU]/g, "2").slice(0, 8),
    ],
  );
}

async function kies(deelnemerId: string) {
  await db.query("select public.enrollment_choose($1::uuid, $2::uuid, 'deelnemer')", [deelnemerId, sessie]);
}

/** De mail terug naar tekst: kop en de HTML-versie. */
function leesMail(raw: string): { kop: string; html: string } {
  const geheel = Buffer.from(raw.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
  const htmlDeel = geheel.split('Content-Type: text/html; charset="UTF-8"')[1] ?? "";
  const base64 = htmlDeel.split("\r\n\r\n")[1]?.split("\r\n--")[0]?.replace(/\r\n/g, "") ?? "";
  return { kop: geheel.split("\r\n\r\n")[0], html: Buffer.from(base64, "base64").toString("utf8") };
}

beforeAll(async () => {
  db = await PGlite.create();
  gedeeld.db = db;
  await db.exec(STUBS);
  const map = path.join(process.cwd(), "supabase", "migrations");
  for (const bestand of (await readdir(map)).filter((naam) => naam.endsWith(".sql")).sort()) {
    await db.exec(await readFile(path.join(map, bestand), "utf8"));
  }

  const org = await een<{ id: string }>(
    "insert into public.organizations (name, slug) values ('Testschool Bevestigen', 'testschool-bevestigen') returning id",
  );
  const dag = await een<{ id: string }>(
    `insert into public.enrollment_events (organization_id, name, event_date, status, slug, opens_at)
     values ($1, 'Cultuurdag', '2027-03-14', 'open', 'cultuurdag-bevestigen', now() - interval '1 hour') returning id`,
    [org.id],
  );
  dagId = dag.id;
  klas = (await een<{ id: string }>(
    "insert into public.enrollment_groups (event_id, name, position) values ($1, '1A', 1) returning id",
    [dagId],
  )).id;
  const ronde = await een<{ id: string }>(
    `insert into public.enrollment_rounds (event_id, position, label, starts_at, ends_at)
     values ($1, 1, 'Workshopronde 1', '09:15', '10:15') returning id`,
    [dagId],
  );
  // Een tweede ronde zonder enige workshop: die mag het bevestigen niet tegenhouden.
  await db.query(
    `insert into public.enrollment_rounds (event_id, position, label, starts_at, ends_at)
     values ($1, 2, 'Workshopronde 2', '10:30', '11:30')`,
    [dagId],
  );
  const workshop = await een<{ id: string }>(
    "insert into public.enrollment_workshops (event_id, name, position) values ($1, 'Workshop Hiphop', 1) returning id",
    [dagId],
  );
  sessie = (await een<{ id: string }>(
    `insert into public.enrollment_sessions (event_id, workshop_id, round_id, capacity, position)
     values ($1, $2, $3, 25, 1) returning id`,
    [dagId, workshop.id, ronde.id],
  )).id;
}, 120_000);

beforeEach(() => {
  gedeeld.verstuurd = [];
  gedeeld.modus = "live";
});

describe("het e-mailadres", () => {
  it("moet op een mailadres lijken", () => {
    expect(geldigMailadres("fenna@voorbeeld.test")).toBe(true);
    expect(geldigMailadres(" fenna@voorbeeld.test ")).toBe(true);
    expect(geldigMailadres("fenna")).toBe(false);
    expect(geldigMailadres("fenna@voorbeeld")).toBe(false);
    expect(geldigMailadres("")).toBe(false);
    expect(geldigMailadres(`${"a".repeat(250)}@x.nl`)).toBe(false);
  });
});

describe("bevestigen op een dag waar je je naam opzoekt", () => {
  it("weigert zonder geldig adres", async () => {
    const fenna = await leerling("Fenna Adresloos");
    await kies(fenna.id);
    const uitkomst = await bevestigZelf({
      dagId,
      toegangswijze: "naam",
      deelnemerId: fenna.id,
      claim: fenna.claim_token,
      email: "geen-adres",
    });
    expect(uitkomst).toEqual({ ok: false, reden: "adres" });
    expect(gedeeld.verstuurd).toHaveLength(0);
  });

  it("weigert zolang er een ronde zonder keuze is", async () => {
    const daan = await leerling("Daan Nogniet");
    const uitkomst = await bevestigZelf({
      dagId,
      toegangswijze: "naam",
      deelnemerId: daan.id,
      claim: daan.claim_token,
      email: "daan@voorbeeld.test",
    });
    expect(uitkomst).toEqual({ ok: false, reden: "niet-klaar" });
    expect(gedeeld.verstuurd).toHaveLength(0);
  });

  it("weigert zonder het bewijs van de leerling", async () => {
    const mila = await leerling("Mila Zonderclaim");
    await kies(mila.id);
    const uitkomst = await bevestigZelf({
      dagId,
      toegangswijze: "naam",
      deelnemerId: mila.id,
      claim: "verkeerd-verkeerd-verkeerd",
      email: "mila@voorbeeld.test",
    });
    expect(uitkomst).toEqual({ ok: false, reden: "onbekend" });
  });

  it("bewaart het adres apart en mailt de planning in de huisstijl", async () => {
    const fenna = await leerling("Fenna Testers", "fenna.school@school.test");
    await kies(fenna.id);

    const uitkomst = await bevestigZelf({
      dagId,
      toegangswijze: "naam",
      deelnemerId: fenna.id,
      claim: fenna.claim_token,
      email: " Fenna@Voorbeeld.test ",
    });
    expect(uitkomst).toMatchObject({ ok: true, adres: "fenna@voorbeeld.test", mail: "verstuurd" });

    const rij = await een<{ email: string | null; contact_email: string | null; claim_email: string | null; confirmation_sent_at: string | null }>(
      "select email, contact_email, claim_email, confirmation_sent_at from public.enrollment_participants where id = $1",
      [fenna.id],
    );
    expect(rij.contact_email).toBe("fenna@voorbeeld.test");
    // Het adres van de school en het bewezen adres blijven onaangeroerd.
    expect(rij.email).toBe("fenna.school@school.test");
    expect(rij.claim_email).toBeNull();
    expect(rij.confirmation_sent_at).not.toBeNull();

    expect(gedeeld.verstuurd).toHaveLength(1);
    const mail = leesMail(gedeeld.verstuurd[0]);
    expect(mail.kop).toContain("To: fenna@voorbeeld.test");
    expect(mail.kop).toContain("From: Team Skool Workshop <boekingen@voorbeeld.test>");
    // Ondertekend door het team, niet door een persoon.
    expect(mail.html).toContain("Team Skool Workshop");
    expect(mail.html).not.toContain("Clinten");
    // De planning als tabel: tijd en workshop, zonder dubbele punt ertussen.
    expect(mail.html).toContain(">09:15 tot 10:15</td>");
    expect(mail.html).not.toContain("10:15):");
    expect(mail.html).toContain("Hoi Fenna,");
    expect(mail.html).toContain("Workshop Hiphop");
    expect(mail.html).toContain("https://mijn.skoolworkshop.nl/brand/skool-workshop-logo.png");
    expect(mail.html).toContain("Goeseelsstraat 27, Breda");
  });

  it("stuurt bij twee keer drukken maar één mail", async () => {
    const daan = await leerling("Daan Dubbel");
    await kies(daan.id);
    const invoer = {
      dagId,
      toegangswijze: "naam" as const,
      deelnemerId: daan.id,
      claim: daan.claim_token,
      email: "daan@voorbeeld.test",
    };
    expect((await bevestigZelf(invoer)).ok).toBe(true);
    const tweede = await bevestigZelf(invoer);
    expect(tweede).toMatchObject({ ok: true, adres: "daan@voorbeeld.test", mail: "al-verstuurd" });
    expect(gedeeld.verstuurd).toHaveLength(1);
  });

  it("laat de inschrijving staan als er geen mail verstuurd kan worden", async () => {
    gedeeld.modus = "mock";
    const mila = await leerling("Mila Zondermail");
    await kies(mila.id);
    const uitkomst = await bevestigZelf({
      dagId,
      toegangswijze: "naam",
      deelnemerId: mila.id,
      claim: mila.claim_token,
      email: "mila@voorbeeld.test",
    });
    expect(uitkomst).toMatchObject({ ok: true, adres: "mila@voorbeeld.test", mail: "uit" });
    expect(gedeeld.verstuurd).toHaveLength(0);
  });
});

describe("bevestigen op een schoolmaildag", () => {
  it("mailt naar het schooladres, niet naar wat er ingetypt is", async () => {
    const sem = await leerling("Sem Schoolmail", "sem@school.test");
    await kies(sem.id);
    const uitkomst = await bevestigZelf({
      dagId,
      toegangswijze: "schoolmail",
      deelnemerId: sem.id,
      claim: sem.claim_token,
      email: "iemand.anders@voorbeeld.test",
    });
    expect(uitkomst.ok).toBe(true);
    if (!uitkomst.ok) return;
    expect(uitkomst.adres).not.toContain("iemand.anders");
    expect(leesMail(gedeeld.verstuurd[0]).kop).toContain("To: sem@school.test");

    const rij = await een<{ contact_email: string | null }>(
      "select contact_email from public.enrollment_participants where id = $1",
      [sem.id],
    );
    expect(rij.contact_email).toBeNull();
  });
});

describe("welke rondes een keuze nodig hebben", () => {
  const basis = { label: "Ronde", begin: "09:00:00", eind: "10:00:00", keuze: null };
  const optie = {
    id: "s",
    workshopId: "w",
    naam: "Workshop",
    label: null,
    ruimte: null,
    vrij: 5,
    maximum: 10,
    alGekozen: false,
    gekozen: false,
  };

  it("telt pauzes en rondes zonder aanbod niet mee", () => {
    expect(
      rondesZonderKeuze([
        { ...basis, id: "a", pauze: true, mogelijkheden: [] },
        { ...basis, id: "b", pauze: false, mogelijkheden: [] },
        { ...basis, id: "c", pauze: false, mogelijkheden: [{ ...optie, gekozen: true }] },
      ]),
    ).toBe(0);
  });

  it("telt een ronde met aanbod maar zonder keuze wel", () => {
    expect(rondesZonderKeuze([{ ...basis, id: "d", pauze: false, mogelijkheden: [optie] }])).toBe(1);
  });
});
