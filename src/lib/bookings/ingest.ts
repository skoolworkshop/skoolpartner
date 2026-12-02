import "server-only";

import { recordAudit } from "@/lib/audit";
import { createServiceSupabase } from "@/lib/supabase/server";
import { getSettingsWithServiceRole } from "@/lib/settings";
import { awardPointsForBooking } from "@/lib/loyalty/ledger";
import { extractBooking, parseConfirmationEmail, PARSER_VERSION, type ParserInput, type ParseResult } from "./parser";
import type { BookingRow, Json } from "@/lib/types/database";
import { bewaarGeverifieerdContact } from "@/lib/organizations/contacten";
import { adresUitTekst, herkenLocatie, type KandidaatLocatie } from "@/lib/organizations/herkenning";
import { laadKandidaten } from "@/lib/organizations/kandidaten";
import { beginSchooljaar } from "@/lib/loyalty/period";
import { workshopNotitie } from "./workshops";

export interface IngestOutcome {
  status: "created" | "needs_review" | "ignored" | "duplicate";
  bookingId?: string;
  sourceId?: string;
  reasons: string[];
}

interface OrganizationResolution {
  organizationId: string | null;
  certain: boolean;
  reasons: string[];
  method: string;
  /** Herkend op het e-mailadres van de contactpersoon zelf. */
  viaEmail: boolean;
  /**
   * Geen enkele school in SkoolPartner lijkt erop. Dan hoeft niemand dit na
   * te lopen: het wacht tot de school zich aanmeldt.
   */
  wachtOpAanmelding?: boolean;
}

/**
 * Bepaalt bij welke organisatie een bevestiging hoort.
 *
 * Dezelfde herkenning als bij facturen: e-mailadres, naam van de
 * contactpersoon, schoolnaam, adres en plaats tellen samen. Een naam alleen is
 * nooit genoeg, schoolnaam plus naam van de contactpersoon wel. Een
 * e-maildomein telt nooit mee: verschillende locaties van dezelfde
 * scholengroep mogen niet worden samengevoegd.
 */
export async function resolveOrganization(
  params: {
    contactEmail: string | null;
    recipientEmails: string[];
    contactName?: string | null;
    organizationName: string | null;
    location: string | null;
    eigenDomeinen?: string[];
  },
  kandidaten?: KandidaatLocatie[]
): Promise<OrganizationResolution> {
  const eigen = (params.eigenDomeinen ?? ["skoolworkshop.nl"]).map((d) => d.toLowerCase());
  const extern = (adres: string) => !eigen.includes(adres.split("@")[1]?.toLowerCase() ?? "");
  const adres = adresUitTekst(params.location);

  const herkenning = herkenLocatie(
    {
      sterkeEmails: [params.contactEmail, ...params.recipientEmails.filter(extern)],
      personen: [params.contactName],
      organisatieNamen: [params.organizationName, params.location?.split(",")[0]],
      adressen: [{ postcode: adres.postcode, huisnummer: adres.huisnummer }],
      plaatsen: [adres.plaats],
    },
    kandidaten ?? (await laadKandidaten())
  );

  if (herkenning.soort === "gevonden") {
    return {
      organizationId: herkenning.organisatieId,
      certain: true,
      reasons: [],
      method: `herkend: ${herkenning.redenen.join(", ")}`,
      viaEmail: herkenning.redenen.includes("e-mailadres van de contactpersoon"),
    };
  }

  if (herkenning.soort === "twijfel") {
    return { organizationId: null, certain: false, reasons: herkenning.redenen, method: "twijfel", viaEmail: false };
  }

  return {
    organizationId: herkenning.suggestie,
    certain: false,
    reasons: [...herkenning.redenen, "Organisatie kon niet worden bepaald"],
    method: herkenning.suggestie ? "suggestie" : "none",
    viaEmail: false,
    // Alleen de plaats of helemaal niets: de school zit er nog niet in.
    wachtOpAanmelding: herkenning.suggestieScore < 30,
  };
}

