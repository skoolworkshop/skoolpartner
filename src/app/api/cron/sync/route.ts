import { NextResponse, type NextRequest } from "next/server";

import { requireCronAuth, safeErrorResponse } from "@/lib/api/guards";
import { syncGmail } from "@/lib/integrations/gmail/sync";
import { syncMoneybirdInvoices } from "@/lib/integrations/moneybird/sync";
import { draaiProces } from "@/lib/processen/bewaking";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Draait alle synchronisaties achter elkaar.
 * Elke integratie vangt zijn eigen fouten af, zodat een storing bij één
 * systeem de andere niet blokkeert.
 */
export async function GET(request: NextRequest) {
  const unauthorized = requireCronAuth(request);
  if (unauthorized) return unauthorized;

  try {
    const only = request.nextUrl.searchParams.get("only");

    const draai = async () => {
      const results = [];
      if (!only || only === "gmail") results.push(await syncGmail());
      if (!only || only === "moneybird") results.push(await syncMoneybirdInvoices());
      return results;
    };

    // Alleen de volledige dagelijkse ronde telt voor de bewaking; een losse
    // handmatige ronde voor één koppeling niet.
    const results = only
      ? await draai()
      : (
          await draaiProces("sync", async () => {
            const results = await draai();
            const mislukt = results.filter((r) => !r.ok);
            return {
              results,
              aantal: results.reduce((som, r) => som + (r.itemsProcessed ?? 0), 0),
              fout: mislukt.length
                ? mislukt.map((r) => `${r.integration}: ${r.message ?? "mislukt"}`).join(" | ")
                : null,
              details: Object.fromEntries(results.map((r) => [r.integration, r.itemsProcessed])),
            };
          })
        ).results;

    return NextResponse.json({ ok: results.every((r) => r.ok), results });
  } catch (error) {
    return safeErrorResponse(error);
  }
}
