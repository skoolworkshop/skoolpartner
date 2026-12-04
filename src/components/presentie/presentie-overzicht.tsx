import { ExternalLink, Pencil } from "lucide-react";
import Link from "next/link";

import { DeelKnoppen } from "@/components/presentie/deel-knoppen";
import { AanwezigTeken } from "@/components/indeling/indeling-overzicht";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/format";
import type { PresentieIndeling, Stand, Telling } from "@/lib/inschrijving/presentie";

/**
 * De digitale presentielinks en de aanwezigheid per workshopindeling.
 *
 * Voor de organisator in het klantportaal en voor beheer. Per indeling de
 * rondes met tijd, lokaal, het aantal leerlingen en hoe ver het aftekenen
 * is, met de link om te openen of door te sturen. Wie afwezig is, staat er
 * met naam bij; de rest staat per klas en per workshop in de andere
 * tabbladen.
 */

const STAND: Record<Stand, { label: string; tone: BadgeTone }> = {
  volledig: { label: "Volledig afgetekend", tone: "success" },
  gedeeltelijk: { label: "Gedeeltelijk afgetekend", tone: "warning" },
  niet: { label: "Nog niet afgetekend", tone: "neutral" },
};

export interface OverzichtLink {
  /** Het volledige adres, of null als er (nog) geen werkende link is. */
  url: string | null;
  verlooptOp: string;
}

function Balk({ telling }: { telling: Telling }) {
  const deel = (aantal: number) => `${(aantal / Math.max(1, telling.totaal)) * 100}%`;
  return (
    <span
      className="flex h-2 w-full overflow-hidden rounded-pill bg-surface-3"
      role="img"
      aria-label={`${telling.aanwezig} aanwezig, ${telling.afwezig} afwezig, ${telling.open} nog niet afgetekend`}
    >
      <span className="h-full bg-success" style={{ width: deel(telling.aanwezig) }} />
      <span className="h-full bg-danger" style={{ width: deel(telling.afwezig) }} />
    </span>
  );
}

