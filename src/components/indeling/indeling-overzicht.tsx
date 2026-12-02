import { ChevronDown, Download } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Tabbladen } from "@/components/ui/tabbladen";
import type { KlasLijst, WorkshopLijst } from "@/lib/inschrijving/lijsten";
import { aantalMet } from "@/lib/inschrijving/regels";

/**
 * Wat de school ziet: de actuele indeling.
 *
 * ALTIJD DE LAATSTE STAND
 *
 *   Deze pagina rekent bij elk bezoek opnieuw. Er staat dus geen oude
 *   bijlage klaar die niet meer klopt. Verandert er nog iets, dan ziet de
 *   school dat hier zonder dat wij opnieuw hoeven te mailen.
 *
 * KORT EN OVERZICHTELIJK
 *
 *   Twee tabbladen: per klas en per workshop. Elke klas en elke workshop is
 *   één regel die je openklikt. Op de regel van een klas staat meteen hoeveel
 *   leerlingen klaar zijn, zodat een mentor ziet waar hij achteraan moet
 *   zonder door een lange lijst te scrollen.
 *
 * ALLEEN KIJKEN
 *
 *   Er valt hier niets te wijzigen. Dat voorkomt dat er op twee plekken
 *   tegelijk aan dezelfde indeling wordt getrokken.
 */

/** De regel waarop je klikt om een klas of workshop open te klappen. */
const KOP =
  "flex cursor-pointer list-none items-center gap-3 px-5 py-3 transition-colors hover:bg-surface-2 [&::-webkit-details-marker]:hidden";
const PIJL = "size-4 shrink-0 text-muted transition-transform group-open:rotate-180 motion-reduce:transition-none";

const NOG_NIETS = "Nog niet ingedeeld";

export interface OverzichtDag {
  naam: string;
  datumTekst: string;
  organisatie: string;
  locatie: string | null;
}

/** Is deze leerling klaar? Vrijgesteld telt als klaar: daar valt niets te kiezen. */
function isKlaar(regel: KlasLijst["regels"][number]): boolean {
  return regel.vrijgesteld || !regel.perRonde.includes(NOG_NIETS);
}

