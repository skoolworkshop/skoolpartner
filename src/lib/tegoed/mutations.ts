import "server-only";

import { recordAudit } from "@/lib/audit";
import { getSettingsWithServiceRole } from "@/lib/settings";
import { createServiceSupabase } from "@/lib/supabase/server";
import { formatCentsPlain, type FinancieelWaarden, type ParkingSnapshot } from "@/lib/tegoed/regels";
import type { CjpParkingRequestRow } from "@/lib/types/database";

export interface CreateResult {
  ok: boolean;
  request?: CjpParkingRequestRow;
  organizationName?: string;
  message?: string;
  /** De melding is los van de aanvraag: die kan mislukken zonder gevolgen voor de klant. */
  notice?: string;
}

/** Waar een aanvraag vandaan komt. De rest van de afhandeling is voor beide gelijk. */
export type AanvraagBron =
  | { soort: "klantportaal"; userId: string; userEmail: string }
  | { soort: "beheer"; adminId: string; adminEmail: string; internalNote: string | null };

/**
 * Dient een parkeeraanvraag in, door de school zelf of door Skool Workshop
 * namens de school.
 *
 * EEN SYSTEEM, TWEE INGANGEN
 *
 *   Beide routes komen hier uit: dezelfde controles, dezelfde tabel, en later
 *   dezelfde bevestiging in confirm_cjp_parking. Het enige verschil is wie de
 *   aanvraag doet. Bij het klantportaal wordt het lidmaatschap van de school
 *   opnieuw gecontroleerd; bij het beheer heeft de serveractie al vastgesteld
 *   dat het een beheerder is. Waar hij vandaan kwam, staat in `source` en in
 *   het logboek.
 *
 * Wat hier bewust NIET gebeurt: er wordt geen tegoed bijgeschreven en er komen
 * geen SkoolPoints bij. De aanvraag begint op Aangevraagd en meer niet. Dat
 * gebeurt pas als een beheerder hem bevestigt. Het bedrag blijft een bedrag
 * in euro's; nergens wordt het omgerekend naar punten.
 */
