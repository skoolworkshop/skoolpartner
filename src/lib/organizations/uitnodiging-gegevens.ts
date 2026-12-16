/**
 * Welke contactgegevens kennen we al van een genodigde, en wat ontbreekt er nog?
 *
 * Puur rekenwerk zonder database, zodat het los te testen is.
 *
 * Bij activeren vragen we alleen contactgegevens van de persoon: voornaam,
 * achternaam, functie en telefoon. Het e-mailadres is dat van de uitnodiging.
 * Het adres van de school vult Skool Workshop zelf in vanuit het
 * beheerdersportaal; een ontbrekend adres houdt het activeren nooit tegen.
 * Een woonadres vragen we nooit.
 *
 * Per veld geldt de eerste bron die een waarde heeft. De volgorde bepaalt
 * de aanroeper: eerst wat de persoon zelf opgaf, dan wat Skool Workshop
 * invulde, dan wat elders over dit e-mailadres bekend is.
 */
import { normalizePhone } from "@/lib/phone";

export type ContactVeld = "firstName" | "lastName" | "jobTitle" | "phone";
export const CONTACTVELDEN: readonly ContactVeld[] = ["firstName", "lastName", "jobTitle", "phone"];

export interface ContactGegevens {
  firstName: string;
  lastName: string;
  jobTitle: string;
  phone: string;
}

/** Wat één bron over een persoon weet. Lege of ontbrekende velden tellen niet. */
export type Contactbron = Partial<Record<ContactVeld, string | null | undefined>>;

export interface UitnodigingDetails {
  firstName?: string;
  lastName?: string;
  jobTitle?: string;
  phone?: string;
}

export interface BekendProfiel {
  first_name?: string | null;
  last_name?: string | null;
  full_name?: string | null;
  job_title?: string | null;
  phone?: string | null;
}

/**
 * Een e-mailadres als exact patroon voor ilike: hoofdletters maken niet uit,
 * maar % en _ in een adres zijn gewone tekens en geen jokers.
 */
export function exactEmailPatroon(email: string): string {
  return email.trim().replace(/[\\%_]/g, (teken) => `\\${teken}`);
}

function tekst(v: unknown, max = 120): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined;
}

/** Leest details uit de database veilig uit: alleen tekstvelden die we kennen. */
export function leesDetails(raw: unknown): UitnodigingDetails {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>;
  return {
    firstName: tekst(r.firstName),
    lastName: tekst(r.lastName),
    jobTitle: tekst(r.jobTitle),
    phone: tekst(r.phone),
  };
}

/** "Anne Baukje Jansen" wordt voornaam "Anne" en achternaam "Baukje Jansen". */
export function splitsNaam(volledig: string | null | undefined): { firstName?: string; lastName?: string } {
  const naam = (volledig ?? "").trim().replace(/\s+/g, " ");
  if (!naam) return {};
  const spatie = naam.indexOf(" ");
  if (spatie < 0) return { firstName: naam };
  return { firstName: naam.slice(0, spatie), lastName: naam.slice(spatie + 1) };
}

/** Een profiel als bron. Een volledige naam vult alleen aan wat los ontbreekt. */
export function profielAlsBron(profiel: BekendProfiel | null | undefined): Contactbron {
  if (!profiel) return {};
  const uitVolledig = splitsNaam(profiel.full_name);
  return {
    firstName: tekst(profiel.first_name) ?? uitVolledig.firstName,
    lastName: tekst(profiel.last_name) ?? uitVolledig.lastName,
    jobTitle: tekst(profiel.job_title),
    phone: tekst(profiel.phone),
  };
}

/** De gegevens die iemand bij het aanmaken van zijn account opgaf (Auth-metadata). */
export function metadataAlsBron(meta: unknown): Contactbron {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return {};
  const m = meta as Record<string, unknown>;
  const uitVolledig = splitsNaam(tekst(m.full_name, 240));
  return {
    firstName: tekst(m.first_name) ?? uitVolledig.firstName,
    lastName: tekst(m.last_name) ?? uitVolledig.lastName,
    jobTitle: tekst(m.job_title),
    phone: tekst(m.phone),
  };
}

/** Per veld de eerste bron met een waarde. */
export function samengevoegdeContactgegevens(bronnen: Contactbron[]): ContactGegevens {
  const uit: ContactGegevens = { firstName: "", lastName: "", jobTitle: "", phone: "" };
  for (const veld of CONTACTVELDEN) {
    for (const bron of bronnen) {
      const waarde = tekst(bron[veld]);
      if (waarde) {
        uit[veld] = waarde;
        break;
      }
    }
  }
  return uit;
}

/** Dezelfde regels als bij zelf registreren (validateRegistration). */
export function contactFouten(c: ContactGegevens): Partial<Record<ContactVeld, string>> {
  const fouten: Partial<Record<ContactVeld, string>> = {};
  if (c.firstName.trim().length < 2) fouten.firstName = "Vul je voornaam in.";
  if (c.lastName.trim().length < 2) fouten.lastName = "Vul je achternaam in.";
  if (c.jobTitle.trim().length < 2) fouten.jobTitle = "Vul je functie in, bijvoorbeeld cultuurcoördinator.";
  const telefoon = normalizePhone(c.phone);
  if (!telefoon.ok || !telefoon.value) fouten.phone = telefoon.message ?? "Vul je telefoonnummer in.";
  return fouten;
}

/** De velden die nog ingevuld of verbeterd moeten worden. Leeg: alles is compleet. */
export function ontbrekendeVelden(c: ContactGegevens): ContactVeld[] {
  const fouten = contactFouten(c);
  return CONTACTVELDEN.filter((veld) => fouten[veld]);
}

/**
 * Alleen de velden die kloppen, klaar om op te slaan (telefoon in vaste
 * vorm). Zo gaat wat iemand al goed invulde nooit verloren, ook niet als er
 * nog iets anders ontbreekt.
 */
export function geldigeContactwaarden(c: ContactGegevens): Partial<ContactGegevens> {
  const fouten = contactFouten(c);
  const uit: Partial<ContactGegevens> = {};
  if (!fouten.firstName) uit.firstName = c.firstName.trim();
  if (!fouten.lastName) uit.lastName = c.lastName.trim();
  if (!fouten.jobTitle) uit.jobTitle = c.jobTitle.trim();
  if (!fouten.phone) uit.phone = normalizePhone(c.phone).value;
  return uit;
}

/**
 * Vult de ontbrekende velden aan met wat de gebruiker invulde. Velden die al
 * bekend en goed waren, blijven zoals ze waren: die kan de gebruiker hier niet
 * overschrijven.
 */
export function vulAan(bekend: ContactGegevens, ingevuld: Partial<Record<ContactVeld, string | undefined>>): ContactGegevens {
  const uit = { ...bekend };
  for (const veld of ontbrekendeVelden(bekend)) {
    const waarde = ingevuld[veld];
    if (typeof waarde === "string") uit[veld] = waarde;
  }
  return uit;
}
