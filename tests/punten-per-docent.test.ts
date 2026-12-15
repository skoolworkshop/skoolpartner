import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * SkoolPoints per docent, met een gezamenlijk schoolsaldo (migratie 054).
 *
 * WAT HIER VASTLIGT
 *
 *   Iedere docent spaart zijn eigen punten en ziet alleen zijn eigen saldo en
 *   historie, plus het gezamenlijke schoolsaldo. Het schoolsaldo krijgt wat aan
 *   de school is toegekend en de punten van wie vertrekt, met de oorspronkelijke
 *   vervaldatum. Actieve medewerkers van een gecontroleerde locatie mogen het
 *   schoolsaldo gebruiken. Twee locaties delen niets. In het grootboek verdwijnt
 *   nooit iets: een overdracht is een paar regels binnen de locatie.
 *
 * DE OPZET
 *
 *   Stichting Zuidwest met twee locaties. Noord is gecontroleerd, Zuid nog niet.
 *   Op Noord werken Anna en Bram, op Zuid werkt Carla. Dirk hoort nergens bij.
 *   Later komt Eva op Noord erbij.
 *
 * HOE DE RECHTEN WORDEN GETOETST
 *
 *   Met `set role authenticated` en de gebruiker in de JWT-instelling, precies
 *   zoals Supabase een ingelogde klant aanbiedt. Row Level Security doet dan
 *   echt mee; zonder die rol is de test een beheerder die alles mag.
 */

const SUPABASE_STUBS = `
create role anon;
create role authenticated;
create role service_role;
create schema if not exists auth;
create schema if not exists extensions;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create or replace function auth.uid() returns uuid
language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create or replace function auth.role() returns text
language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon') $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
`;

const MIGRATIE_054 = "20261215160000_punten_per_docent.sql";

async function nieuweDatabase(totEnMet?: string): Promise<PGlite> {
  const database = await PGlite.create();
  await database.exec(SUPABASE_STUBS);
  const map = path.join(process.cwd(), "supabase", "migrations");
  const bestanden = (await readdir(map)).filter((naam) => naam.endsWith(".sql")).sort();
  for (const bestand of bestanden) {
    if (totEnMet && bestand > totEnMet) break;
    await database.exec(await readFile(path.join(map, bestand), "utf8"));
  }
  return database;
}

async function leesMigratie(naam: string): Promise<string> {
  return readFile(path.join(process.cwd(), "supabase", "migrations", naam), "utf8");
}

let db: PGlite;
let noord: string;
let zuid: string;
let anna: string;
let bram: string;
let carla: string;
let dirk: string;
let eva: string;
let beheerder: string;

async function rijen<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows;
}

async function een<T>(sql: string, params: unknown[] = []): Promise<T> {
  const lijst = await rijen<T>(sql, params);
  expect(lijst.length).toBeGreaterThan(0);
  return lijst[0];
}

/** Voert werk uit als ingelogde klant, met Row Level Security aan. */
async function als<T>(gebruiker: string | null, werk: () => Promise<T>, rol = "authenticated"): Promise<T> {
  await db.exec(`set role ${rol}; select set_config('request.jwt.claim.sub', '${gebruiker ?? ""}', false);`);
  try {
    return await werk();
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  }
}

/** Het saldo van een hele locatie, rechtstreeks uit het grootboek. */
async function grootboek(organisatie: string): Promise<number> {
  const rij = await een<{ punten: number }>(
    `select coalesce(sum(points), 0)::int as punten
       from public.loyalty_transactions
      where organization_id = $1
        and status in ('available', 'reserved', 'redeemed', 'expired')`,
    [organisatie],
  );
  return rij.punten;
}

/** Het saldo van één eigenaar: een docent, of de school als gebruiker leeg is. */
async function saldo(organisatie: string, gebruiker: string | null): Promise<number> {
  const rij = await een<{ punten: number }>("select public.loyalty_owner_points($1::uuid, $2::uuid) as punten", [
    organisatie,
    gebruiker,
  ]);
  return rij.punten;
}

async function maakGebruiker(mail: string, naam: string, organisatie: string | null): Promise<string> {
  const gebruiker = await een<{ id: string }>("insert into auth.users (email) values ($1) returning id", [mail]);
  await db.query(
    "insert into public.profiles (id, email, full_name) values ($1, $2, $3) on conflict (id) do nothing",
    [gebruiker.id, mail, naam],
  );
  if (organisatie) {
    await db.query(
      "insert into public.organization_members (organization_id, user_id, role, status, source) values ($1, $2, 'beheerder', 'active', 'admin_manual')",
      [organisatie, gebruiker.id],
    );
    await db.query(
      "insert into public.organization_contacts (organization_id, email, full_name, user_id, is_verified, verified_at) values ($1, $2, $3, $4, true, now())",
      [organisatie, mail, naam, gebruiker.id],
    );
    await db.query("select public.ensure_loyalty_account($1::uuid, $2::uuid)", [organisatie, gebruiker.id]);
  }
  return gebruiker.id;
}

