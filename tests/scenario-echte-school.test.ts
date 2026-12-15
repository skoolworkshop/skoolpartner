import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Scenario: de eerste echte school registreert zich in een schone SkoolPartner.
 *
 * Draait de echte code (Gmail-verwerking, herbeoordelen, puntentoekenning,
 * welkomstbonus) tegen de echte migraties in PGlite. Er wordt niets buiten
 * deze testdatabase aangeraakt.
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

import { herbeoordeelBronnen, ingestConfirmationEmail } from "@/lib/bookings/ingest";
import { awardWelcomeBonus, kenRecenteBoekingenToe } from "@/lib/loyalty/ledger";
import { beginSchooljaar } from "@/lib/loyalty/period";

let db: PGlite;
const DAG = 24 * 60 * 60 * 1000;

function bevestiging(p: { id: string; naam: string; mail: string; school: string; adres: string; ontvangen: Date }) {
  const datum = new Date(Date.now() + 30 * DAG);
  const maanden = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
  const datumTekst = `${datum.getUTCDate()} ${maanden[datum.getUTCMonth()]} ${datum.getUTCFullYear()}`;
  return {
    messageId: p.id,
    threadId: `t-${p.id}`,
    from: "boekingen@skoolworkshop.nl",
    to: [p.mail],
    cc: [],
    subject: `Bevestiging Workshops op ${datumTekst}`,
    bodyText: [
      `Beste ${p.naam.split(" ")[0]},`,
      "",
      "Hierbij bevestigen wij uw boeking. De boeking is definitief.",
      "",
      `Organisatie: ${p.school}`,
      `Contactpersoon: ${p.naam}`,
      `E-mail: ${p.mail}`,
      "Workshop: Graffiti",
      "Aantal workshops: 2",
      "Duur: 90 minuten per workshop",
      `Datum: ${datumTekst}`,
      "Tijd: 09:00 - 12:00",
      `Locatie: ${p.adres}`,
      "Aantal deelnemers: 50",
    ].join("\n"),
    labels: ["Mijn Skool/Boekingsbevestiging"],
    receivedAt: p.ontvangen.toISOString(),
    headers: { from: "boekingen@skoolworkshop.nl", to: p.mail, cc: "" },
  };
}

async function rijen<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows;
}

/** Een docent registreert een nieuwe schoollocatie, zoals registration.ts dat doet. */
async function registreerSchool(p: { naam: string; mail: string; persoon: string; postcode: string; nr: string; plaats: string }) {
  const [user] = await rijen<{ id: string }>("insert into auth.users (email) values ($1) returning id", [p.mail]);
  await db.query("insert into public.profiles (id, email, full_name) values ($1, $2, $3) on conflict (id) do nothing", [user.id, p.mail, p.persoon]);
  const [org] = await rijen<{ id: string }>(
    `insert into public.organizations (name, slug, postal_code, house_number, city, verified_at, skoolpartner_enrolled_at)
     values ($1, $2, $3, $4, $5, now(), now()) returning id`,
    [p.naam, p.naam.toLowerCase().replaceAll(" ", "-"), p.postcode, p.nr, p.plaats],
  );
  await db.query(
    "insert into public.organization_members (organization_id, user_id, role, status, source) values ($1, $2, 'beheerder', 'active', 'self_request')",
    [org.id, user.id],
  );
  await db.query(
    "insert into public.organization_contacts (organization_id, email, full_name, user_id, is_verified, verified_at) values ($1, $2, $3, $4, true, now())",
    [org.id, p.mail, p.persoon, user.id],
  );
  await db.query("select public.ensure_loyalty_account($1::uuid, $2::uuid)", [org.id, user.id]);
  await awardWelcomeBonus({ organizationId: org.id, actorId: user.id });
  await kenRecenteBoekingenToe({ organizationId: org.id, userId: user.id });
  return { org: org.id, user: user.id };
}

