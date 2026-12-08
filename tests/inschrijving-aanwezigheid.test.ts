import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Digitale aanwezigheid, met de echte migraties in een Postgres in het geheugen.
 *
 * DE FICTIEVE DAG
 *
 *   Basisschool De Vlieger (verzonnen) met een projectdag van drie rondes.
 *   Workshop Graffiti draait in twee groepen: "Groep 1" en "Groep 2", elk
 *   met een eigen docent en eigen leerlingen. Workshop 3D-pen heeft geen
 *   groepen. Geen echte school, geen echte leerling.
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
vi.mock("@/lib/env", async (origineel) => {
  const echt = await origineel<typeof import("@/lib/env")>();
  return {
    ...echt,
    // Een vaste testsleutel van 32 bytes. Geen echte sleutel.
    serverEnv: { ...echt.serverEnv, appEncryptionKey: Buffer.alloc(32, 7).toString("base64") },
  };
});

const {
  linksVoorDag,
  presentieVoorIndeling,
  presentieVoorToken,
  restAanwezig,
  tekenAf,
  trekLinkIn,
  vernieuwLink,
} = await import("@/lib/inschrijving/aanwezigheid");
const { getLijstGegevens } = await import("@/lib/inschrijving/afronden");
const { presentieIndelingen, indelingSleutel, faseVan, startRonde } = await import("@/lib/inschrijving/presentie");
const lijsten = await import("@/lib/inschrijving/lijsten");

const BEHEERDER = "5d0c1f7e-0000-4000-8000-00000000be11";
let db: PGlite;
let dagId: string;
let andereDagId: string;
const rondes: string[] = [];
let graffiti: string;
let pen: string;
const sessie: Record<string, string> = {};
const leerling: Record<string, string> = {};

async function een<T>(sql: string, waarden: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, waarden)).rows[0];
}

let teller = 0;
async function maakLeerling(dag: string, klas: string, naam: string): Promise<string> {
  teller += 1;
  const rij = await een<{ id: string }>(
    `insert into public.enrollment_participants
       (event_id, group_id, display_name, search_key, flat_key, claim_token, access_code)
     values ($1, $2, $3, $4, $4, $5, $6) returning id`,
    [dag, klas, naam, naam.toLowerCase(), `claim-${teller}-0123456789abcdef`, `TEST${String(teller).padStart(4, "0")}`],
  );
  return rij.id;
}

