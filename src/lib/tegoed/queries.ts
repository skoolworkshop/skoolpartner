import "server-only";

import { createServerSupabase, createServiceSupabase } from "@/lib/supabase/server";
import { HISTORIE_MAX, HISTORIE_STAP } from "./weergave";
import type {
  CjpCreditBalanceRow,
  CjpCreditLedgerRow,
  CjpCreditTransactionRow,
  CjpParkingRequestRow,
} from "@/lib/types/database";

/** Het lege saldo. Handig als er nog nooit iets is geparkeerd. */
export const LEEG_SALDO: Omit<CjpCreditBalanceRow, "organization_id"> = {
  available_cents: 0,
  added_cents: 0,
  spent_cents: 0,
  last_movement_at: null,
};

export type CreditTransactionWithBooking = CjpCreditTransactionRow & {
  bookings: { workshop_name: string; scheduled_date: string | null; reference: string | null } | null;
};

/* -------------------------------------------------------------------------- */
/* Voor de klant                                                               */
/* -------------------------------------------------------------------------- */
/* Deze queries draaien met de rechten van de ingelogde gebruiker. Row Level   */
/* Security zorgt ervoor dat hij nooit het tegoed van een andere school ziet.  */

export async function getCreditBalance(organizationId: string) {
  const supabase = await createServerSupabase();
  const { data } = await supabase
    .from("cjp_credit_balances")
    .select("*")
    .eq("organization_id", organizationId)
    .maybeSingle();

  return { organization_id: organizationId, ...LEEG_SALDO, ...(data ?? {}) } as CjpCreditBalanceRow;
}

/**
 * De kolommen die een klant van zijn eigen aanvragen mag lezen. Bewust geen
 * "*": de interne notitie van Skool Workshop staat ook in deze tabel, en die
 * kan een klant sinds migratie 046 niet lezen.
 */
const KLANT_KOLOMMEN =
  "id, organization_id, school_name, cjp_school_number, holder_name, holder_email, holder_phone, amount_cents, status, requested_by, requested_by_email, decided_by, decided_at, decision_note, credit_transaction_id, bonus_transaction_id, notified_at, created_at, updated_at, school_year, purpose";

export async function getParkingRequests(organizationId: string, limit = 25) {
  const supabase = await createServerSupabase();
  const { data } = await supabase
    .from("cjp_parking_requests")
    .select(KLANT_KOLOMMEN)
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false })
    .limit(limit);
  return (data ?? []) as CjpParkingRequestRow[];
}

/**
 * De tegoedhistorie: elke bij- en afboeking, met de boeking erbij waar het
 * tegoed aan is besteed.
 */
export async function getCreditTransactions(organizationId: string, limit = 50) {
  const supabase = await createServerSupabase();
  const { data } = await supabase
    .from("cjp_credit_transactions")
    .select("*, bookings(workshop_name, scheduled_date, reference)")
    .eq("organization_id", organizationId)
    .order("occurred_at", { ascending: false })
    .limit(limit);
  return (data ?? []) as unknown as CreditTransactionWithBooking[];
}

/**
 * De nieuwste grootboekregels, met het saldo na elke regel.
 *
 * Het saldo per regel rekent de database uit over het hele grootboek van de
 * locatie (de weergave cjp_credit_ledger). Daardoor klopt het ook als hier
 * maar een deel van de regels wordt opgehaald.
 */
export async function getCreditLedger(organizationId: string, aantal = HISTORIE_STAP) {
  const limiet = Math.min(Math.max(1, Math.floor(aantal) || HISTORIE_STAP), HISTORIE_MAX);
  const supabase = await createServerSupabase();
  const { data } = await supabase
    .from("cjp_credit_ledger")
    .select("*")
    .eq("organization_id", organizationId)
    .order("occurred_at", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limiet + 1);
  const rijen = (data ?? []) as CjpCreditLedgerRow[];
  return { rijen: rijen.slice(0, limiet), meer: rijen.length > limiet };
}

/** Staat er nog een aanvraag open? Dan waarschuwen wij voor een dubbele. */
export function heeftOpenAanvraag(requests: CjpParkingRequestRow[]): CjpParkingRequestRow | null {
  return requests.find((r) => r.status === "requested" || r.status === "in_review") ?? null;
}

