import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * CJP-correcties, terugboekingen en financiële administratie (migratie 057),
 * en de controles die alleen nog voor het eigen account werken (migratie 056).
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

let db: PGlite;
let zon: string;
let maan: string;
let lisa: string;
let tom: string;
let beheerder: string;

async function een<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, params)).rows[0];
}
async function saldo(org: string): Promise<number> {
  return Number((await een<{ n: number }>("select available_cents as n from public.cjp_credit_balances where organization_id = $1", [org])).n);
}
async function als<T>(gebruikerId: string, werk: () => Promise<T>): Promise<T> {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${gebruikerId}', false);`);
  try {
    return await werk();
  } finally {
    await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);");
  }
}
const sleutel = () => crypto.randomUUID();

async function account(email: string, naam: string, admin = false) {
  const { id } = await een<{ id: string }>("insert into auth.users (email) values ($1) returning id", [email]);
  await db.query(
    "insert into public.profiles (id, email, full_name, is_admin) values ($1, $2, $3, $4) on conflict (id) do update set is_admin = excluded.is_admin",
    [id, email, naam, admin],
  );
  return id;
}

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(STUBS);
  const map = path.join(process.cwd(), "supabase", "migrations");
  for (const bestand of (await readdir(map)).filter((n) => n.endsWith(".sql")).sort()) {
    await db.exec(await readFile(path.join(map, bestand), "utf8"));
  }
  zon = (await een<{ id: string }>("insert into public.organizations (name, slug) values ('Basisschool De Zon', 'de-zon') returning id")).id;
  maan = (await een<{ id: string }>("insert into public.organizations (name, slug) values ('Basisschool De Maan', 'de-maan') returning id")).id;
  lisa = await account("lisa@zon.test", "Lisa Zon");
  tom = await account("tom@maan.test", "Tom Maan");
  beheerder = await account("beheer@skoolworkshop.test", "Beheer", true);
  await db.query("insert into public.organization_members (organization_id, user_id, role, status, source) values ($1, $2, 'beheerder', 'active', 'admin_manual')", [zon, lisa]);
  await db.query("insert into public.organization_members (organization_id, user_id, role, status, source) values ($1, $2, 'beheerder', 'active', 'admin_manual')", [maan, tom]);

  // € 1.000 tegoed bij De Zon via een bevestigde aanvraag, € 400 daarvan gebruikt.
  const aanvraag = await een<{ id: string }>(
    `insert into public.cjp_parking_requests (organization_id, amount_cents, cjp_school_number, school_name, holder_name, holder_email)
     values ($1, 100000, 'CJP123', 'De Zon', 'Budgethouder', 'budget@zon.test') returning id`,
    [zon],
  );
  await db.query("select public.confirm_cjp_parking($1::uuid, $2::uuid, null)", [aanvraag.id, beheerder]);
  await db.query("select public.spend_cjp_credit($1::uuid, 40000, null, '2026-0044', $2::uuid, null)", [zon, beheerder]);
}, 120_000);

describe("correcties", () => {
  it("schrijft een plus-correctie bij met reden en invoerder", async () => {
    const r = await een<{ amount_cents: number; type: string; note: string; created_by: string }>(
      "select * from public.correct_cjp_credit($1::uuid, 2500, 'Bedrag verkeerd overgenomen', $2::uuid, $3)",
      [zon, beheerder, sleutel()],
    );
    expect(r.type).toBe("correction");
    expect(r.amount_cents).toBe(2500);
    expect(r.note).toBe("Bedrag verkeerd overgenomen");
    expect(r.created_by).toBe(beheerder);
    expect(await saldo(zon)).toBe(62500);
  });

  it("weigert een min-correctie die het saldo onder nul brengt", async () => {
    await expect(
      db.query("select public.correct_cjp_credit($1::uuid, -62501, 'Te veel', $2::uuid, $3)", [zon, beheerder, sleutel()]),
    ).rejects.toThrow(/Onvoldoende tegoed/);
    expect(await saldo(zon)).toBe(62500);
  });

  it("eist een reden", async () => {
    await expect(
      db.query("select public.correct_cjp_credit($1::uuid, -100, '  ', $2::uuid, $3)", [zon, beheerder, sleutel()]),
    ).rejects.toThrow(/reden/);
  });

  it("verwerkt hetzelfde formulier geen tweede keer", async () => {
    const k = sleutel();
    await db.query("select public.correct_cjp_credit($1::uuid, -500, 'Afronding', $2::uuid, $3)", [zon, beheerder, k]);
    await expect(
      db.query("select public.correct_cjp_credit($1::uuid, -500, 'Afronding', $2::uuid, $3)", [zon, beheerder, k]),
    ).rejects.toThrow(/al verwerkt/);
    expect(await saldo(zon)).toBe(62000);
  });
});

