import { IndelingOverzicht } from "@/components/indeling/indeling-overzicht";
import { PageHeader } from "@/components/portal/page-header";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { formatDate, formatDateTime } from "@/lib/format";
import { aantalOpenPlekken, berekenVoortgang, type KlantDag } from "@/lib/inschrijving/voortgang";
import { klassenLijsten, workshopLijsten, type LijstGegevens } from "@/lib/inschrijving/lijsten";

/**
 * Een inschrijfdag zoals de school hem in het klantportaal ziet.
 *
 * Los van de pagina, zodat de visuele controle in tools/harness hem met
 * verzonnen gegevens kan tonen op 1280 en 390 pixels.
 */

/** Hoe de school de stand van een dag te zien krijgt. */
export const STATUS: Record<KlantDag["status"], { label: string; tone: BadgeTone }> = {
  open: { label: "Inschrijving loopt", tone: "info" },
  gesloten: { label: "Inschrijving gesloten", tone: "warning" },
  afgerond: { label: "Afgerond", tone: "success" },
};

function Tegel({ getal, label }: { getal: number; label: string }) {
  return (
    <div className="rounded-card border border-line-soft bg-white px-4 py-3">
      <p className="text-[26px] font-semibold tabular-nums leading-tight">{getal}</p>
      <p className="text-sm text-muted">{label}</p>
    </div>
  );
}

export function InschrijvingDetail({
  dag,
  gegevens,
  vandaag,
  downloads,
}: {
  dag: KlantDag;
  gegevens: LijstGegevens;
  /** De lijsten die de school mag downloaden. Codelijsten horen daar niet bij. */
  downloads: { label: string; href: string }[];
  /** Datum als jjjj-mm-dd. Meegegeven zodat de weergave zelf geen klok leest. */
  vandaag: string;
}) {
  const voortgang = berekenVoortgang(gegevens);
  const echteRondes = gegevens.rondes.filter((ronde) => !ronde.pauze);

  // Wie nog niet alles gekozen heeft. Dat is waar een mentor achteraan wil.
  const nietKlaar = gegevens.deelnemers
    .filter((deelnemer) => !deelnemer.vrijgesteld)
    .map((deelnemer) => ({
      naam: deelnemer.naam,
      klas: deelnemer.groepNaam,
      open: echteRondes.filter((ronde) => !deelnemer.keuzes[ronde.id]).length,
    }))
    .filter((regel) => regel.open > 0)
    .sort((a, b) => a.klas.localeCompare(b.klas, "nl", { numeric: true }) || a.naam.localeCompare(b.naam, "nl"));

  const gegevensVerwijderd = gegevens.deelnemers.length === 0 && dag.bewaarTot !== null && dag.bewaarTot < vandaag;

  return (
    <>
      <PageHeader
        backHref="/inschrijvingen"
        backLabel="Alle inschrijvingen"
        eyebrow="Cultuurdag"
        title={dag.naam}
        description={`${formatDate(dag.datum)}${dag.locatie ? ` · ${dag.locatie}` : ""}`}
        action={<Badge tone={STATUS[dag.status].tone}>{STATUS[dag.status].label}</Badge>}
      />

      {gegevens.deelnemers.length === 0 ? (
        <Card>
          <CardBody>
            <p className="text-sm text-muted">
              {gegevensVerwijderd
                ? `De namen en keuzes van deze dag zijn na afloop verwijderd, zoals afgesproken.`
                : "Er staan nog geen leerlingen op de lijst. Zodra wij de leerlingenlijst hebben verwerkt, ziet u ze hier."}
            </p>
          </CardBody>
        </Card>
      ) : (
        <div className="space-y-5">
          {dag.status === "open" ? (
            <Alert tone="info" title="De inschrijving loopt nog">
              Leerlingen kunnen nog kiezen
              {dag.sluitOp ? ` tot ${formatDateTime(dag.sluitOp)}` : ""}. Wie bij het sluiten nog niet alles heeft
              gekozen, delen wij in.
            </Alert>
          ) : null}

          <section aria-label="Stand van de inschrijving" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Tegel getal={voortgang.totaal - voortgang.vrijgesteld} label="Leerlingen" />
            <Tegel getal={voortgang.klaar} label="Helemaal klaar" />
            <Tegel getal={voortgang.deels} label="Nog niet alles gekozen" />
            <Tegel getal={voortgang.nogNiets} label="Nog niets gekozen" />
          </section>
          {voortgang.vrijgesteld > 0 ? (
            <p className="text-sm text-muted">
              {voortgang.vrijgesteld === 1
                ? "1 leerling doet niet mee en telt hierboven niet mee."
                : `${voortgang.vrijgesteld} leerlingen doen niet mee en tellen hierboven niet mee.`}
            </p>
          ) : null}

          {nietKlaar.length > 0 && dag.status !== "afgerond" ? (
            <Card>
              <CardHeader
                title="Nog niet klaar"
                description="Wie nog niet in elke ronde een workshop heeft gekozen."
              />
              <CardBody className="px-0 py-0">
                <ul className="divide-y divide-line-soft text-sm">
                  {nietKlaar.map((regel) => (
                    <li key={`${regel.klas}-${regel.naam}`} className="flex justify-between gap-3 px-5 py-2">
                      <span className="min-w-0 truncate">
                        <span className="font-medium">{regel.naam}</span>
                        <span className="text-muted"> · {regel.klas}</span>
                      </span>
                      <span className="shrink-0 text-muted">
                        {regel.open === echteRondes.length
                          ? "nog niets"
                          : `${regel.open} ${regel.open === 1 ? "ronde" : "rondes"} open`}
                      </span>
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          ) : null}

          <IndelingOverzicht
            toonKop={false}
            dag={gegevens.dag}
            klassen={klassenLijsten(gegevens)}
            workshops={workshopLijsten(gegevens)}
            aantalOpen={aantalOpenPlekken(gegevens)}
            downloads={downloads}
          />
        </div>
      )}
    </>
  );
}