type Instellingen = Awaited<ReturnType<typeof getSettingsWithServiceRole>>;

/**
 * Tekst die de database zonder morren accepteert. Mails bevatten soms een
 * nulteken of een half emoji (bijvoorbeeld na het inkorten), en dan weigert
 * de database de hele rij.
 */
export function schoneTekst(waarde: string): string;
export function schoneTekst(waarde: string | null | undefined): string | null;
export function schoneTekst(waarde: string | null | undefined): string | null {
  if (waarde == null) return null;
  return waarde
    .replace(/\u0000/g, "")
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "");
}

interface Beoordeling {
  parsed: ParseResult;
  resolution: OrganizationResolution;
  reviewReasons: string[];
  canAutoCreate: boolean;
  matchStatus: "ignored" | "matched" | "needs_review" | "pending";
}

/** Lezen en herkennen, zonder iets op te slaan. */
async function beoordeelBron(
  input: ParserInput,
  settings: Instellingen,
  kandidaten?: KandidaatLocatie[]
): Promise<Beoordeling> {
  const parsed: ParseResult = parseConfirmationEmail(input, {
    confirmationLabel: settings.booking_confirmation_label,
    allowedFromDomains: settings.booking_confirmation_from_domains,
    minimumBookingMinutes: settings.minimum_booking_minutes,
  });

  const resolution = await resolveOrganization(
    {
      contactEmail: parsed.extracted.contactEmail,
      recipientEmails: [...(input.to ?? []), ...(input.cc ?? [])],
      contactName: parsed.extracted.contactName,
      organizationName: parsed.extracted.organizationName,
      location: parsed.extracted.location,
      eigenDomeinen: settings.booking_confirmation_from_domains,
    },
    kandidaten
  );

  const reviewReasons = [...parsed.reviewReasons, ...resolution.reasons];
  const threshold = settings.parser_auto_approve_threshold / 100;

  // Een workshop uit een eerder schooljaar halen we niet meer binnen.
  const vorigSchooljaar = Boolean(parsed.extracted.date && parsed.extracted.date < beginSchooljaar());
  if (vorigSchooljaar) {
    return {
      parsed,
      resolution,
      reviewReasons: [...reviewReasons, "Workshop in een eerder schooljaar"],
      canAutoCreate: false,
      matchStatus: "ignored",
    };
  }

  const canAutoCreate =
    settings.parser_enabled &&
    parsed.isConfirmation &&
    resolution.certain &&
    reviewReasons.length === 0 &&
    parsed.confidence >= threshold &&
    Boolean(parsed.extracted.workshopName) &&
    Boolean(parsed.extracted.minutesPerWorkshop) &&
    Boolean(parsed.extracted.workshopCount);

  return {
    parsed,
    resolution,
    reviewReasons,
    canAutoCreate,
    matchStatus: !parsed.isConfirmation
      ? "ignored"
      : canAutoCreate
        ? "matched"
        : resolution.wachtOpAanmelding
          ? "pending"
          : "needs_review",
  };
}

function bronVelden(beoordeling: Beoordeling) {
  const { parsed, resolution } = beoordeling;
  return {
    parser_version: parsed.parserVersion,
    parsed: {
      extracted: parsed.extracted,
      signals: parsed.signals,
      resolution_method: resolution.method,
    } as unknown as Json,
    confidence: Number(parsed.confidence.toFixed(3)),
    match_status: beoordeling.matchStatus,
    review_reasons: beoordeling.reviewReasons,
    suggested_organization_id: resolution.organizationId,
  };
}