export async function createParkingRequest(params: {
  organizationId: string;
  snapshot: ParkingSnapshot;
  bron: AanvraagBron;
}): Promise<CreateResult> {
  const supabase = createServiceSupabase();
  const { bron } = params;

  if (bron.soort === "klantportaal") {
    const { data: membership } = await supabase
      .from("organization_members")
      .select("id")
      .eq("organization_id", params.organizationId)
      .eq("user_id", bron.userId)
      .eq("status", "active")
      .maybeSingle();

    if (!membership) return { ok: false, message: "Je hebt geen toegang tot deze organisatie." };
  }

  const settings = await getSettingsWithServiceRole();
  if (!settings.cjp_parking_enabled) {
    return { ok: false, message: "CJP-tegoed parkeren is op dit moment niet beschikbaar." };
  }

  // Eén open aanvraag tegelijk. Voorkomt dubbelklikken en dubbele aanvragen.
  // De database houdt het ook tegen, voor twee verzoeken op hetzelfde moment.
  const { data: open, error: openError } = await supabase
    .from("cjp_parking_requests")
    .select("id")
    .eq("organization_id", params.organizationId)
    .in("status", ["requested", "in_review"])
    .limit(1);

  if (openError) {
    console.error("[cjp] openstaande aanvragen ophalen mislukt", {
      code: openError.code,
      message: openError.message,
    });
    return { ok: false, message: vertaalOpslagFout(openError.message, openError.code) };
  }

  if (open && open.length > 0) {
    return { ok: false, message: openAanvraagMelding(bron.soort) };
  }

  const { data: organization } = await supabase
    .from("organizations")
    .select("id, name, cjp_school_number, has_cjp")
    .eq("id", params.organizationId)
    .maybeSingle();

  if (!organization) return { ok: false, message: "Deze organisatie bestaat niet." };

  const indiener =
    bron.soort === "klantportaal"
      ? { requested_by: bron.userId, requested_by_email: bron.userEmail }
      : { requested_by: bron.adminId, requested_by_email: bron.adminEmail };

  const { data: request, error } = await supabase
    .from("cjp_parking_requests")
    .insert({
      organization_id: params.organizationId,
      school_name: params.snapshot.schoolName,
      cjp_school_number: params.snapshot.cjpSchoolNumber,
      holder_name: params.snapshot.holderName,
      holder_email: params.snapshot.holderEmail,
      holder_phone: params.snapshot.holderPhone,
      amount_cents: params.snapshot.amountCents,
      purpose: params.snapshot.purpose ?? null,
      school_year: schoolYear(),
      status: "requested",
      ...indiener,
      // Het klantportaal laat de bron aan de database over (standaard
      // klantportaal). Alleen het beheer zet hem zelf, met de notitie erbij.
      ...(bron.soort === "beheer" ? { source: "beheer", internal_note: bron.internalNote } : {}),
    })
    .select("*")
    .single();

  if (error || !request) {
    console.error("[cjp] aanvraag kon niet worden opgeslagen", {
      code: error?.code,
      message: error?.message,
    });
    if (error?.code === "23505") return { ok: false, message: openAanvraagMelding(bron.soort) };
    return {
      ok: false,
      message: vertaalOpslagFout(error?.message, error?.code),
    };
  }

  const row = request as CjpParkingRequestRow;

  if (bron.soort === "klantportaal") {
    // Het nummer hoort bij de contactpersoon, niet bij alle medewerkers van de school.
    const { data: profile } = await supabase
      .from("profiles")
      .select("cjp_school_number")
      .eq("id", bron.userId)
      .maybeSingle();
    if (!profile?.cjp_school_number) {
      await supabase
        .from("profiles")
        .update({ cjp_school_number: params.snapshot.cjpSchoolNumber, has_cjp: true })
        .eq("id", bron.userId);

      await recordAudit({
        actorId: bron.userId,
        actorEmail: bron.userEmail,
        actorRole: "klant",
        action: "profile.cjp_number_set",
        entityType: "profile",
        entityId: bron.userId,
        organizationId: params.organizationId,
        before: { cjp_school_number: null },
        after: { cjp_school_number: params.snapshot.cjpSchoolNumber },
        reason: "Ingevuld bij een aanvraag om CJP-tegoed te parkeren",
      });
    }
  }

  await recordAudit({
    actorId: bron.soort === "klantportaal" ? bron.userId : bron.adminId,
    actorEmail: bron.soort === "klantportaal" ? bron.userEmail : bron.adminEmail,
    actorRole: bron.soort === "klantportaal" ? "klant" : "admin",
    action: "cjp_parking.requested",
    entityType: "cjp_parking_request",
    entityId: row.id,
    organizationId: params.organizationId,
    after: {
      bron: bron.soort,
      namens_school: bron.soort === "beheer",
      organisatie: organization.name,
      amount_cents: row.amount_cents,
      cjp_school_number: row.cjp_school_number,
      holder_name: row.holder_name,
      holder_email: row.holder_email,
    },
    reason: bron.soort === "beheer" ? bron.internalNote : null,
  });

  return {
    ok: true,
    request: row,
    organizationName: organization.name,
  };
}

function openAanvraagMelding(soort: AanvraagBron["soort"]): string {
  return soort === "beheer"
    ? "Bij deze school staat al een CJP-aanvraag open. Handel die eerst af, of pas het bedrag daar aan."
    : "Er staat al een aanvraag open. Wij nemen die eerst in behandeling. Wil je het bedrag aanpassen? Mail ons even, dan passen wij het aan.";
}

function schoolYear(date = new Date()): string {
  const year = date.getFullYear();
  return date.getMonth() >= 8 ? `${year}/${year + 1}` : `${year - 1}/${year}`;
}

function vertaalOpslagFout(message?: string, code?: string): string {
  const normalized = message?.toLowerCase() ?? "";
  if (
    code === "PGRST205" ||
    normalized.includes("cjp_parking_requests") ||
    normalized.includes("schema cache")
  ) {
    return "CJP-tegoed is nog niet volledig geïnstalleerd in de database. De beheerder moet eenmalig de nieuwste Supabase-installatie uitvoeren.";
  }
  if (normalized.includes("permission denied")) {
    return "De database mist schrijfrechten voor CJP-aanvragen. De beheerder moet de nieuwste Supabase-installatie uitvoeren.";
  }
  return "De aanvraag kon niet worden opgeslagen. Probeer het opnieuw of neem contact met ons op.";
}

/* -------------------------------------------------------------------------- */
/* Beheerderskant                                                              */
/* -------------------------------------------------------------------------- */

export interface AdminResult {
  ok: boolean;
  message?: string;
}

/**
 * Bevestigt een aanvraag.
 *
 * Het echte werk gebeurt in de databasefunctie confirm_cjp_parking: die zet in
 * één transactie het tegoed bij en zet de status om. Twee keer klikken kan
 * daardoor nooit twee keer geld opleveren. Er komen geen SkoolPoints bij:
 * CJP-tegoed is eurotegoed (sinds migratie 052).
 */