describe("terugboekingen", () => {
  let afboeking: string;
  beforeAll(async () => {
    afboeking = (await een<{ id: string }>("select id from public.cjp_credit_transactions where organization_id = $1 and type = 'spend'", [zon])).id;
  });

  it("boekt een deel terug, met verwijzing naar de afboeking", async () => {
    const r = await een<{ amount_cents: number; reverses_transaction_id: string; invoice_number: string }>(
      "select * from public.refund_cjp_credit($1::uuid, 15000, 'Workshop gedeeltelijk geannuleerd', $2::uuid, $3)",
      [afboeking, beheerder, sleutel()],
    );
    expect(r.amount_cents).toBe(15000);
    expect(r.reverses_transaction_id).toBe(afboeking);
    expect(r.invoice_number).toBe("2026-0044");
    expect(await saldo(zon)).toBe(77000);
  });

  it("boekt nooit meer terug dan er van de afboeking over is", async () => {
    await expect(
      db.query("select public.refund_cjp_credit($1::uuid, 25001, 'Rest', $2::uuid, $3)", [afboeking, beheerder, sleutel()]),
    ).rejects.toThrow(/Te veel/);
    await db.query("select public.refund_cjp_credit($1::uuid, 25000, 'Rest', $2::uuid, $3)", [afboeking, beheerder, sleutel()]);
    await expect(
      db.query("select public.refund_cjp_credit($1::uuid, 1, 'Nog eens', $2::uuid, $3)", [afboeking, beheerder, sleutel()]),
    ).rejects.toThrow(/Te veel/);
    expect(await saldo(zon)).toBe(102000);
  });

  it("boekt alleen afboekingen terug", async () => {
    const bij = (await een<{ id: string }>("select id from public.cjp_credit_transactions where organization_id = $1 and type = 'parking'", [zon])).id;
    await expect(
      db.query("select public.refund_cjp_credit($1::uuid, 100, 'Fout', $2::uuid, $3)", [bij, beheerder, sleutel()]),
    ).rejects.toThrow(/Alleen een afboeking/);
  });

  it("toont het saldo na elke regel en de verwijzing in het grootboek", async () => {
    const { rows } = await db.query<{ type: string; saldo_na_cents: number; reverses_transaction_id: string | null }>(
      "select type, saldo_na_cents, reverses_transaction_id from public.cjp_credit_ledger where organization_id = $1 order by occurred_at, created_at, id",
      [zon],
    );
    expect(rows.at(-1)?.saldo_na_cents).toBe(102000);
    expect(rows.filter((r) => r.type === "refund").every((r) => r.reverses_transaction_id)).toBe(true);
  });
});

