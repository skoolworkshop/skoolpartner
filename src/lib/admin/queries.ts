import "server-only";

import { createServiceSupabase } from "@/lib/supabase/server";

/**
 * Adminqueries draaien met de service role en omzeilen daarmee RLS.
 * Elke pagina die deze functies gebruikt, roept eerst requireAdmin() aan.
 */

export async function getAdminOverview() {
  const supabase = createServiceSupabase();

  const [
    reviewQueue,
    pendingMembers,
    openRedemptions,
    bookingsNeedingReview,
    organizations,
    users,
  ] = await Promise.all([
    supabase
      .from("booking_sources")
      .select("id", { count: "exact", head: true })
      .eq("match_status", "needs_review"),
    supabase
      .from("organization_members")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending"),
    supabase
      .from("redemption_requests")
      .select("id", { count: "exact", head: true })
      .in("status", ["requested", "approved"]),
    supabase.from("bookings").select("id", { count: "exact", head: true }).eq("needs_review", true),
    supabase.from("organizations").select("id", { count: "exact", head: true }).eq("status", "active"),
    // Alleen klanten: beheerders van Skool Workshop tellen niet mee als gebruiker.
    supabase.from("profiles").select("id", { count: "exact", head: true }).eq("is_admin", false),
  ]);

  // Tweede ronde: de totalen die de beheerder in één oogopslag wil zien.
  // Facturen staan niet in het beheer: die ziet alleen de klant, in zijn eigen portaal.
  const [bookings, threadsNeedingReview, cjpRequests, cjpBalances] = await Promise.all([
    supabase.from("bookings").select("id", { count: "exact", head: true }),
    supabase
      .from("message_threads")
      .select("id", { count: "exact", head: true })
      .eq("visibility", "needs_review"),
    supabase
      .from("cjp_parking_requests")
      .select("id", { count: "exact", head: true })
      .in("status", ["requested", "in_review"]),
    // Het geparkeerde tegoed dat nog niet is gebruikt. Euro's, geen punten.
    supabase.from("cjp_credit_balances").select("available_cents").gt("available_cents", 0).limit(1000),
  ]);

  const creditRows = (cjpBalances.data ?? []) as { available_cents: number }[];

  return {
    reviewQueue: reviewQueue.count ?? 0,
    pendingMembers: pendingMembers.count ?? 0,
    openRedemptions: openRedemptions.count ?? 0,
    bookingsNeedingReview: bookingsNeedingReview.count ?? 0,
    organizations: organizations.count ?? 0,
    users: users.count ?? 0,
    bookings: bookings.count ?? 0,
    threadsNeedingReview: threadsNeedingReview.count ?? 0,
    openCjpRequests: cjpRequests.count ?? 0,
    cjpCreditCents: creditRows.reduce((sum, row) => sum + (row.available_cents ?? 0), 0),
  };
}

/**
 * Wat er de komende tijd gebeurt, voor het beheerdashboard: de eerstvolgende
 * bevestigde workshops van alle klanten.
 */
export async function getKomendeWorkshops(limit = 5) {
  const supabase = createServiceSupabase();
  const vandaag = new Date().toISOString().slice(0, 10);
  const { data } = await supabase
    .from("bookings")
    .select("id, workshop_name, scheduled_date, workshop_count, organization_id, organizations ( name )")
    .eq("status", "confirmed")
    .gte("scheduled_date", vandaag)
    .order("scheduled_date", { ascending: true })
    .limit(limit);
  return (data ?? []) as unknown as {
    id: string;
    workshop_name: string;
    scheduled_date: string | null;
    workshop_count: number | null;
    organization_id: string;
    organizations: { name: string } | null;
  }[];
}

export async function getReviewQueue() {
  const supabase = createServiceSupabase();
  const { data } = await supabase
    .from("booking_sources")
    .select("*")
    // "pending" wacht tot de school zich aanmeldt; dat hoeft niemand na te lopen.
    .eq("match_status", "needs_review")
    .order("received_at", { ascending: false })
    .limit(100);
  return data ?? [];
}

export async function getBookingSource(id: string) {
  const supabase = createServiceSupabase();
  const { data } = await supabase.from("booking_sources").select("*").eq("id", id).maybeSingle();
  return data;
}