async function maakBoeking(opties: {
  organisatie: string;
  contactEmail: string;
  contactNaam: string;
  workshop: string;
  status?: "confirmed" | "completed";
  dagenVanaf?: number;
}): Promise<string> {
  const rij = await een<{ id: string }>(
    `insert into public.bookings
       (organization_id, workshop_name, workshop_count, minutes_per_workshop, scheduled_date,
        status, origin, contact_email, contact_name)
     values ($1, $2, 2, 90, current_date + $5::int, $6, 'admin_manual', $3, $4)
     returning id`,
    [
      opties.organisatie,
      opties.workshop,
      opties.contactEmail,
      opties.contactNaam,
      opties.dagenVanaf ?? -7,
      opties.status ?? "completed",
    ],
  );
  return rij.id;
}

/**
 * Punten vastleggen zoals de applicatie dat doet. Gebruiker leeg = schoolsaldo.
 * Geeft terug of er echt een regel bij kwam.
 */
async function kenToe(opties: {
  organisatie: string;
  gebruiker: string | null;
  type: "earn_workshop" | "welcome_bonus" | "manual_adjustment";
  punten: number;
  omschrijving: string;
  verwijzing: string | null;
  boekingId?: string | null;
  verlooptOverDagen?: number | null;
  status?: "available" | "pending";
}): Promise<boolean> {
  const account = await een<{ id: string }>(
    "select id from public.loyalty_accounts where organization_id = $1 order by (user_id = $2) desc nulls last, enrolled_at limit 1",
    [opties.organisatie, opties.gebruiker],
  );
  const resultaat = await rijen<{ id: string }>(
    `insert into public.loyalty_transactions
       (organization_id, user_id, account_id, type, status, points, point_value_cents_per_100,
        description, external_reference, booking_id, available_at, expires_at, reason)
     values ($1, $2, $3, $4::text::public.loyalty_transaction_type, $10::text::public.loyalty_transaction_status, $5, 250, $6, $7, $8, now(),
             case when $9::int is null then null else now() + ($9::int || ' days')::interval end,
             case when $4::text = 'manual_adjustment' then 'Correctie door beheer' end)
     on conflict (organization_id, type, external_reference) do nothing
     returning id`,
    [
      opties.organisatie,
      opties.gebruiker,
      account.id,
      opties.type,
      opties.punten,
      opties.omschrijving,
      opties.verwijzing,
      opties.boekingId ?? null,
      opties.verlooptOverDagen ?? null,
      opties.status ?? "available",
    ],
  );
  return resultaat.length === 1;
}

type Verzoek = { id: string; status: string; points: number; requested_by: string; reserve_transaction_id: string; bron: string };

async function vraagAan(
  gebruiker: string,
  organisatie: string,
  punten: number,
  bron: "eigen" | "school" = "eigen",
  boekingId: string | null = null,
) {
  return als(gebruiker, () =>
    een<Verzoek>("select * from public.request_redemption($1::uuid, $2::int, $3::uuid, null, null, $4)", [
      organisatie,
      punten,
      boekingId,
      bron,
    ]),
  );
}

beforeAll(async () => {
  db = await nieuweDatabase();

  noord = (
    await een<{ id: string }>(
      "insert into public.organizations (name, slug, verified_at) values ('Stichting Zuidwest, locatie Noord', 'zw-noord', now()) returning id",
    )
  ).id;
  zuid = (
    await een<{ id: string }>(
      "insert into public.organizations (name, slug) values ('Stichting Zuidwest, locatie Zuid', 'zw-zuid') returning id",
    )
  ).id;

  anna = await maakGebruiker("anna@zw-noord.test", "Anna de Vries", noord);
  bram = await maakGebruiker("bram@zw-noord.test", "Bram Jansen", noord);
  carla = await maakGebruiker("carla@zw-zuid.test", "Carla Smit", zuid);
  dirk = await maakGebruiker("dirk@elders.test", "Dirk Bos", null);
  beheerder = await maakGebruiker("beheer@skoolworkshop.test", "Beheer", null);
  await db.query("update public.profiles set is_admin = true where id = $1", [beheerder]);
}, 120_000);

