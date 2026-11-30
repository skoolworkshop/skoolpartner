import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { InschrijvingDetail } from "@/components/portal/inschrijving-detail";
import { requireMember } from "@/lib/auth/session";
import { KLANT_SOORTEN, SOORT_LABELS } from "@/lib/inschrijving/afronden";
import { getKlantDag } from "@/lib/inschrijving/klantportaal";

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

  return (
    <InschrijvingDetail
      dag={gevonden.dag}
      gegevens={gevonden.gegevens}
      vandaag={new Date().toISOString().slice(0, 10)}
      downloads={KLANT_SOORTEN.map((soort) => ({
        label: SOORT_LABELS[soort],
        href: `/inschrijvingen/${gevonden.dag.id}/bestand/${soort}`,
      }))}
    />
  );
}
