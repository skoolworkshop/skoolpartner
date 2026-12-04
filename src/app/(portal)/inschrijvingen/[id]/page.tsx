import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { InschrijvingDetail } from "@/components/portal/inschrijving-detail";
import { requireMember } from "@/lib/auth/session";
import { linksVoorDag } from "@/lib/inschrijving/aanwezigheid";
import { KLANT_SOORTEN, SOORT_LABELS } from "@/lib/inschrijving/afronden";
import { getKlantDag } from "@/lib/inschrijving/klantportaal";
import { presentieIndelingen } from "@/lib/inschrijving/presentie";
import { resolveSiteUrl } from "@/lib/site-url";
import { presentieLinkAction } from "./actions";

export const metadata: Metadata = { title: "Inschrijving", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/**
 * Eén inschrijfdag van deze school. Alleen kijken: wie doet mee, wie is nog
 * niet klaar, en wat heeft iedereen gekozen. Een dag van een andere school,
 * of een dag die nog op concept staat, geeft een 404.
 */
export default async function InschrijvingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireMember();
  const gevonden = await getKlantDag(session.activeOrganizationId, id);
  if (!gevonden) notFound();

  // De digitale presentielijsten: per workshopindeling een link. Ontbreekt er
  // een, dan wordt hij nu gemaakt; er wordt niets verstuurd.
  const indelingen = presentieIndelingen(gevonden.gegevens);
  const [links, site] = await Promise.all([
    linksVoorDag({ dagId: gevonden.dag.id, datum: gevonden.dag.datum, indelingen, doorId: session.userId }),
    resolveSiteUrl(),
  ]);

  return (
    <InschrijvingDetail
      dag={gevonden.dag}
      gegevens={gevonden.gegevens}
      presentie={{
        indelingen,
        links: Object.fromEntries(
          Object.entries(links).map(([sleutel, link]) => [
            sleutel,
            { url: link.pad ? `${site}${link.pad}` : null, verlooptOp: link.verlooptOp },
          ]),
        ),
        linkBeheer: presentieLinkAction.bind(null, gevonden.dag.id),
      }}
      vandaag={new Date().toISOString().slice(0, 10)}
      downloads={KLANT_SOORTEN.map((soort) => ({
        label: SOORT_LABELS[soort],
        href: `/inschrijvingen/${gevonden.dag.id}/bestand/${soort}`,
      }))}
    />
  );
}