describe("iedere docent spaart voor zichzelf", () => {
  it("krijgt alleen de eerste docent van een locatie de welkomstbonus", async () => {
    const eerste = await kenToe({ organisatie: noord, gebruiker: anna, type: "welcome_bonus", punten: 100, omschrijving: "Welkomstbonus SkoolPartner", verwijzing: "welcome" });
    const tweede = await kenToe({ organisatie: noord, gebruiker: bram, type: "welcome_bonus", punten: 100, omschrijving: "Welkomstbonus SkoolPartner", verwijzing: "welcome" });
    expect(eerste).toBe(true);
    expect(tweede).toBe(false);
    expect(await saldo(noord, anna)).toBe(100);
    expect(await saldo(noord, bram)).toBe(0);
  });

  it("geeft de zusterlocatie haar eigen welkomstbonus", async () => {
    expect(await kenToe({ organisatie: zuid, gebruiker: carla, type: "welcome_bonus", punten: 100, omschrijving: "Welkomstbonus SkoolPartner", verwijzing: "welcome" })).toBe(true);
    expect(await saldo(zuid, carla)).toBe(100);
  });

  it("telt elke boeking bij de docent die hem deed", async () => {
    const hiphop = await maakBoeking({ organisatie: noord, contactEmail: "anna@zw-noord.test", contactNaam: "Anna de Vries", workshop: "Workshop Hiphop" });
    const graffiti = await maakBoeking({ organisatie: noord, contactEmail: "bram@zw-noord.test", contactNaam: "Bram Jansen", workshop: "Workshop Graffiti" });
    const drums = await maakBoeking({ organisatie: noord, contactEmail: "bram@zw-noord.test", contactNaam: "Bram Jansen", workshop: "Workshop Drums" });
    await kenToe({ organisatie: noord, gebruiker: anna, type: "earn_workshop", punten: 600, omschrijving: "Workshop Hiphop", verwijzing: `booking:${hiphop}`, boekingId: hiphop, verlooptOverDagen: 700 });
    await kenToe({ organisatie: noord, gebruiker: bram, type: "earn_workshop", punten: 400, omschrijving: "Workshop Graffiti", verwijzing: `booking:${graffiti}`, boekingId: graffiti, verlooptOverDagen: 400 });
    await kenToe({ organisatie: noord, gebruiker: bram, type: "earn_workshop", punten: 200, omschrijving: "Workshop Drums", verwijzing: `booking:${drums}`, boekingId: drums, verlooptOverDagen: 100 });

    expect(await saldo(noord, anna)).toBe(700);
    expect(await saldo(noord, bram)).toBe(600);
    expect(await saldo(noord, null)).toBe(0);
    expect(await grootboek(noord)).toBe(1300);
  });

  it("levert dezelfde boeking geen tweede keer punten op, ook niet via een collega", async () => {
    const boeking = await een<{ id: string }>("select id from public.bookings where workshop_name = 'Workshop Hiphop'");
    const dubbel = await kenToe({ organisatie: noord, gebruiker: bram, type: "earn_workshop", punten: 600, omschrijving: "Workshop Hiphop", verwijzing: `booking:${boeking.id}`, boekingId: boeking.id });
    expect(dubbel).toBe(false);
    expect(await saldo(noord, bram)).toBe(600);
  });

  it("zet een correctie van het beheer zonder docent op het schoolsaldo", async () => {
    await kenToe({ organisatie: noord, gebruiker: null, type: "manual_adjustment", punten: 150, omschrijving: "Handmatige correctie", verwijzing: null });
    expect(await saldo(noord, null)).toBe(150);
    expect(await grootboek(noord)).toBe(1450);
  });

  it("telt de weergave per eigenaar precies op tot het locatiesaldo", async () => {
    const eigenaren = await rijen<{ user_id: string | null; is_school: boolean; available_points: number }>(
      "select user_id, is_school, available_points from public.loyalty_owner_balances where organization_id = $1 order by available_points desc",
      [noord],
    );
    expect(eigenaren).toEqual([
      { user_id: anna, is_school: false, available_points: 700 },
      { user_id: bram, is_school: false, available_points: 600 },
      { user_id: null, is_school: true, available_points: 150 },
    ]);
    const locatie = await een<{ available_points: number; lifetime_earned_points: number }>(
      "select available_points, lifetime_earned_points from public.loyalty_balances where organization_id = $1",
      [noord],
    );
    expect(locatie).toEqual({ available_points: 1450, lifetime_earned_points: 1450 });
  });
});

describe("wie welke punten mag zien", () => {
  it("ziet Anna haar eigen saldo en het schoolsaldo, niet dat van Bram", async () => {
    const beeld = await als(anna, async () => ({
      eigenaren: await rijen<{ user_id: string | null; available_points: number }>(
        "select user_id, available_points from public.loyalty_owner_balances order by available_points desc",
      ),
      regels: await rijen<{ user_id: string | null }>("select user_id from public.loyalty_transactions"),
      functie: await een<{ punten: number }>("select public.loyalty_available_points($1::uuid) as punten", [noord]),
    }));
    expect(beeld.eigenaren).toEqual([
      { user_id: anna, available_points: 700 },
      { user_id: null, available_points: 150 },
    ]);
    expect(beeld.regels.some((r) => r.user_id === bram)).toBe(false);
    expect(beeld.functie.punten).toBe(700);
  });

  it("ziet Bram zijn eigen saldo en het schoolsaldo, niet dat van Anna", async () => {
    const beeld = await als(bram, async () => ({
      eigenaren: await rijen<{ user_id: string | null; available_points: number }>(
        "select user_id, available_points from public.loyalty_owner_balances order by available_points desc",
      ),
      vanAnna: await rijen("select id from public.loyalty_transactions where user_id = $1", [anna]),
    }));
    expect(beeld.eigenaren).toEqual([
      { user_id: bram, available_points: 600 },
      { user_id: null, available_points: 150 },
    ]);
    expect(beeld.vanAnna).toHaveLength(0);
  });

  it("ziet Carla van de zusterlocatie niets van Noord", async () => {
    const beeld = await als(carla, async () => ({
      eigenaren: await rijen<{ organization_id: string }>("select organization_id from public.loyalty_owner_balances"),
      vanNoord: await rijen("select id from public.loyalty_transactions where organization_id = $1", [noord]),
      functie: await een<{ punten: number }>("select public.loyalty_available_points($1::uuid) as punten", [noord]),
    }));
    expect(new Set(beeld.eigenaren.map((r) => r.organization_id))).toEqual(new Set([zuid]));
    expect(beeld.vanNoord).toHaveLength(0);
    expect(beeld.functie.punten).toBe(0);
  });

  it("ziet Dirk, die nergens bij hoort, helemaal niets", async () => {
    const beeld = await als(dirk, async () => ({
      eigenaren: await rijen("select * from public.loyalty_owner_balances"),
      regels: await rijen("select id from public.loyalty_transactions"),
    }));
    expect(beeld.eigenaren).toHaveLength(0);
    expect(beeld.regels).toHaveLength(0);
  });

  it("komt een niet-ingelogde bezoeker er niet bij", async () => {
    await expect(als(null, () => rijen("select * from public.loyalty_owner_balances"), "anon")).rejects.toThrow(/permission denied/i);
    await expect(als(null, () => rijen("select public.loyalty_available_points($1::uuid)", [noord]), "anon")).rejects.toThrow(/permission denied/i);
  });

  it("ziet het beheer alle persoonlijke saldi en het schoolsaldo", async () => {
    const eigenaren = await als(beheerder, () =>
      rijen<{ user_id: string | null }>("select user_id from public.loyalty_owner_balances where organization_id = $1", [noord]),
    );
    expect(eigenaren).toHaveLength(3);
    const functie = await als(beheerder, () => een<{ punten: number }>("select public.loyalty_available_points($1::uuid) as punten", [noord]));
    expect(functie.punten).toBe(1450);
  });

  it("kan een klant de interne saldo- en overdrachtsfuncties niet aanroepen", async () => {
    await expect(als(anna, () => rijen("select public.loyalty_owner_points($1::uuid, $2::uuid)", [noord, bram]))).rejects.toThrow(/permission denied/i);
    await expect(als(anna, () => rijen("select public.loyalty_transfer_to_school($1::uuid, $2::uuid)", [noord, bram]))).rejects.toThrow(/permission denied/i);
    await expect(als(anna, () => rijen("select public.loyalty_location_points($1::uuid)", [noord]))).rejects.toThrow(/permission denied/i);
  });
});

