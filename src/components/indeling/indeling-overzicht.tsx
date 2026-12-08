import { Check, ChevronDown, Download, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Tabbladen } from "@/components/ui/tabbladen";
import { cellenVan, type Aanwezigheid, type RondeCel } from "@/lib/inschrijving/cellen";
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
  "flex cursor-pointer list-none items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-2 sm:px-5 [&::-webkit-details-marker]:hidden";
const PIJL = "size-4 shrink-0 text-muted transition-transform group-open:rotate-180 motion-reduce:transition-none";

export interface OverzichtDag {
  naam: string;
  datumTekst: string;
  organisatie: string;
  locatie: string | null;
}

/** "09:15 tot 10:15" wordt "09:15–10:15", overal hetzelfde. */
export function tijdKort(tijd: string): string {
  return tijd.replace(/\s*tot\s*/i, "–");
}

/** Is deze leerling klaar? Vrijgesteld telt als klaar: daar valt niets te kiezen. */
function isKlaar(cellen: RondeCel[], vrijgesteld: boolean): boolean {
  return vrijgesteld || !cellen.some((cel) => cel.soort === "open");
}

/**
 * Digitaal afgetekend: een groen vinkje of een rood kruisje, met de tekst
 * erbij voor een schermlezer. Niet afgetekend: niets, zoals altijd.
 */
export function AanwezigTeken({ status, className = "" }: { status: Aanwezigheid | null | undefined; className?: string }) {
  if (!status) return null;
  return status === "aanwezig" ? (
    <span className={`inline-flex size-4 shrink-0 items-center justify-center rounded-pill bg-success text-white ${className}`}>
      <Check className="size-3" strokeWidth={3.5} aria-hidden />
      <span className="sr-only">aanwezig</span>
    </span>
  ) : (
    <span className={`inline-flex size-4 shrink-0 items-center justify-center rounded-pill bg-danger text-white ${className}`}>
      <X className="size-3" strokeWidth={3.5} aria-hidden />
      <span className="sr-only">afwezig</span>
    </span>
  );
}

/** Workshop met het lokaal eronder. Lange namen lopen door, ze duwen niets weg. */
function Cel({
  cel,
  leeg = null,
  ruimteVoorTeken = false,
}: {
  cel: RondeCel;
  leeg?: React.ReactNode;
  /** Ruimte houden voor een vinkje, zodat workshops met en zonder recht onder elkaar staan. */
  ruimteVoorTeken?: boolean;
}) {
  if (cel.soort === "open") return <>{leeg}</>;
  if (cel.soort === "vrijgesteld") return <span className="text-muted">Vrijgesteld</span>;
  return (
    <span className="flex min-w-0 items-start gap-1.5">
      {cel.aanwezig ? (
        <AanwezigTeken status={cel.aanwezig} className="mt-0.5" />
      ) : ruimteVoorTeken ? (
        <span aria-hidden className="size-4 shrink-0" />
      ) : null}
      <span className="block min-w-0">
        <span className="block font-medium break-words">{cel.workshop}</span>
        {cel.ruimte ? <span className="block text-xs break-words text-muted">{cel.ruimte}</span> : null}
      </span>
    </span>
  );
}

