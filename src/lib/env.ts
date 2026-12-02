/**
 * Centrale plek voor alle environment variables.
 *
 * Regels:
 *  - Secrets staan NOOIT in de code en worden nooit naar de client gestuurd.
 *  - Alles wat niet met NEXT_PUBLIC_ begint, is uitsluitend server-side leesbaar.
 *  - Ontbrekende integratiecredentials blokkeren de applicatie niet. De
 *    betreffende integratie draait dan in mockmodus en dat is zichtbaar in
 *    Admin > Integraties.
 */

function optional(name: string): string | null {
  const value = process.env[name];
  if (!value || value.trim() === "") return null;
  return value.trim();
}

/**
 * Een publieke waarde opschonen, met een standaard als hij ontbreekt.
 *
 * LET OP: de waarde zelf moet hieronder als letterlijke
 * process.env.NEXT_PUBLIC_... worden meegegeven. Next.js zet alleen zulke
 * letterlijke verwijzingen in de code die naar de browser gaat. Met
 * process.env[naam] bleef de waarde in de browser leeg; daardoor werkte het
 * uploaden van resultaten nooit (een lege Supabase-URL).
 */
function publicValue(value: string | undefined, fallback = ""): string {
  if (!value || value.trim() === "") return fallback;
  return value.trim();
}

