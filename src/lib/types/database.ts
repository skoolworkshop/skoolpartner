/**
 * Handgeschreven databasetypes.
 *
 * Zodra het Supabase-project draait kun je deze laten hergenereren met:
 *   npx supabase gen types typescript --project-id <ref> > src/lib/types/database.ts
 * De domeintypes in src/lib/types/domain.ts blijven dan gewoon werken.
 */

export type Json = string | number | boolean | null | { [key: string]: Json } | Json[];

export type OrganizationKind = "school" | "bedrijf" | "vereniging" | "gemeente" | "overig";
export type OrganizationStatus = "active" | "blocked" | "archived";
export type MembershipRole = "beheerder" | "lid";
export type MembershipStatus = "pending" | "active" | "rejected" | "removed";
export type MembershipSource = "invite" | "domain_match" | "self_request" | "admin_manual" | "import";
export type BookingStatus = "concept" | "confirmed" | "completed" | "cancelled";
/**
 * Spiegelt de enum booking_origin in de database.
 *
 * De waarde "hubspot" staat er nog in omdat een enumwaarde in Postgres niet
 * zonder meer te verwijderen is en er historische rijen aan kunnen hangen.
 * SkoolPartner maakt er zelf geen boekingen meer mee aan; zie de smallere
 * union in src/lib/bookings/ingest.ts.
 */
export type BookingOrigin = "email_parser" | "admin_manual" | "import" | "hubspot";
export type SourceMatchStatus = "pending" | "matched" | "needs_review" | "rejected" | "ignored";
export type InvoiceState =
  | "draft" | "open" | "pending_payment" | "late" | "paid"
  | "partially_paid" | "uncollectible" | "reminded" | "unknown";
export type LoyaltyTransactionType =
  | "earn_workshop" | "earn_review" | "welcome_bonus" | "manual_adjustment"
  | "redemption_reserve" | "expiry" | "reversal" | "cjp_bonus"
  /** Overdracht naar het gezamenlijke schoolsaldo, altijd als paar (min bij de docent, plus bij de school). */
  | "transfer";
/** Van welk saldo een inwisselverzoek komt. */
export type RedemptionBron = "eigen" | "school";
export type CjpParkingStatus = "requested" | "in_review" | "confirmed" | "rejected";
export type CjpCreditType = "parking" | "spend" | "correction" | "refund";
export type LoyaltyTransactionStatus =
  | "pending" | "available" | "reserved" | "redeemed" | "expired" | "reversed" | "cancelled";
export type RedemptionStatus = "requested" | "approved" | "rejected" | "applied" | "cancelled";
/**
 * Spiegelt de enum integration_system in de database.
 *
 * "hubspot" blijft hier staan zolang de enumwaarde in Postgres bestaat en er
 * nog een rij in integration_sync_state aan hangt. De koppelingen die de
 * applicatie daadwerkelijk gebruikt staan in IntegrationName (src/lib/env.ts).
 */
export type IntegrationSystem = "gmail" | "moneybird" | "hubspot" | "supabase";
export type ThreadVisibility = "needs_review" | "auto_allowed" | "manual_allowed" | "blocked";
export type MessageDirection = "inbound" | "outbound";
export type ReviewStatus = "submitted" | "verified" | "rejected";
export type WebhookStatus = "received" | "processed" | "failed" | "ignored";
export type ResultStatus = "concept" | "published" | "expired";
export type ResultItemKind = "file" | "link";


export type ProfileRow = {
  id: string;
  email: string;
  full_name: string | null;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  job_title: string | null;
  cjp_school_number: string | null;
  has_cjp: boolean | null;
  is_admin: boolean;
  is_super_admin: boolean;
  is_blocked: boolean;
  marketing_opt_in: boolean;
  last_seen_at: string | null;
  deactivated_at: string | null;
  created_at: string;
  updated_at: string;
};

export type OrganizationRow = {
  id: string;
  name: string;
  slug: string;
  kind: OrganizationKind;
  status: OrganizationStatus;
  contact_email: string | null;
  phone: string | null;
  website: string | null;
  address_line: string | null;
  street: string | null;
  house_number: string | null;
  house_number_addition: string | null;
  postal_code: string | null;
  city: string | null;
  country: string;
  internal_notes: string | null;
  /** Alleen visueel. Zegt niets over toegang. */
  logo_url: string | null;
  logo_source: "handmatig" | "automatisch" | null;
  logo_checked_at: string | null;
  cjp_school_number: string | null;
  /** true = heeft een CJP-schoolnummer, false = heeft er geen, null = onbekend. */
  has_cjp: boolean | null;
  skoolpartner_enrolled_at: string | null;
  verified_at: string | null;
  verified_by: string | null;
  created_at: string;
  updated_at: string;
};