/** Maakt de boeking aan bij een bron die zeker is, en kent eventuele punten toe. */
async function maakBoekingVanBron(
  sourceId: string,
  receivedAt: string | null | undefined,
  beoordeling: Beoordeling
): Promise<string> {
  const supabase = createServiceSupabase();
  const { parsed, resolution } = beoordeling;

  const bookingId = await createBookingFromSource({
    sourceId,
    organizationId: resolution.organizationId!,
    extracted: parsed.extracted,
    origin: "email_parser",
    // De bevestigingsmail is het moment waarop de boeking tot stand kwam.
    bookedAt: receivedAt ?? new Date().toISOString(),
  });

  // Herkend op naam, adres of school, maar niet op dit e-mailadres? Dan
  // onthouden we het adres, zodat de volgende boeking direct herkend wordt.
  if (!resolution.viaEmail && parsed.extracted.contactEmail) {
    await bewaarGeverifieerdContact(supabase, {
      organizationId: resolution.organizationId!,
      email: parsed.extracted.contactEmail,
      fullName: parsed.extracted.contactName,
    });
  }

  await supabase
    .from("booking_sources")
    .update({ booking_id: bookingId, processed_at: new Date().toISOString() })
    .eq("id", sourceId);

  // Punten alleen voor boekingen vanaf het startmoment; dat bewaakt
  // awardPointsForBooking zelf.
  await awardPointsForBooking(bookingId);
  return bookingId;
}

/**
 * Verwerkt één binnenkomende e-mail.
 *
 * Idempotent: de unieke index op (channel, external_message_id) zorgt ervoor
 * dat dezelfde Gmail-message nooit twee keer een boeking of punten oplevert.
 */
export async function ingestConfirmationEmail(
  ruweInput: ParserInput,
  kandidaten?: KandidaatLocatie[]
): Promise<IngestOutcome> {
  const input: ParserInput = {
    ...ruweInput,
    subject: schoneTekst(ruweInput.subject),
    fromName: schoneTekst(ruweInput.fromName),
    bodyText: schoneTekst(ruweInput.bodyText ?? ""),
  };
  const supabase = createServiceSupabase();
  const settings = await getSettingsWithServiceRole();

  const { data: existing } = await supabase
    .from("booking_sources")
    .select("id, match_status, booking_id")
    .eq("channel", "gmail")
    .eq("external_message_id", input.messageId)
    .maybeSingle();

  if (existing) {
    return {
      status: "duplicate",
      sourceId: existing.id,
      bookingId: existing.booking_id ?? undefined,
      reasons: ["Deze e-mail is al eerder verwerkt"],
    };
  }

  const beoordeling = await beoordeelBron(input, settings, kandidaten);

  const { data: source, error: sourceError } = await supabase
    .from("booking_sources")
    .insert({
      channel: "gmail",
      external_message_id: input.messageId,
      external_thread_id: input.threadId,
      from_email: input.from,
      from_name: input.fromName ?? null,
      to_emails: input.to ?? [],
      cc_emails: input.cc ?? [],
      subject: input.subject,
      received_at: input.receivedAt ?? new Date().toISOString(),
      snippet: schoneTekst(input.bodyText.slice(0, 300)),
      body_text: schoneTekst(input.bodyText.slice(0, 20000)),
      ...bronVelden(beoordeling),
    })
    .select("id")
    .single();

  if (sourceError || !source) {
    // Unieke index geraakt: een parallelle verwerking was ons voor.
    if (sourceError?.code === "23505") {
      return { status: "duplicate", reasons: ["Gelijktijdig al verwerkt"] };
    }
    throw new Error(`Bron kon niet worden opgeslagen: ${sourceError?.message}`);
  }

  if (beoordeling.matchStatus === "ignored") {
    return { status: "ignored", sourceId: source.id, reasons: beoordeling.parsed.reviewReasons };
  }

  if (!beoordeling.canAutoCreate) {
    // "pending" telt hier als wachten: niet in de controlelijst.
    return {
      status: beoordeling.matchStatus === "pending" ? "ignored" : "needs_review",
      sourceId: source.id,
      reasons: beoordeling.reviewReasons,
    };
  }

  const bookingId = await maakBoekingVanBron(source.id, input.receivedAt, beoordeling);
  return { status: "created", bookingId, sourceId: source.id, reasons: [] };
}

