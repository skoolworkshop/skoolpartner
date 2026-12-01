import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { Logo } from "@/components/brand/logo";
import { InschrijfFlow } from "@/components/inschrijven/inschrijf-flow";
import { publiekeInschrijvingAan } from "@/lib/env";
import { formatShortDate } from "@/lib/format";
import { getPubliekeDag, huidigeLinkVoor } from "@/lib/inschrijving/publiek";

// Nooit in Google: de pagina hoort alleen bij wie de link van school krijgt.
export const metadata: Metadata = { title: "Inschrijven", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/**
 * De openbare inschrijfpagina.
 *
 * Geen account nodig: een leerling van tien heeft er geen, en een school gaat
 * er geen aanmaken voor 200 kinderen. De beveiliging zit elders. De link
 * bevat een sleutel die je niet kunt raden, er staan nergens namen van
 * anderen op het scherm, en wie iets wil wijzigen moet eerst bewijzen dat hij
 * zelf die leerling is.
 */
export default async function InschrijvenPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;

  /*
    De schakelaar voor de praktijktest.

    Zolang PUBLIEKE_INSCHRIJVING op 'uit' staat, bestaat deze pagina niet.
    Geen schoolnaam, geen datum, geen programma: wie de link heeft krijgt
    hetzelfde te zien als wie hem verzint. Dat is bewust strenger dan "de
    inschrijving is gesloten", want in deze periode hoort er nog helemaal
    niets naar buiten te komen.
  */
  if (!publiekeInschrijvingAan()) notFound();

  const dag = await getPubliekeDag(slug);
  if (!dag) {
    // Een link die al verstuurd was voordat hij kort werd, blijft werken.
    const huidig = await huidigeLinkVoor(slug);
    if (huidig && huidig !== slug) redirect(`/inschrijven/${huidig}`);
    notFound();
  }

  return (
    <div className="min-h-dvh bg-surface-2">
      {/* De balk van Skool Workshop: zwart met het witte logo en een oranje streep, zoals op de website. */}
      <header className="bg-ink">
        <div className="mx-auto flex w-full max-w-xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Logo tone="light" showPortalName={false} height={26} />
          <span className="font-display text-xs font-semibold uppercase tracking-[0.16em] text-accent">
            Inschrijven
          </span>
        </div>
        <div className="h-1 bg-accent" />
      </header>

      <main className="mx-auto w-full max-w-xl px-4 py-4 sm:px-6 sm:py-6">
        <div className="mb-3">
          <h1 className="text-[24px] leading-tight sm:text-[28px]">{dag.naam}</h1>
          <p className="text-sm text-muted">
            {dag.organisatieNaam} · {formatShortDate(dag.datum)}
            {dag.locatie ? ` · ${dag.locatie}` : ""}
          </p>
        </div>

        {dag.open ? (
          <InschrijfFlow slug={slug} dag={dag} />
        ) : (
          <div className="rounded-card border border-line-soft bg-white p-5 shadow-card">
            <h2 className="text-[22px]">{dag.reden}</h2>
            <p className="mt-1 text-sm text-muted">
              Je docent weet wanneer je je kunt inschrijven, en krijgt van ons de indeling.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
