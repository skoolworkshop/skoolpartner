import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { ActionForm } from "@/components/admin/action-form";
import { AfrondenBlok } from "@/components/admin/afronden-blok";
import { KlasPopup, type KlasInhoud } from "@/components/admin/klas-popup";
import { BevestigForm } from "@/components/admin/bevestig-form";
import { DeelnemerZoeken } from "@/components/admin/deelnemer-zoeken";
import { Inschrijflink } from "@/components/admin/inschrijflink";
import { RoosterMaker } from "@/components/admin/rooster-maker";
import { WorkshopKiezer } from "@/components/admin/workshop-kiezer";
import { StatusBadge } from "@/components/admin/inschrijving-badges";
import { LijstUpload } from "@/components/admin/lijst-upload";
import { RoosterBord } from "@/components/admin/rooster-bord";
import { PresentieOverzicht, type OverzichtLink } from "@/components/presentie/presentie-overzicht";
import type { PresentieIndeling } from "@/lib/inschrijving/presentie";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Checkbox, Field, Input, Textarea } from "@/components/ui/form";
import { formatShortDate, formatTime } from "@/lib/format";
import type { ToegangRegel } from "@/lib/inschrijving/afronden";
import type { Ontbrekend } from "@/lib/inschrijving/lijsten";
import type { DagDetail } from "@/lib/inschrijving/dagen";
import { aantalMet, woorden } from "@/lib/inschrijving/regels";
import { leesToegangswijze } from "@/lib/inschrijving/toegang";
import type { EnrollmentStatus } from "@/lib/types/database";
import {
  bekijkIndelingAction,
  bekijkMailAction,
  bevestigIndelingAction,
  bewaarAppInfoAction,
  bewaarDagAction,
  bewaarLijstAction,
  maakClaimVrijAction,
  nieuweCodeAction,
  nieuweGedeeldeCodeAction,
  nieuweLinkAction,
  verwijderDeelnemerAction,
  verwijderHeleLijstAction,
  zetVrijstellingAction,
  zoekDeelnemersAction,
  bewaarRondeAction,
  genereerRondesAction,
  bewaarUitvoeringAction,
  bewaarWorkshopAction,
  kopieerRondeAction,
  verwijderGroepAction,
  verwijderRondeAction,
  verwijderUitvoeringAction,
  verwijderWorkshopAction,
  voegGroepenToeAction,
  voegRondeToeAction,
  voegUitvoeringToeAction,
  voegWorkshopToeAction,
  voegWorkshopsToeAction,
  maakToegangAction,
  trekToegangInAction,
  verstuurBevestigingenAction,
  verstuurLijstenAction,
  zetGedeeldeCodeAction,
  zetKlassenAction,
  zetStatusAction,
  zetUitvoeringAction,
} from "@/app/admin/inschrijvingen/actions";

/**
 * Het scherm van een inschrijfdag.
 *
 * Los van de pagina, zodat de visuele controle in tools/harness dit kan
 * renderen met verzonnen gegevens. Zo zie je op 1280 en op 390 pixels wat een
 * drukke dag met vier rondes en twaalf workshops doet, zonder de app te hoeven
 * starten.
 */

/** De vervolgstappen per status. Concept gaat open, open gaat dicht, en terug. */
const VOLGENDE: Record<EnrollmentStatus, { status: EnrollmentStatus; label: string }[]> = {
  concept: [{ status: "open", label: "Inschrijving openzetten" }],
  open: [{ status: "gesloten", label: "Inschrijving sluiten" }],
  gesloten: [
    { status: "open", label: "Weer openzetten" },
    { status: "afgerond", label: "Dag afronden" },
  ],
  afgerond: [{ status: "gesloten", label: "Terug naar gesloten" }],
};

function Blok({ label, waarde }: { label: string; waarde: string }) {
  return (
    <div>
      <div className="text-[20px] font-bold leading-tight tabular-nums">{waarde}</div>
      <div className="text-xs text-muted">{label}</div>
    </div>
  );
}