describe("het grootboek is onveranderlijk", () => {
  it("weigert het wijzigen van een bedrag of reden", async () => {
    await expect(db.query("update public.cjp_credit_transactions set amount_cents = 1 where organization_id = $1 and type = 'parking'", [zon])).rejects.toThrow(/niet worden gewijzigd/);
    await expect(db.query("update public.cjp_credit_transactions set note = 'anders' where organization_id = $1 and type = 'correction'", [zon])).rejects.toThrow(/niet worden gewijzigd/);
  });

  it("weigert het los verwijderen van een regel", async () => {
    await expect(db.query("delete from public.cjp_credit_transactions where organization_id = $1", [zon])).rejects.toThrow(/niet worden verwijderd/);
    expect(await saldo(zon)).toBe(102000);
  });

  it("laat het verwijderen van een hele organisatie haar regels meenemen", async () => {
    const tijdelijk = (await een<{ id: string }>("insert into public.organizations (name, slug) values ('Tijdelijk', 'tijdelijk') returning id")).id;
    await db.query("select public.correct_cjp_credit($1::uuid, 1000, 'Begin', null, $2)", [tijdelijk, sleutel()]);
    await db.query("select public.spend_cjp_credit($1::uuid, 400, null, null, null, null)", [tijdelijk]);
    const af = (await een<{ id: string }>("select id from public.cjp_credit_transactions where organization_id = $1 and type = 'spend'", [tijdelijk])).id;
    await db.query("select public.refund_cjp_credit($1::uuid, 100, 'Terug', null, $2)", [af, sleutel()]);
    await db.query("delete from public.organizations where id = $1", [tijdelijk]);
    const n = await een<{ n: number }>("select count(*)::int as n from public.cjp_credit_transactions where organization_id = $1", [tijdelijk]);
    expect(n.n).toBe(0);
  });
});

describe("interne administratie bij een aanvraag", () => {
  let id: string;
  beforeAll(async () => {
    id = (await een<{ id: string }>(
      `insert into public.cjp_parking_requests (organization_id, amount_cents, cjp_school_number, school_name, holder_name, holder_email)
       values ($1, 50000, 'CJP123', 'De Zon', 'Budgethouder', 'budget@zon.test') returning id`,
      [zon],
    )).id;
  });

  it("laat elk veld los en optioneel invullen", async () => {
    await db.query("update public.cjp_parking_requests set received_at = '2026-12-14' where id = $1", [id]);
    await db.query("update public.cjp_parking_requests set weborder_number = 'WO-1234' where id = $1", [id]);
    await db.query("update public.cjp_parking_requests set moneybird_invoice_number = '2026-0101', received_at = null where id = $1", [id]);
  });

  it("weigert een ontvangstdatum voor de goedkeuringsdatum", async () => {
    await expect(
      db.query("update public.cjp_parking_requests set holder_approved_at = '2026-12-10', received_at = '2026-12-01' where id = $1", [id]),
    ).rejects.toThrow();
  });

  it("verandert niets aan het tegoed of de status van de aanvraag", async () => {
    expect(await saldo(zon)).toBe(102000);
    expect((await een<{ s: string }>("select status as s from public.cjp_parking_requests where id = $1", [id])).s).toBe("requested");
  });
});

describe("controles alleen voor het eigen account", () => {
  it("geeft een klant geen informatie over een ander account", async () => {
    const r = await als(lisa, () =>
      een<{ admin: boolean; super: boolean; toegang: boolean; beheerder: boolean; orgs: number }>(
        `select public.is_admin($1::uuid) as admin, public.is_super_admin($1::uuid) as super,
                public.has_organization_access($2::uuid, $3::uuid) as toegang,
                public.is_organization_beheerder($2::uuid, $3::uuid) as beheerder,
                (select count(*)::int from public.user_organization_ids($3::uuid)) as orgs`,
        [beheerder, maan, tom],
      ),
    );
    expect(r).toEqual({ admin: false, super: false, toegang: false, beheerder: false, orgs: 0 });
  });

  it("werkt voor het eigen account en voor de beveiligingsregels gewoon", async () => {
    const r = await als(lisa, () =>
      een<{ toegang: boolean; beheerder: boolean; orgs: number; zichtbaar: number }>(
        `select public.has_organization_access($1::uuid) as toegang,
                public.is_organization_beheerder($1::uuid) as beheerder,
                (select count(*)::int from public.user_organization_ids()) as orgs,
                (select count(*)::int from public.organizations) as zichtbaar`,
        [zon],
      ),
    );
    expect(r).toEqual({ toegang: true, beheerder: true, orgs: 1, zichtbaar: 1 });
  });

  it("laat een beheerder elk account controleren", async () => {
    const r = await als(beheerder, () =>
      een<{ toegang: boolean; admin: boolean }>("select public.has_organization_access($1::uuid, $2::uuid) as toegang, public.is_admin() as admin", [maan, tom]),
    );
    expect(r).toEqual({ toegang: true, admin: true });
  });

  it("laat een klant de instellingen niet meer rechtstreeks lezen", async () => {
    await expect(als(lisa, () => db.query("select public.get_setting('support_email')"))).rejects.toThrow(/permission denied/);
  });
});

