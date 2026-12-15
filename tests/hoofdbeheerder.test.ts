import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

import { beoordeelBeheeractie, type Account, type Beheeractie } from "@/lib/admin/hoofdbeheer";

/**
 * Bescherming van de hoofdbeheerder. Anne en Clinten gebruiken samen
 * contact@skoolworkshop.nl; dat account mag nooit per ongeluk of door een
 * gewone beheerder buiten spel worden gezet.
 */

const hoofd: Account = { id: "hoofd", isAdmin: true, isSuperAdmin: true, isBlocked: false };
const tweedeHoofd: Account = { id: "hoofd2", isAdmin: true, isSuperAdmin: true, isBlocked: false };
const beheerder: Account = { id: "beheer", isAdmin: true, isSuperAdmin: false, isBlocked: false };
const klant: Account = { id: "klant", isAdmin: false, isSuperAdmin: false, isBlocked: false };

const oordeel = (actie: Beheeractie, door: Account, doel: Account, actieveHoofdbeheerders = 1) =>
  beoordeelBeheeractie({ actie, door, doel, actieveHoofdbeheerders });

describe("een gewone beheerder", () => {
  it.each(["blokkeren", "verwijderen", "rol_wijzigen", "email_wijzigen"] as const)(
    "kan de hoofdbeheerder niet %s",
    (actie) => {
      expect(oordeel(actie, beheerder, hoofd, 2).ok).toBe(false);
    },
  );

  it("kan een klant of andere gewone beheerder wel beheren", () => {
    expect(oordeel("blokkeren", beheerder, klant).ok).toBe(true);
    expect(oordeel("verwijderen", beheerder, klant).ok).toBe(true);
    expect(oordeel("rol_wijzigen", beheerder, { ...beheerder, id: "ander" }).ok).toBe(true);
    expect(oordeel("email_wijzigen", beheerder, klant).ok).toBe(true);
  });
});

describe("het laatste actieve hoofdbeheerdersaccount", () => {
  it.each(["blokkeren", "verwijderen", "rol_wijzigen"] as const)("kan niet worden %s, ook niet door een andere hoofdbeheerder", (actie) => {
    // tweedeHoofd is geblokkeerd, dus er is maar één actieve hoofdbeheerder.
    const r = oordeel(actie, { ...tweedeHoofd, isBlocked: false }, hoofd, 1);
    expect(r.ok).toBe(false);
  });

  it("mag wel door een andere hoofdbeheerder worden geblokkeerd als er daarna nog een actief is", () => {
    expect(oordeel("blokkeren", tweedeHoofd, hoofd, 2).ok).toBe(true);
  });

  it("een al geblokkeerde hoofdbeheerder verwijderen kan als er een andere actief is", () => {
    expect(oordeel("verwijderen", tweedeHoofd, { ...hoofd, isBlocked: true }, 1).ok).toBe(true);
  });
});

describe("jezelf buitensluiten", () => {
  it.each(["blokkeren", "verwijderen", "rol_wijzigen"] as const)("kan niet: je eigen account %s", (actie) => {
    expect(oordeel(actie, hoofd, hoofd, 5).ok).toBe(false);
    expect(oordeel(actie, beheerder, beheerder, 5).ok).toBe(false);
  });

  it("het inlogadres van een hoofdbeheerder wijzigt niemand via het beheer", () => {
    expect(oordeel("email_wijzigen", hoofd, hoofd).ok).toBe(false);
    expect(oordeel("email_wijzigen", tweedeHoofd, hoofd, 2).ok).toBe(false);
  });

  it("deblokkeren blijft altijd mogelijk", () => {
    expect(oordeel("deblokkeren", beheerder, { ...hoofd, isBlocked: true }, 0).ok).toBe(true);
  });
});

/* -------------------------------------------------------------------------- */
/* Dezelfde bescherming in de database (migratie 058)                          */
/* -------------------------------------------------------------------------- */

const STUBS = `
create role anon; create role authenticated; create role service_role;
create schema if not exists auth; create schema if not exists extensions;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(), email text,
  raw_user_meta_data jsonb default '{}'::jsonb, created_at timestamptz not null default now());
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create or replace function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon') $$;
`;

describe("de database bewaakt het laatste hoofdbeheerdersaccount", () => {
  let db: PGlite;
  const maak = async (email: string, hoofd: boolean) => {
    const { rows } = await db.query<{ id: string }>("insert into auth.users (email) values ($1) returning id", [email]);
    const id = rows[0].id;
    await db.query(
      "insert into public.profiles (id, email, full_name, is_admin, is_super_admin) values ($1, $2, 'Test', $3, $3) on conflict (id) do update set is_admin = excluded.is_admin, is_super_admin = excluded.is_super_admin",
      [id, email, hoofd],
    );
    return id;
  };

  beforeAll(async () => {
    db = await PGlite.create();
    await db.exec(STUBS);
    const map = path.join(process.cwd(), "supabase", "migrations");
    for (const bestand of (await readdir(map)).filter((n) => n.endsWith(".sql")).sort()) {
      await db.exec(await readFile(path.join(map, bestand), "utf8"));
    }
  }, 120_000);

  it("weigert degraderen, blokkeren en verwijderen van de enige hoofdbeheerder", async () => {
    const id = await maak("contact@voorbeeld.test", true);
    await expect(db.query("update public.profiles set is_super_admin = false where id = $1", [id])).rejects.toThrow(/laatste actieve hoofdbeheerder/);
    await expect(db.query("update public.profiles set is_admin = false where id = $1", [id])).rejects.toThrow(/laatste actieve hoofdbeheerder/);
    await expect(db.query("update public.profiles set is_blocked = true where id = $1", [id])).rejects.toThrow(/laatste actieve hoofdbeheerder/);
    await expect(db.query("delete from public.profiles where id = $1", [id])).rejects.toThrow(/laatste actieve hoofdbeheerder/);
    await expect(db.query("delete from auth.users where id = $1", [id])).rejects.toThrow(/laatste actieve hoofdbeheerder/);
    // Gewone wijzigingen gaan gewoon door.
    await db.query("update public.profiles set full_name = 'Team Skool Workshop' where id = $1", [id]);
  });

  it("staat het toe zodra er een tweede actieve hoofdbeheerder is", async () => {
    const tweede = await maak("tweede@voorbeeld.test", true);
    await db.query("update public.profiles set is_blocked = true where id = $1", [tweede]);
    await db.query("update public.profiles set is_blocked = false where id = $1", [tweede]);
    await db.query("update public.profiles set is_super_admin = false, is_admin = false where id = $1", [tweede]);
    await db.query("delete from auth.users where id = $1", [tweede]);
  });

  it("laat klanten en gewone beheerders ongemoeid", async () => {
    const klant = await maak("klant@voorbeeld.test", false);
    await db.query("update public.profiles set is_blocked = true where id = $1", [klant]);
    await db.query("delete from auth.users where id = $1", [klant]);
  });
});
