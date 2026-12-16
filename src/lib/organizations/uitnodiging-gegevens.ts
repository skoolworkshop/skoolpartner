/**
 * Welke gegevens kennen we al van een genodigde, en wat ontbreekt er nog?
 *
 * Puur rekenwerk zonder database, zodat het los te testen is. Er geldt
 * dezelfde lat als bij zelf registreren (validateRegistration): voornaam,
 * achternaam, functie, telefoon en het volledige adres van de school.
 *
 * Volgorde van herkomst per veld: wat al in het eigen profiel staat, dan wat
 * Skool Workshop bij het uitnodigen invulde, dan niets. Adres en naam van de
 * school komen altijd uit de organisatie zelf.
 */
import { booleanToCjpAnswer } from "@/lib/cjp";
import { validateRegistration, type FieldName, type RegistrationInput } from "@/lib/registration";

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

export interface BekendeOrganisatie {
  name: string;
  street: string | null;
  house_number: string | null;
  house_number_addition: string | null;
  postal_code: string | null;
  city: string | null;
  has_cjp?: boolean | null;
  cjp_school_number?: string | null;
}

/** Leest details uit de database veilig uit: alleen tekstvelden die we kennen. */
export function leesDetails(raw: unknown): UitnodigingDetails {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>;
  const tekst = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 120) : undefined);
  return {
    firstName: tekst(r.firstName),
    lastName: tekst(r.lastName),
    jobTitle: tekst(r.jobTitle),
    phone: tekst(r.phone),
  };
}

function eerste(...waarden: (string | null | undefined)[]): string {
  for (const w of waarden) {
    if (w && w.trim()) return w.trim();
  }
  return "";
}

export function samengevoegdeGegevens(params: {
  profiel: BekendProfiel | null;
  details: UitnodigingDetails;
  organisatie: BekendeOrganisatie;
}): RegistrationInput {
  const { profiel, details, organisatie } = params;
  const volledig = (profiel?.full_name ?? "").trim();
  const spatie = volledig.indexOf(" ");
  const voornaamUitVolledig = spatie > 0 ? volledig.slice(0, spatie) : volledig;
  const achternaamUitVolledig = spatie > 0 ? volledig.slice(spatie + 1) : "";

  return {
    firstName: eerste(profiel?.first_name, voornaamUitVolledig, details.firstName),
    lastName: eerste(profiel?.last_name, achternaamUitVolledig, details.lastName),
    jobTitle: eerste(profiel?.job_title, details.jobTitle),
    phone: eerste(profiel?.phone, details.phone),
    organizationName: organisatie.name,
    street: eerste(organisatie.street),
    houseNumber: eerste(organisatie.house_number),
    houseNumberAddition: eerste(organisatie.house_number_addition),
    postalCode: eerste(organisatie.postal_code),
    city: eerste(organisatie.city),
    hasCjp: booleanToCjpAnswer(organisatie.has_cjp ?? null),
    cjpSchoolNumber: eerste(organisatie.cjp_school_number),
  };
}

/** De velden die nog ingevuld of verbeterd moeten worden. Leeg: alles is compleet. */
export function ontbrekendeVelden(input: RegistrationInput): FieldName[] {
  return Object.keys(validateRegistration(input).errors) as FieldName[];
}

/**
 * Vult de ontbrekende velden aan met wat de gebruiker invulde. Velden die al
 * bekend en goed waren, blijven zoals ze waren: die kan de gebruiker hier niet
 * overschrijven.
 */
export function vulAan(bekend: RegistrationInput, ingevuld: Partial<RegistrationInput>): RegistrationInput {
  const open = new Set(ontbrekendeVelden(bekend));
  // Een huisnummer hoort bij zijn toevoeging: wie het adres invult, vult beide.
  if (open.has("houseNumber")) open.add("houseNumberAddition");
  if (open.has("cjpSchoolNumber")) open.add("hasCjp");
  const uit = { ...bekend };
  for (const veld of open) {
    const waarde = ingevuld[veld];
    if (typeof waarde === "string") uit[veld] = waarde;
  }
  return uit;
}