/** De tabbladen van een inschrijfdag. Staat in het adres, zodat verversen op hetzelfde blijft. */
export const TABBLADEN = [
  { sleutel: "overzicht", label: "Overzicht" },
  { sleutel: "rooster", label: "Rooster" },
  { sleutel: "klassen", label: "Klassen en leerlingen" },
  { sleutel: "aanwezigheid", label: "Aanwezigheid" },
  { sleutel: "afronden", label: "Afronden" },
  { sleutel: "gegevens", label: "Gegevens" },
] as const;

export type Tabblad = (typeof TABBLADEN)[number]["sleutel"];

export function leesTabblad(waarde: string | undefined): Tabblad {
  return TABBLADEN.some((tab) => tab.sleutel === waarde) ? (waarde as Tabblad) : "overzicht";
}

/** Een eenvoudig openklapblok met een kop, zonder uitleg eromheen. */
function Klap({
  titel,
  open,
  children,
  gevaar,
}: {
  titel: string;
  open?: boolean;
  children: React.ReactNode;
  gevaar?: boolean;
}) {
  return (
    <details className="border-t border-line-soft" open={open}>
      <summary
        className={`cursor-pointer list-none px-5 py-3 text-sm font-semibold hover:bg-surface-2 ${gevaar ? "text-danger" : ""}`}
      >
        {titel}
      </summary>
      <CardBody className="border-t border-line-soft">{children}</CardBody>
    </details>
  );
}

export interface DagExtra {
  /** Het volledige adres van de inschrijfpagina, zoals de school hem krijgt. */
  inschrijflink: string;
  /** Alleen gevuld op het tabblad Aanwezigheid. */
  presentie?: {
    indelingen: PresentieIndeling[];
    links: Record<string, OverzichtLink>;
    linkBeheer: (formData: FormData) => Promise<void>;
  } | null;
  ontbrekend: Ontbrekend;
  /** Naar wie de lijsten waarschijnlijk moeten, en waar dat adres vandaan komt. */
  ontvanger: {
    naam: string;
    email: string;
    bron: "dag" | "organisatie" | "geen";
  };
  toegangen: ToegangRegel[];
  verzendingen: {
    id: string;
    to_email: string;
    to_name: string | null;
    formats: string[];
    sent_at: string;
  }[];
  /** Per klas wie erin zit en wat ze gekozen hebben, voor de pop-up. */
  perKlas: Record<string, KlasInhoud>;
}