export function PresentieOverzicht({
  indelingen,
  links,
  dagNaam,
  datumTekst,
  linkBeheer,
  corrigeerHref,
}: {
  indelingen: PresentieIndeling[];
  links: Record<string, OverzichtLink>;
  dagNaam: string;
  datumTekst: string;
  /** Formulieractie om een link te vernieuwen of in te trekken. */
  linkBeheer?: (formData: FormData) => Promise<void>;
  /** Alleen voor beheer: corrigeren als ingelogde beheerder. */
  corrigeerHref?: (sleutel: string) => string;
}) {
  const totaal = indelingen.reduce(
    (som, indeling) => ({
      volledig: som.volledig + (indeling.stand === "volledig" ? 1 : 0),
      gedeeltelijk: som.gedeeltelijk + (indeling.stand === "gedeeltelijk" ? 1 : 0),
      niet: som.niet + (indeling.stand === "niet" ? 1 : 0),
    }),
    { volledig: 0, gedeeltelijk: 0, niet: 0 },
  );

  return (
    <div className="space-y-3">
      <div className="rounded-card border border-line-soft bg-white p-4 text-sm shadow-card sm:p-5">
        <p className="font-semibold">Digitaal aftekenen, zonder account</p>
        <p className="mt-1 text-muted">
          Stuur de presentielink van een workshop naar de workshopdocent of de leerkracht die erbij is. Die tekent op
          telefoon, tablet of laptop per ronde af wie er is. Iedereen met de link kan de lijst van die workshop bekijken
          en wijzigen: deel hem alleen met begeleiders. Papieren lijsten blijven gewoon werken; wat digitaal is
          afgetekend, staat vanzelf in de PDF- en Excellijsten.
        </p>
        <p className="mt-2 text-xs text-muted">
          Dit is de aanwezigheid tijdens de activiteit, geen vervanging van de verzuimregistratie van de school.
        </p>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <span>
            <strong className="tabular-nums">{totaal.volledig}</strong> volledig
          </span>
          <span>
            <strong className="tabular-nums">{totaal.gedeeltelijk}</strong> gedeeltelijk
          </span>
          <span className="text-muted">
            <strong className="tabular-nums">{totaal.niet}</strong> nog niet afgetekend
          </span>
        </div>
      </div>

      <div className="grid gap-3">
        {indelingen.map((indeling) => {
          const link = links[indeling.sleutel];
          const stand = STAND[indeling.stand];
          return (
            <article
              key={indeling.sleutel}
              className="overflow-hidden rounded-card border border-line-soft bg-white shadow-card"
            >
              <header className="flex items-start gap-3 px-4 pt-4 pb-3 sm:px-5">
                <div className="min-w-0 flex-1">
                  <h3 className="break-words text-[17px] font-semibold leading-snug">{indeling.naam}</h3>
                  <p className="text-xs text-muted tabular-nums">
                    {indeling.rondes.length === 1 ? "1 ronde" : `${indeling.rondes.length} rondes`} ·{" "}
                    {indeling.telling.totaal - indeling.telling.open} van {indeling.telling.totaal} afgetekend
                  </p>
                </div>
                <Badge tone={stand.tone} className="shrink-0">
                  {stand.label}
                </Badge>
              </header>

              <ul className="divide-y divide-line-soft border-y border-line-soft">
                {indeling.rondes.map((ronde) => {
                  const afwezigen = ronde.deelnemers.filter((deelnemer) => deelnemer.status === "afwezig");
                  return (
                    <li
                      key={ronde.sessieId}
                      className="grid grid-cols-[4.25rem_minmax(0,1fr)_6.5rem] items-start gap-x-3 gap-y-1 px-4 py-2.5 text-sm sm:grid-cols-[4.25rem_6.75rem_minmax(0,1fr)_11rem] sm:px-5"
                    >
                      <span className="font-semibold">Ronde {ronde.nummer}</span>
                      <span className="tabular-nums text-muted max-sm:col-start-2 max-sm:row-start-1">
                        {ronde.begin}–{ronde.eind}
                      </span>
                      <span className="min-w-0 break-words text-muted max-sm:col-start-2 max-sm:row-start-2">
                        {ronde.ruimte ?? "Geen lokaal opgegeven"}
                      </span>
                      <span className="flex flex-col gap-1 max-sm:col-start-3 max-sm:row-span-2 max-sm:row-start-1">
                        <span className="text-right text-xs tabular-nums text-muted">
                          {ronde.telling.totaal - ronde.telling.open}/{ronde.telling.totaal} · {ronde.telling.afwezig} afw.
                        </span>
                        <Balk telling={ronde.telling} />
                      </span>
                      {afwezigen.length > 0 ? (
                        <span className="col-span-full flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-danger sm:col-start-2">
                          <AanwezigTeken status="afwezig" />
                          Afwezig: {afwezigen.map((deelnemer) => `${deelnemer.naam} (${deelnemer.klas})`).join(", ")}
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>

              <footer className="space-y-3 px-4 py-3 sm:px-5">
                {link?.url ? (
                  <>
                    <div className="flex flex-wrap gap-2">
                      <a
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-pill bg-ink px-4 font-display text-sm font-semibold text-white hover:bg-ink-soft"
                      >
                        <ExternalLink className="size-4" aria-hidden />
                        Digitale presentielijst openen
                      </a>
                      <DeelKnoppen
                        url={link.url}
                        onderwerp={`Presentielijst ${indeling.naam} · ${dagNaam} ${datumTekst}`}
                        tekst={`Presentielijst voor ${indeling.naam} op ${dagNaam} (${datumTekst}). Open de link en tik per leerling op het vinkje (aanwezig) of het kruisje (afwezig). Deel deze link niet verder.`}
                      />
                      {corrigeerHref ? (
                        <Link
                          href={corrigeerHref(indeling.sleutel)}
                          className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-pill px-3 font-display text-sm font-semibold text-muted hover:text-ink"
                        >
                          <Pencil className="size-4" aria-hidden />
                          Corrigeren
                        </Link>
                      ) : null}
                    </div>
                    {linkBeheer ? (
                      <details className="text-xs text-muted">
                        <summary className="cursor-pointer select-none font-semibold hover:text-ink">
                          Link beheren · werkt tot {formatDateTime(link.verlooptOp)}
                        </summary>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <form action={linkBeheer}>
                            <input type="hidden" name="sleutel" value={indeling.sleutel} />
                            <input type="hidden" name="wat" value="vernieuwen" />
                            <button className="rounded-pill border border-line bg-white px-3 py-1.5 font-semibold text-ink hover:border-ink">
                              Nieuwe link maken
                            </button>
                          </form>
                          <form action={linkBeheer}>
                            <input type="hidden" name="sleutel" value={indeling.sleutel} />
                            <input type="hidden" name="wat" value="intrekken" />
                            <button className="rounded-pill border border-line bg-white px-3 py-1.5 font-semibold text-danger hover:border-danger">
                              Link intrekken
                            </button>
                          </form>
                          <span>Een nieuwe link vervangt de oude; de oude werkt daarna niet meer.</span>
                        </div>
                      </details>
                    ) : null}
                  </>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
                    <span>Er is geen werkende presentielink.</span>
                    {linkBeheer ? (
                      <form action={linkBeheer}>
                        <input type="hidden" name="sleutel" value={indeling.sleutel} />
                        <input type="hidden" name="wat" value="vernieuwen" />
                        <button className="rounded-pill border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:border-ink">
                          Link maken
                        </button>
                      </form>
                    ) : null}
                    {corrigeerHref ? (
                      <Link href={corrigeerHref(indeling.sleutel)} className="text-xs font-semibold hover:text-ink">
                        Corrigeren
                      </Link>
                    ) : null}
                  </div>
                )}
              </footer>
            </article>
          );
        })}
      </div>
    </div>
  );
}