async function alsGebruiker<T>(userId: string, sql: string, params: unknown[] = []): Promise<T[]> {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${userId}', false);`);
  try {
    return await rijen<T>(sql, params);
  } finally {
    await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);");
  }
}

let a: { org: string; user: string };
let b: { org: string; user: string };

beforeAll(async () => {
  db = await PGlite.create();
  gedeeld.db = db;
  await db.exec(STUBS);
  const map = path.join(process.cwd(), "supabase", "migrations");
  for (const bestand of (await readdir(map)).filter((n) => n.endsWith(".sql")).sort()) {
    await db.exec(await readFile(path.join(map, bestand), "utf8"));
  }

  // Bevestigingen die binnenkwamen toen nog geen enkele school meedeed.
  const ver = new Date(Date.now() - 60 * DAG);
  const recent = new Date(Date.now() - 3 * DAG);
  if (ver.toISOString().slice(0, 10) < beginSchooljaar()) throw new Error("testdatum valt voor het schooljaar");
  await ingestConfirmationEmail(bevestiging({ id: "m-oud", naam: "Lotte Bakker", mail: "l.bakker@zonnewijzer.nl", school: "Basisschool De Zonnewijzer", adres: "Lindelaan 4, 4811 AB Breda", ontvangen: ver }));
  await ingestConfirmationEmail(bevestiging({ id: "m-recent", naam: "Lotte Bakker", mail: "l.bakker@zonnewijzer.nl", school: "Basisschool De Zonnewijzer", adres: "Lindelaan 4, 4811 AB Breda", ontvangen: recent }));
  await ingestConfirmationEmail(bevestiging({ id: "m-collega", naam: "Joris Smit", mail: "j.smit@zonnewijzer.nl", school: "Basisschool De Zonnewijzer", adres: "Lindelaan 4, 4811 AB Breda", ontvangen: recent }));
  await ingestConfirmationEmail(bevestiging({ id: "m-ander", naam: "Eva Mol", mail: "e.mol@hetbaken.nl", school: "Het Baken", adres: "Dorpsstraat 9, 5211 CD Den Bosch", ontvangen: recent }));

  // De eerste echte school registreert zich, daarna draait de nachtelijke sync.
  a = await registreerSchool({ naam: "Basisschool De Zonnewijzer", mail: "l.bakker@zonnewijzer.nl", persoon: "Lotte Bakker", postcode: "4811AB", nr: "4", plaats: "Breda" });
  await herbeoordeelBronnen(`${beginSchooljaar()}T00:00:00Z`);
}, 180_000);

describe("schone start, vóór de registratie", () => {
  it("de bevestigingen wachten op een school en werden geen boeking", async () => {
    const bronnen = await rijen<{ n: number }>("select count(*)::int n from public.booking_sources where match_status = 'pending' or booking_id is not null");
    expect(bronnen[0].n).toBe(4);
  });
});

