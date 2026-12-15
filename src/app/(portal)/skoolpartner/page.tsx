import type { Metadata } from "next";
import { PiggyBank, Sparkles } from "lucide-react";

import { PageHeader } from "@/components/portal/page-header";
import {
  LoyaltyStatusBadge,
  RedemptionStatusBadge,
} from "@/components/portal/status-badges";
import { PartnerCard } from "@/components/skoolpartner/partner-card";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Tabbladen } from "@/components/ui/tabbladen";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { requireMember } from "@/lib/auth/session";
import { formatDate, formatEuroCents, formatPoints, formatShortDate } from "@/lib/format";
import { pointsToCents } from "@/lib/loyalty/calc";
import {
  getLoyaltyTransactions,
  getPuntenOverzicht,
  getRedemptionRequests,
  getUpcomingBookings,
} from "@/lib/portal/queries";
import type { LoyaltyTransactionRow } from "@/lib/types/database";
import { getSettings } from "@/lib/settings";
import { getCreditBalance } from "@/lib/tegoed/queries";
import { RedeemForm } from "./redeem-form";

export const metadata: Metadata = { title: "SkoolPartner" };

export default async function SkoolPartnerPage() {
  const session = await requireMember();
  const settings = await getSettings();
  const organizationId = session.activeOrganizationId;

  const [punten, transactions, schoolTransactions, redemptions, upcoming, creditBalance] = await Promise.all([
    getPuntenOverzicht(organizationId, session.userId),
    // Jouw eigen historie, en apart die van het gezamenlijke schoolsaldo.
    // Nooit die van een collega.
    getLoyaltyTransactions(organizationId, session.userId),
    getLoyaltyTransactions(organizationId, null),
    getRedemptionRequests(organizationId, session.userId),
    // Alleen bevestigde workshops in de toekomst. Precies waar de klant zijn
    // punten aan mag koppelen, en waar de database ook op controleert.
    getUpcomingBookings(organizationId, 25),
    // Euro's, geen punten. Staat hier alleen om het saldo te kunnen tonen.
    getCreditBalance(organizationId),
  ]);

  const organizationName = session.activeMembership.organization.name;
  const balance = punten.eigen;
  const school = punten.school;
  const openRedemptions = redemptions.filter(
    (r) => r.requested_by === session.userId && (r.status === "requested" || r.status === "approved")
  );

  if (!settings.loyalty_enabled) {
    return (
      <>
        <PageHeader backHref="/dashboard" backLabel="Terug naar dashboard" title={settings.program_name} />
        <Alert tone="info" title="Tijdelijk niet beschikbaar">
          {settings.program_name} is op dit moment niet actief. Je {settings.points_name} blijven
          bewaard.
        </Alert>
      </>
    );
  }

  return (
    <>
      <PageHeader
        backHref="/dashboard"
        backLabel="Terug naar dashboard"
        eyebrow="Loyaliteitsprogramma"
        title={settings.program_name}
        description={settings.how_it_works_text || undefined}
        action={
          <ButtonLink href="/nieuwe-boeking">
            {settings.new_booking_cta_label}
          </ButtonLink>
        }
      />

      <div className="grid gap-5 lg:grid-cols-2">
        <PartnerCard
          organizationName={organizationName}
          memberSince={balance.enrolled_at}
          availablePoints={balance.available_points}
          pendingPoints={balance.pending_points}
          pointValueCentsPer100={settings.point_value_cents_per_100}
          programName={settings.program_name}
          pointsName={settings.points_name}
        />

        <Card>
          <CardHeader title={`Jouw ${settings.points_name}`} />
          <CardBody>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-5">
              <div>
                <dt className="text-sm text-muted">Beschikbaar</dt>
                <dd className="mt-0.5 font-display text-2xl">
                  {formatPoints(balance.available_points)}
                </dd>
                <dd className="text-sm text-muted">
                  {formatEuroCents(
                    pointsToCents(balance.available_points, settings.point_value_cents_per_100)
                  )}{" "}
                  Skool Voordeel
                </dd>
              </div>
              <div>
                <dt className="text-sm text-muted">In behandeling</dt>
                <dd className="mt-0.5 font-display text-2xl text-muted">
                  {formatPoints(balance.pending_points)}
                </dd>
                <dd className="text-sm text-muted">Beschikbaar na betaling van de factuur</dd>
              </div>
              <div>
                <dt className="text-sm text-muted">Gereserveerd</dt>
                <dd className="mt-0.5 font-display text-xl text-muted">
                  {formatPoints(balance.reserved_points)}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-muted">Totaal gespaard</dt>
                <dd className="mt-0.5 font-display text-xl text-muted">
                  {formatPoints(balance.lifetime_earned_points)}
                </dd>
              </div>
            </dl>

            {/*
              Drie dingen, elk onder een eigen streep: jouw punten, de punten
              van de school samen, en CJP-tegoed (geld, geen punten).
            */}
            <div className="mt-5 border-t border-line-soft pt-5">
              <p className="text-sm font-semibold">Gezamenlijke schoolpunten</p>
              <p className="mt-0.5 font-display text-2xl">{formatPoints(school.available_points)}</p>
              <p className="text-sm text-muted">
                {formatEuroCents(pointsToCents(school.available_points, settings.point_value_cents_per_100))}{" "}
                voor iedereen van {organizationName}. Hier komen punten van de school en van collega&apos;s
                die zijn vertrokken.
              </p>
            </div>

            {settings.cjp_parking_enabled || creditBalance.available_cents > 0 ? (
              <div className="mt-5 border-t border-line-soft pt-5">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold">CJP-tegoed</p>
                    <p className="mt-0.5 font-display text-2xl">
                      {formatEuroCents(creditBalance.available_cents)}
                    </p>
                    <p className="text-sm text-muted">
                      Te gebruiken voor workshops en cultuurdagen.
                    </p>
                  </div>
                  <ButtonLink href="/skoolpartner/cjp-tegoed" variant="secondary">
                    <PiggyBank aria-hidden className="size-4" />
                    {creditBalance.available_cents > 0 ? "Tegoed bekijken" : "CJP-tegoed parkeren"}
                  </ButtonLink>
                </div>
              </div>
            ) : null}
          </CardBody>
        </Card>

      </div>

      {/* De rest in tabbladen, zodat de pagina kort blijft. */}
      <div className="mt-5">
        <Tabbladen
          label={settings.program_name}
          tabs={[
            {
              sleutel: "gebruiken",
              label: `${settings.points_name} gebruiken`,
              inhoud: (
                <div className="space-y-5">
        {/* Inwisselen */}
        <Card>
          <CardHeader
            title={`${settings.points_name} gebruiken`}
            description="Zet je punten in op een geplande workshop. Wij verrekenen het voordeel op de factuur."
          />
          <CardBody className="space-y-5">
            {openRedemptions.length > 0 ? (
              <Alert tone="info" title="Je hebt een lopend verzoek">
                Er staat een verzoek van {formatPoints(openRedemptions[0].points)}{" "}
                {settings.points_name} open. Die punten houden we zolang voor je vast.
              </Alert>
            ) : null}

            <RedeemForm
              eigenPunten={balance.available_points}
              schoolPunten={school.available_points}
              schoolsaldoBruikbaar={punten.schoolsaldoBruikbaar}
              minimumPoints={settings.redemption_minimum_points}
              maximumPoints={settings.redemption_maximum_points_per_booking}
              pointValueCentsPer100={settings.point_value_cents_per_100}
              pointsName={settings.points_name}
              bookings={upcoming.map((booking) => ({
                id: booking.id,
                workshopName: booking.workshop_name,
                scheduledDate: booking.scheduled_date,
                reference: booking.reference,
              }))}
            />
          </CardBody>
        </Card>

        {/* Verzoeken */}
        {redemptions.length > 0 ? (
          <Card>
            <CardHeader title="Je inwisselverzoeken" />
            <ul className="divide-y divide-line-soft">
              {redemptions.map((request) => (
                <li
                  key={request.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
                >
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {formatPoints(request.points)} {settings.points_name} ·{" "}
                      {formatEuroCents(request.value_cents)}
                    </p>
                    <p className="text-sm text-muted">
                      {request.bron === "school"
                        ? `Van de schoolpunten, door ${request.requested_by === session.userId ? "jou" : "een collega"} · `
                        : "Van jouw punten · "}
                      Aangevraagd op {formatShortDate(request.created_at)}
                      {request.bookings
                        ? ` · voor ${request.bookings.workshop_name}${
                            request.bookings.scheduled_date
                              ? `, ${formatDate(request.bookings.scheduled_date)}`
                              : ""
                          }`
                        : request.booking_reference
                          ? ` · ${request.booking_reference}`
                          : ""}
                    </p>
                    {request.status === "applied" ? (
                      <p className="text-sm text-muted">
                        Verwerkt op {formatShortDate(request.applied_at ?? request.updated_at)}
                        {request.invoice_number ? ` op factuur ${request.invoice_number}` : ""}, goed voor{" "}
                        {formatEuroCents(request.value_cents)}.
                      </p>
                    ) : null}
                  </div>
                  <RedemptionStatusBadge status={request.status} />
                </li>
              ))}
            </ul>
          </Card>
        ) : null}

                </div>
              ),
            },
            {
              sleutel: "historie",
              label: "Puntenhistorie",
              teller: transactions.length + schoolTransactions.length,
              inhoud: (
                <>
        {/* Historie: jouw punten, en apart de schoolpunten. */}
        <div className="space-y-5">
          <Card>
            <CardHeader title={`Jouw ${settings.points_name}`} />
            {transactions.length > 0 ? (
              <PuntenLijst regels={transactions} />
            ) : (
              <EmptyState
                icon={Sparkles}
                title={`Nog geen ${settings.points_name}`}
                description="Zodra je eerste workshop is bevestigd, zie je hier hoeveel punten je hebt verdiend."
                action={
                  <ButtonLink href="/nieuwe-boeking">
                    {settings.new_booking_cta_label}
                  </ButtonLink>
                }
              />
            )}
          </Card>

          {schoolTransactions.length > 0 ? (
            <Card>
              <CardHeader
                title="Gezamenlijke schoolpunten"
                description={`Voor iedereen van ${organizationName}.`}
              />
              <PuntenLijst regels={schoolTransactions} />
            </Card>
          ) : null}
        </div>

                </>
              ),
            },
            {
              sleutel: "spelregels",
              label: "Spelregels",
              inhoud: (
                <>
        {/* Spelregels */}
        <Card>
          <CardHeader title="Spelregels" />
          <CardBody>
            <div className="max-w-2xl space-y-4 text-[15px] leading-relaxed text-muted">
              {settings.rules_text
                .split("\n")
                .filter((line) => line.trim().length > 0)
                .map((paragraph, index) => (
                  <p key={index}>{paragraph}</p>
                ))}
            </div>
          </CardBody>
        </Card>
                </>
              ),
            },
          ]}
        />
      </div>
    </>
  );
}

/** Een lijst puntenregels: plus of min, omschrijving, datum, waarde en status. */
function PuntenLijst({ regels }: { regels: LoyaltyTransactionRow[] }) {
  return (
    <ul className="divide-y divide-line-soft">
      {regels.map((transaction) => {
        const positive = transaction.points > 0;
        return (
          <li
            key={transaction.id}
            className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
          >
            <div className="flex min-w-0 items-center gap-4">
              <span
                className={`w-20 shrink-0 font-display text-lg ${
                  positive ? "text-success" : "text-muted"
                }`}
              >
                {positive ? "+" : "−"}
                {formatPoints(Math.abs(transaction.points))}
              </span>
              <span className="min-w-0">
                <span className="block truncate font-medium">{transaction.description}</span>
                <span className="block text-sm text-muted">
                  {formatShortDate(transaction.occurred_at)} ·{" "}
                  {formatEuroCents(
                    pointsToCents(Math.abs(transaction.points), transaction.point_value_cents_per_100)
                  )}
                </span>
              </span>
            </div>
            <LoyaltyStatusBadge status={transaction.status} />
          </li>
        );
      })}
    </ul>
  );
}