function KlasRegel({ klas }: { klas: KlasLijst }) {
  const totaal = klas.regels.length;
  const klaar = klas.regels.filter(isKlaar).length;
  const open = totaal - klaar;
  const procent = totaal > 0 ? Math.round((klaar / totaal) * 100) : 0;

  return (
    <details className="group overflow-hidden rounded-card border border-line-soft bg-white shadow-card lg:open:col-span-2">
      <summary className={KOP}>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{klas.klas}</span>
          <span className="block text-sm text-muted">{aantalMet(totaal, "leerling", "leerlingen")}</span>
        </span>
        {/* Hoe ver deze klas is, in een oogopslag. */}
        <span className="hidden w-28 sm:block" aria-hidden>
          <span className="block h-1.5 overflow-hidden rounded-pill bg-surface-3">
            <span
              className={`block h-full rounded-pill ${open === 0 ? "bg-success" : "bg-accent"}`}
              style={{ width: `${procent}%` }}
            />
          </span>
        </span>
        <span className="w-28 shrink-0 text-right text-sm">
          {open === 0 ? (
            <span className="font-semibold text-success">Iedereen klaar</span>
          ) : (
            <>
              <span className="font-semibold tabular-nums">
                {klaar} van {totaal}
              </span>{" "}
              <span className="text-muted">klaar</span>
            </>
          )}
        </span>
        <ChevronDown aria-hidden className={PIJL} />
      </summary>

      <div className="overflow-x-auto border-t border-line-soft">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-line-soft text-left text-xs uppercase tracking-wide text-muted">
              <th className="px-5 py-2 font-semibold">Naam</th>
              {klas.rondes.map((ronde) => (
                <th key={ronde.id} className="px-3 py-2 font-semibold">
                  {ronde.label}
                  <span className="block font-normal normal-case tracking-normal">{ronde.tijd}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {klas.regels.map((regel) => {
              const klaar = isKlaar(regel);
              return (
                <tr key={regel.naam} className={klaar ? "" : "bg-accent-wash/60"}>
                  <td className="px-5 py-2 font-medium">
                    <span className="inline-flex items-center gap-2">
                      {klaar ? null : (
                        <span role="img" aria-label="Nog niet klaar" className="size-2 shrink-0 rounded-pill bg-accent" />
                      )}
                      {regel.naam}
                    </span>
                  </td>
                  {regel.perRonde.map((tekst, positie) => (
                    <td key={klas.rondes[positie]?.id ?? positie} className="px-3 py-2">
                      {/* Nog niets gekozen: het vak blijft leeg, net als op de lijst. */}
                      {tekst === NOG_NIETS ? null : tekst}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function WorkshopRegel({ workshop }: { workshop: WorkshopLijst }) {
  return (
    <details className="group overflow-hidden rounded-card border border-line-soft bg-white shadow-card lg:open:col-span-2">
      <summary className={KOP}>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{workshop.workshop}</span>
          <span className="block text-sm text-muted">
            {[
              workshop.rondeLabel,
              workshop.tijd,
              workshop.ruimte,
              workshop.docent ? `begeleiding ${workshop.docent}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </span>
        <Badge tone={workshop.deelnemers.length > workshop.maximum ? "warning" : "neutral"}>
          {workshop.deelnemers.length} van {workshop.maximum}
        </Badge>
        <ChevronDown aria-hidden className={PIJL} />
      </summary>
      <div className="border-t border-line-soft px-5 py-4">
        {workshop.deelnemers.length === 0 ? (
          <p className="text-sm text-muted">Nog niemand ingedeeld.</p>
        ) : (
          <ul className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {workshop.deelnemers.map((deelnemer) => (
              <li key={`${deelnemer.klas}-${deelnemer.naam}`} className="flex justify-between gap-3">
                <span className="truncate">{deelnemer.naam}</span>
                <span className="shrink-0 text-muted">{deelnemer.klas}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}

export function IndelingOverzicht({
  dag,
  klassen,
  workshops,
  aantalOpen,
  downloads,
  toonKop = true,
}: {
  dag: OverzichtDag;
  klassen: KlasLijst[];
  workshops: WorkshopLijst[];
  aantalOpen: number;
  downloads: { label: string; href: string }[];
  /** In het klantportaal staat de naam van de dag al in de paginakop. */
  toonKop?: boolean;
}) {
  return (
    <div className="space-y-4">
      {toonKop ? (
        <header>
          <p className="text-sm font-semibold text-muted">{dag.organisatie}</p>
          <h1 className="text-[30px]">{dag.naam}</h1>
          <p className="text-[15px] text-muted">
            {dag.datumTekst}
            {dag.locatie ? ` · ${dag.locatie}` : ""}
          </p>
        </header>
      ) : null}

      {/* In het klantportaal staat de stand al bovenaan; hier alleen bij de losse inzage. */}
      {aantalOpen > 0 && toonKop ? (
        <p className="rounded-card border border-line-soft bg-surface-2 px-4 py-3 text-sm">
          Er {aantalOpen === 1 ? "staat" : "staan"} nog {aantalMet(aantalOpen, "plek", "plekken")} open. Wij
          delen die in zodra de inschrijving sluit, en dan klopt dit overzicht weer helemaal.
        </p>
      ) : null}

      {/* De lijsten als bestand, op één regel. Ze kloppen met wat hieronder staat. */}
      {downloads.length > 0 ? (
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <span className="col-span-2 text-sm font-semibold sm:mr-1">Downloaden:</span>
          {downloads.map((bestand) => (
            <a
              key={bestand.href}
              href={bestand.href}
              // Een pdf opent in een nieuw tabblad; een Excel-bestand downloadt gewoon.
              target={bestand.href.endsWith("-pdf") ? "_blank" : undefined}
              rel={bestand.href.endsWith("-pdf") ? "noopener" : undefined}
              className="inline-flex items-center gap-1.5 rounded-pill border border-line-soft bg-white px-3 py-1.5 text-xs font-semibold transition-colors hover:border-accent hover:bg-accent-wash sm:text-sm"
            >
              <Download aria-hidden className="size-3.5 text-accent-strong" />
              {bestand.label}
            </a>
          ))}
        </div>
      ) : null}

      <Tabbladen
        label="Indeling bekijken"
        tabs={[
          {
            sleutel: "klassen",
            label: "Per klas",
            teller: klassen.length,
            inhoud: (
              <div className="grid gap-2 lg:grid-cols-2">
                {klassen.map((klas) => (
                  <KlasRegel key={klas.klas} klas={klas} />
                ))}
              </div>
            ),
          },
          {
            sleutel: "workshops",
            label: "Per workshop",
            teller: workshops.length,
            inhoud: (
              <div className="grid gap-2 lg:grid-cols-2">
                {workshops.map((workshop) => (
                  <WorkshopRegel key={`${workshop.rondeLabel}-${workshop.workshop}`} workshop={workshop} />
                ))}
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}