function KlasRegel({ klas }: { klas: KlasLijst }) {
  // Pauzes horen niet in de lijst: daar valt niets te kiezen.
  const kolommen = klas.rondes
    .map((ronde, index) => ({ ronde, index }))
    .filter(({ ronde }) => !ronde.pauze);
  const regels = klas.regels.map((regel) => {
    const alle = cellenVan(regel);
    const cellen = kolommen.map(({ index }) => alle[index] ?? { soort: "open" as const, workshop: null, ruimte: null });
    return { ...regel, cellen, klaar: isKlaar(cellen, regel.vrijgesteld) };
  });
  // Is er in deze klas digitaal afgetekend? Dan staan alle workshops een vinkje ver in.
  const afgetekend = regels.some((regel) => regel.cellen.some((cel) => cel.aanwezig));

  const totaal = regels.length;
  const klaar = regels.filter((regel) => regel.klaar).length;
  const open = totaal - klaar;
  const procent = totaal > 0 ? Math.round((klaar / totaal) * 100) : 0;

  return (
    <details className="group overflow-hidden rounded-card border border-line-soft bg-white shadow-card lg:open:col-span-2">
      <summary className={KOP}>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{klas.klas}</span>
          <span className="block text-sm text-muted">{aantalMet(totaal, "leerling", "leerlingen")}</span>
        </span>
        {/* Hoe ver deze klas is, in een oogopslag. Vaste breedtes, zodat de balkjes onder elkaar staan. */}
        <span className="hidden w-24 shrink-0 sm:block" aria-hidden>
          <span className="block h-1.5 overflow-hidden rounded-pill bg-surface-3">
            <span
              className={`block h-full rounded-pill ${open === 0 ? "bg-success" : "bg-accent"}`}
              style={{ width: `${procent}%` }}
            />
          </span>
        </span>
        <span className="w-28 shrink-0 text-right text-sm tabular-nums">
          {open === 0 ? (
            <span className="font-semibold text-success">Iedereen klaar</span>
          ) : (
            <>
              <span className="font-semibold">
                {klaar} van {totaal}
              </span>{" "}
              <span className="text-muted">klaar</span>
            </>
          )}
        </span>
        <ChevronDown aria-hidden className={PIJL} />
      </summary>

      {/* Groter scherm: een tabel met vaste kolommen, in elke klas even breed. */}
      <div className="hidden border-t border-line-soft md:block">
        <table className="w-full table-fixed text-sm">
          <colgroup>
            <col className="w-52 lg:w-60" />
            {kolommen.map(({ ronde }) => (
              <col key={ronde.id} />
            ))}
          </colgroup>
          <thead>
            <tr className="border-b border-line-soft bg-surface-2 text-left align-bottom">
              <th className="py-2 pr-3 pl-6 text-xs font-semibold tracking-wide text-muted uppercase">Naam</th>
              {kolommen.map(({ ronde }) => (
                <th key={ronde.id} className={afgetekend ? "py-2 pr-3 pl-[34px]" : "px-3 py-2"}>
                  <span className="block text-xs font-semibold tracking-wide text-muted uppercase">{ronde.label}</span>
                  <span className="block text-xs font-normal tabular-nums text-muted">{tijdKort(ronde.tijd)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {regels.map((regel, index) => (
              <tr key={`${regel.naam}-${index}`} className={`align-top ${regel.klaar ? "" : "bg-accent-wash/60"}`}>
                <td className="relative py-2.5 pr-3 pl-6 font-medium">
                  {/* Het stipje staat in de marge, zodat alle namen recht onder elkaar blijven. */}
                  {regel.klaar ? null : (
                    <span
                      role="img"
                      aria-label="Nog niet klaar"
                      className="absolute top-[17px] left-2.5 size-2 rounded-pill bg-accent"
                    />
                  )}
                  <span className="block break-words">{regel.naam}</span>
                </td>
                {regel.cellen.map((cel, positie) => (
                  <td key={kolommen[positie]?.ronde.id ?? positie} className="px-3 py-2.5">
                    {/* Nog niets gekozen: zelfde rustige tekst als op de telefoon. */}
                    <Cel
                      cel={cel}
                      ruimteVoorTeken={afgetekend}
                      leeg={<span className="text-muted-soft">Nog niet gekozen</span>}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Telefoon: per leerling de rondes onder elkaar, tijd links en workshop rechts. */}
      <ul className="divide-y divide-line-soft border-t border-line-soft md:hidden">
        {regels.map((regel, index) => (
          <li key={`${regel.naam}-${index}`} className={`px-4 py-3 ${regel.klaar ? "" : "bg-accent-wash/60"}`}>
            <p className="flex items-center gap-2 font-semibold">
              {regel.klaar ? null : (
                <span role="img" aria-label="Nog niet klaar" className="size-2 shrink-0 rounded-pill bg-accent" />
              )}
              <span className="min-w-0 break-words">{regel.naam}</span>
            </p>
            <dl className="mt-1.5 space-y-1.5 text-sm">
              {regel.cellen.map((cel, positie) => (
                <div key={kolommen[positie]?.ronde.id ?? positie} className="grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-3">
                  <dt className="tabular-nums text-muted">{tijdKort(kolommen[positie]?.ronde.tijd ?? "").split("–")[0]}</dt>
                  <dd className="min-w-0">
                    <Cel
                      cel={cel}
                      ruimteVoorTeken={afgetekend}
                      leeg={<span className="text-muted-soft">Nog niet gekozen</span>}
                    />
                  </dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </details>
  );
}

function WorkshopRegel({ workshop }: { workshop: WorkshopLijst }) {
  const vol = workshop.deelnemers.length >= workshop.maximum;
  // Alleen een extra kolom als er in deze ronde digitaal is afgetekend.
  const afgetekend = workshop.deelnemers.some((deelnemer) => deelnemer.aanwezig);
  return (
    <details className="group overflow-hidden rounded-card border border-line-soft bg-white shadow-card lg:open:col-span-2">
      <summary className={KOP}>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold break-words">{workshop.workshop}</span>
          <span className="block text-sm break-words text-muted">
            {/* Tijd en ronde breken niet midden in, zodat "Workshopronde 1" heel blijft. */}
            <span className="whitespace-nowrap tabular-nums">{tijdKort(workshop.tijd)}</span>
            {workshop.rondeLabel ? (
              <>
                {" · "}
                <span className="whitespace-nowrap">{workshop.rondeLabel}</span>
              </>
            ) : null}
            {[workshop.ruimte, workshop.docent ? `begeleiding ${workshop.docent}` : null]
              .filter(Boolean)
              .map((deel) => ` · ${deel}`)
              .join("")}
          </span>
        </span>
        <Badge tone={workshop.deelnemers.length > workshop.maximum ? "warning" : vol ? "success" : "neutral"}>
          <span className="tabular-nums">
            {workshop.deelnemers.length} van {workshop.maximum}
          </span>
        </Badge>
        <ChevronDown aria-hidden className={PIJL} />
      </summary>
      <div className="border-t border-line-soft px-4 py-3 sm:px-5">
        {workshop.deelnemers.length === 0 ? (
          <p className="text-sm text-muted">Nog niemand ingedeeld.</p>
        ) : (
          // Naam en klas in vaste kolommen, zodat de klassen recht onder elkaar staan.
          // Kolommen die van boven naar beneden lopen, zodat de nummers op volgorde blijven.
          <ol className="gap-x-8 text-sm sm:columns-2 xl:columns-3">
            {workshop.deelnemers.map((deelnemer, index) => (
              <li
                key={`${deelnemer.klas}-${deelnemer.naam}`}
                className={`grid break-inside-avoid gap-x-2 border-b border-line-soft py-1.5 ${
                  afgetekend ? "grid-cols-[1.75rem_minmax(0,1fr)_6.5rem_1rem]" : "grid-cols-[1.75rem_minmax(0,1fr)_6.5rem]"
                }`}
              >
                <span className="tabular-nums text-muted-soft">{index + 1}</span>
                <span className="min-w-0 break-words">{deelnemer.naam}</span>
                <span className="min-w-0 truncate text-muted">{deelnemer.klas}</span>
                {afgetekend ? <AanwezigTeken status={deelnemer.aanwezig} className="mt-0.5" /> : null}
              </li>
            ))}
          </ol>
        )}
      </div>
    </details>
  );
}

/** De lijsten als bestand, per soort op een eigen regel. */
function soortVan(bestand: { label: string; href: string }): "pdf" | "excel" | "overig" {
  if (/pdf$/i.test(bestand.href) || /\(pdf\)/i.test(bestand.label)) return "pdf";
  if (/xlsx$/i.test(bestand.href) || /\(excel\)/i.test(bestand.label)) return "excel";
  return "overig";
}

function Downloads({ downloads }: { downloads: { label: string; href: string }[] }) {
  const groepen = [
    { titel: "PDF", items: downloads.filter((d) => soortVan(d) === "pdf") },
    { titel: "Excel", items: downloads.filter((d) => soortVan(d) === "excel") },
    { titel: "Overig", items: downloads.filter((d) => soortVan(d) === "overig") },
  ].filter((groep) => groep.items.length > 0);

  return (
    <div className="space-y-2 rounded-card border border-line-soft bg-white px-4 py-3 shadow-card sm:px-5">
      <p className="text-sm font-semibold">Lijsten downloaden</p>
      {groepen.map((groep) => (
        <div key={groep.titel} className="grid gap-1 sm:grid-cols-[3.5rem_minmax(0,1fr)] sm:items-center sm:gap-x-3">
          <span className="text-xs font-semibold tracking-wide text-muted uppercase">{groep.titel}</span>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            {groep.items.map((bestand) => (
              <a
                key={bestand.href}
                href={bestand.href}
                // Een pdf opent in een nieuw tabblad; een Excel-bestand downloadt gewoon.
                target={soortVan(bestand) === "pdf" ? "_blank" : undefined}
                rel={soortVan(bestand) === "pdf" ? "noopener" : undefined}
                className="inline-flex min-h-9 min-w-0 items-center justify-center gap-1.5 rounded-pill border border-line-soft bg-white px-3 text-sm font-semibold transition-colors hover:border-accent hover:bg-accent-wash sm:justify-start"
              >
                <Download aria-hidden className="size-3.5 shrink-0 text-accent-strong" />
                {bestand.label.replace(/\s*\((pdf|excel)\)\s*$/i, "")}
              </a>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function IndelingOverzicht({
  dag,
  klassen,
  workshops,
  aantalOpen,
  downloads,
  toonKop = true,
  aanwezigheid,
}: {
  dag: OverzichtDag;
  klassen: KlasLijst[];
  workshops: WorkshopLijst[];
  aantalOpen: number;
  downloads: { label: string; href: string }[];
  /** In het klantportaal staat de naam van de dag al in de paginakop. */
  toonKop?: boolean;
  /** De digitale presentielinks en de aanwezigheid, als derde tabblad. */
  aanwezigheid?: { teller: number; inhoud: React.ReactNode } | null;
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

      {/* De lijsten als bestand. Ze kloppen met wat hieronder staat. */}
      {downloads.length > 0 ? <Downloads downloads={downloads} /> : null}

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
          ...(aanwezigheid
            ? [
                {
                  sleutel: "aanwezigheid",
                  label: "Aanwezigheid",
                  teller: aanwezigheid.teller,
                  inhoud: aanwezigheid.inhoud,
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}
