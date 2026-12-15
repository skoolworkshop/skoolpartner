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
import { vergelijkNaam } from "@/lib/bookings/parser/extract";
import { fotoNaam } from "@/lib/bookings/workshops";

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
    getBookingDetail(session.activeOrganizationId, id, { userId: session.userId, email: session.email }),
    getSettings(),
  ]);
  if (!gevonden) notFound();

  const { booking, facturen, punten, spaartMee, vanCollega, programma, workshops } = gevonden;

  // Hoe vaak elke workshop die dag werd gegeven, over alle groepen samen.
  const perWorkshop = new Map<string, { naam: string; aantal: number }>();
  for (const regel of programma.flatMap((groep) => groep.regels)) {
    for (const workshop of regel.workshops ?? []) {
      const sleutel = vergelijkNaam(workshop.naam);
      const bestaand = perWorkshop.get(sleutel);
      perWorkshop.set(sleutel, { naam: bestaand?.naam ?? workshop.naam, aantal: (bestaand?.aantal ?? 0) + workshop.aantal });
    }
  }
  const geboekt =
    perWorkshop.size > 0
      ? [...perWorkshop.values()]
      : workshops.map((naam) => ({ naam, aantal: 0 }));

  const rondesPerGroep = programma.map((groep) => ({
    groep: groep.groep,
    rondes: groep.regels.filter((regel) => regel.workshops).length,
  }));
  const rondesTekst = rondesPerGroep.length
    ? rondesPerGroep.length > 1 && new Set(rondesPerGroep.map((g) => g.rondes)).size === 1
      ? `${rondesPerGroep[0].rondes} per groep (${rondesPerGroep.map((g) => g.groep).filter(Boolean).join(", ")})`
      : rondesPerGroep.map((g) => (g.groep ? `${g.groep}: ${g.rondes}` : String(g.rondes))).join(" · ")
    : null;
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
    ["Rondes", rondesTekst],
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
            workshopName={fotoNaam(booking)}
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

          <Card>
            <CardHeader title="Programma" />
            <CardBody className="space-y-5">
              <div>
                <p className="mb-2 text-sm text-muted">Geboekte workshops</p>
                <ul className="flex flex-wrap gap-2">
                  {geboekt.map((workshop) => (
                    <li
                      key={workshop.naam}
                      className="inline-flex items-center gap-1.5 rounded-pill bg-accent-wash px-3 py-1 text-sm font-medium"
                    >
                      {workshop.aantal > 0 ? (
                        <span className="font-semibold tabular-nums text-accent-strong">{workshop.aantal}×</span>
                      ) : null}
                      {workshop.naam}
                    </li>
                  ))}
                </ul>
              </div>

              {programma.map((groep, index) => (
                <div key={`${groep.groep ?? "schema"}-${index}`}>
                  <p className="mb-2 text-sm font-semibold">
                    {groep.groep ? `Tijdschema ${groep.groep}` : "Tijdschema"}
                  </p>
                  <ol className="divide-y divide-line-soft rounded-card border border-line-soft">
                    {groep.regels.map((regel, positie) => (
                      <li
                        key={positie}
                        className={`flex gap-4 px-4 py-2 text-sm ${regel.workshops ? "bg-surface-2" : ""}`}
                      >
                        <span className="w-24 shrink-0 tabular-nums text-muted">
                          {regel.start}
                          {regel.eind ? `–${regel.eind}` : ""}
                        </span>
                        <span className="min-w-0">
                          {regel.workshops ? (
                            <>
                              <span className="block font-semibold">
                                {regel.tekst.replace(/\s*\(.*\)\s*$/, "")}
                              </span>
                              {regel.workshops.length > 0 ? (
                                <span className="block text-muted">
                                  {regel.workshops
                                    .map((w) => (w.aantal > 1 ? `${w.aantal}× ${w.naam}` : w.naam))
                                    .join(", ")}
                                </span>
                              ) : null}
                            </>
                          ) : (
                            regel.tekst
                          )}
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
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
                  {vanCollega
                    ? "De punten van deze boeking gaan naar de collega die hem aanvroeg."
                    : spaartMee
                      ? "De punten voor deze boeking verschijnen hier zodra ze zijn toegekend."
                      : "Deze workshop is geboekt voordat je school meedeed met SkoolPartner en levert daarom geen punten op."}
                </p>
              </CardBody>
            )}
          </Card>

          <ButtonLink href={`/nieuwe-boeking?opnieuw=${booking.id}`} variant="secondary" className="w-full">
            Opnieuw aanvragen
          </ButtonLink>
        </div>
      </div>
    </>
  );
}
