import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * De Moneybird-webhook: een melding komt alleen binnen met de juiste token.
 * Die token kan uit de database komen (aangemeld via het beheer) of uit
 * MONEYBIRD_WEBHOOK_TOKEN.
 */

const gedeeld = vi.hoisted(() => ({ tokens: [] as string[], ingevoegd: 0 }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/integrations/moneybird/webhook", () => ({
  geldigeWebhookTokens: vi.fn(async () => gedeeld.tokens),
}));
vi.mock("@/lib/supabase/server", () => {
  const keten = {
    eq: () => keten,
    then: (klaar: (waarde: { error: null }) => void) => klaar({ error: null }),
  };
  return {
    createServiceSupabase: () => ({
      from: () => ({
        insert: async () => {
          gedeeld.ingevoegd += 1;
          return { error: null };
        },
        update: () => keten,
      }),
    }),
  };
});

const { POST } = await import("@/app/api/webhooks/moneybird/route");

function melding(body: Record<string, unknown>) {
  return new Request("https://mijn.skoolworkshop.nl/api/webhooks/moneybird", {
    method: "POST",
    body: JSON.stringify(body),
  }) as never;
}

describe("Moneybird-webhook", () => {
  beforeEach(() => {
    gedeeld.ingevoegd = 0;
  });

  it("weigert alles zolang er geen token is", async () => {
    gedeeld.tokens = [];
    const antwoord = await POST(melding({ webhook_token: "iets", entity_type: "SalesInvoice" }));
    expect(antwoord.status).toBe(503);
    expect(gedeeld.ingevoegd).toBe(0);
  });

  it("weigert een melding met een verkeerde token", async () => {
    gedeeld.tokens = ["juist-uit-de-database"];
    const antwoord = await POST(melding({ webhook_token: "fout", entity_type: "SalesInvoice" }));
    expect(antwoord.status).toBe(401);
    expect(gedeeld.ingevoegd).toBe(0);
  });

  it("beantwoordt het testbericht van Moneybird zonder iets op te slaan", async () => {
    gedeeld.tokens = [];
    const antwoord = await POST(melding({ webhook_token: "nieuw-nog-onbekend", action: "test_webhook" }));
    expect(antwoord.status).toBe(200);
    expect(gedeeld.ingevoegd).toBe(0);
  });

  it("weigert een melding die geen JSON is", async () => {
    const antwoord = await POST(
      new Request("https://mijn.skoolworkshop.nl/api/webhooks/moneybird", { method: "POST", body: "geen json" }) as never,
    );
    expect(antwoord.status).toBe(400);
  });

  it("neemt een melding aan met de token uit de database", async () => {
    gedeeld.tokens = ["juist-uit-de-database"];
    const antwoord = await POST(melding({ webhook_token: "juist-uit-de-database", entity_type: "Contact", entity_id: "1" }));
    expect(antwoord.status).toBe(200);
    expect(await antwoord.json()).toMatchObject({ ok: true, ignored: true });
    expect(gedeeld.ingevoegd).toBe(1);
  });
});