export const publicEnv = {
  supabaseUrl: publicValue(process.env.NEXT_PUBLIC_SUPABASE_URL),
  supabaseAnonKey: publicValue(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
  siteUrl: publicValue(process.env.NEXT_PUBLIC_SITE_URL, "http://localhost:3000"),
  appName: publicValue(process.env.NEXT_PUBLIC_APP_NAME, "SkoolPartner"),
};

export const serverEnv = {
  supabaseServiceRoleKey: optional("SUPABASE_SERVICE_ROLE_KEY"),
  appEncryptionKey: optional("APP_ENCRYPTION_KEY"),
  cronSecret: optional("CRON_SECRET"),

  moneybird: {
    apiToken: optional("MONEYBIRD_API_TOKEN"),
    administrationId: optional("MONEYBIRD_ADMINISTRATION_ID"),
    /** Komt uit de aanmaakrespons van de webhook, veld "token". */
    webhookToken: optional("MONEYBIRD_WEBHOOK_TOKEN"),
    /**
     * Optioneel. Veld "secret" uit diezelfde respons. Is dit gevuld, dan
     * controleren wij bovenop de token ook de Moneybird-Signature van elke
     * webhook. Ontbreekt het, dan blijft de tokencontrole gewoon werken.
     */
    webhookSecret: optional("MONEYBIRD_WEBHOOK_SECRET"),
  },

  google: {
    clientId: optional("GOOGLE_CLIENT_ID"),
    clientSecret: optional("GOOGLE_CLIENT_SECRET"),
    redirectUri: optional("GOOGLE_REDIRECT_URI"),
    mailbox: optional("GMAIL_MAILBOX") ?? "boekingen@skoolworkshop.nl",
  },

  /** Forceer mockmodus, ook als er credentials aanwezig zijn. */
  forceMock: optional("INTEGRATIONS_FORCE_MOCK") === "true",

  /**
   * Staat de inschrijfpagina voor leerlingen aan?
   *
   * Zet PUBLIEKE_INSCHRIJVING op 'uit' en niemand komt op /inschrijven, ook
   * niet met een geldige link van een dag die open staat.
   */
  publiekeInschrijving: optional("PUBLIEKE_INSCHRIJVING")?.toLowerCase() ?? null,
};

/**
 * Mogen leerlingen zich nu inschrijven?
 *
 * IN PRODUCTIE STAAT HET UIT TOT JE HET AANZET
 *
 *   Vergeten een variabele in te vullen gebeurt, en bij deze knop is dat het
 *   verschil tussen "de leerlingen kunnen nog niet" en "de hele school staat
 *   er al op terwijl wij nog testen". Daarom is de veilige kant de
 *   standaardkant: ontbreekt de variabele in productie, dan blijft de pagina
 *   dicht. Je zet hem aan met PUBLIEKE_INSCHRIJVING=aan.
 *
 *   Lokaal werkt het andersom: daar hoef je niets in te vullen om te kunnen
 *   ontwikkelen en testen.
 */
export function publiekeInschrijvingAan(): boolean {
  const waarde = serverEnv.publiekeInschrijving;

  if (waarde === null || waarde === "") {
    return process.env.NODE_ENV !== "production";
  }

  return !["uit", "off", "false", "0", "nee"].includes(waarde);
}

export function isSupabaseConfigured(): boolean {
  return Boolean(publicEnv.supabaseUrl && publicEnv.supabaseAnonKey);
}

/**
 * Klopt de Supabase-configuratie, of staat er nog een voorbeeldwaarde?
 *
 * WAAROM DIT ERBIJ IS
 *
 *   Een .env.local die is overgeschreven met de voorbeeldregels uit
 *   .env.example is niet leeg, dus isSupabaseConfigured() zegt dan gewoon ja.
 *   De applicatie praat vervolgens tegen een adres dat niet bestaat, en wat je
 *   op het scherm ziet is "versturen is niet gelukt". Dat kost een avond
 *   zoeken. Deze controle vangt dat af en zegt precies wat er mis is.
 *
 *   Geeft null terug als alles in orde is, anders een zin die je zo aan de
 *   beheerder kunt tonen.
 */
export function supabaseConfigFout(): string | null {
  const url = publicEnv.supabaseUrl;
  const sleutel = publicEnv.supabaseAnonKey;

  if (!url) return "NEXT_PUBLIC_SUPABASE_URL ontbreekt in .env.local.";
  if (!sleutel) return "NEXT_PUBLIC_SUPABASE_ANON_KEY ontbreekt in .env.local.";

  // Het echte adres van een project, of een lokale Supabase.
  const echtAdres =
    /^https:\/\/[a-z0-9]{20}\.supabase\.co\/?$/.test(url) || /^http:\/\/(127\.0\.0\.1|localhost):\d+\/?$/.test(url);
  if (!echtAdres) {
    return "NEXT_PUBLIC_SUPABASE_URL is geen geldig Supabase-adres. Staat er nog een voorbeeldwaarde in .env.local?";
  }

  // Eerst het gevaarlijke geval: de geheime sleutel op de publieke plek. Die
  // zou met elke pagina mee de browser in gaan.
  if (sleutel.startsWith("sb_secret_") || sleutel.includes("service_role")) {
    return "In NEXT_PUBLIC_SUPABASE_ANON_KEY staat een geheime sleutel. Daar hoort de publieke sleutel te staan.";
  }

  // De publieke sleutel is sb_publishable_... (nieuw) of een JWT dat met eyJ
  // begint (oud). Alles daarbuiten is een voorbeeldwaarde of een typefout.
  const echteSleutel = sleutel.startsWith("sb_publishable_") || sleutel.startsWith("eyJ");
  if (!echteSleutel) {
    return "NEXT_PUBLIC_SUPABASE_ANON_KEY is geen geldige sleutel. Hij hoort met sb_publishable_ of met eyJ te beginnen.";
  }

  return null;
}

export function hasServiceRole(): boolean {
  return Boolean(serverEnv.supabaseServiceRoleKey);
}

/**
 * De koppelingen die SkoolPartner actief gebruikt.
 *
 * Bewust iets anders dan IntegrationSystem in types/database.ts: dat type
 * spiegelt de enum in de database, waar de waarde hubspot nog in staat omdat
 * daar historische rijen aan hangen. Deze lijst gaat over wat de applicatie
 * daadwerkelijk aanroept.
 */
export type IntegrationName = "moneybird" | "gmail";

export function integrationMode(name: IntegrationName): "live" | "mock" {
  if (serverEnv.forceMock) return "mock";
  switch (name) {
    case "moneybird":
      return serverEnv.moneybird.apiToken && serverEnv.moneybird.administrationId ? "live" : "mock";
    case "gmail":
      return serverEnv.google.clientId && serverEnv.google.clientSecret ? "live" : "mock";
  }
}

/** Welke variabelen ontbreken er nog per integratie. Gebruikt in Admin > Integraties. */
export function missingCredentials(name: IntegrationName): string[] {
  const missing: string[] = [];
  if (name === "moneybird") {
    if (!serverEnv.moneybird.apiToken) missing.push("MONEYBIRD_API_TOKEN");
    if (!serverEnv.moneybird.administrationId) missing.push("MONEYBIRD_ADMINISTRATION_ID");
    // De webhook heeft geen eigen variabele nodig: Moneybird ondertekent met
    // een signing secret, en de status staat in het webhookblok eronder.
  }
  if (name === "gmail") {
    if (!serverEnv.google.clientId) missing.push("GOOGLE_CLIENT_ID");
    if (!serverEnv.google.clientSecret) missing.push("GOOGLE_CLIENT_SECRET");
    if (!serverEnv.google.redirectUri) missing.push("GOOGLE_REDIRECT_URI");
    if (!serverEnv.appEncryptionKey) missing.push("APP_ENCRYPTION_KEY");
  }
  return missing;
}
