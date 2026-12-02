import "server-only";

import { createServiceSupabase } from "@/lib/supabase/server";
import type { KandidaatLocatie } from "./herkenning";

/**
 * Alle actieve schoollocaties met wat we van ze weten: adres, contactpersonen,
 * leden en handmatige Moneybird-koppelingen. Eén keer per synchronisatie
 * ophalen; de herkenning zelf gebeurt daarna in het geheugen.
 */
export async function laadKandidaten(): Promise<KandidaatLocatie[]> {
  const supabase = createServiceSupabase();

  const [organisaties, contacten, leden, koppelingen] = await Promise.all([
    supabase
      .from("organizations")
      .select("id, name, postal_code, house_number, city")
      .eq("status", "active"),
    supabase
      .from("organization_contacts")
      .select("organization_id, email, full_name, is_verified, moneybird_contact_id"),
    supabase
      .from("organization_members")
      .select("organization_id, profiles!organization_members_user_id_fkey(email, full_name, first_name, last_name)")
      .eq("status", "active"),
    supabase
      .from("external_record_mappings")
      .select("internal_id, external_id")
      .eq("system", "moneybird")
      .eq("entity_type", "contact"),
  ]);

  const perLocatie = new Map<string, KandidaatLocatie>();
  for (const org of organisaties.data ?? []) {
    perLocatie.set(org.id, {
      id: org.id,
      naam: org.name,
      postcode: org.postal_code,
      huisnummer: org.house_number,
      plaats: org.city,
      emails: [],
      personen: [],
      moneybirdContacten: [],
    });
  }

  for (const contact of contacten.data ?? []) {
    const locatie = perLocatie.get(contact.organization_id);
    if (!locatie) continue;
    if (contact.is_verified && contact.email) locatie.emails.push(contact.email);
    if (contact.full_name) locatie.personen.push(contact.full_name);
    if (contact.moneybird_contact_id) locatie.moneybirdContacten.push(contact.moneybird_contact_id);
  }

  type Profiel = { email: string | null; full_name: string | null; first_name: string | null; last_name: string | null };
  for (const lid of (leden.data ?? []) as unknown as { organization_id: string; profiles: Profiel | Profiel[] | null }[]) {
    const locatie = perLocatie.get(lid.organization_id);
    const profielen = Array.isArray(lid.profiles) ? lid.profiles : lid.profiles ? [lid.profiles] : [];
    if (!locatie) continue;
    for (const profiel of profielen) {
      if (profiel.email) locatie.emails.push(profiel.email);
      const naam = profiel.full_name || [profiel.first_name, profiel.last_name].filter(Boolean).join(" ");
      if (naam) locatie.personen.push(naam);
    }
  }

  for (const koppeling of koppelingen.data ?? []) {
    perLocatie.get(koppeling.internal_id)?.moneybirdContacten.push(String(koppeling.external_id));
  }

  return [...perLocatie.values()];
}