describe("inwisselen van het eigen saldo", () => {
  let verzoekAnna: string;

  it("kan Anna niet meer aanvragen dan zij zelf spaarde", async () => {
    await expect(vraagAan(anna, noord, 800)).rejects.toThrow(/Onvoldoende saldo: 700 beschikbaar, 800 gevraagd/);
  });

  it("reserveert een verzoek op het eigen saldo, op naam van de docent", async () => {
    const verzoek = await vraagAan(anna, noord, 600);
    verzoekAnna = verzoek.id;
    expect(verzoek).toMatchObject({ status: "requested", requested_by: anna, bron: "eigen" });
    const reservering = await een<{ user_id: string; points: number; status: string }>(
      "select user_id, points, status from public.loyalty_transactions where id = $1",
      [verzoek.reserve_transaction_id],
    );
    expect(reservering).toEqual({ user_id: anna, points: -600, status: "reserved" });
    expect(await saldo(noord, anna)).toBe(100);
    expect(await saldo(noord, bram)).toBe(600);
  });

  it("ziet Bram het persoonlijke verzoek van Anna niet en kan het niet intrekken", async () => {
    const zicht = await als(bram, () => rijen("select id from public.redemption_requests"));
    expect(zicht).toHaveLength(0);
    await expect(als(bram, () => rijen("select public.cancel_redemption($1::uuid, 'Niet van mij')", [verzoekAnna]))).rejects.toThrow(/Geen toegang/);
  });

  it("kan Anna haar eigen verzoek wel intrekken, en dan is het saldo terug", async () => {
    await als(anna, () => rijen("select public.cancel_redemption($1::uuid, 'Toch niet')", [verzoekAnna]));
    expect(await saldo(noord, anna)).toBe(700);
  });

  it("gebruikt één slot op de locatie, vóór het saldo wordt gelezen", async () => {
    const functie = await een<{ bron: string }>(
      "select pg_get_functiondef('public.request_redemption(uuid,integer,uuid,text,text,text)'::regprocedure) as bron",
    );
    const slot = functie.bron.indexOf("from public.organizations where id = p_org for update");
    const saldoLezen = functie.bron.indexOf("public.loyalty_owner_points(p_org, v_eigenaar)");
    expect(slot).toBeGreaterThan(-1);
    expect(saldoLezen).toBeGreaterThan(slot);
  });

  it("weigert een tweede verzoek dat samen met het eerste te veel zou reserveren", async () => {
    const eerste = await vraagAan(bram, noord, 500);
    await expect(vraagAan(bram, noord, 500)).rejects.toThrow(/Onvoldoende saldo: 100 beschikbaar, 500 gevraagd/);
    await als(bram, () => rijen("select public.cancel_redemption($1::uuid, 'Test')", [eerste.id]));
    expect(await saldo(noord, bram)).toBe(600);
  });

  it("werkt de oude aanroep zonder bron nog, en die gaat van het eigen saldo", async () => {
    const verzoek = await als(anna, () =>
      een<Verzoek>("select * from public.request_redemption($1::uuid, 500)", [noord]),
    );
    expect(verzoek.bron).toBe("eigen");
    expect(await saldo(noord, anna)).toBe(200);
    await als(anna, () => rijen("select public.cancel_redemption($1::uuid, 'Test')", [verzoek.id]));
    expect(await saldo(noord, anna)).toBe(700);
  });

  it("blijven de voorwaarden gelden: minimum en alleen een eigen, komende workshop", async () => {
    await expect(vraagAan(anna, noord, 100)).rejects.toThrow(/Minimaal 500 SkoolPoints/);
    const vanZuid = await maakBoeking({ organisatie: zuid, contactEmail: "carla@zw-zuid.test", contactNaam: "Carla Smit", workshop: "Workshop Dans", status: "confirmed", dagenVanaf: 30 });
    await expect(vraagAan(anna, noord, 500, "eigen", vanZuid)).rejects.toThrow(/hoort niet bij uw organisatie/);
    const geweest = await een<{ id: string }>("select id from public.bookings where workshop_name = 'Workshop Graffiti'");
    await expect(vraagAan(anna, noord, 500, "eigen", geweest.id)).rejects.toThrow(/bevestigde workshop/);
    await expect(vraagAan(anna, noord, 500, "iets" as "eigen")).rejects.toThrow(/Kies van welk saldo/);
  });

  it("kan niemand van een andere locatie op dit saldo aanvragen", async () => {
    await expect(vraagAan(carla, noord, 500)).rejects.toThrow(/Geen toegang/);
    await expect(vraagAan(dirk, noord, 500)).rejects.toThrow(/Geen toegang/);
  });

  it("kan een klant geen los verzoek in de tabel zetten of zelf goedkeuren", async () => {
    await expect(
      als(anna, () =>
        rijen(
          `insert into public.redemption_requests (organization_id, requested_by, points, value_cents, point_value_cents_per_100, status)
           values ($1, $2, 5000, 12500, 250, 'requested') returning id`,
          [noord, anna],
        ),
      ),
    ).rejects.toThrow(/permission denied/i);
    await expect(als(anna, () => rijen("update public.redemption_requests set status = 'applied' returning id"))).rejects.toThrow(/permission denied/i);
  });

  it("verwerkt het beheer een verzoek, en pas dan zijn de punten gebruikt", async () => {
    const komend = await maakBoeking({ organisatie: noord, contactEmail: "anna@zw-noord.test", contactNaam: "Anna de Vries", workshop: "Workshop Percussie", status: "confirmed", dagenVanaf: 21 });
    const verzoek = await vraagAan(anna, noord, 600, "eigen", komend);
    await db.query(
      "update public.redemption_requests set status = 'applied', applied_at = now(), applied_by = $2, invoice_number = '2026-0999' where id = $1",
      [verzoek.id, beheerder],
    );
    await db.query("update public.loyalty_transactions set status = 'redeemed' where id = $1", [verzoek.reserve_transaction_id]);
    const eigen = await een<{ available_points: number; redeemed_points: number }>(
      "select available_points, redeemed_points from public.loyalty_owner_balances where organization_id = $1 and user_id = $2",
      [noord, anna],
    );
    expect(eigen).toEqual({ available_points: 100, redeemed_points: 600 });
    expect(await saldo(noord, bram)).toBe(600);
  });
});

