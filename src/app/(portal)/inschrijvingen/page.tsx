import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";

import { PageHeader } from "@/components/portal/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody } from "@/components/ui/card";
import { requireMember } from "@/lib/auth/session";
import { formatDate } from "@/lib/format";
import { getLijstGegevens } from "@/lib/inschrijving/afronden";
import { berekenVoortgang, getKlantDagen } from "@/lib/inschrijving/klantportaal";
import { aantalMet } from "@/lib/inschrijving/regels";
import { STATUS } from "@/components/portal/inschrijving-detail";

export const metadata: Metadata = { title: "Inschrijvingen" };
export const dynamic = "force-dynamic";

/**
 * De inschrijfdagen van deze school.
 *
 * Bestaat alleen voor een school die het inschrijfsysteem gebruikt. Zonder
 * zichtbare dag staat er geen menu-item, en wie de pagina toch intypt krijgt
 * een 404: de school hoort niet te zien dat er iets is dat ze niet gebruikt.
 */
export default async function InschrijvingenPage() {
  const session = await requireMember();
  const dagen = await getKlantDagen(session.activeOrganizationId);
  if (dagen.length === 0) notFound();

  const metVoortgang = await Promise.all(
    dagen.map(async (dag) => {
      const gegevens = await getLijstGegevens(dag.id);
      return { dag, voortgang: gegevens ? berekenVoortgang(gegevens) : null };
    }),
  );

  return (
    <>
      <PageHeader
        backHref="/dashboard"
        backLabel="Terug naar dashboard"
        eyebrow="Cultuurdag"
        title="Inschrijvingen"
        description="Wie zich heeft ingeschreven en wat ze gekozen hebben. Dit overzicht is altijd actueel."
      />

      <ul className="space-y-3">
        {metVoortgang.map(({ dag, voortgang }) => (
          <li key={dag.id}>
            <Link href={`/inschrijvingen/${dag.id}`} className="block rounded-card focus-visible:outline-2">
              <Card className="transition-colors hover:border-ink">
                <CardBody className="flex items-center justify-between gap-4">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold">{dag.naam}</h2>
                      <Badge tone={STATUS[dag.status].tone}>{STATUS[dag.status].label}</Badge>
                    </div>
                    <p className="text-sm text-muted">
                      {formatDate(dag.datum)}
                      {dag.locatie ? ` · ${dag.locatie}` : ""}
                    </p>
                    {voortgang && voortgang.totaal > 0 ? (
                      <p className="text-sm">
                        {aantalMet(voortgang.totaal - voortgang.vrijgesteld, "leerling", "leerlingen")}
                        {" · "}
                        {voortgang.klaar} helemaal klaar
                        {voortgang.nogNiets > 0 ? ` · ${voortgang.nogNiets} nog niets gekozen` : ""}
                      </p>
                    ) : null}
                  </div>
                  <ChevronRight aria-hidden className="size-5 shrink-0 text-muted" />
                </CardBody>
              </Card>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