/* -------------------------------------------------------------------------- */
/* Voor de beheerder                                                           */
/* -------------------------------------------------------------------------- */
/* Met de service role, dus buiten RLS om. Elke pagina die dit gebruikt roept  */
/* eerst requireAdmin() aan.                                                   */

export type AdminParkingRequest = CjpParkingRequestRow & {
  organizations: { id: string; name: string; cjp_school_number: string | null } | null;
  beslisser: { email: string | null; full_name: string | null } | null;
};

export async function listParkingRequests(filter?: "open" | "all") {
  const supabase = createServiceSupabase();
  let request = supabase
    .from("cjp_parking_requests")
    .select(
      "*, organizations(id, name, cjp_school_number), beslisser:profiles!cjp_parking_requests_decided_by_fkey(email, full_name)",
    )
    .order("created_at", { ascending: false })
    .limit(200);

  if (filter === "open") request = request.in("status", ["requested", "in_review"]);

  const { data } = await request;
  return (data ?? []) as unknown as AdminParkingRequest[];
}

/** De bevestigde CJP-bedragen van één school, nieuwste eerst. */
export async function listConfirmedParkingForOrganization(organizationId: string) {
  const supabase = createServiceSupabase();
  const { data } = await supabase
    .from("cjp_parking_requests")
    .select(
      "*, organizations(id, name, cjp_school_number), beslisser:profiles!cjp_parking_requests_decided_by_fkey(email, full_name)",
    )
    .eq("organization_id", organizationId)
    .eq("status", "confirmed")
    .order("decided_at", { ascending: false })
    .limit(50);
  return (data ?? []) as unknown as AdminParkingRequest[];
}

export async function getParkingRequestForAdmin(id: string) {
  const supabase = createServiceSupabase();
  const { data } = await supabase
    .from("cjp_parking_requests")
    .select("*, organizations(id, name, cjp_school_number)")
    .eq("id", id)
    .maybeSingle();
  return (data ?? null) as unknown as AdminParkingRequest | null;
}

export async function getCreditBalanceForAdmin(organizationId: string) {
  const supabase = createServiceSupabase();
  const { data } = await supabase
    .from("cjp_credit_balances")
    .select("*")
    .eq("organization_id", organizationId)
    .maybeSingle();
  return { organization_id: organizationId, ...LEEG_SALDO, ...(data ?? {}) } as CjpCreditBalanceRow;
}

export async function getCreditTransactionsForAdmin(organizationId: string, limit = 100) {
  const supabase = createServiceSupabase();
  const { data } = await supabase
    .from("cjp_credit_transactions")
    .select("*, bookings(workshop_name, scheduled_date, reference)")
    .eq("organization_id", organizationId)
    .order("occurred_at", { ascending: false })
    .limit(limit);
  return (data ?? []) as unknown as CreditTransactionWithBooking[];
}

/** Alle organisaties die op dit moment tegoed hebben staan. */
export async function listOrganizationsWithCredit() {
  const supabase = createServiceSupabase();
  const { data } = await supabase
    .from("cjp_credit_balances")
    .select("*")
    .gt("added_cents", 0)
    .order("available_cents", { ascending: false })
    .limit(200);

  const rows = (data ?? []) as CjpCreditBalanceRow[];
  if (rows.length === 0) return [];

  const { data: orgs } = await supabase
    .from("organizations")
    .select("id, name")
    .in(
      "id",
      rows.map((r) => r.organization_id)
    );

  const namen = new Map((orgs ?? []).map((o) => [o.id, o.name]));
  return rows.map((row) => ({ ...row, name: namen.get(row.organization_id) ?? "Onbekend" }));
}

/** De bevestigde workshops waar tegoed op afgeboekt kan worden. */
export async function listBookingsForSpending(organizationId: string) {
  const supabase = createServiceSupabase();
  const { data } = await supabase
    .from("bookings")
    .select("id, workshop_name, scheduled_date, reference")
    .eq("organization_id", organizationId)
    .in("status", ["confirmed", "completed"])
    .order("scheduled_date", { ascending: false })
    .limit(50);
  return data ?? [];
}