export function DagScherm({ detail, extra, tab = "overzicht" }: { detail: DagDetail; extra: DagExtra; tab?: Tabblad }) {
  const { dag, rondes, groepen, workshops, waarschuwingen } = detail;
  // Een pauze staat op het rooster maar telt nergens in mee: niet in het
  // aantal rondes, niet in het rooster met workshops, en niet in de vraag of
  // iemand klaar is.
  const workshopRondes = rondes.filter((ronde) => !ronde.pauze);
  const taal = woorden(dag.audience);
  const open = dag.status === "open";
  const blokkades = waarschuwingen.filter((melding) => melding.soort === "blokkade");
  const letOp = waarschuwingen.filter((melding) => melding.soort === "let op");
  const Groepen = taal.groepen.charAt(0).toUpperCase() + taal.groepen.slice(1);
  const Deelnemers = taal.deelnemers.charAt(0).toUpperCase() + taal.deelnemers.slice(1);
  const nogNiet = extra.ontbrekend.nietIngedeeld.length;

  return (
    <>
      <Link
        href="/admin/inschrijvingen"
        className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink"
      >
        <ArrowLeft aria-hidden className="size-4" />
        Alle inschrijvingen
      </Link>

      {/* -----------------------------------------------------------------
          Altijd bovenaan: welke dag, de stand en de volgende stap.

          De blokkades staan hier: het zijn precies de dingen die een
          leerling straks laten vastlopen, en ze houden het openzetten tegen.
      ----------------------------------------------------------------- */}
      <Card className="mb-4">
        <CardBody className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-[26px] leading-tight">{dag.name}</h1>
              <p className="text-sm text-muted">
                {detail.organisatieNaam} · {formatShortDate(dag.event_date)}
                {dag.location ? ` · ${dag.location}` : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={dag.status} />
              {VOLGENDE[dag.status].map((stap) => (
                /*
                  De sleutel bevat de stand van de dag, zodat een oude
                  foutmelding verdwijnt zodra het probleem is opgelost.
                */
                <ActionForm
                  key={`${stap.status}-${workshopRondes.length}-${workshops.length}-${groepen.length}`}
                  action={zetStatusAction}
                  submitLabel={stap.label}
                  variant={stap.status === "open" ? "ink" : "secondary"}
                  inline
                >
                  <input type="hidden" name="event_id" value={dag.id} />
                  <input type="hidden" name="status" value={stap.status} />
                </ActionForm>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
            <Blok label={taal.deelnemers} waarde={String(detail.aantalDeelnemers)} />
            <Blok label="klaar" waarde={String(detail.aantalKlaar)} />
            <Blok label="nog niets" waarde={String(detail.aantalNietBegonnen)} />
            <Blok label={workshopRondes.length === 1 ? "ronde" : "rondes"} waarde={String(workshopRondes.length)} />
            <Blok label={workshops.length === 1 ? "workshop" : "workshops"} waarde={String(workshops.length)} />
          </div>

          {blokkades.length > 0 ? (
            <Alert tone="danger">
              <p className="font-semibold">Zo kan de inschrijving niet open:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {blokkades.map((melding) => (
                  <li key={melding.tekst}>{melding.tekst}</li>
                ))}
              </ul>
            </Alert>
          ) : null}

          {detail.aantalDeelnemers === 0 && dag.status === "open" ? (
            <Alert tone="warning" title={`Er staat geen ${taal.deelnemer}lijst in deze open dag`}>
              Zonder lijst kan niemand zich inschrijven. Lees de lijst in bij {Groepen} en {taal.deelnemers}.
            </Alert>
          ) : null}

          {letOp.length > 0 ? (
            <Alert tone="warning">
              <ul className="list-disc space-y-0.5 pl-5">
                {letOp.map((melding) => (
                  <li key={melding.tekst}>{melding.tekst}</li>
                ))}
              </ul>
            </Alert>
          ) : null}
        </CardBody>
      </Card>

      {/* De tabbladen. Gewone links, dus het werkt ook zonder javascript. */}
      <nav aria-label="Onderdelen van deze dag" className="mb-4 overflow-x-auto">
        <ul className="flex min-w-max gap-1 rounded-pill bg-surface-3 p-1">
          {TABBLADEN.map((item) => {
            const actief = item.sleutel === tab;
            const teller =
              item.sleutel === "klassen" ? groepen.length : item.sleutel === "afronden" && nogNiet > 0 ? nogNiet : null;
            return (
              <li key={item.sleutel}>
                <Link
                  href={`?tab=${item.sleutel}`}
                  scroll={false}
                  aria-current={actief ? "page" : undefined}
                  className={`inline-flex min-h-10 items-center gap-1.5 rounded-pill px-4 text-sm font-semibold whitespace-nowrap ${
                    actief ? "bg-ink text-white" : "text-muted hover:bg-white hover:text-ink"
                  }`}
                >
                  {item.label}
                  {teller !== null ? (
                    <span
                      className={`rounded-pill px-1.5 text-xs tabular-nums ${
                        actief ? "bg-white/20" : "bg-white text-ink"
                      }`}
                    >
                      {teller}
                    </span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="space-y-4">
        {/* ===================== Overzicht ===================== */}
        {tab === "overzicht" ? (
          <>
            <Card>
              <CardHeader title="Inschrijflink en toegangscode" />
              <CardBody>
                <Inschrijflink
                  dagId={dag.id}
                  link={extra.inschrijflink}
                  open={open}
                  woorden={{
                    deelnemer: taal.deelnemer,
                    deelnemers: taal.deelnemers,
                  }}
                  gedeeldeCode={dag.shared_code}
                  codeActief={dag.shared_code_active}
                  toegangswijze={leesToegangswijze(dag.access_mode)}
                  nieuweLink={nieuweLinkAction}
                  nieuweGedeeldeCode={nieuweGedeeldeCodeAction}
                  zetGedeeldeCode={zetGedeeldeCodeAction}
                />
              </CardBody>
            </Card>

            <OntbrekendKaart ontbrekend={extra.ontbrekend} taal={taal} />
          </>
        ) : null}

        {/* ===================== Rooster ===================== */}
        {tab === "rooster" ? (
          <>
            <Card>
              <CardHeader title="Rondes" />
              {rondes.length === 0 ? (
                <EmptyState title="Nog geen rondes" description="Maak het rooster hieronder in één keer." />
              ) : (
                <ul className="divide-y divide-line-soft">
                  {rondes.map((ronde) => (
                    <li key={ronde.id} className={ronde.pauze ? "bg-surface-2" : ""}>
                      <details>
                        {/* Tijd vooraan in een vaste kolom, zodat de rondes recht onder elkaar staan. */}
                        <summary className="grid cursor-pointer list-none grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-x-3 px-5 py-2.5 hover:bg-surface-2">
                          <span className="text-sm tabular-nums text-muted">
                            {formatTime(ronde.begin)}–{formatTime(ronde.eind)}
                          </span>
                          <span className={`break-words ${ronde.pauze ? "text-muted" : "font-semibold"}`}>{ronde.label}</span>
                        </summary>
                        <div className="space-y-2 px-5 pb-3">
                          <ActionForm action={bewaarRondeAction} submitLabel="Opslaan" inline>
                            <input type="hidden" name="event_id" value={dag.id} />
                            <input type="hidden" name="round_id" value={ronde.id} />
                            <Field label="Naam" htmlFor={`rlabel-${ronde.id}`} required>
                              <Input id={`rlabel-${ronde.id}`} name="label" defaultValue={ronde.label} />
                            </Field>
                            <Field label="Begint" htmlFor={`rbegin-${ronde.id}`} required>
                              <Input
                                id={`rbegin-${ronde.id}`}
                                name="starts_at"
                                type="time"
                                defaultValue={formatTime(ronde.begin)}
                              />
                            </Field>
                            <Field label="Eindigt" htmlFor={`reind-${ronde.id}`} required>
                              <Input
                                id={`reind-${ronde.id}`}
                                name="ends_at"
                                type="time"
                                defaultValue={formatTime(ronde.eind)}
                              />
                            </Field>
                          </ActionForm>
                          <ActionForm
                            action={verwijderRondeAction}
                            submitLabel="Ronde verwijderen"
                            variant="danger"
                            inline
                          >
                            <input type="hidden" name="event_id" value={dag.id} />
                            <input type="hidden" name="round_id" value={ronde.id} />
                          </ActionForm>
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              )}

              <Klap titel="Rooster in één keer maken" open={rondes.length === 0}>
                <RoosterMaker dagId={dag.id} aantalBestaand={rondes.length} action={genereerRondesAction} />
              </Klap>

              <Klap titel="Losse ronde toevoegen">
                <ActionForm action={voegRondeToeAction} submitLabel="Ronde toevoegen">
                  <input type="hidden" name="event_id" value={dag.id} />
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="Naam" htmlFor="label">
                      <Input id="label" name="label" placeholder={`Workshopronde ${workshopRondes.length + 1}`} />
                    </Field>
                    <Field label="Begintijd" htmlFor="starts_at" required>
                      <Input id="starts_at" name="starts_at" type="time" required />
                    </Field>
                    <Field label="Eindtijd" htmlFor="ends_at" required>
                      <Input id="ends_at" name="ends_at" type="time" required />
                    </Field>
                  </div>
                </ActionForm>
              </Klap>
            </Card>

            <Card>
              <CardHeader
                title="Workshops toevoegen"
                action={dag.allow_repeat ? <Badge tone="info">Herhaling toegestaan</Badge> : undefined}
              />
              <Klap titel="Kiezen uit ons aanbod" open={workshops.length === 0}>
                <WorkshopKiezer
                  dagId={dag.id}
                  bestaande={workshops.map((workshop) => workshop.naam)}
                  action={voegWorkshopsToeAction}
                />
              </Klap>
              <Klap titel="Een andere workshop">
                <ActionForm action={voegWorkshopToeAction} submitLabel="Toevoegen">
                  <input type="hidden" name="event_id" value={dag.id} />
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="Workshop" htmlFor="workshop_name" required className="sm:col-span-2">
                      <Input id="workshop_name" name="name" placeholder="Workshop Graffiti" required />
                    </Field>
                    <Field label="Maximum" htmlFor="workshop_capacity" required>
                      <Input id="workshop_capacity" name="capacity" type="number" min={1} max={500} defaultValue={25} />
                    </Field>
                  </div>
                </ActionForm>
              </Klap>
            </Card>

            <RoosterBord
              dagId={dag.id}
              rondes={workshopRondes}
              groepen={groepen}
              workshops={workshops}
              taal={taal}
              acties={{
                bewaarUitvoering: bewaarUitvoeringAction,
                zetUitvoering: zetUitvoeringAction,
                zetKlassen: zetKlassenAction,
                voegUitvoeringToe: voegUitvoeringToeAction,
                verwijderUitvoering: verwijderUitvoeringAction,
                kopieerRonde: kopieerRondeAction,
                bewaarRonde: bewaarRondeAction,
                verwijderRonde: verwijderRondeAction,
                bewaarWorkshop: bewaarWorkshopAction,
                verwijderWorkshop: verwijderWorkshopAction,
                bewaarAppInfo: bewaarAppInfoAction,
              }}
            />
          </>
        ) : null}

        {/* ===================== Klassen en leerlingen ===================== */}
        {tab === "klassen" ? (
          <>
            <Card>
              <CardHeader title={Groepen} description={`Klik op een ${taal.groep} om te zien wie erin zit.`} />
              {groepen.length === 0 ? (
                <EmptyState
                  title={`Nog geen ${taal.groepen}`}
                  description={`Voeg ze hieronder toe, of lees de ${taal.deelnemer}lijst in.`}
                />
              ) : (
                <ul className="grid grid-cols-2 gap-px bg-line-soft sm:grid-cols-3 lg:grid-cols-4">
                  {groepen.map((groep) => (
                    <li key={groep.id} className="flex items-center justify-between gap-2 bg-white px-4 py-2.5">
                      <KlasPopup
                        naam={groep.naam}
                        aantal={aantalMet(groep.aantal, taal.deelnemer, taal.deelnemers)}
                        inhoud={extra.perKlas[groep.naam] ?? null}
                      />
                      {groep.aantal === 0 ? (
                        <ActionForm action={verwijderGroepAction} submitLabel="Weg" variant="ghost" inline>
                          <input type="hidden" name="event_id" value={dag.id} />
                          <input type="hidden" name="group_id" value={groep.id} />
                        </ActionForm>
                      ) : (
                        <span className="text-xs tabular-nums text-muted">{groep.aantal}</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <Klap titel={`${Groepen} toevoegen`}>
                <ActionForm action={voegGroepenToeAction} submitLabel="Toevoegen">
                  <input type="hidden" name="event_id" value={dag.id} />
                  <Field label="Eén per regel" htmlFor="names" required>
                    <Textarea
                      id="names"
                      name="names"
                      rows={5}
                      placeholder={
                        dag.audience === "organisatie" ? "Team Zuid\nTeam Noord" : "1 HAVO\n1 VWO\n2 HAVO\n2 VWO"
                      }
                      required
                    />
                  </Field>
                </ActionForm>
              </Klap>
            </Card>

            <Card>
              <CardHeader
                title={`${Deelnemers}lijst`}
                description={aantalMet(detail.aantalDeelnemers, taal.deelnemer, taal.deelnemers)}
              />
              <Klap
                titel={detail.aantalDeelnemers > 0 ? "Andere lijst inlezen" : "Lijst inlezen"}
                open={detail.aantalDeelnemers === 0}
              >
                <LijstUpload
                  dagId={dag.id}
                  groepen={groepen.map((groep) => groep.naam)}
                  woorden={taal}
                  action={bewaarLijstAction}
                />
              </Klap>
              {detail.aantalDeelnemers > 0 || groepen.length > 0 ? (
                <Klap titel="Verkeerde lijst? Alles verwijderen" gevaar>
                  <div className="space-y-3">
                    <p className="text-sm text-muted">
                      Alle {taal.deelnemers} en {taal.groepen} van deze dag gaan weg, met hun keuzes. Rondes, workshops
                      en de toegangscode blijven staan.
                    </p>
                    <BevestigForm
                      action={verwijderHeleLijstAction}
                      submitLabel={`Hele ${taal.deelnemer}lijst en alle ${taal.groepen} verwijderen`}
                      bevestigLabel="Ja, alles verwijderen"
                      variant="danger"
                    >
                      <input type="hidden" name="event_id" value={dag.id} />
                    </BevestigForm>
                  </div>
                </Klap>
              ) : null}
            </Card>

            <Card>
              <CardHeader title={`${taal.deelnemer.charAt(0).toUpperCase() + taal.deelnemer.slice(1)} opzoeken`} />
              <CardBody>
                <DeelnemerZoeken
                  dagId={dag.id}
                  woord={taal.deelnemer}
                  metCodes={leesToegangswijze(dag.access_mode) === "schoolmail"}
                  zoek={zoekDeelnemersAction}
                  zetVrijstelling={zetVrijstellingAction}
                  nieuweCode={nieuweCodeAction}
                  maakClaimVrij={maakClaimVrijAction}
                  verwijder={verwijderDeelnemerAction}
                />
              </CardBody>
            </Card>
          </>
        ) : null}

        {/* ===================== Aanwezigheid ===================== */}
        {tab === "aanwezigheid" ? (
          extra.presentie && extra.presentie.indelingen.length > 0 ? (
            <PresentieOverzicht
              indelingen={extra.presentie.indelingen}
              links={extra.presentie.links}
              dagNaam={dag.name}
              datumTekst={formatShortDate(dag.event_date)}
              linkBeheer={extra.presentie.linkBeheer}
              corrigeerHref={(sleutel) => `/admin/inschrijvingen/${dag.id}/presentie/${encodeURIComponent(sleutel)}`}
            />
          ) : (
            <Card>
              <CardBody>
                <p className="text-sm text-muted">
                  Er zijn nog geen workshops met {taal.deelnemers} ingedeeld. Zodra dat zo is, staan hier de digitale
                  presentielijsten per workshop.
                </p>
              </CardBody>
            </Card>
          )
        ) : null}

        {/* ===================== Afronden ===================== */}
        {tab === "afronden" ? (
          <>
            <AfrondenBlok
              ontbrekend={<OntbrekendInhoud ontbrekend={extra.ontbrekend} taal={taal} />}
              dagId={dag.id}
              contactNaam={extra.ontvanger.naam || (dag.contact_name ?? "")}
              contactEmail={extra.ontvanger.email}
              contactBron={extra.ontvanger.bron}
              bekijkIndeling={bekijkIndelingAction}
              bevestigIndeling={bevestigIndelingAction}
              bekijkMail={bekijkMailAction}
              verstuurLijsten={verstuurLijstenAction}
            />

            <Card>
              <CardHeader
                title="Lijsten bekijken"
                description="Opent als PDF. Daar kun je hem downloaden of printen."
              />
              <CardBody className="flex flex-wrap gap-2">
                {[
                  { soort: "klassen-pdf", label: "Klassenlijsten" },
                  { soort: "workshops-pdf", label: "Workshoplijsten" },
                ].map((knop) => (
                  <a
                    key={knop.soort}
                    href={`/admin/inschrijvingen/${dag.id}/bestand/${knop.soort}?bekijk=1`}
                    target="_blank"
                    rel="noopener"
                    className="inline-flex min-h-9 items-center rounded-pill border border-line bg-white px-3.5 text-sm font-semibold text-ink hover:bg-surface-2"
                  >
                    {knop.label}
                  </a>
                ))}
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title={`Planning mailen naar ${taal.deelnemers}`}
                description="Naar wie een e-mailadres heeft en nog niets kreeg."
              />
              <CardBody className="flex flex-wrap gap-2">
                <ActionForm action={verstuurBevestigingenAction} submitLabel="Versturen" inline>
                  <input type="hidden" name="event_id" value={dag.id} />
                </ActionForm>
                <ActionForm
                  action={verstuurBevestigingenAction}
                  submitLabel="Opnieuw naar iedereen"
                  variant="secondary"
                  inline
                >
                  <input type="hidden" name="event_id" value={dag.id} />
                  <input type="hidden" name="opnieuw" value="ja" />
                </ActionForm>
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title="Online inzage voor de school"
                description="Voor een school zonder account in het klantportaal. Krijgt een korte link en een inlogcode per mail."
              />
              {extra.toegangen.length > 0 ? (
                <ul className="divide-y divide-line-soft">
                  {extra.toegangen.map((toegang) => {
                    const verlopen = toegang.verlopen;
                    return (
                      <li key={toegang.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5">
                        <span>
                          <span className="font-semibold">{toegang.label}</span>
                          <span className="block text-xs text-muted">
                            {toegang.revoked_at
                              ? "ingetrokken"
                              : verlopen
                                ? "verlopen"
                                : `geldig tot ${formatShortDate(toegang.expires_at)}`}
                            {toegang.last_seen_at ? ` · laatst bekeken ${formatShortDate(toegang.last_seen_at)}` : ""}
                          </span>
                        </span>
                        {!toegang.revoked_at && !verlopen ? (
                          <ActionForm action={trekToegangInAction} submitLabel="Intrekken" variant="ghost" inline>
                            <input type="hidden" name="event_id" value={dag.id} />
                            <input type="hidden" name="access_id" value={toegang.id} />
                          </ActionForm>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              ) : null}
              <Klap titel="Toegang aanmaken en mailen" open={extra.toegangen.length === 0}>
                <ActionForm action={maakToegangAction} submitLabel="Aanmaken en mailen">
                  <input type="hidden" name="event_id" value={dag.id} />
                  <div className="grid gap-3 sm:grid-cols-[1fr_1.4fr_7rem]">
                    <Field label="Naam" htmlFor="toegang_label" required>
                      <Input
                        id="toegang_label"
                        name="label"
                        defaultValue={dag.contact_name ?? ""}
                        placeholder="Heleen"
                      />
                    </Field>
                    <Field label="E-mailadres" htmlFor="toegang_email" required>
                      <Input
                        id="toegang_email"
                        name="email"
                        type="email"
                        defaultValue={dag.contact_email ?? extra.ontvanger.email ?? ""}
                        placeholder="naam@school.nl"
                        required
                      />
                    </Field>
                    <Field label="Dagen geldig" htmlFor="toegang_dagen" required>
                      <Input id="toegang_dagen" name="dagen" type="number" min={1} max={180} defaultValue={30} />
                    </Field>
                  </div>
                </ActionForm>
              </Klap>
            </Card>

            {extra.verzendingen.length > 0 ? (
              <Card>
                <CardHeader title="Verstuurd" />
                <ul className="divide-y divide-line-soft text-sm">
                  {extra.verzendingen.map((regel) => (
                    <li key={regel.id} className="flex flex-wrap justify-between gap-x-4 px-5 py-2">
                      <span>
                        {regel.to_email}
                        {regel.to_name ? <span className="text-muted"> · {regel.to_name}</span> : null}
                      </span>
                      <span className="text-muted">
                        {formatShortDate(regel.sent_at)} · {regel.formats.length} bijlagen
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            ) : null}
          </>
        ) : null}

        {/* ===================== Gegevens ===================== */}
        {tab === "gegevens" ? (
          <Card>
            <CardHeader title="Gegevens van de dag" />
            <CardBody>
              <ActionForm action={bewaarDagAction} submitLabel="Opslaan">
                <input type="hidden" name="event_id" value={dag.id} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Naam van de dag" htmlFor="name" required>
                    <Input id="name" name="name" defaultValue={dag.name} required />
                  </Field>
                  <Field label="Datum" htmlFor="event_date" required>
                    <Input id="event_date" name="event_date" type="date" defaultValue={dag.event_date} required />
                  </Field>
                  <Field label="Locatie" htmlFor="location">
                    <Input id="location" name="location" defaultValue={dag.location ?? ""} />
                  </Field>
                  <Field label="Inschrijving sluit op" htmlFor="closes_at" hint="Leeg: je sluit zelf.">
                    <Input
                      id="closes_at"
                      name="closes_at"
                      type="datetime-local"
                      defaultValue={dag.closes_at ? dag.closes_at.slice(0, 16) : ""}
                    />
                  </Field>
                  <Field label="Contactpersoon" htmlFor="contact_name">
                    <Input id="contact_name" name="contact_name" defaultValue={dag.contact_name ?? ""} />
                  </Field>
                  <Field label="E-mail contactpersoon" htmlFor="contact_email" hint="Hier gaan de lijsten naartoe.">
                    <Input
                      id="contact_email"
                      name="contact_email"
                      type="email"
                      defaultValue={dag.contact_email ?? ""}
                    />
                  </Field>
                  <Field label="Interne opmerking" htmlFor="note" className="sm:col-span-2">
                    <Textarea id="note" name="note" rows={3} defaultValue={dag.note ?? ""} />
                  </Field>
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox name="allow_repeat" value="ja" defaultChecked={dag.allow_repeat} />
                  Dezelfde workshop mag in meerdere rondes gekozen worden
                </label>
              </ActionForm>
            </CardBody>
          </Card>
        ) : null}
      </div>
    </>
  );
}

/** Wat er nog niet klopt. Staat bij Overzicht en bij Afronden. */
function OntbrekendKaart({ ontbrekend, taal }: { ontbrekend: Ontbrekend; taal: ReturnType<typeof woorden> }) {
  return (
    <Card>
      <CardHeader title="Wat er nog niet klopt" />
      <CardBody>
        <OntbrekendInhoud ontbrekend={ontbrekend} taal={taal} />
      </CardBody>
    </Card>
  );
}

/** De regels zelf, zonder kaart eromheen. */
function OntbrekendInhoud({ ontbrekend, taal }: { ontbrekend: Ontbrekend; taal: ReturnType<typeof woorden> }) {
  const alles =
    ontbrekend.nietIngedeeld.length === 0 &&
    ontbrekend.teVol.length === 0 &&
    ontbrekend.leeg.length === 0 &&
    ontbrekend.vrijgesteld.length === 0;
  return (
    <div className="space-y-2 text-sm">
      {alles ? <p className="text-muted">Alles klopt. Iedereen heeft in elke ronde een workshop.</p> : null}

      {ontbrekend.nietIngedeeld.length > 0 ? (
        <details>
          <summary className="cursor-pointer list-none font-semibold text-danger">
            {ontbrekend.nietIngedeeld.length} {taal.deelnemers} missen nog een ronde
          </summary>
          <ul className="mt-2 max-h-56 space-y-0.5 overflow-y-auto">
            {ontbrekend.nietIngedeeld.map((regel) => (
              <li key={`${regel.klas}-${regel.naam}`} className="flex flex-wrap justify-between gap-x-3">
                <span>
                  {regel.naam} <span className="text-muted">· {regel.klas}</span>
                </span>
                <span className="text-muted">{regel.rondes.join(", ")}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {ontbrekend.teVol.length > 0 ? (
        <Alert tone="danger">
          {ontbrekend.teVol
            .map((regel) => `${regel.ronde} · ${regel.workshop}: ${regel.aantal} van ${regel.maximum}`)
            .join(" · ")}
        </Alert>
      ) : null}

      {ontbrekend.vrijgesteld.length > 0 ? (
        <p className="text-muted">
          {ontbrekend.vrijgesteld.length} vrijgesteld:{" "}
          {ontbrekend.vrijgesteld
            .slice(0, 6)
            .map((regel) => regel.naam)
            .join(", ")}
          {ontbrekend.vrijgesteld.length > 6 ? " en meer" : ""}
        </p>
      ) : null}

      {ontbrekend.leeg.length > 0 ? (
        <details>
          <summary className="cursor-pointer list-none text-muted">
            {ontbrekend.leeg.length} {ontbrekend.leeg.length === 1 ? "uitvoering heeft" : "uitvoeringen hebben"} nog
            niemand
          </summary>
          <p className="mt-1 text-muted">
            {ontbrekend.leeg.map((regel) => `${regel.ronde} · ${regel.workshop}`).join(", ")}
          </p>
        </details>
      ) : null}
    </div>
  );
}
