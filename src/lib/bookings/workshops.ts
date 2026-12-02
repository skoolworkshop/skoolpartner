/**
 * De losse workshops van een boeking.
 *
 * De naam van een boeking is het soort dag en de school, zoals
 * "Introductiedag - Metis Montessori Lyceum". Welke workshops er die dag
 * waren, bewaren we in de notitie van de boeking. Die gebruiken we voor de
 * foto, voor het koppelen van de factuur en voor "Opnieuw aanvragen".
 */
export const NOTITIE_PREFIX = "Geboekte workshops: ";

export function workshopNotitie(workshops: string[] | null | undefined): string | null {
  const lijst = (workshops ?? []).map((naam) => naam.trim()).filter(Boolean);
  return lijst.length ? `${NOTITIE_PREFIX}${lijst.join(", ")}` : null;
}

export function geboekteWorkshops(booking: { notes?: string | null; workshop_name: string }): string[] {
  const notitie = booking.notes ?? "";
  if (notitie.startsWith(NOTITIE_PREFIX)) {
    return notitie
      .slice(NOTITIE_PREFIX.length)
      .split(/\s*,\s*/)
      .map((naam) => naam.trim())
      .filter(Boolean);
  }
  return [booking.workshop_name];
}

/** Waar de foto bij een boeking op wordt gezocht: de workshops, anders de naam. */
export function fotoNaam(booking: { notes?: string | null; workshop_name: string }): string {
  return geboekteWorkshops(booking).join(", ");
}