export type OrganizationDomainRow = {
  id: string;
  organization_id: string;
  domain: string;
  is_verified: boolean;
  verified_at: string | null;
  verified_by: string | null;
  created_at: string;
};

export type OrganizationMemberRow = {
  id: string;
  organization_id: string;
  user_id: string;
  role: MembershipRole;
  status: MembershipStatus;
  source: MembershipSource;
  invited_by: string | null;
  approved_by: string | null;
  approved_at: string | null;
  rejected_reason: string | null;
  /** Wat de aanvrager invulde over de organisatie. Pas overnemen na goedkeuring. */
  requested_details: RegistrationDetails | null;
  created_at: string;
  updated_at: string;
};

/** De organisatiegegevens zoals iemand ze bij registratie invulde. */
export type RegistrationDetails = {
  organization_name?: string;
  street?: string;
  house_number?: string;
  house_number_addition?: string;
  postal_code?: string;
  city?: string;
  phone?: string;
  job_title?: string;
  has_cjp?: boolean | null;
  cjp_school_number?: string;
};

export type OrganizationInviteRow = {
  id: string;
  organization_id: string;
  email: string;
  role: MembershipRole;
  token_hash: string;
  expires_at: string;
  accepted_at: string | null;
  accepted_by: string | null;
  revoked_at: string | null;
  created_by: string | null;
  created_at: string;
  /** Sinds migratie 061: bij het uitnodigen al bekende gegevens van de genodigde. */
  details?: Json;
};

export type OrganizationContactRow = {
  id: string;
  organization_id: string;
  email: string;
  full_name: string | null;
  user_id: string | null;
  is_verified: boolean;
  verified_at: string | null;
  verified_by: string | null;
  /** Historisch veld. Wordt niet meer gevuld; blijft staan voor bestaande data. */
  hubspot_contact_id: string | null;
  moneybird_contact_id: string | null;
  created_at: string;
  updated_at: string;
};