describe("een aanvraag of bijschrijving aanpassen en verwijderen (migratie 060)", () => {
  let school: string;
  const nieuweAanvraag = async (centen: number) =>
    (await een<{ id: string }>(
      `insert into public.cjp_parking_requests (organization_id, amount_cents, cjp_school_number, school_name, holder_name, holder_email)
       values ($1, $2, 'CJP777', 'De Ster', 'Budgethouder', 'budget@ster.test') returning id`,
      [school, centen],
    )).id;
  const wijzig = (id: string, centen: number) =>
    db.query("select * from public.wijzig_cjp_aanvraag($1::uuid, $2, 'De Ster', 'CJP777', 'Nieuwe Budgethouder', 'nieuw@ster.test', null)", [id, centen]);

  beforeAll(async () => {
    school = (await een<{ id: string }>("insert into public.organizations (name, slug) values ('Basisschool De Ster', 'de-ster') returning id")).id;
  });

  it("past een bijgeschreven bedrag en de gegevens aan zolang er niets is afgeboekt", async () => {
    const id = await nieuweAanvraag(158370);
    await db.query("select public.confirm_cjp_parking($1::uuid, null, null)", [id]);
    expect(await saldo(school)).toBe(158370);

    await wijzig(id, 150000);
    expect(await saldo(school)).toBe(150000);
    const r = await een<{ amount_cents: number; holder_name: string }>("select amount_cents, holder_name from public.cjp_parking_requests where id = $1", [id]);
    expect(r).toEqual({ amount_cents: 150000, holder_name: "Nieuwe Budgethouder" });
    const regels = await een<{ n: number }>("select count(*)::int as n from public.cjp_credit_transactions where organization_id = $1", [school]);
    expect(regels.n).toBe(1);
  });

  it("verwijdert een bijschrijving helemaal, alsof hij er nooit was", async () => {
    const id = (await een<{ id: string }>("select id from public.cjp_parking_requests where organization_id = $1", [school])).id;
    await db.query("select public.verwijder_cjp_aanvraag($1::uuid)", [id]);
    expect(await saldo(school)).toBe(0);
    expect((await een<{ n: number }>("select count(*)::int as n from public.cjp_parking_requests where organization_id = $1", [school])).n).toBe(0);
    expect((await een<{ n: number }>("select count(*)::int as n from public.cjp_credit_transactions where organization_id = $1", [school])).n).toBe(0);
  });

  it("weigert aanpassen of verwijderen zodra er van het tegoed is afgeboekt", async () => {
    const id = await nieuweAanvraag(50000);
    await db.query("select public.confirm_cjp_parking($1::uuid, null, null)", [id]);
    await db.query("select public.spend_cjp_credit($1::uuid, 10000, null, null, null, null)", [school]);
    await expect(wijzig(id, 60000)).rejects.toThrow(/al afgeboekt/);
    await expect(db.query("select public.verwijder_cjp_aanvraag($1::uuid)", [id])).rejects.toThrow(/al afgeboekt/);
    // Gegevens zonder ander bedrag aanpassen kan nog wel.
    await wijzig(id, 50000);
    expect(await saldo(school)).toBe(40000);
  });

  it("verwijdert een aanvraag die nog niet is bijgeschreven", async () => {
    const id = await nieuweAanvraag(12345);
    await wijzig(id, 23456);
    await db.query("select public.verwijder_cjp_aanvraag($1::uuid)", [id]);
    expect((await een<{ n: number }>("select count(*)::int as n from public.cjp_parking_requests where id = $1", [id])).n).toBe(0);
    expect(await saldo(school)).toBe(40000);
  });

  it("laat het grootboek daarbuiten onveranderlijk", async () => {
    await expect(db.query("update public.cjp_credit_transactions set amount_cents = 1 where organization_id = $1 and type = 'parking'", [school])).rejects.toThrow(/niet worden gewijzigd/);
    await expect(db.query("delete from public.cjp_credit_transactions where organization_id = $1 and type = 'parking'", [school])).rejects.toThrow(/niet worden verwijderd/);
  });
});