describe("het gezamenlijke schoolsaldo gebruiken", () => {
  let schoolverzoek: string;

  it("weigert een schoolverzoek dat groter is dan het schoolsaldo", async () => {
    await expect(vraagAan(bram, noord, 500, "school")).rejects.toThrow(/Onvoldoende saldo: 150 beschikbaar, 500 gevraagd/);
  });

  it("mag een actieve medewerker van een gecontroleerde locatie het schoolsaldo gebruiken", async () => {
    await kenToe({ organisatie: noord, gebruiker: null, type: "manual_adjustment", punten: 500, omschrijving: "Extra voor de school", verwijzing: null });
    const verzoek = await vraagAan(bram, noord, 500, "school");
    schoolverzoek = verzoek.id;
    expect(verzoek).toMatchObject({ requested_by: bram, bron: "school" });
    const reservering = await een<{ user_id: string | null }>("select user_id from public.loyalty_transactions where id = $1", [verzoek.reserve_transaction_id]);
    expect(reservering.user_id).toBeNull();
    expect(await saldo(noord, null)).toBe(150);
    expect(await saldo(noord, bram)).toBe(600);
  });

  it("ziet een collega het schoolverzoek wel, maar kan het niet intrekken", async () => {
    const zicht = await als(anna, () => rijen<{ id: string }>("select id from public.redemption_requests where bron = 'school'"));
    expect(zicht.map((r) => r.id)).toEqual([schoolverzoek]);
    await expect(als(anna, () => rijen("select public.cancel_redemption($1::uuid, 'Niet van mij')", [schoolverzoek]))).rejects.toThrow(/Geen toegang/);
  });

  it("weigert een tweede schoolverzoek dat samen met het eerste te veel zou reserveren", async () => {
    await expect(vraagAan(anna, noord, 500, "school")).rejects.toThrow(/Onvoldoende saldo: 150 beschikbaar, 500 gevraagd/);
    await als(bram, () => rijen("select public.cancel_redemption($1::uuid, 'Test')", [schoolverzoek]));
    expect(await saldo(noord, null)).toBe(650);
  });

  it("is het schoolsaldo van een nog niet gecontroleerde locatie niet te gebruiken", async () => {
    await kenToe({ organisatie: zuid, gebruiker: null, type: "manual_adjustment", punten: 600, omschrijving: "Voor de school", verwijzing: null });
    await expect(vraagAan(carla, zuid, 500, "school")).rejects.toThrow(/pas te gebruiken als de school is gecontroleerd/);
  });
});

