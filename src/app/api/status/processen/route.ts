import { NextResponse } from "next/server";

import { standVanProcessen } from "@/lib/processen/bewaking";
import { processenInOrde } from "@/lib/processen/regels";

export const dynamic = "force-dynamic";

/**
 * Voor een externe bewaker (bijvoorbeeld een gratis uptime-dienst).
 *
 * Antwoordt 200 als alle automatische taken op tijd en zonder fout hebben
 * gedraaid, en 503 als er een is mislukt of te lang niet heeft gedraaid. Zo
 * valt het ook op als de taken helemaal niet meer starten, want dan kan
 * SkoolPartner zelf geen melding meer sturen.
 *
 * Het antwoord bevat bewust geen namen, aantallen of foutteksten.
 */
export async function GET() {
  try {
    const standen = await standVanProcessen();
    // Een taak die nog nooit heeft gedraaid (net na livegang) telt niet als fout.
    const inOrde = processenInOrde(standen.filter((stand) => stand.oordeel !== "nooit"));
    return NextResponse.json(
      { ok: inOrde },
      { status: inOrde ? 200 : 503, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json({ ok: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