/**
 * Kijkt opnieuw naar bevestigingen die nog geen boeking werden.
 *
 * Twee redenen waarom dat later wel kan lukken: de school heeft zich
 * inmiddels aangemeld, of de mail wordt nu beter gelezen. Alleen bronnen van
 * dit schooljaar, en nooit iets wat een beheerder al heeft afgewezen.
 */
export async function herbeoordeelBronnen(
  vanaf: string,
  kandidaten?: KandidaatLocatie[]
): Promise<{ aangemaakt: number; bekeken: number }> {
  const supabase = createServiceSupabase();
  const settings = await getSettingsWithServiceRole();
  const locaties = kandidaten ?? (await laadKandidaten());

  const { data: bronnen } = await supabase
    .from("booking_sources")
    .select("id, external_message_id, external_thread_id, from_email, from_name, to_emails, cc_emails, subject, body_text, received_at, parsed")
    .eq("channel", "gmail")
    .is("booking_id", null)
    .in("match_status", ["ignored", "needs_review", "pending"])
    // Wat genegeerd werd, alleen opnieuw als de mail nu anders gelezen wordt.
    .or(`match_status.neq.ignored,parser_version.neq.${PARSER_VERSION}`)
    .gte("received_at", vanaf)
    .order("received_at", { ascending: true })
    .limit(500);

  let aangemaakt = 0;
  for (const bron of bronnen ?? []) {
    const signalen = ((bron.parsed as { signals?: string[] } | null)?.signals ?? []).join(" ");
    const input: ParserInput = {
      messageId: bron.external_message_id,
      threadId: bron.external_thread_id,
      from: bron.from_email,
      fromName: bron.from_name,
      to: bron.to_emails ?? [],
      cc: bron.cc_emails ?? [],
      subject: bron.subject,
      bodyText: bron.body_text ?? "",
      // Het label bewaren wij niet los, wel of het er was.
      labels: signalen.includes("Gmail-label") ? [settings.booking_confirmation_label] : [],
      receivedAt: bron.received_at,
      headers: {},
    };

    const beoordeling = await beoordeelBron(input, settings, locaties);
    await supabase.from("booking_sources").update(bronVelden(beoordeling)).eq("id", bron.id);

    if (beoordeling.canAutoCreate) {
      await maakBoekingVanBron(bron.id, bron.received_at, beoordeling);
      aangemaakt += 1;
    }
  }

  await werkBoekingenBij(supabase, vanaf);
  return { aangemaakt, bekeken: bronnen?.length ?? 0 };
}

/**
 * Leest de mail van een bestaande boeking opnieuw als dat nu beter gaat, en
 * werkt de boeking bij: naam, tijden, locatie, deelnemers en workshops. Aantal
 * en duur alleen zolang er nog geen punten zijn toegekend, zodat een saldo
 * nooit stilletjes verandert.
 */
async function werkBoekingenBij(supabase: ReturnType<typeof createServiceSupabase>, vanaf: string) {
  const { data: bronnen } = await supabase
    .from("booking_sources")
    .select("id, subject, body_text, booking_id, parser_version, parsed")
    .eq("channel", "gmail")
    .eq("match_status", "matched")
    .not("booking_id", "is", null)
    .neq("parser_version", PARSER_VERSION)
    .gte("received_at", vanaf)
    .limit(200);

  for (const bron of bronnen ?? []) {
    const extracted = extractBooking(bron.body_text ?? "", bron.subject);
    const { data: boeking } = await supabase
      .from("bookings")
      .select("id, points_awarded, origin")
      .eq("id", bron.booking_id!)
      .maybeSingle();

    if (boeking && boeking.origin === "email_parser") {
      const bijwerken: Partial<BookingRow> = {
        workshop_name: extracted.workshopName ?? undefined,
        start_time: extracted.startTime,
        end_time: extracted.endTime,
        location: extracted.location,
        participants: extracted.participants,
        notes: workshopNotitie(extracted.workshops),
      };
      if (!boeking.points_awarded && extracted.workshopCount && extracted.minutesPerWorkshop) {
        bijwerken.workshop_count = extracted.workshopCount;
        bijwerken.minutes_per_workshop = extracted.minutesPerWorkshop;
        bijwerken.qualifying_minutes = extracted.workshopCount * extracted.minutesPerWorkshop;
      }
      for (const sleutel of Object.keys(bijwerken) as (keyof BookingRow)[]) {
        if (bijwerken[sleutel] === undefined || bijwerken[sleutel] === null) delete bijwerken[sleutel];
      }
      await supabase.from("bookings").update(bijwerken).eq("id", boeking.id);
    }

    await supabase
      .from("booking_sources")
      .update({
        parser_version: PARSER_VERSION,
        parsed: { ...((bron.parsed ?? {}) as Record<string, unknown>), extracted } as unknown as Json,
      })
      .eq("id", bron.id);
  }
}