describe("een docent vertrekt", () => {
  let pendingFactuur: string;

  it("staan er nog punten van Bram in behandeling, voor een onbetaalde factuur", async () => {
    const boeking = await maakBoeking({ organisatie: noord, contactEmail: "bram@zw-noord.test", contactNaam: "Bram Jansen", workshop: "Workshop Beatbox" });
    await kenToe({ organisatie: noord, gebruiker: bram, type: "earn_workshop", punten: 300, omschrijving: "Workshop Beatbox", verwijzing: `booking:${boeking}`, boekingId: boeking, status: "pending" });
    pendingFactuur = (
      await een<{ id: string }>(
        "insert into public.invoices (organization_id, moneybird_invoice_id, invoice_number, state, fully_paid) values ($1, 'mb-1', '2026-1001', 'open', false) returning id",
        [noord],
      )
    ).id;
    await db.query("insert into public.booking_invoices (booking_id, invoice_id) values ($1, $2)", [boeking, pendingFactuur]);
    expect(await saldo(noord, bram)).toBe(600);
  });

  it("gaan zijn beschikbare punten naar het schoolsaldo zodra zijn lidmaatschap stopt", async () => {
    const voor = await grootboek(noord);
    await db.query("update public.organization_members set status = 'removed' where organization_id = $1 and user_id = $2", [noord, bram]);

    expect(await saldo(noord, bram)).toBe(0);
    expect(await saldo(noord, null)).toBe(650 + 600);
    expect(await grootboek(noord)).toBe(voor);
  });

  it("houden de overgedragen punten hun oorspronkelijke vervaldatum", async () => {
    const overdracht = await rijen<{ points: number; dagen: number; bron: string }>(
      `select t.points, round(extract(epoch from (t.expires_at - now())) / 86400)::int as dagen, t.transfer_from_user_id::text as bron
         from public.loyalty_transactions t
        where t.organization_id = $1 and t.type = 'transfer' and t.user_id is null
        order by t.points desc`,
      [noord],
    );
    expect(overdracht).toEqual([
      { points: 400, dagen: 400, bron: bram },
      { points: 200, dagen: 100, bron: bram },
    ]);
  });

  it("staan de oorspronkelijke regels van Bram er nog, met een tegenregel ernaast", async () => {
    const regels = await rijen<{ type: string; points: number }>(
      "select type::text, points from public.loyalty_transactions where organization_id = $1 and user_id = $2 and status not in ('pending', 'cancelled') order by type, points",
      [noord, bram],
    );
    expect(regels).toEqual([
      { type: "earn_workshop", points: 200 },
      { type: "earn_workshop", points: 400 },
      { type: "transfer", points: -400 },
      { type: "transfer", points: -200 },
    ]);
  });

  it("verandert een tweede keer overdragen niets", async () => {
    const tweede = await een<{ punten: number }>("select public.loyalty_transfer_to_school($1::uuid, $2::uuid) as punten", [noord, bram]);
    expect(tweede.punten).toBe(0);
  });

  it("gaan punten die pas na zijn vertrek vrijkomen ook naar het schoolsaldo", async () => {
    await db.query("update public.invoices set fully_paid = true, state = 'paid' where id = $1", [pendingFactuur]);
    const vrij = await een<{ aantal: number }>("select public.release_points_for_invoice($1::uuid) as aantal", [pendingFactuur]);
    expect(vrij.aantal).toBe(1);
    expect(await saldo(noord, bram)).toBe(0);
    expect(await saldo(noord, null)).toBe(650 + 600 + 300);
  });

  it("kan Bram na zijn vertrek niets meer zien of aanvragen", async () => {
    const beeld = await als(bram, async () => ({
      eigenaren: await rijen("select * from public.loyalty_owner_balances"),
      regels: await rijen("select id from public.loyalty_transactions"),
    }));
    expect(beeld.eigenaren).toHaveLength(0);
    expect(beeld.regels).toHaveLength(0);
    await expect(vraagAan(bram, noord, 500, "school")).rejects.toThrow(/Geen toegang/);
  });

  it("toont het schoolsaldo collega's niet wie er vertrok, maar het beheer wel", async () => {
    const regel = await als(anna, () =>
      een<{ description: string }>("select description from public.loyalty_transactions where type = 'transfer' and user_id is null limit 1"),
    );
    expect(regel.description).toBe("Overgenomen van een collega die is vertrokken");
    const beheer = await als(beheerder, () =>
      rijen<{ transfer_from_user_id: string }>("select transfer_from_user_id from public.loyalty_transactions where type = 'transfer' and user_id is null"),
    );
    expect(beheer.every((r) => r.transfer_from_user_id === bram)).toBe(true);
  });

  it("loopt niet vast als een actief account in zijn geheel wordt verwijderd, en de punten blijven bij de school", async () => {
    const voor = await grootboek(noord);
    const vanAnna = await saldo(noord, anna);
    const school = await saldo(noord, null);
    await db.query("delete from public.profiles where id = $1", [anna]);
    await db.query("delete from auth.users where id = $1", [anna]);
    expect(await grootboek(noord)).toBe(voor);
    expect(await saldo(noord, null)).toBe(school + vanAnna);
  });

  it("ziet een nieuwe collega het schoolsaldo en kan het gebruiken", async () => {
    eva = await maakGebruiker("eva@zw-noord.test", "Eva Bakker", noord);
    const eigenaren = await als(eva, () =>
      rijen<{ user_id: string | null; available_points: number }>("select user_id, available_points from public.loyalty_owner_balances"),
    );
    expect(eigenaren).toHaveLength(1);
    expect(eigenaren[0].user_id).toBeNull();
    const verzoek = await vraagAan(eva, noord, 500, "school");
    expect(verzoek.bron).toBe("school");
    await als(eva, () => rijen("select public.cancel_redemption($1::uuid, 'Test')", [verzoek.id]));
  });
});

