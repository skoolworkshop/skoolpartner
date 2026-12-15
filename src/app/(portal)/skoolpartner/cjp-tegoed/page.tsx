import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDown, PiggyBank } from "lucide-react";

import { PageHeader } from "@/components/portal/page-header";
import { CjpParkingStatusBadge } from "@/components/portal/status-badges";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { requireMember } from "@/lib/auth/session";
import { formatDate, formatEuroCents, formatShortDate } from "@/lib/format";
import { getSettings } from "@/lib/settings";
import {
  getCreditBalance,
  getCreditLedger,
  getParkingRequests,
  heeftOpenAanvraag,
} from "@/lib/tegoed/queries";
import { HISTORIE_STAP, kiesCjpNummer, laatsteCjpNummer } from "@/lib/tegoed/weergave";
import type { CjpCreditLedgerRow } from "@/lib/types/database";
import { amountFieldValue } from "@/lib/tegoed/regels";
import { ParkingForm } from "./parking-form";

export const metadata: Metadata = { title: "CJP-tegoed" };

/** Het anker van het formulier, zodat de knop bovenaan ernaartoe springt. */
const FORMULIER = "cjp-budget-parkeren";

export default async function CjpTegoedPage({
  searchParams,
}: {
  searchParams?: Promise<{ regels?: string }>;
} = {}) {
  const params = (await searchParams) ?? {};
  const aantalRegels = Math.max(HISTORIE_STAP, Number(params.regels) || HISTORIE_STAP);
  const session = await requireMember();
  const settings = await getSettings();
  const organizationId = session.activeOrganizationId;
  const organisatie = session.activeMembership.organization;

  const [saldo, aanvragen, grootboek] = await Promise.all([
    getCreditBalance(organizationId),
    getParkingRequests(organizationId),
    getCreditLedger(organizationId, aantalRegels),
  ]);
  const mutaties = grootboek.rijen;

  const open = heeftOpenAanvraag(aanvragen);
  // Is er ooit iets in het grootboek geboekt? Zo niet, dan gaat de pagina
  // meteen door naar parkeren, zonder eerst uit te leggen dat er niets is.
  const heeftTegoed = saldo.added_cents > 0 || mutaties.length > 0;
  const naam = [session.profile?.first_name, session.profile?.last_name]
    .filter(Boolean)
    .join(" ")
    .trim();

  return (
    <>
      <PageHeader
        eyebrow="CJP"
        title="CJP-tegoed"
        description="Parkeer jullie resterende CJP-budget bij Skool Workshop. De workshops of cultuurdag plannen we samen met jullie in, binnen hetzelfde schooljaar. In SkoolPartner zien jullie hoeveel tegoed beschikbaar is en hoeveel er al is gebruikt."
      />

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Overzicht: alleen als er iets in het grootboek staat. */}
        {heeftTegoed ? (
          <Card className="lg:col-span-2">
            <CardBody className="space-y-5">
              <p className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                <span className="font-display text-4xl leading-none tabular-nums">
                  {formatEuroCents(saldo.available_cents)}
                </span>
                <span className="text-lg text-muted">beschikbaar</span>
              </p>
              <dl className="grid grid-cols-2 gap-4 sm:max-w-md">
                <div>
                  <dt className="text-sm text-muted">Totaal geparkeerd</dt>
                  <dd className="mt-0.5 font-display text-xl tabular-nums">
                    {formatEuroCents(saldo.added_cents)}
                  </dd>
                </div>
                <div>
                  <dt className="text-sm text-muted">Totaal gebruikt</dt>
                  <dd className="mt-0.5 font-display text-xl tabular-nums">
                    {formatEuroCents(saldo.spent_cents)}
                  </dd>
                </div>
              </dl>

              {/* Een lopende aanvraag is nog geen tegoed. Dat zeggen wij hier
                  meteen, zodat niemand het bedrag al bij het saldo optelt. */}
              {open ? (
                <p className="text-sm text-muted">
                  Er loopt nog een aanvraag van {formatEuroCents(open.amount_cents)}. Dat bedrag
                  staat pas in uw tegoed zodra wij de aanvraag hebben bevestigd.
                </p>
              ) : null}

              {settings.cjp_parking_enabled ? (
                <ButtonLink href={`#${FORMULIER}`} variant="secondary">
                  <PiggyBank aria-hidden className="size-4" />
                  CJP-budget parkeren
                  <ArrowDown aria-hidden className="size-4" />
                </ButtonLink>
              ) : null}

              <p className="max-w-2xl text-[15px] leading-relaxed text-muted">
                CJP-tegoed is een bedrag in euro&apos;s en staat volledig los van uw{" "}
                {settings.points_name}. Parkeren levert geen {settings.points_name} op. U geeft bij een
                boeking aan dat u het tegoed wilt gebruiken, dan verrekenen wij het op de factuur.
              </p>
            </CardBody>
          </Card>
        ) : null}

        {/* Historie: elke regel uit het grootboek, met het saldo daarna. */}
        {mutaties.length > 0 ? (
          <Card id="historie" className="scroll-mt-24 lg:col-span-2">
            <CardHeader
              title="Historie"
              description="Elke bijschrijving en afboeking, met het saldo daarna."
            />
            {/*
              Bewust een lijst en geen tabel. Op een telefoon zou een tabel met
              vier kolommen zijwaarts moeten schuiven, en dan valt juist het
              bedrag buiten beeld. Dat is precies wat mensen willen zien.
            */}
            <ul className="divide-y divide-line-soft">
              {mutaties.map((rij) => {
                const erbij = rij.amount_cents > 0;
                return (
                  <li
                    key={rij.id}
                    className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-5 py-3.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-muted">{formatShortDate(rij.occurred_at)}</p>
                      <p className="font-medium">{watGebeurde(rij)}</p>
                      <p className="text-sm text-muted">
                        {[erbij ? "Bijschrijving" : "Afboeking", ...details(rij)].join(" · ")}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className={`font-display text-lg tabular-nums ${erbij ? "text-success" : "text-ink"}`}>
                        {erbij ? "+" : "−"}
                        {formatEuroCents(Math.abs(rij.amount_cents))}
                      </p>
                      <p className="text-sm text-muted tabular-nums">
                        Saldo {formatEuroCents(rij.saldo_na_cents)}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
            {grootboek.meer ? (
              <div className="border-t border-line-soft px-5 py-3.5">
                <Link
                  href={`?regels=${aantalRegels + HISTORIE_STAP}#historie`}
                  scroll={false}
                  className="inline-flex min-h-11 items-center text-sm font-semibold text-ink underline underline-offset-4"
                >
                  Meer laden
                </Link>
              </div>
            ) : null}
          </Card>
        ) : null}

        {/* Aanvragen: zichtbaar met hun status. Pas na bevestiging is het tegoed. */}
        {aanvragen.length > 0 ? (
          <Card className="lg:col-span-2">
            <CardHeader
              title="Uw aanvragen"
              description="Een aanvraag wordt pas tegoed als wij hem hebben bevestigd."
            />
            <ul className="divide-y divide-line-soft">
              {aanvragen.map((aanvraag) => {
                const loopt = aanvraag.status === "requested" || aanvraag.status === "in_review";
                return (
                  <li
                    key={aanvraag.id}
                    className="flex flex-wrap items-start justify-between gap-3 px-5 py-3.5"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold tabular-nums">{formatEuroCents(aanvraag.amount_cents)}</p>
                      <p className="text-sm text-muted">
                        Aangevraagd op {formatShortDate(aanvraag.created_at)} · budgethouder{" "}
                        {aanvraag.holder_name} · CJP-nummer {aanvraag.cjp_school_number}
                      </p>
                      {loopt ? (
                        <p className="text-sm font-medium text-ink">
                          Nog niet beschikbaar als tegoed. Zodra wij de aanvraag bevestigen, staat het
                          bedrag in uw tegoed.
                        </p>
                      ) : null}
                      {aanvraag.status === "confirmed" && aanvraag.decided_at ? (
                        <p className="text-sm text-muted">
                          Bevestigd op {formatShortDate(aanvraag.decided_at)}. Het bedrag staat op uw
                          tegoed.
                        </p>
                      ) : null}
                      {aanvraag.status === "rejected" ? (
                        <p className="text-sm text-muted">
                          Er is geen tegoed bijgeschreven.
                          {aanvraag.decision_note ? ` ${aanvraag.decision_note}` : ""}
                        </p>
                      ) : null}
                    </div>
                    <CjpParkingStatusBadge status={aanvraag.status} />
                  </li>
                );
              })}
            </ul>
          </Card>
        ) : null}

        {/* Parkeren: het bestaande formulier. De knop bovenaan springt hierheen. */}
        <Card id={FORMULIER} className="scroll-mt-24 lg:col-span-2">
          <CardHeader
            title="CJP-budget parkeren"
            description={
              settings.cjp_parking_enabled
                ? `Vul hieronder in welk bedrag u wilt parkeren. Er geldt geen minimum- of maximumbedrag en parkeren levert geen ${settings.points_name} op. U ziet alles nog een keer op een rij voordat u verstuurt. Geen tijd om het zelf te regelen? Mail ons op ${settings.support_email}, dan verwerken wij de aanvraag namens uw school.`
                : undefined
            }
          />
          <CardBody>
            {!settings.cjp_parking_enabled ? (
              <Alert tone="info" title="Tijdelijk niet beschikbaar">
                CJP-tegoed parkeren staat op dit moment uit. Wilt u toch budget parkeren? Mail ons
                op {settings.support_email}.
              </Alert>
            ) : open ? (
              <Alert tone="info" title="U heeft al een aanvraag lopen">
                Er staat een aanvraag van {formatEuroCents(open.amount_cents)} open, ingediend op{" "}
                {formatShortDate(open.created_at)}. Zodra wij die hebben verwerkt, kunt u zo nodig
                een nieuwe indienen. Moet er iets aan deze aanvraag veranderen? Mail ons even op{" "}
                {settings.support_email}.
              </Alert>
            ) : (
              <ParkingForm
                prefill={{
                  schoolName: organisatie.name,
                  cjpSchoolNumber: kiesCjpNummer({
                    organisatie: organisatie.cjp_school_number,
                    laatsteAanvraag: laatsteCjpNummer(aanvragen),
                    profiel: session.profile?.cjp_school_number,
                  }),
                  holderName: naam || (session.profile?.full_name ?? ""),
                  holderEmail: session.email,
                  holderPhone: session.profile?.phone ?? "",
                  amount: amountFieldValue(null),
                }}
                supportEmail={settings.support_email}
              />
            )}
          </CardBody>
        </Card>
      </div>
    </>
  );
}

/** Wat er gebeurde, in woorden die een school herkent. */
function watGebeurde(rij: CjpCreditLedgerRow): string {
  switch (rij.type) {
    case "parking":
      return "CJP-budget geparkeerd";
    case "spend":
      return rij.booking_workshop_name ? "Gebruikt voor een workshop" : "Tegoed gebruikt";
    case "refund":
      return "Terugboeking";
    case "correction":
      return "Correctie";
    default:
      return rij.description;
  }
}

/** De workshop, het factuurnummer en waar nodig de omschrijving. */
function details(rij: CjpCreditLedgerRow): string[] {
  const uit: string[] = [];
  if (rij.booking_workshop_name) {
    uit.push(
      `${rij.booking_workshop_name}${
        rij.booking_scheduled_date ? `, ${formatDate(rij.booking_scheduled_date)}` : ""
      }`,
    );
  } else if (rij.type === "correction" || rij.type === "refund") {
    uit.push(rij.description);
  }
  if (rij.invoice_number) uit.push(`Factuur ${rij.invoice_number}`);
  return uit;
}