/** Maakt de daadwerkelijke boeking aan vanuit een geparste of gecontroleerde bron. */
export async function createBookingFromSource(params: {
  sourceId: string | null;
  organizationId: string;
  extracted: ParseResult["extracted"];
  origin: "email_parser" | "admin_manual" | "import";
  createdBy?: string | null;
  needsReview?: boolean;
  reviewReasons?: string[];
  /**
   * Wanneer de boeking bij Skool Workshop tot stand kwam. Bij een
   * bevestigingsmail is dat de datum van die mail, niet het moment waarop wij
   * hem inlezen. Dit bepaalt of de boeking binnen de SkoolPartner-periode van
   * de klant valt.
   */
  bookedAt?: string | null;
  /**
   * De status waarmee de boeking begint. Standaard 'confirmed', want dat is
   * wat een ingelezen bevestigingsmail is.
   *
   * Het CRM gebruikt bewust 'concept' als het een boeking maakt van een
   * gewonnen aanvraag: die staat dan wel in de beheeromgeving, maar telt niet
   * als aankomende workshop in het klantportaal en levert geen punten op.
   * Bevestigen blijft daarmee een aparte, bewuste handeling.
   */
  status?: "concept" | "confirmed";
}): Promise<string> {
  const supabase = createServiceSupabase();
  const workshopCount = params.extracted.workshopCount ?? 1;
  const minutes = params.extracted.minutesPerWorkshop ?? 0;

  const { data, error } = await supabase
    .from("bookings")
    .insert({
      organization_id: params.organizationId,
      reference: params.extracted.reference,
      workshop_name: params.extracted.workshopName ?? "Workshop",
      workshop_count: workshopCount,
      minutes_per_workshop: minutes,
      qualifying_minutes: workshopCount * minutes,
      scheduled_date: params.extracted.date,
      start_time: params.extracted.startTime,
      end_time: params.extracted.endTime,
      location: params.extracted.location,
      participants: params.extracted.participants,
      status: params.status ?? "confirmed",
      origin: params.origin,
      booking_source_id: params.sourceId,
      contact_email: params.extracted.contactEmail,
      contact_name: params.extracted.contactName,
      notes: workshopNotitie(params.extracted.workshops),
      needs_review: params.needsReview ?? false,
      review_reasons: params.reviewReasons ?? [],
      booked_at: params.bookedAt ?? new Date().toISOString(),
      created_by: params.createdBy ?? null,
    })
    .select("id")
    .single();

  if (error || !data) {
    throw new Error(`Boeking kon niet worden aangemaakt: ${error?.message}`);
  }

  await recordAudit({
    actorId: params.createdBy ?? null,
    actorRole: params.createdBy ? "admin" : "systeem",
    action: "booking.created",
    entityType: "booking",
    entityId: data.id,
    organizationId: params.organizationId,
    after: {
      workshop_name: params.extracted.workshopName,
      workshop_count: workshopCount,
      minutes_per_workshop: minutes,
    } as unknown as Json,
  });

  return data.id;
}