describe("verval per eigenaar", () => {
  it("laat verlopen punten van de docent af gaan, en laat de school met rust", async () => {
    const boeking = await maakBoeking({ organisatie: zuid, contactEmail: "carla@zw-zuid.test", contactNaam: "Carla Smit", workshop: "Workshop Rap" });
    await kenToe({ organisatie: zuid, gebruiker: carla, type: "earn_workshop", punten: 300, omschrijving: "Workshop Rap", verwijzing: `booking:${boeking}`, boekingId: boeking, verlooptOverDagen: -1 });
    const schoolVoor = await saldo(zuid, null);
    expect(await saldo(zuid, carla)).toBe(400);

    const verwerkt = await een<{ aantal: number }>("select public.expire_loyalty_points() as aantal");
    expect(verwerkt.aantal).toBe(1);
    expect(await saldo(zuid, carla)).toBe(100);
    expect(await saldo(zuid, null)).toBe(schoolVoor);
  });

  it("laat overgedragen punten op het schoolsaldo vervallen op hun eigen datum", async () => {
    // Een overgedragen partij die gisteren verliep.
    await db.query("update public.loyalty_transactions set expires_at = now() - interval '1 day' where organization_id = $1 and type = 'transfer' and user_id is null and points = 200", [noord]);
    const school = await saldo(noord, null);
    await db.query("select public.expire_loyalty_points()");
    expect(await saldo(noord, null)).toBe(school - 200);
    // De oorspronkelijke regel van Bram verloopt pas later en staat op 0 bij hem: daar gebeurt niets.
    expect(await saldo(noord, bram)).toBe(0);
  });

  it("doet een tweede ronde op dezelfde dag niets extra", async () => {
    const voor = await grootboek(noord);
    await db.query("select public.expire_loyalty_points()");
    expect(await grootboek(noord)).toBe(voor);
  });
});

describe("CJP-tegoed blijft los van SkoolPoints", () => {
  it("levert het bevestigen van CJP-tegoed geen punten op", async () => {
    const voor = await grootboek(zuid);
    const aanvraag = await een<{ id: string }>(
      `insert into public.cjp_parking_requests
         (organization_id, school_name, cjp_school_number, holder_name, holder_email, amount_cents, requested_by)
       values ($1, 'Stichting Zuidwest, locatie Zuid', '123456', 'Carla Smit', 'carla@zw-zuid.test', 150000, $2)
       returning id`,
      [zuid, carla],
    );
    await db.query("select public.confirm_cjp_parking($1::uuid, $2::uuid, 'Bedrag ontvangen')", [aanvraag.id, beheerder]);
    expect(await grootboek(zuid)).toBe(voor);
  });
});