export async function confirmParkingRequest(params: {
  requestId: string;
  actorId: string;
  actorEmail: string;
  note: string | null;
}): Promise<AdminResult> {
  const supabase = createServiceSupabase();

  const { data: voor } = await supabase
    .from("cjp_parking_requests")
    .select("*")
    .eq("id", params.requestId)
    .maybeSingle();

  if (!voor) return { ok: false, message: "Deze aanvraag bestaat niet." };
  if ((voor as CjpParkingRequestRow).status === "confirmed") {
    return { ok: true, message: "Deze aanvraag was al bevestigd. Er is niets dubbel geboekt." };
  }

  const { data, error } = await supabase.rpc("confirm_cjp_parking", {
    p_request: params.requestId,
    p_actor: params.actorId,
    p_note: params.note,
  });

  if (error) {
    console.error("[cjp] bevestigen mislukt", error.message);
    return { ok: false, message: vertaalFout(error.message) };
  }

  const na = data as unknown as CjpParkingRequestRow;

  await recordAudit({
    actorId: params.actorId,
    actorEmail: params.actorEmail,
    action: "cjp_parking.confirmed",
    entityType: "cjp_parking_request",
    entityId: params.requestId,
    organizationId: na.organization_id,
    before: { status: (voor as CjpParkingRequestRow).status },
    after: {
      status: na.status,
      amount_cents: na.amount_cents,
      credit_transaction_id: na.credit_transaction_id,
    },
    reason: params.note,
  });

  return { ok: true, message: "Het tegoed is bijgeschreven." };
}

/** Zet een aanvraag op In behandeling of Afgewezen. Raakt geen geld en geen punten. */
export async function setParkingStatus(params: {
  requestId: string;
  status: "in_review" | "rejected";
  actorId: string;
  actorEmail: string;
  note: string | null;
}): Promise<AdminResult> {
  const supabase = createServiceSupabase();

  const { data: voor } = await supabase
    .from("cjp_parking_requests")
    .select("*")
    .eq("id", params.requestId)
    .maybeSingle();

  if (!voor) return { ok: false, message: "Deze aanvraag bestaat niet." };

  const huidig = voor as CjpParkingRequestRow;
  if (huidig.status === "confirmed") {
    return {
      ok: false,
      message:
        "Deze aanvraag is al bevestigd en het tegoed staat er. Terugdraaien doe je met een correctie op het tegoed, zodat de historie klopt.",
    };
  }

  const { error } = await supabase
    .from("cjp_parking_requests")
    .update({
      status: params.status,
      decided_by: params.actorId,
      decided_at: params.status === "rejected" ? new Date().toISOString() : null,
      decision_note: params.note ?? huidig.decision_note,
    })
    .eq("id", params.requestId);

  if (error) return { ok: false, message: "De status kon niet worden aangepast." };

  await recordAudit({
    actorId: params.actorId,
    actorEmail: params.actorEmail,
    action: params.status === "rejected" ? "cjp_parking.rejected" : "cjp_parking.in_review",
    entityType: "cjp_parking_request",
    entityId: params.requestId,
    organizationId: huidig.organization_id,
    before: { status: huidig.status },
    after: { status: params.status },
    reason: params.note,
  });

  return {
    ok: true,
    message:
      params.status === "rejected"
        ? "De aanvraag is afgewezen. Er is geen tegoed bijgeschreven."
        : "De aanvraag staat nu op In behandeling.",
  };
}

/**
 * Boekt tegoed af op een boeking.
 *
 * De databasefunctie spend_cjp_credit zet een slot op de organisatie voordat
 * zij het saldo leest, dus twee beheerders kunnen samen nooit meer afboeken
 * dan er staat. Richting Moneybird gaat er niets: het factuurnummer is
 * uitsluitend een verwijzing voor de administratie.
 */
