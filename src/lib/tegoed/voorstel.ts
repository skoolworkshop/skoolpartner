/**
 * Wat Skool Workshop al weet van een school, als beginwaarden voor een
 * CJP-aanvraag die het beheer namens die school invoert.
 *
 * Zonder database, zodat het los te toetsen is. Het is een voorstel: de
 * beheerder ziet alles in het formulier en past aan wat niet klopt.
 */

export interface VoorstelOrganisatie {
  name: string;
  cjp_school_number: string | null;
  contact_email: string | null;
  phone: string | null;
}

export interface VoorstelContact {
  full_name: string | null;
  email: string | null;
  phone: string | null;
  cjp_school_number: string | null;
}

export interface AanvraagVoorstel {
  schoolName: string;
  cjpSchoolNumber: string;
  holderName: string;
  holderEmail: string;
  holderPhone: string;
  /** Waar de contactgegevens vandaan komen, voor de uitleg op het scherm. */
  herkomst: "contactpersoon" | "organisatie" | "leeg";
}

export function stelAanvraagVoor(organisatie: VoorstelOrganisatie, contacten: VoorstelContact[]): AanvraagVoorstel {
  // Wie zelf al een CJP-nummer opgaf, is waarschijnlijk de budgethouder.
  const contact = contacten.find((c) => c.cjp_school_number?.trim()) ?? contacten.find((c) => c.email?.trim()) ?? null;

  const cjpSchoolNumber =
    organisatie.cjp_school_number?.trim() ||
    contacten.map((c) => c.cjp_school_number?.trim()).find((nummer) => nummer) ||
    "";

  if (contact) {
    return {
      schoolName: organisatie.name,
      cjpSchoolNumber,
      holderName: contact.full_name?.trim() ?? "",
      holderEmail: contact.email?.trim() ?? "",
      holderPhone: contact.phone?.trim() || organisatie.phone?.trim() || "",
      herkomst: "contactpersoon",
    };
  }

  return {
    schoolName: organisatie.name,
    cjpSchoolNumber,
    holderName: "",
    holderEmail: organisatie.contact_email?.trim() ?? "",
    holderPhone: organisatie.phone?.trim() ?? "",
    herkomst: organisatie.contact_email || organisatie.phone ? "organisatie" : "leeg",
  };
}
