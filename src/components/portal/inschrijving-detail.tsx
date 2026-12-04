import { IndelingOverzicht } from "@/components/indeling/indeling-overzicht";
import { PageHeader } from "@/components/portal/page-header";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Card, CardBody } from "@/components/ui/card";
import { formatDate, formatDateTime } from "@/lib/format";
import { aantalOpenPlekken, berekenVoortgang, type KlantDag } from "@/lib/inschrijving/voortgang";
import { klassenLijsten, workshopLijsten, type LijstGegevens } from "@/lib/inschrijving/lijsten";
import type { PresentieIndeling } from "@/lib/inschrijving/presentie";
import { PresentieOverzicht, type OverzichtLink } from "@/components/presentie/presentie-overzicht";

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

/**
 * De stand in één strook: hoeveel procent klaar, een balk in drie delen en
 * tot wanneer er nog gekozen kan worden.
 */
function Voortgangstrook({
  voortgang,
  status,
  sluitOp,
}: {
  voortgang: ReturnType<typeof berekenVoortgang>;
  status: KlantDag["status"];
  sluitOp: string | null;
}) {
  const totaal = Math.max(1, voortgang.totaal - voortgang.vrijgesteld);
  const procent = (aantal: number) => `${(aantal / totaal) * 100}%`;
  const klaarProcent = Math.round((voortgang.klaar / totaal) * 100);

  return (
    <Card>
      <CardBody className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="font-display text-[32px] font-bold leading-none tabular-nums">{klaarProcent}%</p>
            <p className="text-sm text-muted">
              van de {voortgang.totaal - voortgang.vrijgesteld} leerlingen is helemaal klaar
            </p>
          </div>
          {status === "open" ? (
            <p className="max-w-md text-sm text-muted sm:text-right">
              Leerlingen kunnen nog kiezen{sluitOp ? ` tot ${formatDateTime(sluitOp)}` : ""}. Wie dan nog niet alles
              heeft gekozen, delen wij in.
            </p>
          ) : null}
        </div>

        <div
          className="flex h-2.5 w-full overflow-hidden rounded-pill bg-surface-3"
          role="img"
          aria-label={`${voortgang.klaar} klaar, ${voortgang.deels} half, ${voortgang.nogNiets} nog niets`}
        >
          <span className="h-full bg-success" style={{ width: procent(voortgang.klaar) }} />
          <span className="h-full bg-accent" style={{ width: procent(voortgang.deels) }} />
        </div>

        <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-pill bg-success" />
            {voortgang.klaar} klaar
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-pill bg-accent" />
            {voortgang.deels} nog niet alles gekozen
          </span>
          <span className="inline-flex items-center gap-1.5 text-muted">
            <span aria-hidden className="size-2.5 rounded-pill bg-surface-3 ring-1 ring-line" />
            {voortgang.nogNiets} nog niets gekozen
          </span>
          {voortgang.vrijgesteld > 0 ? (
            <span className="text-muted">
              {voortgang.vrijgesteld === 1 ? "1 leerling doet niet mee" : `${voortgang.vrijgesteld} leerlingen doen niet mee`}
            </span>
          ) : null}
        </div>
      </CardBody>
    </Card>
  );
}

export function InschrijvingDetail({
  dag,
  gegevens,
  vandaag,
  downloads,
  presentie,
}: {
  dag: KlantDag;
  gegevens: LijstGegevens;
  /** De digitale presentielinks. Leeg: dan geen tabblad Aanwezigheid. */
  presentie?: {
    indelingen: PresentieIndeling[];
    links: Record<string, OverzichtLink>;
    linkBeheer?: (formData: FormData) => Promise<void>;
  } | null;
  /** De lijsten die de school mag downloaden. Codelijsten horen daar niet bij. */
  downloads: { label: string; href: string }[];
  /** Datum als jjjj-mm-dd. Meegegeven zodat de weergave zelf geen klok leest. */
  vandaag: string;
}) {
  const voortgang = berekenVoortgang(gegevens);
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
        <div className="space-y-4">
          <Voortgangstrook voortgang={voortgang} status={dag.status} sluitOp={dag.sluitOp} />

          <IndelingOverzicht
            toonKop={false}
            dag={gegevens.dag}
            klassen={klassenLijsten(gegevens)}
            workshops={workshopLijsten(gegevens)}
            aantalOpen={aantalOpenPlekken(gegevens)}
            downloads={downloads}
            aanwezigheid={
              presentie && presentie.indelingen.length > 0
                ? {
                    teller: presentie.indelingen.length,
                    inhoud: (
                      <PresentieOverzicht
                        indelingen={presentie.indelingen}
                        links={presentie.links}
                        dagNaam={dag.naam}
                        datumTekst={formatDate(dag.datum)}
                        linkBeheer={presentie.linkBeheer}
                      />
                    ),
                  }
                : null
            }
          />
        </div>
      )}
    </>
  );
}
