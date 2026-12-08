import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { PresentieLijst } from "@/components/presentie/presentie-lijst";
import { requireAdmin } from "@/lib/auth/session";
import { formatShortDate } from "@/lib/format";
import { presentieVoorIndeling } from "@/lib/inschrijving/aanwezigheid";
import { nuInNederland, sleutelUitAdres } from "@/lib/inschrijving/presentie";
import { restBeheerAction, tekenAfBeheerAction, verversBeheerAction } from "./actions";

export const metadata: Metadata = { title: "Aanwezigheid corrigeren", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** Dezelfde presentielijst als via de link, voor een beheerder die iets moet rechtzetten. */
export default async function PresentieBeheerPage({
  params,
}: {
  params: Promise<{ id: string; sleutel: string }>;
}) {
  await requireAdmin();
  const { id, sleutel: ruw } = await params;
  const sleutel = sleutelUitAdres(ruw);
  if (!sleutel) notFound();
  const context = await presentieVoorIndeling(id, sleutel);
  if (!context) notFound();

  return (
    <div className="mx-auto w-full max-w-xl space-y-4">
      <Link
        href={`/admin/inschrijvingen/${id}?tab=aanwezigheid`}
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink"
      >
        <ArrowLeft className="size-4" aria-hidden /> Terug naar de aanwezigheid
      </Link>
      <div>
        <p className="text-sm font-semibold text-muted">{context.dag.organisatie}</p>
        <h1 className="break-words text-[26px] leading-tight">{context.indeling.naam}</h1>
        <p className="text-sm text-muted">
          {context.dag.naam} · {formatShortDate(context.dag.datum)} · corrigeren als beheerder
        </p>
      </div>
      <PresentieLijst
        dag={{
          naam: context.dag.naam,
          organisatie: context.dag.organisatie,
          datum: context.dag.datum,
          datumTekst: formatShortDate(context.dag.datum),
          locatie: context.dag.locatie,
        }}
        indeling={context.indeling}
        nu={nuInNederland()}
        opslagSleutel={`beheer:${context.indeling.sleutel}`}
        acties={{
          tekenAf: tekenAfBeheerAction.bind(null, id, sleutel),
          rest: restBeheerAction.bind(null, id, sleutel),
          ververs: verversBeheerAction.bind(null, id, sleutel),
        }}
      />
    </div>
  );
}