export async function spendCredit(params: {
  organizationId: string;
  amountCents: number;
  bookingId: string | null;
  invoiceNumber: string | null;
  actorId: string;
  actorEmail: string;
  note: string | null;
}): Promise<AdminResult> {
  const supabase = createServiceSupabase();

  const { data, error } = await supabase.rpc("spend_cjp_credit", {
    p_org: params.organizationId,
    p_amount_cents: params.amountCents,
    p_booking: params.bookingId,
    p_invoice_number: params.invoiceNumber,
    p_actor: params.actorId,
    p_note: params.note,
  });

  if (error) return { ok: false, message: vertaalFout(error.message) };

  await recordAudit({
    actorId: params.actorId,
    actorEmail: params.actorEmail,
    action: "cjp_credit.spent",
    entityType: "cjp_credit_transaction",
    entityId: (data as { id?: string } | null)?.id ?? null,
    organizationId: params.organizationId,
    after: {
      amount_cents: -params.amountCents,
      booking_id: params.bookingId,
      invoice_number: params.invoiceNumber,
    },
    reason: params.note,
  });

  return { ok: true, message: "Het bedrag is van het tegoed afgeboekt." };
}

async function saldoVan(organizationId: string): Promise<number> {
  const supabase = createServiceSupabase();
  const { data } = await supabase
    .from("cjp_credit_balances")
    .select("available_cents")
    .eq("organization_id", organizationId)
    .maybeSingle();
  return Number((data as { available_cents?: number } | null)?.available_cents ?? 0);
}

/**
 * Een correctie op het tegoed, plus of min, met verplichte reden.
 *
 * correct_cjp_credit zet eerst een slot op de locatie, controleert het saldo
 * en weigert een formulier dat al eens is verwerkt (vaste sleutel). Er wordt
 * nooit een bestaande regel aangepast. Naar Moneybird gaat niets.
 */
export async function correctCredit(params: {
  organizationId: string;
  amountCents: number;
  reason: string;
  key: string;
  actorId: string;
  actorEmail: string;
}): Promise<AdminResult> {
  const supabase = createServiceSupabase();
  const voor = await saldoVan(params.organizationId);

  const { data, error } = await supabase.rpc("correct_cjp_credit", {
    p_org: params.organizationId,
    p_amount_cents: params.amountCents,
    p_reason: params.reason,
    p_actor: params.actorId,
    p_key: params.key,
  });
  if (error) return { ok: false, message: vertaalFout(error.message) };

  const na = await saldoVan(params.organizationId);
  await recordAudit({
    actorId: params.actorId,
    actorEmail: params.actorEmail,
    action: "cjp_credit.corrected",
    entityType: "cjp_credit_transaction",
    entityId: (data as { id?: string } | null)?.id ?? null,
    organizationId: params.organizationId,
    before: { saldo_cents: voor },
    after: { amount_cents: params.amountCents, saldo_cents: na },
    reason: params.reason,
  });

  return {
    ok: true,
    message: params.amountCents > 0 ? "De correctie is bijgeschreven." : "De correctie is afgeboekt.",
  };
}

/**
 * Een terugboeking op een afboeking: het bedrag komt terug in het tegoed.
 * Nooit meer dan er van die afboeking nog niet is teruggeboekt. De afboeking
 * zelf blijft staan.
 */
export async function refundCredit(params: {
  organizationId: string;
  transactionId: string;
  amountCents: number;
  reason: string;
  key: string;
  actorId: string;
  actorEmail: string;
}): Promise<AdminResult> {
  const supabase = createServiceSupabase();

  const { data: bron } = await supabase
    .from("cjp_credit_transactions")
    .select("id, organization_id, type")
    .eq("id", params.transactionId)
    .maybeSingle();
  const afboeking = bron as { id: string; organization_id: string; type: string } | null;
  if (!afboeking || afboeking.organization_id !== params.organizationId) {
    return { ok: false, message: "Deze afboeking hoort niet bij deze organisatie." };
  }

  const voor = await saldoVan(params.organizationId);
  const { data, error } = await supabase.rpc("refund_cjp_credit", {
    p_transaction: params.transactionId,
    p_amount_cents: params.amountCents,
    p_reason: params.reason,
    p_actor: params.actorId,
    p_key: params.key,
  });
  if (error) return { ok: false, message: vertaalFout(error.message) };

  const na = await saldoVan(params.organizationId);
  await recordAudit({
    actorId: params.actorId,
    actorEmail: params.actorEmail,
    action: "cjp_credit.refunded",
    entityType: "cjp_credit_transaction",
    entityId: (data as { id?: string } | null)?.id ?? null,
    organizationId: params.organizationId,
    before: { saldo_cents: voor, afboeking_id: params.transactionId },
    after: { amount_cents: params.amountCents, saldo_cents: na },
    reason: params.reason,
  });

  return { ok: true, message: "Het bedrag is teruggeboekt naar het tegoed." };
}

