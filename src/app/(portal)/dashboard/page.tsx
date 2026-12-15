import type { Metadata } from "next";
import { fotoNaam } from "@/lib/bookings/workshops";
import Link from "next/link";
import { ArrowRight, CalendarDays, ClipboardList, FileText, PiggyBank } from "lucide-react";

import { DashboardHighlight } from "@/components/portal/dashboard-highlight";
import { PageHeader } from "@/components/portal/page-header";
import { WorkshopPhoto } from "@/components/portal/workshop-photo";
import { BookingStatusBadge, InvoiceStatusBadge } from "@/components/portal/status-badges";
import { PartnerCard } from "@/components/skoolpartner/partner-card";
import { WelcomeBonusCard } from "@/components/skoolpartner/welcome-bonus-card";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { EmptyState } from "@/components/ui/feedback";
import { requireMember } from "@/lib/auth/session";
import {
  formatDate,
  formatDuration,
  formatEuroCents,
  formatPoints,
  formatShortDate,
  firstName,
  relativeDay,
} from "@/lib/format";
import { buildHighlight, greetingForTime } from "@/lib/greeting";
import { nextMilestone } from "@/lib/loyalty/calc";
import { getDashboardData, getWelcomeBonus } from "@/lib/portal/queries";
import { getLijstGegevens } from "@/lib/inschrijving/afronden";
import { berekenVoortgang, getKlantDagen, type Voortgang } from "@/lib/inschrijving/klantportaal";
import { getResultsForOrganization } from "@/lib/results/service";
import { getSettings } from "@/lib/settings";
import { getCreditBalance } from "@/lib/tegoed/queries";
import { parseWorkshopImages } from "@/lib/workshop-images";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const session = await requireMember();
  const settings = await getSettings();
  const [{ punten, upcoming, invoices }, cjpTegoed] = await Promise.all([
    getDashboardData(session.activeOrganizationId, session.userId),
    getCreditBalance(session.activeOrganizationId),
  ]);

  const organizationName = session.activeMembership.organization.name;
  // Jouw eigen SkoolPoints. Het gezamenlijke schoolsaldo staat er los onder.
  const balance = punten.eigen;
  const schoolpunten = punten.school.available_points;
  const milestone = settings.loyalty_enabled
    ? nextMilestone(balance.available_points, settings.milestone_step_points)
    : null;
  const nextBooking = upcoming[0];
  const latestInvoice = invoices[0];

  const workshopImages = parseWorkshopImages(settings.workshop_images);

  // Staan er resultaten klaar? Dat is het leukste nieuws voor bovenaan.
  const results = settings.results_enabled
    ? await getResultsForOrganization(session.activeOrganizationId)
    : [];
  const openResult = results.find((r) => r.status === "published");

  // Net geregistreerd? Dan laten wij twee weken lang zien dat de eerste punten
  // klaarstaan. Daarna staat het gewoon in de puntenhistorie.
  const welkomstbonus = settings.loyalty_enabled
    ? await getWelcomeBonus(session.activeOrganizationId, session.userId)
    : null;
  const bonusIsRecent = welkomstbonus?.isRecent ?? false;

  // Loopt er een inschrijving voor een cultuurdag? Dan laten we zien hoe ver
  // de leerlingen zijn. Alleen open dagen: daar valt nu iets te volgen.
  const openDagen = (await getKlantDagen(session.activeOrganizationId))
    .filter((dag) => dag.status === "open")
    .slice(0, 2);
  const inschrijvingen = await Promise.all(
    openDagen.map(async (dag) => {
      const gegevens = await getLijstGegevens(dag.id);
      return { dag, voortgang: gegevens ? berekenVoortgang(gegevens) : null };
    }),
  );

  const highlight = buildHighlight({
    newResultTitle: openResult?.title,
    newResultExpiresAt: openResult?.expires_at,
    nextBookingName: nextBooking?.workshop_name,
    nextBookingDate: nextBooking?.scheduled_date,
    availablePoints: balance.available_points,
    pendingPoints: balance.pending_points,
    lastEarnedAt: balance.last_earned_at,
    pointsName: settings.points_name,
    loyaltyEnabled: settings.loyalty_enabled,
  });

  return (
    <>
      <PageHeader
        eyebrow="SkoolPartner"
        title={`${greetingForTime()} ${firstName(session.profile?.full_name, session.email)}`}
        description={organizationName}
        action={
          <ButtonLink href="/nieuwe-boeking">
            {settings.new_booking_cta_label}
          </ButtonLink>
        }
      />

      {/* Zelf aangemeld en nog niet gekoppeld? Dan verwacht deze klant data die
          er nog niet is. Dat leggen we uit in plaats van een leeg scherm. */}
      {session.activeMembership.organization.verified_at === null ? (
        <Alert tone="info" title="Wij koppelen je gegevens nog" className="mb-5">
          Fijn dat je er bent! Zodra we {organizationName} hebben gekoppeld, zie je hier je
          boekingen, facturen en SkoolPoints. Meestal is dat binnen één werkdag geregeld.
        </Alert>
      ) : null}

      {bonusIsRecent && welkomstbonus ? (
        <WelcomeBonusCard
          points={welkomstbonus.points}
          pointValueCentsPer100={welkomstbonus.point_value_cents_per_100}
          pointsName={settings.points_name}
          programName={settings.program_name}
        />
      ) : null}

      <DashboardHighlight highlight={highlight} />

      {inschrijvingen.map(({ dag, voortgang }) =>
        voortgang && voortgang.totaal > 0 ? (
          <InschrijvingKaart
            key={dag.id}
            id={dag.id}
            naam={dag.naam}
            datum={dag.datum}
            sluitOp={dag.sluitOp}
            voortgang={voortgang}
          />
        ) : null,
      )}

      {/* Alleen als er echt eurotegoed staat. Bij nul maakt een extra kaart het
          dashboard drukker zonder iets te zeggen; het menu-item blijft er. */}
      {cjpTegoed.available_cents > 0 ? (
        <CjpTegoedKaart bedragCents={cjpTegoed.available_cents} />
      ) : null}

      <div className="grid gap-5 lg:grid-cols-2">
        {settings.loyalty_enabled ? (
          <div className="lg:col-span-2">
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
              <PartnerCard
                organizationName={organizationName}
                memberSince={
                  balance.is_active
                    ? balance.enrolled_at
                    : session.activeMembership.organization.skoolpartner_enrolled_at
                }
                availablePoints={balance.available_points}
                pendingPoints={balance.pending_points}
                pointValueCentsPer100={settings.point_value_cents_per_100}
                programName={settings.program_name}
                pointsName={settings.points_name}
              />

              <Card>
                <CardHeader
                  title={`Jouw ${settings.points_name}`}
                  action={
                    <Link
                      href="/skoolpartner"
                      className="inline-flex items-center gap-1 text-sm font-semibold text-ink underline underline-offset-4"
                    >
                      Bekijken
                      <ArrowRight aria-hidden className="size-3.5" />
                    </Link>
                  }
                />
                <CardBody className="space-y-4">
                  <dl className="grid grid-cols-2 gap-4">
                    <div>
                      <dt className="text-sm text-muted">Beschikbaar</dt>
                      <dd className="mt-0.5 font-display text-2xl">
                        {formatPoints(balance.available_points)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-sm text-muted">In behandeling</dt>
                      <dd className="mt-0.5 font-display text-2xl text-muted">
                        {formatPoints(balance.pending_points)}
                      </dd>
                    </div>
                  </dl>

                  {balance.reserved_points > 0 ? (
                    <p className="text-sm text-muted">
                      {formatPoints(balance.reserved_points)} {settings.points_name} zijn
                      gereserveerd voor een lopend inwisselverzoek.
                    </p>
                  ) : null}

                  {schoolpunten > 0 ? (
                    <p className="rounded-card bg-surface-2 px-3 py-2 text-sm">
                      <span className="text-muted">Gezamenlijke schoolpunten:</span>{" "}
                      <strong className="font-display">{formatPoints(schoolpunten)}</strong>
                    </p>
                  ) : null}

                  {milestone && milestone.remaining > 0 && balance.available_points > 0 ? (
                    <div>
                      <p className="text-sm text-muted">
                        Nog {formatPoints(milestone.remaining)} {settings.points_name} tot{" "}
                        {formatPoints(milestone.target)}.
                      </p>
                      <div
                        className="mt-2 h-1.5 w-full overflow-hidden rounded-pill bg-surface-3"
                        role="progressbar"
                        aria-valuemin={0}
                        aria-valuemax={milestone.target}
                        aria-valuenow={balance.available_points}
                        aria-label="Voortgang naar volgende mijlpaal"
                      >
                        <div
                          className="h-full rounded-pill bg-accent"
                          style={{ width: `${Math.round(milestone.progress * 100)}%` }}
                        />
                      </div>
                    </div>
                  ) : null}
                </CardBody>
              </Card>
            </div>
          </div>
        ) : null}

        {/* Eerstvolgende boeking */}
        <Card>
          <CardHeader
            title="Eerstvolgende workshop"
            action={
              <Link
                href="/boekingen"
                className="text-sm font-semibold text-ink underline underline-offset-4"
              >
                Alle boekingen
              </Link>
            }
          />
          {nextBooking ? (
            <CardBody className="space-y-3">
              <WorkshopPhoto
                workshopName={fotoNaam(nextBooking)}
                images={workshopImages}
                priority
              />
              <p className="font-display text-lg">
                <Link href={`/boekingen/${nextBooking.id}`} className="hover:underline">
                  {nextBooking.workshop_name}
                </Link>
              </p>
              <p className="text-sm text-muted">
                {formatDate(nextBooking.scheduled_date)} · {relativeDay(nextBooking.scheduled_date)}
              </p>
              <p className="text-sm text-muted">
                {nextBooking.workshop_count > 1 ? `${nextBooking.workshop_count} workshops van ` : ""}
                {formatDuration(nextBooking.minutes_per_workshop)}
                {nextBooking.location ? ` · ${nextBooking.location}` : ""}
              </p>
              <BookingStatusBadge status={nextBooking.status} />
            </CardBody>
          ) : (
            <EmptyState
              icon={CalendarDays}
              title="Nog geen workshop gepland"
              description="Zodra een boeking definitief is, zie je die hier terug."
              action={
                <ButtonLink href="/nieuwe-boeking" variant="secondary" size="sm">
                  {settings.new_booking_cta_label}
                </ButtonLink>
              }
            />
          )}
        </Card>

        {/* Recente factuur */}
        <Card>
          <CardHeader
            title="Recente factuur"
            action={
              <Link
                href="/facturen"
                className="text-sm font-semibold text-ink underline underline-offset-4"
              >
                Alle facturen
              </Link>
            }
          />
          {latestInvoice ? (
            <CardBody className="space-y-2">
              <p className="font-display text-lg">
                <Link href={`/facturen/${latestInvoice.id}`} className="hover:underline">
                  Factuur {latestInvoice.invoice_number ?? "—"}
                </Link>
              </p>
              <p className="text-sm text-muted">
                {formatShortDate(latestInvoice.invoice_date)} ·{" "}
                {formatEuroCents(latestInvoice.total_incl_cents)}
              </p>
              <InvoiceStatusBadge state={latestInvoice.state} />
            </CardBody>
          ) : (
            <EmptyState
              icon={FileText}
              title="Nog geen facturen"
              description="Facturen verschijnen hier zodra ze door Skool Workshop zijn verstuurd."
            />
          )}
        </Card>

      </div>
    </>
  );
}

