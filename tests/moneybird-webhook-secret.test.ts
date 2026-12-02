import crypto from "node:crypto";
import { describe, expect, it, vi } from "vitest";

/**
 * Een webhook die in Moneybird zelf is aangemaakt, heeft een signing secret.
 * Dan moet de handtekening kloppen; een token is niet nodig.
 */

process.env.MONEYBIRD_WEBHOOK_SECRET = "test-geheim";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/integrations/moneybird/webhook", () => ({ geldigeWebhookTokens: vi.fn(async () => []) }));
vi.mock("@/lib/supabase/server", () => {
  const keten = { eq: () => keten, then: (klaar: (waarde: { error: null }) => void) => klaar({ error: null }) };
  return {
    createServiceSupabase: () => ({
      from: () => ({ insert: async () => ({ error: null }), update: () => keten }),
    }),
  };
});

const { POST } = await import("@/app/api/webhooks/moneybird/route");

function melding(body: string, handtekening: string | null) {
  return new Request("https://mijn.skoolworkshop.nl/api/webhooks/moneybird", {
    method: "POST",
    body,
    headers: handtekening ? { "moneybird-signature": handtekening } : {},
  }) as never;
}

function teken(body: string, geheim = "test-geheim") {
  const t = Math.floor(Date.now() / 1000);
  const v1 = crypto.createHmac("sha256", geheim).update(`${t}.${body}`).digest("hex");
  return `t=${t},v1=${v1}`;
}

describe("Moneybird-webhook met signing secret", () => {
  const body = JSON.stringify({ entity_type: "Contact", entity_id: "1", action: "contact_updated" });

  it("neemt een melding met een kloppende handtekening aan, zonder token", async () => {
    const antwoord = await POST(melding(body, teken(body)));
    expect(antwoord.status).toBe(200);
  });

  it("weigert een melding met een verkeerde handtekening", async () => {
    const antwoord = await POST(melding(body, teken(body, "ander-geheim")));
    expect(antwoord.status).toBe(401);
  });

  it("weigert een melding zonder handtekening", async () => {
    const antwoord = await POST(melding(body, null));
    expect(antwoord.status).toBe(401);
  });
});