/** Scholen die zich zelf hebben aangemeld en nog gekoppeld moeten worden. */
export async function listUnverifiedOrganizations() {
  const supabase = createServiceSupabase();
  const { data } = await supabase
    .from("organizations")
    .select("*")
    .is("verified_at", null)
    .order("created_at", { ascending: false })
    .limit(50);
  return data ?? [];
}

export async function listOrganizations(query?: string) {
  const supabase = createServiceSupabase();
  let request = supabase
    .from("organizations")
    .select("*")
    .order("name")
    .limit(200);
  if (query && query.trim().length >= 2) {
    request = request.ilike("name", `%${query.trim()}%`);
  }
  const { data } = await request;
  return data ?? [];
}

export async function getOrganizationDetail(id: string) {
  const supabase = createServiceSupabase();

  const [
    organization,
    members,
    domains,
    contacts,
    balances,
    bookings,
    invoices,
    threads,
    moneybirdContacts,
    ownerBalances,
  ] = await Promise.all([
    supabase.from("organizations").select("*").eq("id", id).maybeSingle(),
    supabase
      .from("organization_members")
      .select("*, profiles!organization_members_user_id_fkey(id, email, full_name, first_name, last_name, is_admin, is_blocked)")
      .eq("organization_id", id)
      .order("created_at"),
    supabase.from("organization_domains").select("*").eq("organization_id", id).order("domain"),
    supabase.from("organization_contacts").select("*").eq("organization_id", id).order("email"),
    supabase.from("loyalty_balances").select("*").eq("organization_id", id),
    supabase
      .from("bookings")
      .select("*")
      .eq("organization_id", id)
      .order("scheduled_date", { ascending: false })
      .limit(100),
    supabase
      .from("invoices")
      .select("*")
      .eq("organization_id", id)
      .order("invoice_date", { ascending: false })
      .limit(100),
    supabase
      .from("message_threads")
      .select("id, subject, visibility, message_count, last_message_at")
      .eq("organization_id", id)
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .limit(25),
    // De koppeling met Moneybird. Hierop bepalen wij bij welke klant een
    // factuur hoort, dus die moet zichtbaar zijn.
    supabase
      .from("external_record_mappings")
      .select("external_id, external_label, created_at")
      .eq("system", "moneybird")
      .eq("entity_type", "contact")
      .eq("internal_id", id)
      .order("created_at"),
    // SkoolPoints per eigenaar: elke docent apart en het gezamenlijke schoolsaldo.
    supabase
      .from("loyalty_owner_balances")
      .select("*")
      .eq("organization_id", id),
  ]);

  if (!organization.data) return null;

  // Uitnodigingen die nog niet zijn gebruikt of ingetrokken: wie moet nog
  // activeren, en bij wie is de link verlopen.
  const { data: openUitnodigingen } = await supabase
    .from("organization_invites")
    .select("id, email, created_at, expires_at, details")
    .eq("organization_id", id)
    .is("accepted_at", null)
    .is("revoked_at", null)
    .order("created_at", { ascending: false })
    .limit(50);

  // Namen bij de persoonlijke saldi, ook van wie er niet meer werkt.
  const eigenaarIds = (ownerBalances.data ?? [])
    .map((rij) => rij.user_id)
    .filter((waarde): waarde is string => Boolean(waarde));
  const { data: eigenaarProfielen } = eigenaarIds.length
    ? await supabase.from("profiles").select("id, email, full_name").in("id", eigenaarIds)
    : { data: [] as { id: string; email: string; full_name: string | null }[] };
  const profielPerId = new Map((eigenaarProfielen ?? []).map((profiel) => [profiel.id, profiel]));

  return {
    organization: organization.data,
    members: members.data ?? [],
    openUitnodigingen: (openUitnodigingen ?? []) as {
      id: string;
      email: string;
      created_at: string;
      expires_at: string;
      details: unknown;
    }[],
    domains: domains.data ?? [],
    contacts: contacts.data ?? [],
    balances: balances.data ?? [],
    bookings: bookings.data ?? [],
    invoices: invoices.data ?? [],
    threads: threads.data ?? [],
    moneybirdContacts: moneybirdContacts.data ?? [],
    ownerBalances: (ownerBalances.data ?? []).map((rij) => ({
      ...rij,
      profiel: rij.user_id ? profielPerId.get(rij.user_id) ?? null : null,
    })),
  };
}

export async function listPendingMembers() {
  const supabase = createServiceSupabase();
  const { data } = await supabase
    .from("organization_members")
    .select("*, profiles!organization_members_user_id_fkey(email, full_name), organizations(name)")
    .eq("status", "pending")
    .order("created_at");
  return data ?? [];
}

