import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, CalendarDays, History } from "lucide-react";

import { PageHeader } from "@/components/portal/page-header";
import { BookingStatusBadge } from "@/components/portal/status-badges";
import { WorkshopThumb } from "@/components/portal/workshop-photo";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Kerncijfer, Kerncijfers } from "@/components/ui/stijl";
import { Tabbladen } from "@/components/ui/tabbladen";
import { EmptyState } from "@/components/ui/feedback";
import { requireMember } from "@/lib/auth/session";
import { formatDate, formatDuration, formatTime, relativeDay } from "@/lib/format";
import { getPastBookings, getUpcomingBookings } from "@/lib/portal/queries";
import { getSettings } from "@/lib/settings";
import { parseWorkshopImages, type WorkshopImageMap } from "@/lib/workshop-images";
import type { BookingRow } from "@/lib/types/database";
import { fotoNaam } from "@/lib/bookings/workshops";

export const metadata: Metadata = { title: "Boekingen" };

function BookingRowItem({
  booking,
  images,
}: {
  booking: BookingRow;
  images: WorkshopImageMap;
}) {
  const timeRange =
    booking.start_time && booking.end_time
      ? `${formatTime(booking.start_time)}–${formatTime(booking.end_time)}`
      : null;

  return (
    <li className="relative flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-surface-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-4">
        <WorkshopThumb workshopName={fotoNaam(booking)} images={images} />
        <div className="min-w-0">
        <p className="font-display text-[17px] leading-snug">
          {/* De hele regel is klikbaar; de knop rechts blijft een eigen knop. */}
          <Link href={`/boekingen/${booking.id}`} className="after:absolute after:inset-0 hover:underline">
            {booking.workshop_name}
          </Link>
        </p>
        <p className="mt-1 text-sm text-muted">
          {formatDate(booking.scheduled_date)}
          {timeRange ? ` · ${timeRange}` : ""}
          {booking.location ? ` · ${booking.location}` : ""}
        </p>
        <p className="mt-0.5 text-sm text-muted">
          {booking.workshop_count > 1 ? `${booking.workshop_count} workshops van ` : ""}
          {formatDuration(booking.minutes_per_workshop)}
          {booking.participants ? ` · ${booking.participants} deelnemers` : ""}
        </p>
        </div>
      </div>
      <div className="relative z-10 flex shrink-0 items-center gap-3">
        <span className="text-sm text-muted sm:hidden">{relativeDay(booking.scheduled_date)}</span>
        <BookingStatusBadge status={booking.status} />
        {booking.status === "completed" || booking.status === "confirmed" ? (
          <ButtonLink
            href={`/nieuwe-boeking?opnieuw=${booking.id}`}
            variant="secondary"
            size="sm"
            className="hidden sm:inline-flex"
          >
            Opnieuw aanvragen
          </ButtonLink>
        ) : null}
      </div>
    </li>
  );
}

export default async function BookingsPage() {
  const session = await requireMember();
  const settings = await getSettings();
  const workshopImages = parseWorkshopImages(settings.workshop_images);
  const [upcoming, past] = await Promise.all([
    getUpcomingBookings(session.activeOrganizationId, 25),
    getPastBookings(session.activeOrganizationId, 50),
  ]);

  return (
    <>
      <PageHeader
        backHref="/dashboard"
        backLabel="Terug naar dashboard"
        eyebrow="Uw workshops"
        title="Boekingen"
        description="Alle workshops van uw organisatie, van aankomend tot afgerond."
        action={
          <ButtonLink href="/nieuwe-boeking">
            {settings.new_booking_cta_label}
          </ButtonLink>
        }
      />

      <Kerncijfers kolommen={3} className="mb-5">
        <Kerncijfer label="Aankomende workshops" waarde={String(upcoming.length)} icon={CalendarDays} />
        <Kerncijfer
          label="Eerstvolgende"
          waarde={upcoming[0] ? relativeDay(upcoming[0].scheduled_date) : "Nog niets"}
          toelichting={upcoming[0]?.workshop_name}
          icon={CalendarClock}
        />
        <Kerncijfer label="Eerdere boekingen" waarde={String(past.length)} icon={History} />
      </Kerncijfers>

      <Tabbladen
        label="Boekingen"
        tabs={[
          {
            sleutel: "aankomend",
            label: "Aankomend",
            teller: upcoming.length,
            inhoud: (
              <Card className="overflow-hidden">
          {upcoming.length > 0 ? (
            <ul className="divide-y divide-line-soft">
              {upcoming.map((booking) => (
                <BookingRowItem
                  key={booking.id}
                  booking={booking}
                  images={workshopImages}
                />
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={CalendarDays}
              title="Geen aankomende workshops"
              description="Zodra een nieuwe boeking definitief is bevestigd, verschijnt die hier automatisch."
              action={
                <ButtonLink href="/nieuwe-boeking">
                  {settings.new_booking_cta_label}
                </ButtonLink>
              }
            />
          )}
              </Card>
            ),
          },
          {
            sleutel: "eerder",
            label: "Eerder",
            teller: past.length,
            inhoud: (
              <Card className="overflow-hidden">
          {past.length > 0 ? (
            <ul className="divide-y divide-line-soft">
              {past.map((booking) => (
                <BookingRowItem
                  key={booking.id}
                  booking={booking}
                  images={workshopImages}
                />
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={CalendarDays}
              title="Nog geen eerdere boekingen"
              description="SkoolPartner toont boekingen vanaf de start van het portaal. Oudere workshops staan hier niet automatisch bij."
            />
          )}
              </Card>
            ),
          },
        ]}
      />
    </>
  );
}