describe("de eerste echte school registreert zich", () => {
  it("krijgt precies haar eigen drie boekingen, niet die van een andere school", async () => {
    const boekingen = await rijen<{ organization_id: string; contact_email: string }>("select organization_id, contact_email from public.bookings order by contact_email");
    expect(boekingen.map((b) => b.contact_email).sort()).toEqual(["j.smit@zonnewijzer.nl", "l.bakker@zonnewijzer.nl", "l.bakker@zonnewijzer.nl"]);
    expect(new Set(boekingen.map((b) => b.organization_id))).toEqual(new Set([a.org]));
    const ander = await rijen<{ match_status: string; booking_id: string | null }>("select match_status, booking_id from public.booking_sources where external_message_id = 'm-ander'");
    expect(ander[0].booking_id).toBeNull();
    expect(ander[0].match_status).toBe("pending");
  });

  it("krijgt de welkomstbonus van 100 punten, één keer", async () => {
    await awardWelcomeBonus({ organizationId: a.org, actorId: a.user });
    const bonus = await rijen<{ n: number; punten: number }>("select count(*)::int n, sum(points)::int punten from public.loyalty_transactions where organization_id = $1 and type = 'welcome_bonus'", [a.org]);
    expect(bonus[0]).toEqual({ n: 1, punten: 100 });
  });

  it("de oude boeking (60 dagen voor registratie) levert geen punten op", async () => {
    const tx = await rijen<{ n: number }>(
      `select count(*)::int n from public.loyalty_transactions t join public.bookings b on b.id = t.booking_id
       join public.booking_sources s on s.booking_id = b.id where s.external_message_id = 'm-oud'`,
    );
    expect(tx[0].n).toBe(0);
  });

  it("de boeking van 3 dagen geleden telt mee, op naam van de docent en in behandeling tot betaling", async () => {
    const tx = await rijen<{ user_id: string; status: string; points: number }>(
      `select t.user_id, t.status, t.points from public.loyalty_transactions t
       join public.booking_sources s on s.booking_id = t.booking_id where s.external_message_id = 'm-recent'`,
    );
    expect(tx).toHaveLength(1);
    expect(tx[0].user_id).toBe(a.user);
    expect(tx[0].status).toBe("pending");
    expect(tx[0].points).toBeGreaterThan(0);
  });

  it("de boeking van een collega zonder account levert nog niets op", async () => {
    const tx = await rijen<{ n: number }>(
      `select count(*)::int n from public.loyalty_transactions t
       join public.booking_sources s on s.booking_id = t.booking_id where s.external_message_id = 'm-collega'`,
    );
    expect(tx[0].n).toBe(0);
  });
});

describe("een tweede school en de scheiding van facturen", () => {
  beforeAll(async () => {
    b = await registreerSchool({ naam: "Het Baken", mail: "e.mol@hetbaken.nl", persoon: "Eva Mol", postcode: "5211CD", nr: "9", plaats: "Den Bosch" });
    await herbeoordeelBronnen(`${beginSchooljaar()}T00:00:00Z`);
    for (const [org, nr] of [[a.org, "F-A-1"], [b.org, "F-B-1"]] as const) {
      await db.query(
        `insert into public.invoices (organization_id, moneybird_invoice_id, invoice_number, invoice_date, state, total_incl_cents, total_excl_cents)
         values ($1, $2, $2, current_date, 'open', 1000, 1000)`,
        [org, nr],
      );
    }
  }, 60_000);

  it("Het Baken krijgt nu haar eigen wachtende boeking", async () => {
    const boekingen = await rijen<{ n: number }>("select count(*)::int n from public.bookings where organization_id = $1", [b.org]);
    expect(boekingen[0].n).toBe(1);
  });

  it("ook Het Baken krijgt één welkomstbonus; de eerste school niet nog een keer", async () => {
    const bonus = await rijen<{ organization_id: string; n: number }>(
      "select organization_id, count(*)::int n from public.loyalty_transactions where type = 'welcome_bonus' group by 1",
    );
    expect(Object.fromEntries(bonus.map((r) => [r.organization_id, r.n]))).toEqual({ [a.org]: 1, [b.org]: 1 });
  });

  it("elke docent ziet alleen de facturen en boekingen van de eigen school", async () => {
    const facturenA = await alsGebruiker<{ invoice_number: string }>(a.user, "select invoice_number from public.invoices");
    const facturenB = await alsGebruiker<{ invoice_number: string }>(b.user, "select invoice_number from public.invoices");
    expect(facturenA.map((f) => f.invoice_number)).toEqual(["F-A-1"]);
    expect(facturenB.map((f) => f.invoice_number)).toEqual(["F-B-1"]);
    const boekingenB = await alsGebruiker<{ organization_id: string }>(b.user, "select organization_id from public.bookings");
    expect(new Set(boekingenB.map((r) => r.organization_id))).toEqual(new Set([b.org]));
  });
});