/**
 * Legt de interne administratie bij een aanvraag vast: CJP-webordernummer,
 * datum goedkeuring door de budgethouder (in CJP), datum ontvangst,
 * Moneybird-factuurnummer en de interne notitie. Alles optioneel. Raakt het
 * tegoed niet en stuurt niets naar CJP of Moneybird.
 */
export async function updateFinancieel(params: {
  requestId: string;
  waarden: Omit<FinancieelWaarden, "internal_note"> & { internal_note?: string | null };
  actorId: string;
  actorEmail: string;
}): Promise<AdminResult> {
  const supabase = createServiceSupabase();
  const { data: voor } = await supabase
    .from("cjp_parking_requests")
    .select("*")
    .eq("id", params.requestId)
    .maybeSingle();
  if (!voor) return { ok: false, message: "Deze aanvraag bestaat niet." };
  const huidig = voor as CjpParkingRequestRow;
  if (huidig.status === "rejected") {
    return { ok: false, message: "Deze aanvraag is afgewezen. Daar hoort geen administratie bij." };
  }

  const { error } = await supabase
    .from("cjp_parking_requests")
    .update({ ...params.waarden })
    .eq("id", params.requestId);
  if (error) return { ok: false, message: "De gegevens konden niet worden opgeslagen. Kijk de velden na." };

  const oud = {
    weborder_number: huidig.weborder_number ?? null,
    holder_approved_at: huidig.holder_approved_at ?? null,
    received_at: huidig.received_at ?? null,
    moneybird_invoice_number: huidig.moneybird_invoice_number ?? null,
    ...("internal_note" in params.waarden ? { internal_note: huidig.internal_note ?? null } : {}),
  };
  await recordAudit({
    actorId: params.actorId,
    actorEmail: params.actorEmail,
    action: "cjp_parking.financial_updated",
    entityType: "cjp_parking_request",
    entityId: params.requestId,
    organizationId: huidig.organization_id,
    before: oud,
    after: { ...params.waarden },
  });

  return { ok: true, message: "Opgeslagen." };
}

/**
 * Past een CJP-aanvraag of bijschrijving aan: school, CJP-schoolnummer,
 * budgethouder, bedrag en de interne notitie. Is hij al bijgeschreven, dan verandert het bedrag
 * in het grootboek mee, maar alleen zolang er nog niets van is afgeboekt of
 * gecorrigeerd. Dat bewaakt de databasefunctie wijzig_cjp_aanvraag. Wat er
 * stond, komt in het auditlog.
 */
export async function wijzigAanvraag(params: {
  requestId: string;
  snapshot: ParkingSnapshot;
  /** Interne notitie; undefined laat hem staan, null maakt hem leeg. */
  internalNote?: string | null;
  actorId: string;
  actorEmail: string;
}): Promise<AdminResult> {
  const supabase = createServiceSupabase();
  const { data: voor } = await supabase.from("cjp_parking_requests").select("*").eq("id", params.requestId).maybeSingle();
  if (!voor) return { ok: false, message: "Deze aanvraag bestaat niet meer." };
  const oud = voor as CjpParkingRequestRow;

  const { error } = await supabase.rpc("wijzig_cjp_aanvraag", {
    p_request: params.requestId,
    p_amount_cents: params.snapshot.amountCents,
    p_school_name: params.snapshot.schoolName,
    p_cjp_school_number: params.snapshot.cjpSchoolNumber,
    p_holder_name: params.snapshot.holderName,
    p_holder_email: params.snapshot.holderEmail,
    p_holder_phone: params.snapshot.holderPhone,
  });
  if (error) return { ok: false, message: vertaalFout(error.message) };

  const notitieAnders = params.internalNote !== undefined && params.internalNote !== (oud.internal_note ?? null);
  const nieuwWaarvoor = params.snapshot.purpose ?? null;
  const waarvoorAnders = nieuwWaarvoor !== (oud.purpose ?? null);
  if (notitieAnders || waarvoorAnders) {
    const { error: notitieFout } = await supabase
      .from("cjp_parking_requests")
      .update({
        ...(notitieAnders ? { internal_note: params.internalNote } : {}),
        ...(waarvoorAnders ? { purpose: nieuwWaarvoor } : {}),
      })
      .eq("id", params.requestId);
    if (notitieFout) return { ok: false, message: "De gegevens zijn aangepast, maar de notitie of het doel kon niet worden opgeslagen." };
  }

  await recordAudit({
    actorId: params.actorId,
    actorEmail: params.actorEmail,
    action: "cjp_parking.updated",
    entityType: "cjp_parking_request",
    entityId: params.requestId,
    organizationId: oud.organization_id,
    before: {
      amount_cents: oud.amount_cents,
      school_name: oud.school_name,
      cjp_school_number: oud.cjp_school_number,
      holder_name: oud.holder_name,
      holder_email: oud.holder_email,
      holder_phone: oud.holder_phone,
      status: oud.status,
      ...(notitieAnders ? { internal_note: oud.internal_note ?? null } : {}),
      ...(waarvoorAnders ? { purpose: oud.purpose ?? null } : {}),
    },
    after: {
      amount_cents: params.snapshot.amountCents,
      school_name: params.snapshot.schoolName,
      cjp_school_number: params.snapshot.cjpSchoolNumber,
      holder_name: params.snapshot.holderName,
      holder_email: params.snapshot.holderEmail,
      holder_phone: params.snapshot.holderPhone,
      ...(notitieAnders ? { internal_note: params.internalNote } : {}),
      ...(waarvoorAnders ? { purpose: nieuwWaarvoor } : {}),
    },
  });

  const bedragAnders = params.snapshot.amountCents !== oud.amount_cents;
  return {
    ok: true,
    message: oud.status === "confirmed" && bedragAnders ? "Aangepast. Het tegoed is bijgewerkt." : "Aangepast.",
  };
}

