import "server-only";

import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { publicEnv, serverEnv } from "@/lib/env";
import { createServiceSupabase } from "@/lib/supabase/server";
import { MoneybirdClient, type MoneybirdWebhook } from "./client";

/**
 * De Moneybird-webhook: zodra er in Moneybird een factuur verandert, meldt
 * Moneybird dat meteen hier. Dan staat de factuur direct bij de klant, in
 * plaats van pas na de nachtelijke synchronisatie.
 *
 * DE TOKEN
 *
 *   Moneybird stuurt bij elke melding een token mee. Die krijg je één keer,
 *   bij het aanmelden. Wij bewaren hem versleuteld in de database, zodat er
 *   niets met de hand in Vercel hoeft. Een token in MONEYBIRD_WEBHOOK_TOKEN
 *   blijft ook geldig.
 */

const LABEL = "webhook";

export function webhookUrl(): string {
  return `${publicEnv.siteUrl.replace(/\/$/, "")}/api/webhooks/moneybird`;
}

/** De tokens waarmee een melding van Moneybird binnen mag komen. */
export async function geldigeWebhookTokens(): Promise<string[]> {
  const tokens: string[] = [];
  if (serverEnv.moneybird.webhookToken) tokens.push(serverEnv.moneybird.webhookToken);

  const { data } = await createServiceSupabase()
    .from("integration_credentials")
    .select("encrypted_payload")
    .eq("integration", "moneybird")
    .eq("label", LABEL)
    .maybeSingle();
  if (data?.encrypted_payload) {
    try {
      tokens.push(decryptSecret(data.encrypted_payload));
    } catch (error) {
      console.error("[moneybird] webhooktoken kon niet worden ontsleuteld", error);
    }
  }
  return tokens;
}

/** Een Moneybird-fout in gewone taal, met wat je eraan doet. */
function vertaal(error: unknown): string {
  const tekst = error instanceof Error ? error.message : "Onbekende fout";
  if (/No access to settings/i.test(tekst)) {
    return "Het Moneybird-token mag geen webhooks beheren. Maak in Moneybird een nieuw API-token met de rechten Verkoopfacturen, Contacten én Instellingen, en zet dat in Vercel als MONEYBIRD_API_TOKEN.";
  }
  return tekst;
}

export interface WebhookStatus {
  ingesteld: boolean;
  aangemeld: boolean;
  /** Het token mag de webhooks niet opvragen; dan weten we het niet zeker. */
  onbekend: boolean;
  url: string;
  laatsteHttpStatus: number | null;
  /** Wanneer de laatste melding van Moneybird binnenkwam. */
  laatsteMelding: string | null;
  fout?: string;
}

async function laatsteMeldingVanMoneybird(): Promise<string | null> {
  const { data } = await createServiceSupabase()
    .from("webhook_events")
    .select("received_at")
    .eq("provider", "moneybird")
    .order("received_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data?.received_at as string | undefined) ?? null;
}

/**
 * Staat onze webhook bij Moneybird? Leest alleen.
 *
 * Een webhook kan ook in Moneybird zelf zijn aangemaakt (Instellingen,
 * Externe koppelingen). Mag het token de webhooks niet opvragen, dan kijken
 * we naar wat er feitelijk binnenkomt: is er een melding ontvangen, dan staat
 * hij aan.
 */
export async function webhookStatus(): Promise<WebhookStatus> {
  const url = webhookUrl();
  const laatsteMelding = await laatsteMeldingVanMoneybird();
  const client = MoneybirdClient.fromEnv();
  if (!client) {
    return { ingesteld: false, aangemeld: false, onbekend: false, url, laatsteHttpStatus: null, laatsteMelding };
  }

  try {
    const lijst = await client.listWebhooks();
    const ons = lijst.find((webhook) => webhook.url === url);
    return {
      ingesteld: true,
      aangemeld: Boolean(ons),
      onbekend: false,
      url,
      laatsteHttpStatus: ons?.last_http_status ?? null,
      laatsteMelding,
    };
  } catch (error) {
    const geenRechten = error instanceof Error && /No access to settings/i.test(error.message);
    return {
      ingesteld: true,
      aangemeld: Boolean(laatsteMelding),
      onbekend: geenRechten,
      url,
      laatsteHttpStatus: null,
      laatsteMelding,
      // Zonder rechten is dat geen fout: de webhook kan in Moneybird zelf staan.
      fout: geenRechten ? undefined : vertaal(error),
    };
  }
}

/**
 * Meldt de webhook aan bij Moneybird en bewaart de token versleuteld.
 *
 * Staat er al een webhook met onze URL, dan maken we geen tweede aan. Gaf
 * Moneybird de token van die bestaande webhook mee, dan bewaren we die.
 */
export async function meldWebhookAan(): Promise<{ ok: boolean; melding: string }> {
  const client = MoneybirdClient.fromEnv();
  if (!client) return { ok: false, melding: "Moneybird is niet gekoppeld." };

  const url = webhookUrl();
  if (!url.startsWith("https://")) {
    return { ok: false, melding: `Moneybird kan alleen naar https melden. Het adres is nu ${url}.` };
  }

  let webhook: MoneybirdWebhook | undefined;
  try {
    webhook = (await client.listWebhooks()).find((item) => item.url === url);
    if (!webhook) webhook = await client.createWebhook(url);
  } catch (error) {
    return {
      ok: false,
      melding: `Moneybird weigerde het aanmelden. ${vertaal(error)}`,
    };
  }

  if (!webhook.token) {
    return {
      ok: true,
      melding:
        "De webhook staat al bij Moneybird, maar Moneybird gaf de token niet opnieuw mee. Die moet dan in MONEYBIRD_WEBHOOK_TOKEN staan.",
    };
  }

  const { error } = await createServiceSupabase()
    .from("integration_credentials")
    .upsert(
      {
        integration: "moneybird",
        label: LABEL,
        encrypted_payload: encryptSecret(webhook.token),
        scopes: [],
      },
      { onConflict: "integration,label" },
    );
  if (error) return { ok: false, melding: "De webhook staat bij Moneybird, maar de token kon niet worden bewaard." };

  return { ok: true, melding: "De webhook staat aan. Nieuwe en gewijzigde facturen komen nu meteen binnen." };
}