async function deelIn(deelnemer: string, ronde: string, uitvoering: string) {
  await db.query(
    "insert into public.enrollment_choices (participant_id, round_id, session_id, source) values ($1, $2, $3, 'beheer')",
    [deelnemer, ronde, uitvoering],
  );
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
    "insert into public.organizations (name, slug) values ('Basisschool De Vlieger', 'basisschool-de-vlieger') returning id",
  );
  dagId = (
    await een<{ id: string }>(
      `insert into public.enrollment_events (organization_id, name, event_date, status, slug)
       values ($1, 'Projectdag', '2099-06-12', 'gesloten', 'de-vlieger-projectdag') returning id`,
      [org.id],
    )
  ).id;
  const klasA = (await een<{ id: string }>("insert into public.enrollment_groups (event_id, name) values ($1, 'Groep 7A') returning id", [dagId])).id;
  const klasB = (await een<{ id: string }>("insert into public.enrollment_groups (event_id, name) values ($1, 'Groep 8B') returning id", [dagId])).id;

  const tijden = [
    ["09:00", "10:00"],
    ["10:15", "11:15"],
    ["11:30", "12:30"],
  ];
  for (const [index, [begin, eind]] of tijden.entries()) {
    rondes.push(
      (
        await een<{ id: string }>(
          `insert into public.enrollment_rounds (event_id, position, label, starts_at, ends_at)
           values ($1, $2, $3, $4, $5) returning id`,
          [dagId, index + 1, `Ronde ${index + 1}`, begin, eind],
        )
      ).id,
    );
  }
  graffiti = (await een<{ id: string }>("insert into public.enrollment_workshops (event_id, name) values ($1, 'Workshop Graffiti') returning id", [dagId])).id;
  pen = (await een<{ id: string }>("insert into public.enrollment_workshops (event_id, name) values ($1, 'Workshop 3D-pen') returning id", [dagId])).id;

  for (const [index, ronde] of rondes.entries()) {
    for (const groep of ["Groep 1", "Groep 2"]) {
      sessie[`g${groep.at(-1)}-${index + 1}`] = (
        await een<{ id: string }>(
          `insert into public.enrollment_sessions (event_id, workshop_id, round_id, label, room)
           values ($1, $2, $3, $4, $5) returning id`,
          [dagId, graffiti, ronde, groep, groep === "Groep 1" ? "Lokaal 1.04" : "Gymzaal"],
        )
      ).id;
    }
    sessie[`pen-${index + 1}`] = (
      await een<{ id: string }>(
        "insert into public.enrollment_sessions (event_id, workshop_id, round_id, room) values ($1, $2, $3, 'Mediatheek') returning id",
        [dagId, pen, ronde],
      )
    ).id;
  }

  // Groep 1 van Graffiti: Ayla en Bram in alle rondes. Groep 2: Chris en Dewi.
  leerling.ayla = await maakLeerling(dagId, klasA, "Ayla de Boer");
  leerling.bram = await maakLeerling(dagId, klasA, "Bram Visser");
  leerling.chris = await maakLeerling(dagId, klasB, "Chris Jansen");
  leerling.dewi = await maakLeerling(dagId, klasB, "Dewi van der Meer-Oudshoorn");
  leerling.eva = await maakLeerling(dagId, klasB, "Eva Smit");
  for (const [index, ronde] of rondes.entries()) {
    await deelIn(leerling.ayla, ronde, sessie[`g1-${index + 1}`]);
    await deelIn(leerling.bram, ronde, sessie[`g1-${index + 1}`]);
    await deelIn(leerling.chris, ronde, sessie[`g2-${index + 1}`]);
    await deelIn(leerling.dewi, ronde, sessie[`g2-${index + 1}`]);
    await deelIn(leerling.eva, ronde, sessie[`pen-${index + 1}`]);
  }

  // Een beheerder van Skool Workshop (verzonnen).
  await db.query("insert into auth.users (id, email) values ($1, 'beheer@voorbeeld.test')", [BEHEERDER]);
  await db.query("insert into public.profiles (id, email) values ($1, 'beheer@voorbeeld.test') on conflict (id) do nothing", [BEHEERDER]);

  // Een andere school met een eigen dag.
  const org2 = await een<{ id: string }>("insert into public.organizations (name, slug) values ('Andere School', 'andere-school') returning id");
  andereDagId = (
    await een<{ id: string }>(
      `insert into public.enrollment_events (organization_id, name, event_date, status, slug)
       values ($1, 'Cultuurdag', '2099-06-12', 'gesloten', 'andere-school-cultuurdag') returning id`,
      [org2.id],
    )
  ).id;
}, 120_000);

const G1 = () => indelingSleutel(graffiti, "groep 1");
const G2 = () => indelingSleutel(graffiti, "groep 2");