describe("de migratie zelf", () => {
  it("laat bestaande punten precies staan: persoonlijk blijft persoonlijk, de CJP-bonus wordt schoolsaldo", async () => {
    const oud = await nieuweDatabase("20261215140000_cjp_tegoed_vervalt_niet.sql");
    const q = async <T>(sql: string, params: unknown[] = []) => (await oud.query<T>(sql, params)).rows;
    const locatie = (await q<{ id: string }>("insert into public.organizations (name, slug) values ('Curio test', 'curio-test') returning id"))[0].id;
    const gebruiker = (await q<{ id: string }>("insert into auth.users (email) values ('s@test.nl') returning id"))[0].id;
    await q("insert into public.profiles (id, email) values ($1, 's@test.nl') on conflict (id) do nothing", [gebruiker]);
    await q("insert into public.organization_members (organization_id, user_id, role, status, source) values ($1, $2, 'beheerder', 'active', 'admin_manual')", [locatie, gebruiker]);
    const account = (await q<{ id: string }>("select public.ensure_loyalty_account($1::uuid, $2::uuid) as id", [locatie, gebruiker]))[0].id;
    await q(
      `insert into public.loyalty_transactions (organization_id, user_id, account_id, type, status, points, description, external_reference, expires_at)
       values ($1, $2, $3, 'welcome_bonus', 'available', 100, 'Welkomstbonus', 'welcome', now() + interval '700 days'),
              ($1, null, $3, 'cjp_bonus', 'available', 1000, 'CJP-bonus', 'cjp:1', now() + interval '715 days')`,
      [locatie, gebruiker, account],
    );
    const voor = await q<{ id: string; points: number; user_id: string | null; expires_at: string }>(
      "select id, points, user_id, expires_at::text from public.loyalty_transactions order by id",
    );

    await oud.exec(await leesMigratie(MIGRATIE_054));

    const na = await q<{ id: string; points: number; user_id: string | null; expires_at: string }>(
      "select id, points, user_id, expires_at::text from public.loyalty_transactions order by id",
    );
    expect(na).toEqual(voor);
    const eigenaren = await q<{ user_id: string | null; available_points: number }>(
      "select user_id, available_points from public.loyalty_owner_balances order by available_points",
    );
    expect(eigenaren).toEqual([
      { user_id: gebruiker, available_points: 100 },
      { user_id: null, available_points: 1000 },
    ]);
    await oud.close();
  }, 120_000);

  it("weigert als een CJP-bonus op naam van een docent staat, en wijzigt dan niets", async () => {
    const oud = await nieuweDatabase("20261215140000_cjp_tegoed_vervalt_niet.sql");
    const q = async <T>(sql: string, params: unknown[] = []) => (await oud.query<T>(sql, params)).rows;
    const locatie = (await q<{ id: string }>("insert into public.organizations (name, slug) values ('Bonus op naam', 'bonus-op-naam') returning id"))[0].id;
    const gebruiker = (await q<{ id: string }>("insert into auth.users (email) values ('d@test.nl') returning id"))[0].id;
    await q("insert into public.profiles (id, email) values ($1, 'd@test.nl') on conflict (id) do nothing", [gebruiker]);
    const account = (await q<{ id: string }>("select public.ensure_loyalty_account($1::uuid, $2::uuid) as id", [locatie, gebruiker]))[0].id;
    await q(
      "insert into public.loyalty_transactions (organization_id, user_id, account_id, type, status, points, description, external_reference) values ($1, $2, $3, 'cjp_bonus', 'available', 1000, 'CJP-bonus', 'cjp:2')",
      [locatie, gebruiker, account],
    );
    await expect(oud.exec(await leesMigratie(MIGRATIE_054))).rejects.toThrow(/Migratie 054 gestopt: 1 CJP-bonus/);
    await oud.exec("rollback");
    const weergave = await q("select 1 from pg_views where viewname = 'loyalty_owner_balances'");
    expect(weergave).toHaveLength(0);
    await oud.close();
  }, 120_000);

  it("kan zonder bezwaar twee keer worden gedraaid", async () => {
    const voor = await grootboek(noord);
    await db.exec(await leesMigratie(MIGRATIE_054));
    expect(await grootboek(noord)).toBe(voor);
    const triggers = await rijen("select 1 from pg_trigger where tgname = 'organization_members_punten_naar_school'");
    expect(triggers).toHaveLength(1);
  });

  it("is terug te draaien zonder dat er punten verdwijnen, en daarna opnieuw uit te voeren", async () => {
    const voor = await grootboek(noord);
    await db.exec(
      await readFile(path.join(process.cwd(), "supabase", "terugdraaien", "20261215160000_punten_per_docent_terugdraaien.sql"), "utf8"),
    );
    expect(await grootboek(noord)).toBe(voor);
    expect(await rijen("select 1 from pg_views where viewname = 'loyalty_owner_balances'")).toHaveLength(0);
    expect(await rijen("select 1 from pg_trigger where tgname = 'organization_members_punten_naar_school'")).toHaveLength(0);
    // Na terugdraaien ziet een collega weer het hele locatiesaldo.
    const zicht = await als(eva, () => een<{ available_points: number }>("select available_points from public.loyalty_balances"));
    expect(zicht.available_points).toBe(voor);

    await db.exec(await leesMigratie(MIGRATIE_054));
    expect(await grootboek(noord)).toBe(voor);
    expect(await rijen("select 1 from pg_views where viewname = 'loyalty_owner_balances'")).toHaveLength(1);
  });
});

describe("migratie 045 (punten per locatie) blijft terug te draaien", () => {
  it("weigert als dezelfde toekenning al twee keer bij één locatie staat, en wijzigt dan niets", async () => {
    const oud = await nieuweDatabase("20261112120000_moneybird_contact_per_locatie.sql");
    const q = async <T>(sql: string, params: unknown[] = []) => (await oud.query<T>(sql, params)).rows;

    const locatie = (
      await q<{ id: string }>("insert into public.organizations (name, slug) values ('Locatie met dubbele bonus', 'dubbel') returning id")
    )[0].id;
    for (const mail of ["een@dubbel.test", "twee@dubbel.test"]) {
      const gebruiker = (await q<{ id: string }>("insert into auth.users (email) values ($1) returning id", [mail]))[0].id;
      await q("insert into public.profiles (id, email, full_name) values ($1, $2, $2) on conflict (id) do nothing", [gebruiker, mail]);
      const account = (await q<{ id: string }>("select public.ensure_loyalty_account($1::uuid, $2::uuid) as id", [locatie, gebruiker]))[0].id;
      await q(
        `insert into public.loyalty_transactions (organization_id, user_id, account_id, type, status, points, description, external_reference)
         values ($1, $2, $3, 'welcome_bonus', 'available', 100, 'Welkomstbonus', 'welcome')`,
        [locatie, gebruiker, account],
      );
    }

    const migratie = await leesMigratie("20261112130000_punten_per_schoollocatie.sql");
    await expect(oud.exec(migratie)).rejects.toThrow(/Migratie 045 gestopt: 1 toekenning/);
    await oud.exec("rollback");
    const regels = await q("select id from public.loyalty_transactions where organization_id = $1", [locatie]);
    expect(regels).toHaveLength(2);
    await oud.close();
  }, 120_000);
});