export type BookingRow = {
  id: string;
  organization_id: string;
  reference: string | null;
  /** Wanneer de boeking bij Skool Workshop tot stand kwam. Bepaalt of hij binnen de SkoolPartner-periode valt. */
  booked_at: string | null;
  workshop_name: string;
  workshop_count: number;
  minutes_per_workshop: number;
  qualifying_minutes: number;
  scheduled_date: string | null;
  start_time: string | null;
  end_time: string | null;
  location: string | null;
  participants: number | null;
  status: BookingStatus;
  origin: BookingOrigin;
  booking_source_id: string | null;
  contact_email: string | null;
  contact_name: string | null;
  /** Historisch veld. Wordt niet meer gevuld; blijft staan voor bestaande data. */
  hubspot_deal_id: string | null;
  notes: string | null;
  needs_review: boolean;
  review_reasons: string[];
  approved_by: string | null;
  approved_at: string | null;
  points_awarded: boolean;
  imported_from: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type BookingSourceRow = {
  id: string;
  channel: IntegrationSystem;
  external_message_id: string;
  external_thread_id: string | null;
  from_email: string | null;
  from_name: string | null;
  to_emails: string[];
  cc_emails: string[];
  subject: string | null;
  received_at: string | null;
  snippet: string | null;
  body_text: string | null;
  parser_version: string;
  parsed: Json;
  confidence: number;
  match_status: SourceMatchStatus;
  review_reasons: string[];
  suggested_organization_id: string | null;
  booking_id: string | null;
  processed_at: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ReviewRow = {
  id: string;
  organization_id: string;
  booking_id: string | null;
  submitted_by: string | null;
  platform: string;
  external_review_id: string | null;
  review_url: string | null;
  rating: number | null;
  body: string | null;
  status: ReviewStatus;
  verified_at: string | null;
  verified_by: string | null;
  rejected_reason: string | null;
  created_at: string;
  updated_at: string;
};

export type InvoiceRow = {
  id: string;
  organization_id: string | null;
  moneybird_invoice_id: string;
  moneybird_contact_id: string | null;
  invoice_number: string | null;
  reference: string | null;
  invoice_date: string | null;
  due_date: string | null;
  state: InvoiceState;
  currency: string;
  total_excl_cents: number;
  total_incl_cents: number;
  total_paid_cents: number;
  total_unpaid_cents: number;
  paid_at: string | null;
  fully_paid: boolean;
  public_view_expires_at: string | null;
  needs_review: boolean;
  review_reasons: string[];
  raw: Json;
  synced_at: string;
  created_at: string;
  updated_at: string;
};

export type InvoiceLineRow = {
  id: string;
  invoice_id: string;
  moneybird_line_id: string | null;
  position: number;
  description: string | null;
  amount: number | null;
  price_cents: number | null;
  total_cents: number | null;
  is_workshop_line: boolean;
  created_at: string;
};

export type BookingInvoiceRow = {
  id: string;
  booking_id: string;
  invoice_id: string;
  link_method: string;
  confidence: number;
  linked_by: string | null;
  created_at: string;
};

export type ExternalRecordMappingRow = {
  id: string;
  system: IntegrationSystem;
  entity_type: string;
  internal_table: string;
  internal_id: string;
  external_id: string;
  external_label: string | null;
  confidence: number;
  extra: Json;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type LoyaltyAccountRow = {
  id: string;
  organization_id: string;
  user_id: string | null;
  enrolled_at: string;
  enrolled_by: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type LoyaltyTransactionRow = {
  id: string;
  organization_id: string;
  user_id: string | null;
  account_id: string;
  type: LoyaltyTransactionType;
  status: LoyaltyTransactionStatus;
  points: number;
  point_value_cents_per_100: number;
  points_per_hour_at_time: number | null;
  qualifying_minutes: number | null;
  description: string;
  source: string;
  external_reference: string | null;
  booking_id: string | null;
  invoice_id: string | null;
  review_id: string | null;
  redemption_id: string | null;
  reverses_transaction_id: string | null;
  expires_at: string | null;
  available_at: string | null;
  created_by: string | null;
  reason: string | null;
  occurred_at: string;
  created_at: string;
  updated_at: string;
  /** Bij een overdracht naar het schoolsaldo: van welke docent de punten kwamen. */
  transfer_from_user_id: string | null;
};

export type LoyaltyTransactionEventRow = {
  id: string;
  transaction_id: string;
  from_status: LoyaltyTransactionStatus | null;
  to_status: LoyaltyTransactionStatus;
  reason: string | null;
  actor_id: string | null;
  created_at: string;
};

/** Het saldo van een schoollocatie. Eén rij per organisatie. */
export type LoyaltyBalanceRow = {
  organization_id: string;
  enrolled_at: string;
  is_active: boolean;
  available_points: number;
  pending_points: number;
  reserved_points: number;
  redeemed_points: number;
  expired_points: number;
  lifetime_earned_points: number;
  last_earned_at: string | null;
};

/**
 * Het saldo van één eigenaar binnen een schoollocatie: een docent (user_id),
 * of het gezamenlijke schoolsaldo (user_id leeg).
 */
export type LoyaltyOwnerBalanceRow = {
  organization_id: string;
  user_id: string | null;
  is_school: boolean;
  available_points: number;
  pending_points: number;
  reserved_points: number;
  redeemed_points: number;
  expired_points: number;
  lifetime_earned_points: number;
  transferred_in_points: number;
  transferred_out_points: number;
  last_earned_at: string | null;
};

export type RedemptionRequestRow = {
  id: string;
  organization_id: string;
  requested_by: string | null;
  points: number;
  value_cents: number;
  point_value_cents_per_100: number;
  booking_id: string | null;
  booking_reference: string | null;
  invoice_number: string | null;
  moneybird_invoice_id: string | null;
  note: string | null;
  status: RedemptionStatus;
  reserve_transaction_id: string | null;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  applied_at: string | null;
  applied_by: string | null;
  /** Van welk saldo de punten komen. */
  bron: RedemptionBron;
  created_at: string;
  updated_at: string;
};

export type MessageThreadRow = {
  id: string;
  organization_id: string | null;
  gmail_thread_id: string;
  subject: string | null;
  participant_emails: string[];
  visibility: ThreadVisibility;
  visibility_reason: string | null;
  matched_contact_id: string | null;
  allowlisted_by: string | null;
  allowlisted_at: string | null;
  last_message_at: string | null;
  message_count: number;
  booking_id: string | null;
  created_at: string;
  updated_at: string;
};

export type MessageRow = {
  id: string;
  thread_id: string;
  gmail_message_id: string;
  direction: MessageDirection;
  from_email: string | null;
  from_name: string | null;
  to_emails: string[];
  cc_emails: string[];
  subject: string | null;
  sent_at: string;
  snippet: string | null;
  body_text: string | null;
  body_html: string | null;
  has_attachments: boolean;
  attachment_meta: Json;
  sent_from_portal: boolean;
  sent_by: string | null;
  created_at: string;
};

export type OutboundMessageRow = {
  id: string;
  thread_id: string;
  organization_id: string;
  author_id: string | null;
  body_text: string;
  in_reply_to: string | null;
  status: string;
  attempts: number;
  last_error: string | null;
  gmail_message_id: string | null;
  idempotency_key: string;
  created_at: string;
  updated_at: string;
};

export type IntegrationSyncStateRow = {
  id: string;
  integration: IntegrationSystem;
  key: string;
  status: string;
  cursor: string | null;
  last_run_at: string | null;
  last_success_at: string | null;
  last_error_at: string | null;
  last_error: string | null;
  retry_count: number;
  items_processed: number;
  metadata: Json;
  created_at: string;
  updated_at: string;
};

export type IntegrationCredentialRow = {
  id: string;
  integration: IntegrationSystem;
  label: string;
  account_email: string | null;
  encrypted_payload: string;
  scopes: string[];
  expires_at: string | null;
  created_at: string;
  updated_at: string;
};

export type AppSettingRow = {
  key: string;
  value: Json;
  label: string;
  description: string | null;
  group_name: string;
  value_type: string;
  is_public: boolean;
  sort_order: number;
  updated_by: string | null;
  updated_at: string;
};

/* -------------------------------------------------------------------------- */
/* CJP-tegoed                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Een aanvraag om CJP-budget te parkeren.
 *
 * De velden school_name tot en met holder_phone zijn een momentopname van het
 * moment van aanvragen. Verandert de contactpersoon later, dan blijft hier
 * staan wie het destijds was.
 */
export type CjpParkingRequestRow = {
  id: string;
  organization_id: string;
  school_name: string;
  cjp_school_number: string;
  holder_name: string;
  holder_email: string;
  holder_phone: string | null;
  amount_cents: number;
  school_year: string;
  status: CjpParkingStatus;
  requested_by: string | null;
  requested_by_email: string | null;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  credit_transaction_id: string | null;
  bonus_transaction_id: string | null;
  notified_at: string | null;
  created_at: string;
  updated_at: string;
  /** Sinds migratie 046. Ontbreekt in rijen die de klant leest van vóór die migratie. */
  source?: "klantportaal" | "beheer";
  /** Waarvoor het tegoed bedoeld is (migratie 062). Zichtbaar voor de school. */
  purpose?: string | null;
  /** Alleen voor Skool Workshop; een klant kan deze kolom niet lezen. */
  internal_note?: string | null;
  /** Financiële administratie (migratie 057). Los van het bijschrijven van tegoed. */
  weborder_number?: string | null;
  holder_approved_at?: string | null;
  financial_status?: CjpFinancialStatus;
  received_at?: string | null;
  moneybird_invoice_number?: string | null;
};

export type CjpFinancialStatus = "aanvraag" | "weborder_goedgekeurd" | "ontvangen";

/** Het geldgrootboek. Positief is erbij, negatief is eraf. Nooit nul. */
export type CjpCreditTransactionRow = {
  id: string;
  organization_id: string;
  amount_cents: number;
  school_year: string;
  type: CjpCreditType;
  description: string;
  request_id: string | null;
  booking_id: string | null;
  invoice_number: string | null;
  external_reference: string | null;
  created_by: string | null;
  note: string | null;
  occurred_at: string;
  created_at: string;
  updated_at: string;
  /** Bij een terugboeking: de afboeking die zij terugdraait (migratie 057). */
  reverses_transaction_id?: string | null;
};

/**
 * Een inschrijfdag: een cultuurdag, CKV-dag, workshopdag of een dag bij een
 * zakelijke klant. audience bepaalt alleen de woorden op het scherm: bij een
 * school heet een groep een klas, bij een organisatie een team.
 */
export type EnrollmentAudience = "school" | "organisatie";
export type EnrollmentStatus = "concept" | "open" | "gesloten" | "afgerond";

export type EnrollmentEventRow = {
  id: string;
  organization_id: string;
  booking_id: string | null;
  name: string;
  event_date: string;
  location: string | null;
  audience: EnrollmentAudience;
  status: EnrollmentStatus;
  slug: string;
  /** Vorige links; die sturen door naar de huidige. */
  old_slugs?: string[];
  /** Ingetrokken links; die werken nooit meer. */
  revoked_slugs?: string[];
  opens_at: string | null;
  closes_at: string | null;
  allow_repeat: boolean;
  /**
   * Hoe een leerling zich bekendmaakt, nadat hij de gedeelde code van de dag
   * heeft ingevuld. 'code' is de standaard: de persoonlijke inschrijfcode van
   * de mentor. 'schoolmail' stuurt een cijfercode naar het adres dat de school
   * heeft aangeleverd. 'naam' is alleen de eigen naam opzoeken, en staat
   * standaard uit: een klasgenoot die jouw naam kent kan dan jouw keuzes doen.
   */
  access_mode: "code" | "schoolmail" | "naam";
  /**
   * De gedeelde toegangscode van deze dag. De school deelt hem samen met de
   * link. Hij geeft toegang tot de dag en bewijst niet wie iemand is.
   */
  shared_code: string | null;
  shared_code_active: boolean;
  shared_code_changed_at: string | null;
  contact_name: string | null;
  contact_email: string | null;
  purge_after: string | null;
  note: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

/** Een klas of een team. De naam is die van de school zelf: Groep 3/4, K3E. */
export type EnrollmentGroupRow = {
  id: string;
  event_id: string;
  name: string;
  position: number;
  created_at: string;
};

export type EnrollmentRoundKind = "workshop" | "pauze";

export type EnrollmentRoundRow = {
  id: string;
  event_id: string;
  position: number;
  label: string;
  starts_at: string;
  ends_at: string;
  /** Een pauze staat wel op het rooster, maar er valt niets te kiezen. */
  kind: EnrollmentRoundKind;
  created_at: string;
};

/** Een workshop hoort bij de dag. Wat er in een ronde draait is een uitvoering. */
export type EnrollmentWorkshopRow = {
  id: string;
  event_id: string;
  name: string;
  default_capacity: number;
  position: number;
  /**
   * Wat een leerling vooraf moet regelen. De links moeten naar de officiele
   * winkels wijzen; de database weigert iets anders.
   */
  app_required: boolean;
  app_name: string | null;
  app_android_url: string | null;
  app_ios_url: string | null;
  app_web_url: string | null;
  app_instructions: string | null;
  materials: string | null;
  created_at: string;
  updated_at: string;
};

/**
 * Een uitvoering: deze workshop, in deze ronde. Dit is wat een leerling kiest,
 * en waar de capaciteit aan hangt. Twee uitvoeringen van dezelfde workshop in
 * dezelfde ronde krijgen elk een eigen label, bijvoorbeeld Groep A en Groep B.
 */
export type EnrollmentSessionRow = {
  id: string;
  event_id: string;
  workshop_id: string;
  round_id: string;
  label: string | null;
  capacity: number;
  room: string | null;
  teacher: string | null;
  is_active: boolean;
  position: number;
  created_at: string;
  updated_at: string;
};

/** Welke klassen in een uitvoering mogen. Geen enkele rij betekent: allemaal. */
export type EnrollmentSessionGroupRow = {
  session_id: string;
  group_id: string;
  event_id: string;
  created_at: string;
};

/**
 * search_key en flat_key komen uit src/lib/inschrijving/naam.ts. Daarmee
 * wordt "lissa v/d velde" dezelfde persoon als "Lissa van der Velde".
 */
export type EnrollmentParticipantRow = {
  id: string;
  event_id: string;
  group_id: string;
  display_name: string;
  search_key: string;
  flat_key: string;
  email: string | null;
  /** Doet niet mee: wordt niet ingedeeld en telt niet mee in de controles. */
  exempt: boolean;
  /** Het bewijs dat de deelnemer zelf achter het scherm zit. Nooit tonen. */
  claim_token: string;
  /**
   * De persoonlijke inschrijfcode. Staat op de uitdeellijst van de mentor en
   * verder nergens: niet in de klassenlijst met de indeling, niet in de mail
   * naar de klant en niet in de klantomgeving.
   */
  access_code: string;
  /**
   * Het leerjaar zoals de school het aanlevert. Nooit hetzelfde als de klas:
   * een school met negentien klassen heeft vaak maar twee leerjaren.
   */
  year_level: string | null;
  /**
   * Het adres waarmee deze inschrijving is bevestigd. Altijd het adres dat de
   * school heeft aangeleverd, nooit een adres dat iemand zelf intypt.
   */
  claim_email: string | null;
  /** Door de leerling zelf opgegeven, voor de bevestiging. Geeft nergens toegang toe. */
  contact_email?: string | null;
  claimed_at: string | null;
  confirmation_sent_at: string | null;
  created_at: string;
  updated_at: string;
};

/** Een eenmalige verificatiecode per mail. Alleen de versleutelde vorm. */
export type EnrollmentVerificationRow = {
  id: string;
  participant_id: string;
  code_hash: string;
  sent_to: string;
  expires_at: string;
  attempts: number;
  used_at: string | null;
  created_at: string;
};

/** De pogingenteller. Telt op een versleuteld kenmerk, nooit op een adres. */
export type EnrollmentAttemptRow = {
  event_id: string;
  bucket: string;
  window_start: string;
  aantal: number;
  updated_at: string;
};

/** Een keuze per ronde. Opnieuw kiezen wijzigt deze rij, het voegt niets toe. */
export type EnrollmentChoiceSource = "deelnemer" | "automatisch" | "beheer";

export type EnrollmentChoiceRow = {
  id: string;
  participant_id: string;
  round_id: string;
  session_id: string;
  source: EnrollmentChoiceSource;
  created_at: string;
  updated_at: string;
};

/** Tijdelijke toegang voor de school. Alleen de versleutelde vorm staat erin. */
export type EnrollmentAccessRow = {
  id: string;
  event_id: string;
  label: string;
  token_hash: string;
  code_hash: string;
  expires_at: string;
  revoked_at: string | null;
  last_seen_at: string | null;
  created_by: string | null;
  created_at: string;
};

/** Een presentielink per workshopindeling. Het token staat er alleen gehasht en versleuteld in. */
export type EnrollmentAttendanceLinkRow = {
  id: string;
  event_id: string;
  workshop_id: string;
  label_key: string;
  token_hash: string;
  token_secret: string;
  expires_at: string;
  revoked_at: string | null;
  last_seen_at: string | null;
  created_by: string | null;
  created_at: string;
};

export type EnrollmentAttendanceStatus = "aanwezig" | "afwezig";
export type EnrollmentAttendanceVia = "link" | "beheer" | "portaal";

/** De centrale aanwezigheid: één rij per leerling per ronde. Geen rij is niet afgetekend. */
export type EnrollmentAttendanceRow = {
  participant_id: string;
  round_id: string;
  session_id: string;
  status: EnrollmentAttendanceStatus;
  version: number;
  via: EnrollmentAttendanceVia;
  link_id: string | null;
  profile_id: string | null;
  updated_at: string;
};

export type EnrollmentAttendanceLogRow = {
  id: number;
  event_id: string;
  participant_id: string;
  round_id: string;
  old_status: EnrollmentAttendanceStatus | null;
  new_status: EnrollmentAttendanceStatus | null;
  via: EnrollmentAttendanceVia;
  link_id: string | null;
  profile_id: string | null;
  created_at: string;
};

/** Logboek: welke lijsten zijn wanneer naar wie gestuurd. */
export type EnrollmentDeliveryRow = {
  id: string;
  event_id: string;
  to_email: string;
  to_name: string | null;
  formats: string[];
  note: string | null;
  message_id: string | null;
  sent_by: string | null;
  sent_at: string;
};

/** Altijd berekend uit de keuzes, nooit uit een losse teller. */
export type EnrollmentSessionOccupancyRow = {
  session_id: string;
  event_id: string;
  round_id: string;
  workshop_id: string;
  workshop_name: string;
  label: string | null;
  capacity: number;
  is_active: boolean;
  bezet: number;
  vrij: number;
};

/** Altijd berekend uit het grootboek, nooit uit een losse kolom. */
/** Eén regel uit het CJP-grootboek, met het saldo na die regel over het hele grootboek. */
export type CjpCreditLedgerRow = {
  id: string;
  organization_id: string;
  amount_cents: number;
  type: string;
  description: string;
  request_id: string | null;
  booking_id: string | null;
  invoice_number: string | null;
  note: string | null;
  school_year: string;
  occurred_at: string;
  created_at: string;
  saldo_na_cents: number;
  booking_workshop_name: string | null;
  booking_scheduled_date: string | null;
  booking_reference: string | null;
  /** Sinds migratie 057. */
  reverses_transaction_id?: string | null;
  created_by?: string | null;
};

export type CjpCreditBalanceRow = {
  organization_id: string;
  available_cents: number;
  added_cents: number;
  spent_cents: number;
  last_movement_at: string | null;
};

export type AuditLogRow = {
  id: string;
  actor_id: string | null;
  actor_email: string | null;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  organization_id: string | null;
  before_state: Json;
  after_state: Json;
  reason: string | null;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
};

export type WebhookEventRow = {
  id: string;
  provider: IntegrationSystem;
  external_event_id: string;
  event_type: string | null;
  payload: Json;
  status: WebhookStatus;
  error: string | null;
  attempts: number;
  received_at: string;
  processed_at: string | null;
};

export type WorkshopResultRow = {
  id: string;
  organization_id: string;
  booking_id: string | null;
  title: string;
  description: string | null;
  status: ResultStatus;
  published_at: string | null;
  expires_at: string | null;
  purge_at: string | null;
  notified_at: string | null;
  notified_email: string | null;
  notify_error: string | null;
  files_removed_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type WorkshopResultFileRow = {
  id: string;
  result_id: string;
  kind: ResultItemKind;
  storage_path: string | null;
  external_url: string | null;
  file_name: string;
  description: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  position: number;
  removed_at: string | null;
  created_by: string | null;
  created_at: string;
};

type TableDef<Row> = {
  Row: Row;
  Insert: Partial<Row>;
  Update: Partial<Row>;
  Relationships: [];
};

type ViewDef<Row> = {
  Row: Row;
  Relationships: [];
};

export type Database = {
  public: {
    Tables: {
      profiles: TableDef<ProfileRow>;
      organizations: TableDef<OrganizationRow>;
      organization_domains: TableDef<OrganizationDomainRow>;
      organization_members: TableDef<OrganizationMemberRow>;
      organization_invites: TableDef<OrganizationInviteRow>;
      organization_contacts: TableDef<OrganizationContactRow>;
      public_email_domains: TableDef<{ domain: string }>;
      bookings: TableDef<BookingRow>;
      booking_sources: TableDef<BookingSourceRow>;
      reviews: TableDef<ReviewRow>;
      invoices: TableDef<InvoiceRow>;
      invoice_lines: TableDef<InvoiceLineRow>;
      booking_invoices: TableDef<BookingInvoiceRow>;
      external_record_mappings: TableDef<ExternalRecordMappingRow>;
      loyalty_accounts: TableDef<LoyaltyAccountRow>;
      loyalty_transactions: TableDef<LoyaltyTransactionRow>;
      loyalty_transaction_events: TableDef<LoyaltyTransactionEventRow>;
      redemption_requests: TableDef<RedemptionRequestRow>;
      message_threads: TableDef<MessageThreadRow>;
      messages: TableDef<MessageRow>;
      outbound_messages: TableDef<OutboundMessageRow>;
      integration_sync_state: TableDef<IntegrationSyncStateRow>;
      integration_credentials: TableDef<IntegrationCredentialRow>;
      app_settings: TableDef<AppSettingRow>;
      audit_logs: TableDef<AuditLogRow>;
      webhook_events: TableDef<WebhookEventRow>;
      workshop_results: TableDef<WorkshopResultRow>;
      workshop_result_files: TableDef<WorkshopResultFileRow>;
      cjp_parking_requests: TableDef<CjpParkingRequestRow>;
      cjp_credit_transactions: TableDef<CjpCreditTransactionRow>;
      enrollment_events: TableDef<EnrollmentEventRow>;
      enrollment_groups: TableDef<EnrollmentGroupRow>;
      enrollment_rounds: TableDef<EnrollmentRoundRow>;
      enrollment_workshops: TableDef<EnrollmentWorkshopRow>;
      enrollment_sessions: TableDef<EnrollmentSessionRow>;
      enrollment_session_groups: TableDef<EnrollmentSessionGroupRow>;
      enrollment_participants: TableDef<EnrollmentParticipantRow>;
      enrollment_verifications: TableDef<EnrollmentVerificationRow>;
      enrollment_attempts: TableDef<EnrollmentAttemptRow>;
      enrollment_choices: TableDef<EnrollmentChoiceRow>;
      enrollment_access: TableDef<EnrollmentAccessRow>;
      enrollment_deliveries: TableDef<EnrollmentDeliveryRow>;
      enrollment_attendance_links: TableDef<EnrollmentAttendanceLinkRow>;
      enrollment_attendance: TableDef<EnrollmentAttendanceRow>;
      enrollment_attendance_log: TableDef<EnrollmentAttendanceLogRow>;
    };
    Views: {
      loyalty_balances: ViewDef<LoyaltyBalanceRow>;
      loyalty_owner_balances: ViewDef<LoyaltyOwnerBalanceRow>;
      cjp_credit_balances: ViewDef<CjpCreditBalanceRow>;
      cjp_credit_ledger: ViewDef<CjpCreditLedgerRow>;
      enrollment_session_occupancy: ViewDef<EnrollmentSessionOccupancyRow>;
    };
    Functions: {
      enrollment_attendance_set: {
        Args: {
          p_participant: string;
          p_session: string;
          p_status: EnrollmentAttendanceStatus | null;
          p_expected: EnrollmentAttendanceStatus | "leeg";
          p_via: EnrollmentAttendanceVia;
          p_link?: string | null;
          p_profile?: string | null;
        };
        Returns: { resultaat: "ok" | "conflict" | "niet_in_workshop" | "onbekend"; huidige: string | null }[];
      };
      enrollment_attendance_rest: {
        Args: {
          p_session: string;
          p_via: EnrollmentAttendanceVia;
          p_link?: string | null;
          p_profile?: string | null;
        };
        Returns: { aantal: number }[];
      };
      enrollment_choose: {
        Args: {
          p_participant: string;
          p_session: string;
          p_source?: EnrollmentChoiceSource;
        };
        Returns: EnrollmentChoiceRow;
      };
      /** Eén poging tellen. Geeft false zodra het er te veel worden. */
      enrollment_poging: {
        Args: {
          p_event: string;
          p_bucket: string;
          p_max: number;
          p_seconden: number;
        };
        Returns: boolean;
      };
      request_redemption: {
        Args: {
          p_org: string;
          p_points: number;
          p_booking_id?: string | null;
          p_booking_reference?: string | null;
          p_note?: string | null;
          /** Van welk saldo: het eigen saldo of het gezamenlijke schoolsaldo. */
          p_bron?: RedemptionBron;
        };
        Returns: RedemptionRequestRow;
      };
      cancel_redemption: {
        Args: { p_request: string; p_reason?: string | null };
        Returns: RedemptionRequestRow;
      };
      release_points_for_invoice: { Args: { p_invoice: string }; Returns: number };
      expire_loyalty_points: { Args: Record<string, never>; Returns: number };
      ensure_loyalty_account: { Args: { p_org: string; p_actor?: string | null }; Returns: string };
      loyalty_available_points: { Args: { p_org: string }; Returns: number };
      loyalty_owner_points: { Args: { p_org: string; p_user: string | null }; Returns: number };
      loyalty_transfer_to_school: {
        Args: { p_org: string; p_user: string; p_reason?: string | null; p_actor?: string | null };
        Returns: number;
      };
      is_admin: { Args: { p_user?: string }; Returns: boolean };
      confirm_cjp_parking: {
        Args: { p_request: string; p_actor?: string | null; p_note?: string | null };
        Returns: CjpParkingRequestRow;
      };
      spend_cjp_credit: {
        Args: {
          p_org: string;
          p_amount_cents: number;
          p_booking?: string | null;
          p_invoice_number?: string | null;
          p_actor?: string | null;
          p_note?: string | null;
        };
        Returns: CjpCreditTransactionRow;
      };
      correct_cjp_credit: {
        Args: { p_org: string; p_amount_cents: number; p_reason: string; p_actor: string | null; p_key: string };
        Returns: CjpCreditTransactionRow;
      };
      refund_cjp_credit: {
        Args: { p_transaction: string; p_amount_cents: number; p_reason: string; p_actor: string | null; p_key: string };
        Returns: CjpCreditTransactionRow;
      };
      wijzig_cjp_aanvraag: {
        Args: {
          p_request: string;
          p_amount_cents: number;
          p_school_name: string;
          p_cjp_school_number: string;
          p_holder_name: string;
          p_holder_email: string;
          p_holder_phone: string | null;
        };
        Returns: CjpParkingRequestRow;
      };
      verwijder_cjp_aanvraag: {
        Args: { p_request: string };
        Returns: CjpParkingRequestRow;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