describe("workshopindelingen", () => {
  it("maakt van twee groepen met dezelfde workshop twee indelingen met elk drie rondes", async () => {
    const gegevens = await getLijstGegevens(dagId);
    const indelingen = presentieIndelingen(gegevens!);
    expect(indelingen.map((indeling) => indeling.naam)).toEqual([
      "Workshop 3D-pen",
      "Workshop Graffiti · Groep 1",
      "Workshop Graffiti · Groep 2",
    ]);
    const groep1 = indelingen.find((indeling) => indeling.sleutel === G1())!;
    expect(groep1.rondes.map((ronde) => [ronde.nummer, ronde.begin, ronde.eind, ronde.ruimte])).toEqual([
      [1, "09:00", "10:00", "Lokaal 1.04"],
      [2, "10:15", "11:15", "Lokaal 1.04"],
      [3, "11:30", "12:30", "Lokaal 1.04"],
    ]);
    expect(groep1.rondes[0].deelnemers.map((d) => d.naam)).toEqual(["Ayla de Boer", "Bram Visser"]);
    const groep2 = indelingen.find((indeling) => indeling.sleutel === G2())!;
    expect(groep2.rondes[0].deelnemers.map((d) => d.naam)).toEqual(["Chris Jansen", "Dewi van der Meer-Oudshoorn"]);
    expect(groep1.stand).toBe("niet");
  });

  it("laat een link tot en met twee dagen na de activiteit werken, 23:59 Nederlandse tijd", async () => {
    const { verloopVan } = await import("@/lib/inschrijving/aanwezigheid");
    expect(verloopVan("2027-06-12")).toBe("2027-06-14T21:59:59.000Z");
    expect(verloopVan("2026-12-18")).toBe("2026-12-20T22:59:59.000Z");
  });

  it("leest de indeling uit het adres, ook als die dubbel gecodeerd is", async () => {
    const { sleutelUitAdres } = await import("@/lib/inschrijving/presentie");
    const id = "7e570000-0000-4000-8000-000000000020";
    expect(sleutelUitAdres(`${id}~groep%25202`)).toBe(`${id}~groep%202`);
    expect(sleutelUitAdres(`${id}~groep%202`)).toBe(`${id}~groep%202`);
    expect(sleutelUitAdres(`${id}~Groep 2`)).toBe(`${id}~groep%202`);
    expect(sleutelUitAdres(id)).toBe(id);
    expect(sleutelUitAdres("geen-id~x")).toBeNull();
  });

  it("weet welke ronde bezig is", () => {
    const ronde = { begin: "10:15", eind: "11:15" };
    expect(faseVan(ronde, "2099-06-12", { datum: "2099-06-12", tijd: "10:30" })).toBe("bezig");
    expect(faseVan(ronde, "2099-06-12", { datum: "2099-06-12", tijd: "09:30" })).toBe("straks");
    expect(faseVan(ronde, "2099-06-12", { datum: "2099-06-12", tijd: "11:15" })).toBe("voorbij");
    expect(faseVan(ronde, "2099-06-12", { datum: "2099-06-11", tijd: "10:30" })).toBe("straks");
  });
});

