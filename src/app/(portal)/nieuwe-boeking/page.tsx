import type { Metadata } from "next";

import { HubSpotBookingForm, type HerhaalGegevens } from "@/components/portal/hubspot-booking-form";
import { Alert } from "@/components/ui/feedback";
import { formatDate } from "@/lib/format";
import { getBookingDetail } from "@/lib/portal/queries";
import { PageHeader } from "@/components/portal/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { requireMember } from "@/lib/auth/session";
import { createServiceSupabase } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Nieuwe workshop aanvragen" };

/** Een korte samenvatting van de vorige keer, voor het veld Toelichting. */
function toelichtingVan(eerder: NonNullable<Awaited<ReturnType<typeof getBookingDetail>>>): string {
  const regels = [
    `Graag opnieuw zoals ${eerder.booking.workshop_name}${
      eerder.booking.scheduled_date ? ` van ${formatDate(eerder.booking.scheduled_date)}` : ""
    }.`,
  ];
  for (const groep of eerder.programma) {
    const rondes = groep.regels
      .filter((regel) => regel.workshops)
      .map((regel) => {
        const tijd = regel.start && regel.eind ? `${regel.start}-${regel.eind}` : regel.start ?? "";
        const workshops = (regel.workshops ?? [])
          .map((w) => (w.aantal > 1 ? `${w.aantal}x ${w.naam}` : w.naam))
          .join(", ");
        return `${tijd} ${workshops}`.trim();
      });
    if (rondes.length) regels.push(`${groep.groep ? `${groep.groep}: ` : ""}${rondes.join("; ")}`);
  }
  return regels.join("\n");
}

export default async function NewBookingPage({
  searchParams,
}: {
  searchParams: Promise<{ opnieuw?: string }>;
}) {
  const session = await requireMember();
  const { opnieuw } = await searchParams;

  // "Opnieuw aanvragen" vanaf een boeking: dezelfde workshops en aantallen
  // staan dan al klaar. Alleen een boeking van de eigen school.
  const eerder = opnieuw ? await getBookingDetail(session.activeOrganizationId, opnieuw) : null;
  const herhaling: HerhaalGegevens | null = eerder
    ? {
        workshops: [
          ...eerder.programma.flatMap((groep) => groep.regels.flatMap((regel) => regel.workshops ?? []).map((w) => w.naam)),
          ...eerder.workshops,
        ],
        aantalPersonen: eerder.booking.participants,
        locatie: eerder.booking.location,
        rondes:
          Math.max(0, ...eerder.programma.map((groep) => groep.regels.filter((regel) => regel.workshops).length)) ||
          (eerder.programma.length === 0 ? eerder.booking.workshop_count : null),
        duur: eerder.booking.minutes_per_workshop || null,
        aanvangstijd: eerder.booking.start_time?.slice(0, 5) ?? null,
        leerjaren: eerder.programma.map((groep) => groep.groep).filter(Boolean).join(", ") || null,
        toelichting: toelichtingVan(eerder),
      }
    : null;
  const service = createServiceSupabase();
  const { data: organization } = await service
    .from("organizations")
    .select(
      "name, website, address_line, street, house_number, house_number_addition, postal_code, city, cjp_school_number"
    )
    .eq("id", session.activeOrganizationId)
    .maybeSingle();

  const streetAddress = [
    organization?.street,
    [organization?.house_number, organization?.house_number_addition].filter(Boolean).join(""),
  ]
    .filter(Boolean)
    .join(" ");

  const schoolAdres = [
    organization?.name,
    organization?.address_line ?? streetAddress,
    [organization?.postal_code, organization?.city].filter(Boolean).join(" "),
  ]
    .filter(Boolean)
    .join(", ");

  const prefill = {
    firstName: session.profile?.first_name,
    lastName: session.profile?.last_name,
    email: session.profile?.email ?? session.email,
    phone: session.profile?.phone,
    jobTitle: session.profile?.job_title,
    organizationName: organization?.name ?? session.activeMembership.organization.name,
    cjpSchoolNumber:
      session.profile?.cjp_school_number ?? organization?.cjp_school_number ?? null,
    address: organization?.address_line ?? streetAddress,
    postalCode: organization?.postal_code,
    city: organization?.city,
    website: organization?.website,
    // Bij opnieuw aanvragen de locatie van toen, anders het adres van de school.
    locatie: herhaling?.locatie ?? (schoolAdres || null),
  };

  return (
    <>
      <PageHeader
        backHref="/boekingen"
        backLabel="Terug naar boekingen"
        eyebrow="Nieuwe aanvraag"
        title="Workshop aanvragen"
        description="Vul het formulier hieronder in. Je blijft binnen SkoolPartner en ontvangt na verzending de gebruikelijke bevestiging."
      />

      {eerder ? (
        <Alert tone="info" className="mb-5" title="Je vorige boeking staat al klaar">
          We hebben het formulier ingevuld met {eerder.booking.workshop_name}
          {eerder.booking.scheduled_date ? ` van ${formatDate(eerder.booking.scheduled_date)}` : ""}: dezelfde
          workshops, rondes, duur, aantal personen en locatie. Controleer alles, vul de gewenste datum in en
          verstuur de aanvraag.
        </Alert>
      ) : null}

      <Card>
        <CardHeader
          title="Je aanvraag"
          description="Velden met een sterretje zijn verplicht. Controleer je gegevens voordat je het formulier verstuurt."
        />
        <CardBody>
          <HubSpotBookingForm prefill={prefill} herhaling={herhaling} />
        </CardBody>
      </Card>
    </>
  );
}