export async function countOpenParkingRequests() {
  const supabase = createServiceSupabase();
  const { count } = await supabase
    .from("cjp_parking_requests")
    .select("id", { count: "exact", head: true })
    .in("status", ["requested", "in_review"]);
  return count ?? 0;
}

/**
 * De beginwaarden voor een aanvraag namens een school: de organisatie en de
 * actieve contactpersonen. Alleen voor het beheer, met de service role.
 */
export async function getAanvraagGegevens(organizationId: string) {
  const supabase = createServiceSupabase();
  const [{ data: organisatie }, { data: leden }, { data: open }] = await Promise.all([
    supabase
      .from("organizations")
      .select("id, name, city, cjp_school_number, contact_email, phone")
      .eq("id", organizationId)
      .maybeSingle(),
    supabase
      .from("organization_members")
      .select("created_at, profiles!organization_members_user_id_fkey(full_name, email, phone, cjp_school_number)")
      .eq("organization_id", organizationId)
      .eq("status", "active")
      .order("created_at", { ascending: true }),
    supabase
      .from("cjp_parking_requests")
      .select("id, amount_cents, status, created_at")
      .eq("organization_id", organizationId)
      .in("status", ["requested", "in_review"])
      .limit(1),
  ]);

  if (!organisatie) return null;

  const contacten = ((leden ?? []) as unknown as {
    profiles: { full_name: string | null; email: string | null; phone: string | null; cjp_school_number: string | null } | null;
  }[])
    .map((lid) => lid.profiles)
    .filter((profiel): profiel is NonNullable<typeof profiel> => profiel !== null);

  return {
    organisatie: organisatie as {
      id: string;
      name: string;
      city: string | null;
      cjp_school_number: string | null;
      contact_email: string | null;
      phone: string | null;
    },
    contacten,
    openAanvraag: (open ?? [])[0] ?? null,
  };
}

export type AdminLedgerRegel = CjpCreditLedgerRow & {
  /** Bij een afboeking: wat er al van is teruggeboekt. */
  teruggeboekt_cents: number;
  /** E-mailadres van wie de regel invoerde, als dat bekend is. */
  invoerder: string | null;
};

/**
 * Het volledige grootboek van een locatie voor de beheerder, nieuwste eerst,
 * met het saldo na elke regel, wat er van elke afboeking al is teruggeboekt
 * en wie de regel invoerde. Met de service role; de pagina roept eerst
 * requireAdmin() aan.
 */
export async function getCreditLedgerForAdmin(organizationId: string, aantal = 100) {
  const limiet = Math.min(Math.max(1, Math.floor(aantal) || 100), HISTORIE_MAX);
  const supabase = createServiceSupabase();
  const [{ data }, { data: terug }, { count }] = await Promise.all([
    supabase
      .from("cjp_credit_ledger")
      .select("*")
      .eq("organization_id", organizationId)
      .order("occurred_at", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limiet),
    supabase
      .from("cjp_credit_transactions")
      .select("reverses_transaction_id, amount_cents")
      .eq("organization_id", organizationId)
      .eq("type", "refund"),
    supabase
      .from("cjp_credit_transactions")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId),
  ]);

  const perAfboeking = new Map<string, number>();
  for (const r of (terug ?? []) as { reverses_transaction_id: string | null; amount_cents: number }[]) {
    if (!r.reverses_transaction_id) continue;
    perAfboeking.set(r.reverses_transaction_id, (perAfboeking.get(r.reverses_transaction_id) ?? 0) + r.amount_cents);
  }

  const rijen = (data ?? []) as CjpCreditLedgerRow[];
  const ids = [...new Set(rijen.map((r) => r.created_by).filter((v): v is string => Boolean(v)))];
  const { data: profielen } = ids.length
    ? await supabase.from("profiles").select("id, email").in("id", ids)
    : { data: [] };
  const mail = new Map(((profielen ?? []) as { id: string; email: string | null }[]).map((p) => [p.id, p.email]));

  return {
    totaal: count ?? rijen.length,
    rijen: rijen.map<AdminLedgerRegel>((r) => ({
      ...r,
      teruggeboekt_cents: perAfboeking.get(r.id) ?? 0,
      invoerder: r.created_by ? (mail.get(r.created_by) ?? null) : null,
    })),
  };
}
