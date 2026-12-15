import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { beoordeelProces, processenInOrde } from "@/lib/processen/regels";

/**
 * De bewaking van de automatische taken: hoe een uitvoering wordt vastgelegd,
 * wanneer een taak als mislukt of gemist telt en dat er per probleem maar één
 * melding uitgaat. Draait tegen de echte migraties in PGlite; er gaat geen
 * echte mail de deur uit.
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

const gedeeld = vi.hoisted(() => ({ db: null as unknown, mails: [] as string[] }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", async () => {
  const { pgliteSupabase } = await import("./helpers/pglite-supabase");
  return { createServiceSupabase: () => pgliteSupabase(gedeeld.db as PGlite) };
});
vi.mock("@/lib/settings", () => ({
  getSettingsWithServiceRole: async () => ({ support_email: "team@voorbeeld.test" }),
}));
vi.mock("@/lib/env", () => ({
  integrationMode: () => "mock",
  serverEnv: { google: { mailbox: "team@voorbeeld.test" } },
}));
vi.mock("@/lib/integrations/gmail/client", () => ({
  GmailClient: {
    create: async () => {
      throw new Error("in de test mag er geen echte mail uit");
    },
  },
}));
vi.mock("@/lib/mail/huisstijl", () => ({ huisstijlBericht: async () => "" }));
// De bewaking telt vanaf een vaste startdatum. In deze test start ze "nu",
// zodat taken zonder uitvoering op elke testdatum als "nog niet gedraaid" gelden.
vi.mock("@/lib/processen/regels", async (importOriginal) => {
  const echt = await importOriginal<typeof import("@/lib/processen/regels")>();
  return {
    ...echt,
    beoordeelProces: (...args: Parameters<typeof echt.beoordeelProces>) =>
      echt.beoordeelProces(args[0], args[1], args[2], args[3] ?? new Date().toISOString()),
  };
});

import { draaiProces, meldProblemen, standVanProcessen } from "@/lib/processen/bewaking";

let db: PGlite;
const UUR = 3600 * 1000;

beforeAll(async () => {
  db = await PGlite.create();
  gedeeld.db = db;
  await db.exec(STUBS);
  const map = path.join(process.cwd(), "supabase", "migrations");
  for (const bestand of (await readdir(map)).filter((n) => n.endsWith(".sql")).sort()) {
    await db.exec(await readFile(path.join(map, bestand), "utf8"));
  }
});

let info: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
  await db.exec("delete from public.integration_sync_state; delete from public.webhook_events;");
  info = vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => info.mockRestore());

const meldingen = () =>
  info.mock.calls.filter((args: unknown[]) => String(args[0]).startsWith("[processen] melding")).length;

async function rij(sleutel: string) {
  const { rows } = await db.query<{
    status: string;
    items_processed: number;
    last_error: string | null;
    last_success_at: string | null;
  }>("select status, items_processed, last_error, last_success_at from public.integration_sync_state where integration = 'supabase' and key = $1", [`taak:${sleutel}`]);
  return rows[0];
}

describe("beoordeling van een taak", () => {
  const nu = new Date("2026-12-15T12:00:00Z");
  const geleden = (uren: number) => new Date(nu.getTime() - uren * UUR).toISOString();

  it("kent nooit, gelukt, mislukt, gemist en bezig", () => {
    expect(beoordeelProces({ status: null, laatsteUitvoering: null, laatsteSucces: null, laatsteFoutOp: null }, 26, nu)).toBe("nooit");
    expect(beoordeelProces({ status: "ok", laatsteUitvoering: geleden(5), laatsteSucces: geleden(5), laatsteFoutOp: null }, 26, nu)).toBe("ok");
    expect(beoordeelProces({ status: "error", laatsteUitvoering: geleden(5), laatsteSucces: null, laatsteFoutOp: geleden(5) }, 26, nu)).toBe("mislukt");
    expect(beoordeelProces({ status: "ok", laatsteUitvoering: geleden(27), laatsteSucces: geleden(27), laatsteFoutOp: null }, 26, nu)).toBe("gemist");
    expect(beoordeelProces({ status: "running", laatsteUitvoering: geleden(0.2), laatsteSucces: null, laatsteFoutOp: null }, 26, nu)).toBe("bezig");
  });

  it("ziet een taak die sinds de start van de bewaking nooit heeft gedraaid na 26 uur als gemist", () => {
    const leeg = { status: null, laatsteUitvoering: null, laatsteSucces: null, laatsteFoutOp: null };
    expect(beoordeelProces(leeg, 26, nu, geleden(10))).toBe("nooit");
    expect(beoordeelProces(leeg, 26, nu, geleden(27))).toBe("gemist");
  });

  it("ziet een taak die halverwege is gestopt als mislukt", () => {
    expect(beoordeelProces({ status: "running", laatsteUitvoering: geleden(3), laatsteSucces: null, laatsteFoutOp: null }, 26, nu)).toBe("mislukt");
  });

  it("is alleen in orde als niets is mislukt of gemist", () => {
    expect(processenInOrde([{ oordeel: "ok" }, { oordeel: "bezig" }])).toBe(true);
    expect(processenInOrde([{ oordeel: "ok" }, { oordeel: "gemist" }])).toBe(false);
  });
});

describe("vastleggen van een uitvoering", () => {
  it("bewaart een geslaagde uitvoering met het aantal verwerkte records", async () => {
    const uitkomst = await draaiProces("verval-punten", async () => ({ aantal: 3 }));
    expect(uitkomst.aantal).toBe(3);
    const r = await rij("verval-punten");
    expect(r.status).toBe("ok");
    expect(r.items_processed).toBe(3);
    expect(r.last_success_at).not.toBeNull();
    expect(meldingen()).toBe(0);

    const stand = (await standVanProcessen()).find((s) => s.sleutel === "verval-punten");
    expect(stand?.oordeel).toBe("ok");
    expect(stand?.aantal).toBe(3);
  });

  it("legt een fout vast en meldt die één keer", async () => {
    await draaiProces("sync", async () => ({ aantal: 0, fout: "moneybird: token verlopen" }));
    const r = await rij("sync");
    expect(r.status).toBe("error");
    expect(r.last_error).toBe("moneybird: token verlopen");
    expect(meldingen()).toBe(1);

    // Dezelfde fout opnieuw bekijken levert geen tweede mail op.
    expect(await meldProblemen()).toBe(0);
    expect(meldingen()).toBe(1);

    // Na herstel is de fout weg.
    await draaiProces("sync", async () => ({ aantal: 12 }));
    const hersteld = await rij("sync");
    expect(hersteld.status).toBe("ok");
    expect(hersteld.last_error).toBeNull();
  });

  it("legt een onverwachte fout vast en geeft hem door", async () => {
    await expect(
      draaiProces("opruimen-resultaten", async () => {
        throw new Error("opslag niet bereikbaar");
      }),
    ).rejects.toThrow("opslag niet bereikbaar");
    const r = await rij("opruimen-resultaten");
    expect(r.status).toBe("error");
    expect(r.last_error).toBe("opslag niet bereikbaar");
    expect(meldingen()).toBe(1);
  });
});

describe("gemiste uitvoeringen en Moneybird-meldingen", () => {
  it("meldt een taak die te lang niet heeft gedraaid één keer", async () => {
    await db.query(
      "insert into public.integration_sync_state (integration, key, status, last_run_at, last_success_at) values ('supabase', 'taak:opruimen-inschrijvingen', 'ok', $1, $1)",
      [new Date(Date.now() - 30 * UUR).toISOString()],
    );
    const stand = (await standVanProcessen()).find((s) => s.sleutel === "opruimen-inschrijvingen");
    expect(stand?.oordeel).toBe("gemist");

    expect(await meldProblemen()).toBe(1);
    expect(await meldProblemen()).toBe(0);
  });

  it("ziet een Moneybird-melding die blijft hangen, maar negeert oude, genegeerde en verwijderde concepten", async () => {
    const zet = (id: string, status: string, urenGeleden: number, soort = "SalesInvoice.sales_invoice_updated") =>
      db.query(
        "insert into public.webhook_events (provider, external_event_id, event_type, payload, status, received_at) values ('moneybird', $1, $4, '{}'::jsonb, $2::public.webhook_status, $3)",
        [id, status, new Date(Date.now() - urenGeleden * UUR).toISOString(), soort],
      );
    await zet("oud", "received", 30 * 24);
    await zet("genegeerd", "ignored", 2);
    await zet("klaar", "processed", 2);
    // Een verwijderd concept kan Moneybird niet meer leveren; dat is geen fout.
    await zet("concept-weg", "received", 2, "SalesInvoice.sales_invoice_destroyed");
    let webhook = (await standVanProcessen()).find((s) => s.sleutel === "moneybird-webhook");
    expect(webhook?.oordeel).toBe("ok");

    await zet("hangt", "received", 2);
    webhook = (await standVanProcessen()).find((s) => s.sleutel === "moneybird-webhook");
    expect(webhook?.oordeel).toBe("mislukt");
  });
});
