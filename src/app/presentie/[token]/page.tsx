import type { Metadata } from "next";

import { Logo } from "@/components/brand/logo";
import { PresentieLijst } from "@/components/presentie/presentie-lijst";
import { formatShortDate } from "@/lib/format";
import { presentieVoorToken } from "@/lib/inschrijving/aanwezigheid";
import { nuInNederland } from "@/lib/inschrijving/presentie";
import { restViaLinkAction, tekenAfViaLinkAction, verversViaLinkAction } from "./actions";

export const metadata: Metadata = {
  title: "Presentielijst",
  robots: { index: false, follow: false, nocache: true },
  // Het token staat in het adres: niet doorgeven aan een volgende site.
  referrer: "no-referrer",
};
export const dynamic = "force-dynamic";

/**
 * De digitale presentielijst voor een workshopdocent of leerkracht.
 *
 * Geen account en geen code: de link is de sleutel, en hij geeft alleen deze
 * ene workshopindeling. Een onbekende, verlopen of ingetrokken link geeft
 * hetzelfde scherm, zonder naam van school of workshop. Wie de link niet
 * (meer) heeft, leert zo niets.
 */
export default async function PresentiePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const context = await presentieVoorToken(token);

  return (
    <div className="min-h-dvh bg-surface-2">
      <header className="bg-ink">
        <div className="mx-auto flex w-full max-w-xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Logo tone="light" height={26} />
          <span className="hidden font-display text-xs font-semibold uppercase tracking-[0.16em] text-accent sm:inline">
            Presentielijst
          </span>
        </div>
        <div className="h-1 bg-accent" />
      </header>

      <main className="mx-auto w-full max-w-xl px-4 py-4 sm:px-6 sm:py-6">
        {context ? (
          <>
            <div className="mb-4">
              <p className="font-display text-xs font-semibold uppercase tracking-[0.14em] text-accent-strong">
                Digitale presentielijst
              </p>
              <p className="text-sm font-semibold text-muted">{context.dag.organisatie}</p>
              <h1 className="break-words text-[24px] leading-tight sm:text-[28px]">{context.indeling.naam}</h1>
              <p className="text-sm text-muted">
                {context.dag.naam} · {formatShortDate(context.dag.datum)}
                {context.dag.locatie ? ` · ${context.dag.locatie}` : ""}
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
              opslagSleutel={context.indeling.sleutel}
              acties={{
                tekenAf: tekenAfViaLinkAction.bind(null, token),
                rest: restViaLinkAction.bind(null, token),
                ververs: verversViaLinkAction.bind(null, token),
              }}
            />
          </>
        ) : (
          <div className="rounded-card border border-line-soft bg-white p-5 shadow-card">
            <h1 className="text-[22px]">Deze presentielijst is niet beschikbaar</h1>
            <p className="mt-1 text-sm text-muted">
              De link is verlopen, ingetrokken of niet compleet. Vraag de organisator van de school of Skool Workshop om
              de juiste link.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