/**
 * Hoe ver de leerlingen zijn met inschrijven. Een balk in drie delen: klaar,
 * half en nog niets. Vrijgestelde leerlingen tellen niet mee.
 */
function InschrijvingKaart({
  id,
  naam,
  datum,
  sluitOp,
  voortgang,
}: {
  id: string;
  naam: string;
  datum: string;
  sluitOp: string | null;
  voortgang: Voortgang;
}) {
  const totaal = Math.max(1, voortgang.totaal - voortgang.vrijgesteld);
  const procent = (aantal: number) => `${(aantal / totaal) * 100}%`;
  const klaarProcent = Math.round((voortgang.klaar / totaal) * 100);

  return (
    <Link
      href={`/inschrijvingen/${id}`}
      className="group mb-5 block rounded-card border border-line-soft bg-white p-5 shadow-card transition hover:-translate-y-0.5 hover:border-accent hover:shadow-raise motion-reduce:transform-none motion-reduce:transition-none"
    >
      <div className="flex flex-wrap items-center gap-4">
        <span className="grid size-11 shrink-0 place-items-center rounded-pill bg-ink text-accent">
          <ClipboardList aria-hidden className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="eyebrow">Inschrijving loopt</p>
          <p className="font-display text-lg font-bold">
            {naam} · {formatDate(datum)}
          </p>
          {sluitOp ? (
            <p className="text-sm text-muted">Inschrijven kan tot {formatDate(sluitOp)}.</p>
          ) : null}
        </div>
        <div className="text-right">
          <p className="font-display text-[28px] leading-none tabular-nums">{klaarProcent}%</p>
          <p className="text-sm text-muted">helemaal klaar</p>
        </div>
      </div>

      <div
        className="mt-4 flex h-2.5 w-full overflow-hidden rounded-pill bg-surface-3"
        role="img"
        aria-label={`${voortgang.klaar} klaar, ${voortgang.deels} half, ${voortgang.nogNiets} nog niets`}
      >
        <span className="h-full bg-success" style={{ width: procent(voortgang.klaar) }} />
        <span className="h-full bg-accent" style={{ width: procent(voortgang.deels) }} />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-pill bg-success" />
          {voortgang.klaar} klaar
        </span>
        {voortgang.deels > 0 ? (
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-pill bg-accent" />
            {voortgang.deels} half
          </span>
        ) : null}
        <span className="inline-flex items-center gap-1.5 text-muted">
          <span aria-hidden className="size-2.5 rounded-pill bg-surface-3 ring-1 ring-line" />
          {voortgang.nogNiets} nog niets
        </span>
        <span className="ml-auto inline-flex items-center gap-1 font-semibold">
          Bekijk de indeling
          <ArrowRight
            aria-hidden
            className="size-4 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
          />
        </span>
      </div>
    </Link>
  );
}

/**
 * Het CJP-tegoed als eigen, compacte kaart. Bewust los van de SkoolPoints en
 * altijd met het euroteken: dit is geld, geen punten.
 */
function CjpTegoedKaart({ bedragCents }: { bedragCents: number }) {
  return (
    <Link
      href="/skoolpartner/cjp-tegoed"
      className="group mb-5 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-card border border-line-soft bg-white p-5 shadow-card transition hover:-translate-y-0.5 hover:border-accent hover:shadow-raise motion-reduce:transform-none motion-reduce:transition-none"
    >
      <span className="grid size-11 shrink-0 place-items-center rounded-pill bg-ink text-accent">
        <PiggyBank aria-hidden className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="eyebrow">CJP-tegoed</p>
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-display text-2xl font-bold tabular-nums">
            {formatEuroCents(bedragCents)}
          </span>
          <span className="text-muted">beschikbaar</span>
        </p>
        <p className="text-sm text-muted">Te gebruiken voor workshops en cultuurdagen.</p>
      </div>
      <span className="inline-flex w-full items-center justify-end gap-1 font-semibold sm:w-auto">
        Bekijk tegoed
        <ArrowRight
          aria-hidden
          className="size-4 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
        />
      </span>
    </Link>
  );
}