describe("presentielinks", () => {
  let tokenG1 = "";
  let tokenG2 = "";

  it("maakt per indeling een lange, unieke link en bewaart het token niet leesbaar", async () => {
    const gegevens = await getLijstGegevens(dagId);
    const links = await linksVoorDag({ dagId, datum: "2099-06-12", indelingen: presentieIndelingen(gegevens!), doorId: null });
    expect(Object.keys(links)).toHaveLength(3);
    tokenG1 = links[G1()].pad!.split("/").pop()!;
    tokenG2 = links[G2()].pad!.split("/").pop()!;
    expect(tokenG1).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(tokenG1).not.toBe(tokenG2);

    const opgeslagen = await db.query<{ token_hash: string; token_secret: string }>(
      "select token_hash, token_secret from public.enrollment_attendance_links",
    );
    for (const rij of opgeslagen.rows) {
      expect(rij.token_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(rij.token_secret).not.toContain(tokenG1);
      expect(rij.token_secret).not.toContain(tokenG2);
    }

    // Nog een keer opvragen maakt geen nieuwe links.
    const opnieuw = await linksVoorDag({ dagId, datum: "2099-06-12", indelingen: presentieIndelingen(gegevens!), doorId: null });
    expect(opnieuw[G1()].pad).toBe(links[G1()].pad);
  });

  it("laat via de link alleen de eigen indeling met alle rondes zien", async () => {
    const context = await presentieVoorToken(tokenG1);
    expect(context?.indeling.naam).toBe("Workshop Graffiti · Groep 1");
    expect(context?.indeling.rondes).toHaveLength(3);
    expect(context?.dag.organisatie).toBe("Basisschool De Vlieger");
    expect(await presentieVoorToken("verzonnen-token-dat-niet-bestaat-0000000000")).toBeNull();
    expect(await presentieVoorToken("kort")).toBeNull();
  });

  it("tekent af per ronde, voor iedereen die dezelfde link gebruikt", async () => {
    const docent = (await presentieVoorToken(tokenG1))!;
    const leerkracht = (await presentieVoorToken(tokenG1))!;

    const eerste = await tekenAf({
      context: docent,
      sessieId: sessie["g1-1"],
      deelnemerId: leerling.ayla,
      status: "afwezig",
      verwacht: null,
      via: "link",
    });
    expect(eerste).toEqual({ ok: true, status: "afwezig" });

    // De leerkracht ziet het meteen.
    const ververst = (await presentieVoorToken(tokenG1))!;
    expect(ververst.indeling.rondes[0].deelnemers.find((d) => d.id === leerling.ayla)?.status).toBe("afwezig");

    // Ronde 2 staat los van ronde 1.
    expect(ververst.indeling.rondes[1].deelnemers.find((d) => d.id === leerling.ayla)?.status).toBeNull();
    await tekenAf({ context: leerkracht, sessieId: sessie["g1-2"], deelnemerId: leerling.ayla, status: "aanwezig", verwacht: null, via: "link" });
    const daarna = (await presentieVoorToken(tokenG1))!;
    expect(daarna.indeling.rondes[0].deelnemers.find((d) => d.id === leerling.ayla)?.status).toBe("afwezig");
    expect(daarna.indeling.rondes[1].deelnemers.find((d) => d.id === leerling.ayla)?.status).toBe("aanwezig");
  });

  it("overschrijft een wijziging van een collega niet ongemerkt", async () => {
    const context = (await presentieVoorToken(tokenG1))!;
    // Het scherm van de leerkracht dacht nog dat Ayla open stond in ronde 1.
    const uitkomst = await tekenAf({
      context,
      sessieId: sessie["g1-1"],
      deelnemerId: leerling.ayla,
      status: "aanwezig",
      verwacht: null,
      via: "link",
    });
    expect(uitkomst).toEqual({ ok: false, reden: "conflict", status: "afwezig" });
  });

  it("kan corrigeren en terugzetten naar niet afgetekend", async () => {
    const context = (await presentieVoorToken(tokenG1))!;
    expect(
      await tekenAf({ context, sessieId: sessie["g1-1"], deelnemerId: leerling.ayla, status: "aanwezig", verwacht: "afwezig", via: "link" }),
    ).toEqual({ ok: true, status: "aanwezig" });
    expect(
      await tekenAf({ context, sessieId: sessie["g1-1"], deelnemerId: leerling.ayla, status: null, verwacht: "aanwezig", via: "link" }),
    ).toEqual({ ok: true, status: null });
    const log = await db.query<{ old_status: string | null; new_status: string | null; via: string; link_id: string | null; profile_id: string | null }>(
      "select old_status, new_status, via, link_id, profile_id from public.enrollment_attendance_log where participant_id = $1 and round_id = $2 order by id",
      [leerling.ayla, rondes[0]],
    );
    expect(log.rows.map((rij) => [rij.old_status, rij.new_status])).toEqual([
      [null, "afwezig"],
      ["afwezig", "aanwezig"],
      ["aanwezig", null],
    ]);
    // Via een link: welke link wel, wie precies niet.
    expect(log.rows.every((rij) => rij.via === "link" && rij.link_id && rij.profile_id === null)).toBe(true);
  });

  it("zet met 'overige leerlingen aanwezig' alleen wie nog open staat", async () => {
    const context = (await presentieVoorToken(tokenG2))!;
    await tekenAf({ context, sessieId: sessie["g2-1"], deelnemerId: leerling.chris, status: "afwezig", verwacht: null, via: "link" });
    const rest = await restAanwezig({ context, sessieId: sessie["g2-1"], via: "link" });
    expect(rest).toEqual({ ok: true, aantal: 1 });
    const na = (await presentieVoorToken(tokenG2))!;
    const ronde1 = na.indeling.rondes[0];
    expect(ronde1.deelnemers.map((d) => [d.naam, d.status])).toEqual([
      ["Chris Jansen", "afwezig"],
      ["Dewi van der Meer-Oudshoorn", "aanwezig"],
    ]);
    expect(ronde1.telling).toEqual({ totaal: 2, aanwezig: 1, afwezig: 1, open: 0 });
    // Nog een keer: niets meer te doen.
    expect(await restAanwezig({ context: na, sessieId: sessie["g2-1"], via: "link" })).toEqual({ ok: true, aantal: 0 });
  });

  it("geeft geen toegang tot een andere indeling of een andere school", async () => {
    const context = (await presentieVoorToken(tokenG1))!;
    // Een uitvoering van groep 2 via de link van groep 1.
    expect(
      await tekenAf({ context, sessieId: sessie["g2-1"], deelnemerId: leerling.chris, status: "aanwezig", verwacht: "afwezig", via: "link" }),
    ).toEqual({ ok: false, reden: "niet_toegestaan" });
    expect(await restAanwezig({ context, sessieId: sessie["pen-1"], via: "link" })).toEqual({ ok: false });
    // Een leerling van groep 2 in de uitvoering van groep 1: de database weigert.
    expect(
      await tekenAf({ context, sessieId: sessie["g1-1"], deelnemerId: leerling.chris, status: "aanwezig", verwacht: null, via: "link" }),
    ).toEqual({ ok: false, reden: "niet_toegestaan" });
    // Een dag van een andere school kent deze indeling niet.
    expect(await presentieVoorIndeling(andereDagId, G1())).toBeNull();
  });

  it("werkt niet meer na intrekken, en een nieuwe link wel", async () => {
    expect(await trekLinkIn({ dagId, sleutel: G1(), doorId: BEHEERDER })).toBe(true);
    expect(await presentieVoorToken(tokenG1)).toBeNull();
    // Een ingetrokken link komt niet vanzelf terug bij het openen van het overzicht.
    const gegevens = await getLijstGegevens(dagId);
    const zonder = await linksVoorDag({ dagId, datum: "2099-06-12", indelingen: presentieIndelingen(gegevens!), doorId: null });
    expect(zonder[G1()]).toBeUndefined();
    const nieuw = await vernieuwLink({ dagId, datum: "2099-06-12", sleutel: G1(), doorId: BEHEERDER });
    const nieuwToken = nieuw!.pad!.split("/").pop()!;
    expect(nieuwToken).not.toBe(tokenG1);
    expect((await presentieVoorToken(nieuwToken))?.indeling.naam).toBe("Workshop Graffiti · Groep 1");
    // De registraties blijven gewoon staan: die horen bij de leerling, niet bij de link.
    const context = (await presentieVoorToken(nieuwToken))!;
    expect(context.indeling.rondes[1].deelnemers.find((d) => d.id === leerling.ayla)?.status).toBe("aanwezig");
  });

  it("werkt niet meer na de vervaldatum", async () => {
    await db.query("update public.enrollment_attendance_links set expires_at = now() - interval '1 minute' where revoked_at is null and label_key = 'groep 2'");
    expect(await presentieVoorToken(tokenG2)).toBeNull();
  });
});

describe("de bestaande lijsten", () => {
  it("vullen de vakjes en cellen met wat digitaal is afgetekend, de rest blijft leeg", async () => {
    const gegevens = (await getLijstGegevens(dagId))!;
    const workshops = lijsten.workshopLijsten(gegevens);
    const groep2Ronde1 = workshops.find((lijst) => lijst.id === sessie["g2-1"])!;
    expect(groep2Ronde1.deelnemers.map((d) => [d.naam, d.aanwezig])).toEqual([
      ["Chris Jansen", "afwezig"],
      ["Dewi van der Meer-Oudshoorn", "aanwezig"],
    ]);
    const penRonde1 = workshops.find((lijst) => lijst.id === sessie["pen-1"])!;
    expect(penRonde1.deelnemers.map((d) => d.aanwezig)).toEqual([null]);

    const klassen = lijsten.klassenLijsten(gegevens);
    const ayla = klassen.find((klas) => klas.klas === "Groep 7A")!.regels.find((regel) => regel.naam === "Ayla de Boer")!;
    expect(ayla.cellen?.map((cel) => cel.aanwezig ?? null)).toEqual([null, "aanwezig", null]);
  });

  it("geldt een registratie niet meer als de leerling naar een andere workshop is verplaatst", async () => {
    await db.query("update public.enrollment_choices set session_id = $1 where participant_id = $2 and round_id = $3", [
      sessie["pen-2"],
      leerling.ayla,
      rondes[1],
    ]);
    const gegevens = (await getLijstGegevens(dagId))!;
    const ayla = lijsten
      .klassenLijsten(gegevens)
      .find((klas) => klas.klas === "Groep 7A")!
      .regels.find((regel) => regel.naam === "Ayla de Boer")!;
    expect(ayla.cellen?.[1].aanwezig ?? null).toBeNull();
    await db.query("update public.enrollment_choices set session_id = $1 where participant_id = $2 and round_id = $3", [
      sessie["g1-2"],
      leerling.ayla,
      rondes[1],
    ]);
  });

  it("zet vinkjes en kruisjes in dezelfde PDF- en Excelbestanden, en laat de rest leeg", async () => {
    const gegevens = (await getLijstGegevens(dagId))!;
    const tekst = (data: Uint8Array) => Buffer.from(data).toString("latin1");
    const groen = "0.09 0.5 0.25 RG";
    const rood = "0.76 0.12 0.12 RG";

    const workshopsPdf = tekst(lijsten.workshopsPdf(gegevens));
    expect(workshopsPdf).toContain(groen);
    expect(workshopsPdf).toContain(rood);
    const klassenPdf = tekst(lijsten.klassenPdf(gegevens));
    expect(klassenPdf).toContain(groen);

    // Excel: zelfde bladen, het vakje ingevuld met een teken en een kleur.
    const { maakXlsx } = await import("@/lib/inschrijving/xlsx-maken");
    expect(maakXlsx).toBeTypeOf("function");
    const zonderCompressie = (data: Uint8Array) => Buffer.from(data).toString("utf8");
    const workshopsXlsx = zonderCompressie(lijsten.workshopsXlsx(gegevens));
    expect(workshopsXlsx).toContain('s="4" t="inlineStr"><is><t xml:space="preserve">\u2713 aanwezig');
    expect(workshopsXlsx).toContain('s="5" t="inlineStr"><is><t xml:space="preserve">\u2717 afwezig');
    expect(workshopsXlsx).toContain("\u2610");
    const klassenXlsx = zonderCompressie(lijsten.klassenXlsx(gegevens));
    expect(klassenXlsx).toContain("\u2713 Workshop Graffiti · Groep 1");

    // Zonder enige registratie: precies zoals voorheen, geen tekens.
    const leeg = { ...gegevens, deelnemers: gegevens.deelnemers.map((d) => ({ ...d, aanwezigheid: undefined })) };
    expect(tekst(lijsten.workshopsPdf(leeg))).not.toContain(groen);
    expect(tekst(lijsten.workshopsPdf(leeg))).not.toContain(rood);
    expect(zonderCompressie(lijsten.workshopsXlsx(leeg))).not.toContain("\u2713");
  });

  it("toont na een correctie bij de volgende download de nieuwe stand", async () => {
    const link = await linksVoorDag({ dagId, datum: "2099-06-12", indelingen: presentieIndelingen((await getLijstGegevens(dagId))!), doorId: null });
    const context = (await presentieVoorToken(link[G2()]?.pad?.split("/").pop() ?? ""))
      ?? (await presentieVoorIndeling(dagId, G2()))!;
    await tekenAf({ context, sessieId: sessie["g2-1"], deelnemerId: leerling.chris, status: "aanwezig", verwacht: "afwezig", via: "beheer", profielId: BEHEERDER });
    const gegevens = (await getLijstGegevens(dagId))!;
    const groep2 = lijsten.workshopLijsten(gegevens).find((lijst) => lijst.id === sessie["g2-1"])!;
    expect(groep2.deelnemers.map((d) => d.aanwezig)).toEqual(["aanwezig", "aanwezig"]);
    const log = await db.query<{ via: string; profile_id: string | null }>(
      "select via, profile_id from public.enrollment_attendance_log where participant_id = $1 order by id desc limit 1",
      [leerling.chris],
    );
    expect(log.rows[0]).toEqual({ via: "beheer", profile_id: BEHEERDER });
  });

  it("schrijft bij twee gelijktijdige tikken maar één keer, de ander krijgt de actuele stand", async () => {
    const context = (await presentieVoorIndeling(dagId, G1()))!;
    const [een_, twee] = await Promise.all([
      tekenAf({ context, sessieId: sessie["g1-3"], deelnemerId: leerling.bram, status: "aanwezig", verwacht: null, via: "link" }),
      tekenAf({ context, sessieId: sessie["g1-3"], deelnemerId: leerling.bram, status: "afwezig", verwacht: null, via: "link" }),
    ]);
    const uitkomsten = [een_, twee];
    expect(uitkomsten.filter((u) => u.ok)).toHaveLength(1);
    expect(uitkomsten.filter((u) => !u.ok && u.reden === "conflict")).toHaveLength(1);
    const rijen = await db.query("select * from public.enrollment_attendance where participant_id = $1 and round_id = $2", [
      leerling.bram,
      rondes[2],
    ]);
    expect(rijen.rows).toHaveLength(1);
  });

  it("opent op de ronde die nu bezig is", async () => {
    const gegevens = (await getLijstGegevens(dagId))!;
    const groep1 = presentieIndelingen(gegevens).find((indeling) => indeling.sleutel === G1())!;
    expect(startRonde(groep1.rondes, "2099-06-12", { datum: "2099-06-12", tijd: "10:20" })).toBe(1);
  });
});
