import { NextResponse } from "next/server";

import { requireMember } from "@/lib/auth/session";
import { KLANT_SOORTEN, maakBestand, type Soort } from "@/lib/inschrijving/afronden";
import { getKlantDag } from "@/lib/inschrijving/klantportaal";

export const dynamic = "force-dynamic";

/**
 * Een lijst downloaden vanuit het klantportaal.
 *
 * Dezelfde controle als de pagina: de dag moet bij de actieve locatie van de
 * ingelogde contactpersoon horen en zichtbaar zijn. Een link naar een bestand
 * van een andere school levert dus niets op.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string; soort: string }> },
) {
  const { id, soort } = await context.params;

  // Codelijsten staan er bewust niet tussen: die gaan alleen via Skool Workshop naar de mentor.
  if (!KLANT_SOORTEN.includes(soort as Soort)) {
    return NextResponse.json({ error: "Onbekende lijst" }, { status: 404 });
  }

  const session = await requireMember();
  const gevonden = await getKlantDag(session.activeOrganizationId, id);
  if (!gevonden) return NextResponse.json({ error: "Niet gevonden" }, { status: 404 });

  const bestand = await maakBestand(gevonden.dag.id, soort as Soort);
  if (!bestand) return NextResponse.json({ error: "Niet gevonden" }, { status: 404 });

  return new NextResponse(new Uint8Array(bestand.data), {
    headers: {
      "Content-Type": bestand.type,
      // Een pdf opent in een nieuw tabblad in de browser, een Excel-bestand wordt gedownload.
      "Content-Disposition": `${bestand.type === "application/pdf" ? "inline" : "attachment"}; filename="${encodeURIComponent(bestand.naam)}"`,
      "Cache-Control": "no-store",
    },
  });
}