/**
 * Verwijdert een CJP-aanvraag helemaal, en als hij al was bijgeschreven ook
 * de bijschrijving in het grootboek. Alleen zolang er nog niets van is
 * afgeboekt of gecorrigeerd. Het auditlog bewaart wat er stond.
 */
export async function verwijderAanvraag(params: {
  requestId: string;
  actorId: string;
  actorEmail: string;
}): Promise<AdminResult & { organizationId?: string }> {
  const supabase = createServiceSupabase();
  const { data: voor } = await supabase.from("cjp_parking_requests").select("*").eq("id", params.requestId).maybeSingle();
  if (!voor) return { ok: false, message: "Deze aanvraag bestaat niet meer." };
  const oud = voor as CjpParkingRequestRow;

  const { error } = await supabase.rpc("verwijder_cjp_aanvraag", { p_request: params.requestId });
  if (error) return { ok: false, message: vertaalFout(error.message) };

  await recordAudit({
    actorId: params.actorId,
    actorEmail: params.actorEmail,
    action: "cjp_parking.deleted",
    entityType: "cjp_parking_request",
    entityId: params.requestId,
    organizationId: oud.organization_id,
    before: { ...oud },
    reason: "Verwijderd door een beheerder",
  });

  return {
    ok: true,
    organizationId: oud.organization_id,
    message: oud.status === "confirmed" ? "Verwijderd. De bijschrijving is uit het tegoed gehaald." : "Verwijderd.",
  };
}

/** Databasefouten omzetten naar begrijpelijke taal, zonder technische details. */
function vertaalFout(message: string): string {
  if (message.includes("Onvoldoende tegoed")) {
    return message.slice(message.indexOf("Onvoldoende tegoed"));
  }
  if (message.includes("afgewezen")) {
    return "Deze aanvraag is afgewezen en kan niet meer worden bevestigd.";
  }
  if (message.includes("bestaat niet")) return "Dit item bestaat niet meer.";
  if (message.includes("hoort niet bij deze organisatie")) {
    return "Deze boeking staat niet op naam van deze organisatie.";
  }
  if (message.includes("groter dan nul")) return "Vul een bedrag groter dan nul in.";
  if (message.includes("al afgeboekt")) {
    return "Van dit tegoed is al afgeboekt of het is al gecorrigeerd. Pas het bedrag aan met een correctie bij de school.";
  }
  if (message.includes("onder nul")) return "Dan komt het tegoed onder nul. Pas het aan met een correctie bij de school.";
  if (message.includes("al verwerkt")) return "Dit formulier was al verwerkt. Er is niets dubbel geboekt.";
  if (message.includes("Te veel")) {
    const rest = /nog (\d+) worden/.exec(message);
    return rest
      ? `Van deze afboeking kan nog € ${formatCentsPlain(Number(rest[1]))} worden teruggeboekt.`
      : "Dit is meer dan er van deze afboeking nog kan worden teruggeboekt.";
  }
  if (message.includes("Alleen een afboeking")) return "Alleen een afboeking kan worden teruggeboekt.";
  if (message.includes("reden")) return "Geef een reden van minimaal drie tekens.";
  return "Dit kon niet worden verwerkt. Probeer het later opnieuw.";
}
