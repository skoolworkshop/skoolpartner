import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, FileText, Sparkles } from "lucide-react";

import { PageHeader } from "@/components/portal/page-header";
import { BookingStatusBadge, InvoiceStatusBadge, LoyaltyStatusBadge } from "@/components/portal/status-badges";
import { WorkshopPhoto } from "@/components/portal/workshop-photo";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { requireMember } from "@/lib/auth/session";
import { formatDate, formatDuration, formatEuroCents, formatPoints, formatShortDate, formatTime } from "@/lib/format";
import { getBookingDetail } from "@/lib/portal/queries";
import { getSettings } from "@/lib/settings";
import { parseWorkshopImages } from "@/lib/workshop-images";

export const metadata: Metadata = { title: "Boeking", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/**
 * Eén boeking: wat, wanneer, waar, de factuur die erbij hoort en de punten.
 * Een boeking van een andere school of een concept geeft een 404.
 */
export default async function BoekingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireMember();
  const [gevonden, settings] = await Promise.all([
    getBookingDetail(session.activeOrganizationId, id),
    getSettings(),
  ]);
  if (!gevonden) notFound();

  const { booking, facturen, punten, spaartMee } = gevonden;
  const tijd =
    booking.start_time && booking.end_time
      ? `${formatTime(booking.start_time)}–${formatTime(booking.end_time)}`
      : booking.start_time
        ? formatTime(booking.start_time)
        : null;

  const gegevens: [string, string | null][] = [
    ["Datum", formatDate(booking.scheduled_date)],
    ["Tijd", tijd],
    ["Locatie", booking.location],
    [
      "Workshops",
      `${booking.workshop_count} ${booking.workshop_count === 1 ? "workshop" : "workshops"} van ${formatDuration(booking.minutes_per_workshop)}`,
    ],
    ["Deelnemers", booking.participants ? String(booking.participants) : null],
    ["Contactpersoon", booking.contact_name],
  ];

  return (
    <>
      <PageHeader
        backHref="/boekingen"
        backLabel="Terug naar boekingen"
        eyebrow="Boeking"
        title={booking.workshop_name}
        description={[formatDate(booking.scheduled_date), tijd].filter(Boolean).join(" · ")}
        action={<BookingStatusBadge status={booking.status} />}
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-5">
          <WorkshopPhoto
            workshopName={booking.workshop_name}
            images={parseWorkshopImages(settings.workshop_images)}
            priority
          />
          <Card>
            <CardHeader title="Gegevens" />
            <CardBody>
              <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                {gegevens
                  .filter(([, waarde]) => waarde)
                  .map(([label, waarde]) => (
                    <div key={label} className="min-w-0">
                      <dt className="text-muted">{label}</dt>
                      <dd className="font-medium">{waarde}</dd>
                    </div>
                  ))}
              </dl>
            </CardBody>
          </Card>
        </div>

        <div className="space-y-5">
          <Card className="overflow-hidden">
            <CardHeader title="Factuur" />
            {facturen.length > 0 ? (
              <ul className="divide-y divide-line-soft">
                {facturen.map((factuur) => (
                  <li key={factuur.id}>
                    <Link
                      href={`/facturen/${factuur.id}`}
                      className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-surface-2"
                    >
                      <FileText aria-hidden className="size-5 shrink-0 text-accent-strong" />
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">Factuur {factuur.invoice_number ?? ""}</span>
                        <span className="block text-sm text-muted">
                          {formatShortDate(factuur.invoice_date)} · {formatEuroCents(factuur.total_incl_cents ?? 0)}
                        </span>
                      </span>
                      <InvoiceStatusBadge state={factuur.state} />
                      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <CardBody>
                <p className="text-sm text-muted">
                  De factuur verschijnt hier zodra Skool Workshop hem verstuurt.
                </p>
              </CardBody>
            )}
          </Card>

          <Card className="overflow-hidden">
            <CardHeader title="SkoolPoints" />
            {punten.length > 0 ? (
              <ul className="divide-y divide-line-soft">
                {punten.map((regel) => (
                  <li key={regel.id} className="flex items-center gap-3 px-5 py-3">
                    <Sparkles aria-hidden className="size-5 shrink-0 text-accent-strong" />
                    <span className="min-w-0 flex-1 text-sm">{regel.description}</span>
                    <span className="font-display tabular-nums">{formatPoints(regel.points)}</span>
                    <LoyaltyStatusBadge status={regel.status} />
                  </li>
                ))}
              </ul>
            ) : (
              <CardBody>
                <p className="text-sm text-muted">
                  {spaartMee
                    ? "De punten voor deze boeking verschijnen hier zodra ze zijn toegekend."
                    : "Deze workshop is geboekt voordat uw school meedeed met SkoolPartner en levert daarom geen punten op."}
                </p>
              </CardBody>
            )}
          </Card>

          <ButtonLink href="/nieuwe-boeking" variant="secondary" className="w-full">
            Opnieuw aanvragen
          </ButtonLink>
        </div>
      </div>
    </>
  );
}