/** Beheerders: die horen bij geen school, dus die staan bij Instellingen. */
export async function listAdmins() {
  const supabase = createServiceSupabase();
  const { data } = await supabase.from("profiles").select("*").eq("is_admin", true).order("full_name");
  return data ?? [];
}

/**
 * Klantaccounts die bij geen enkele organisatie horen, bijvoorbeeld na een
 * afgewezen aanvraag. Die zouden anders nergens meer te vinden zijn.
 */
export async function listAccountsZonderOrganisatie() {
  const supabase = createServiceSupabase();
  const [{ data: profielen }, { data: leden }] = await Promise.all([
    supabase.from("profiles").select("*").eq("is_admin", false).order("created_at", { ascending: false }).limit(500),
    supabase.from("organization_members").select("user_id").in("status", ["active", "pending"]),
  ]);
  const metOrganisatie = new Set((leden ?? []).map((rij) => rij.user_id));
  return (profielen ?? []).filter((profiel) => !metOrganisatie.has(profiel.id));
}

export async function listUsers(query?: string) {
  const supabase = createServiceSupabase();
  const { data } = await supabase.from("profiles").select("*").order("created_at", { ascending: false }).limit(200);
  const rows = data ?? [];
  const term = query?.trim().toLocaleLowerCase("nl-NL");
  if (!term || term.length < 2) return rows;
  return rows.filter((row) =>
    [row.email, row.full_name, row.first_name, row.last_name]
      .filter(Boolean)
      .some((value) => String(value).toLocaleLowerCase("nl-NL").includes(term))
  );
}

export async function listBookings(filter?: "review" | "all") {
  const supabase = createServiceSupabase();
  let request = supabase
    .from("bookings")
    .select("*, organizations(name)")
    .order("scheduled_date", { ascending: false })
    .limit(150);
  if (filter === "review") request = request.eq("needs_review", true);
  const { data } = await request;
  return data ?? [];
}

/** Alle e-mailgesprekken, ook die nog geen organisatie hebben. */
export async function listMessageThreads(options?: { filter?: "review" | "all" }) {
  const supabase = createServiceSupabase();
  let request = supabase
    .from("message_threads")
    .select("*, organizations(name)")
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .limit(150);

  if (options?.filter === "review") request = request.eq("visibility", "needs_review");

  const { data } = await request;
  return data ?? [];
}

export async function getMessageThreadForAdmin(id: string) {
  const supabase = createServiceSupabase();
  const { data: thread } = await supabase
    .from("message_threads")
    .select("*, organizations(id, name)")
    .eq("id", id)
    .maybeSingle();
  if (!thread) return null;

  const { data: messages } = await supabase
    .from("messages")
    .select("*")
    .eq("thread_id", id)
    .order("sent_at", { ascending: true });

  return { thread, messages: messages ?? [] };
}

export async function listLoyaltyTransactions(organizationId?: string) {
  const supabase = createServiceSupabase();
  let request = supabase
    .from("loyalty_transactions")
    .select("*, organizations(name), profiles!loyalty_transactions_user_id_fkey(email, full_name)")
    .order("created_at", { ascending: false })
    .limit(150);
  if (organizationId) request = request.eq("organization_id", organizationId);
  const { data } = await request;
  return data ?? [];
}

/**
 * Alle inwisselverzoeken, met alles wat de beheerder nodig heeft om te
 * beoordelen en om het achteraf te kunnen aantonen: klant, organisatie,
 * boeking, workshopdatum, punten, euro's, aanvraagdatum, status en de
 * gekoppelde factuur.
 */
export async function listRedemptions() {
  const supabase = createServiceSupabase();
  const { data } = await supabase
    .from("redemption_requests")
    .select(
      "*, organizations(name), profiles!redemption_requests_requested_by_fkey(email, full_name), bookings(workshop_name, scheduled_date, reference)"
    )
    .order("created_at", { ascending: false })
    .limit(150);
  return data ?? [];
}

export async function listAuditLogs(limit = 200) {
  const supabase = createServiceSupabase();
  const { data } = await supabase
    .from("audit_logs")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);
  return data ?? [];
}

export async function listSettings() {
  const supabase = createServiceSupabase();
  const { data } = await supabase
    .from("app_settings")
    .select("*")
    .order("group_name")
    .order("sort_order");
  return data ?? [];
}
