/**
 * De SkoolPartner-periode van een klant.
 *
 * Eén regel, op één plek, gebruikt door de puntenberekening, de facturen, de
 * berichten en de synchronisaties: alles van vóór het startmoment telt niet
 * mee. Het startmoment zelf staat in loyalty_accounts.enrolled_at.
 *
 * Deze module bevat bewust geen database- of netwerkcode, zodat de regel
 * volledig te testen is.
 */

/** Wanneer kwam de boeking tot stand? booked_at is leidend. */
export function bookingMoment(booking: {
  booked_at?: string | null;
  created_at: string;
}): string {
  return booking.booked_at ?? booking.created_at;
}

/**
 * Valt dit moment binnen de SkoolPartner-periode?
 *
 * Zonder startmoment doet de organisatie niet mee en valt er dus niets binnen.
 * Het startmoment zelf telt mee: wie zich om 10:00 registreert en om 10:05
 * boekt, spaart punten.
 */
export function isWithinPartnerPeriod(
  moment: string | null | undefined,
  enrolledAt: string | null | undefined
): boolean {
  if (!enrolledAt) return false;
  if (!moment) return false;

  // Een datum zonder tijd, zoals een factuurdatum, vergelijken wij per dag.
  // Anders telt "12 november" als middernacht en valt een factuur van de dag
  // van aanmelding altijd vóór een aanmelding van die ochtend.
  if (ALLEEN_DATUM.test(moment)) {
    return moment >= dagInNederland(enrolledAt);
  }

  return new Date(moment).getTime() >= new Date(enrolledAt).getTime();
}

const ALLEEN_DATUM = /^\d{4}-\d{2}-\d{2}$/;

/** De kalenderdag van een moment, in Nederlandse tijd, als JJJJ-MM-DD. */
function dagInNederland(moment: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Amsterdam",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(moment));
}

/**
 * Mag deze boeking punten opleveren?
 *
 * Let op: dit gaat uitsluitend over het startmoment. De andere voorwaarden,
 * zoals een definitieve boeking en kwalificerende workshopuren, staan elders
 * en blijven onverkort gelden.
 */
export function bookingQualifiesForPoints(
  booking: { booked_at?: string | null; created_at: string },
  enrolledAt: string | null | undefined
): boolean {
  return isWithinPartnerPeriod(bookingMoment(booking), enrolledAt);
}

/**
 * Hoeveel dagen een docent na een boeking de tijd heeft om zich te
 * registreren. Registreert hij zich binnen deze termijn, dan telt de boeking
 * alsnog mee voor zijn SkoolPoints.
 */
export const REGISTRATIE_TERMIJN_DAGEN = 7;

/**
 * Levert deze boeking punten op voor de docent die hem deed?
 *
 * De punten gaan naar de docent wiens e-mailadres op de definitieve
 * boekingsbevestiging staat. Ze tellen vanaf zijn registratie, tenzij hij zich
 * binnen zeven dagen na de boeking registreerde: dan telt die boeking ook.
 * Anders gezegd: de boeking mag hooguit zeven dagen vóór de registratie liggen.
 */
export function bookingQualifiesForDocent(
  booking: { booked_at?: string | null; created_at: string },
  docentGeregistreerdOp: string | null | undefined
): boolean {
  if (!docentGeregistreerdOp) return false;
  const grens = new Date(docentGeregistreerdOp).getTime() - REGISTRATIE_TERMIJN_DAGEN * 24 * 60 * 60 * 1000;
  return new Date(bookingMoment(booking)).getTime() >= grens;
}

/**
 * Hoort deze factuur bij de SkoolPartner-periode?
 *
 * Een factuur telt mee als zij hoort bij een boeking binnen de periode, of, als
 * die koppeling er niet is, als de factuurdatum zelf na het startmoment ligt.
 * De boeking gaat voor: een factuur van 20 september bij een boeking van
 * 1 september hoort niet bij SkoolPartner, ook al ligt de factuurdatum later.
 */
export function invoiceBelongsToPeriod(
  invoice: { invoice_date: string | null; created_at?: string },
  enrolledAt: string | null | undefined,
  bookingMomentIso?: string | null
): boolean {
  if (!enrolledAt) return false;
  if (bookingMomentIso !== undefined && bookingMomentIso !== null) {
    return isWithinPartnerPeriod(bookingMomentIso, enrolledAt);
  }
  return isWithinPartnerPeriod(invoice.invoice_date ?? invoice.created_at ?? null, enrolledAt);
}

/**
 * De eerste dag van het lopende schooljaar: 1 augustus.
 *
 * Bij een nieuwe school halen wij facturen en boekingen van dit schooljaar
 * erbij, zodat de klant zijn eigen overzicht compleet ziet. Punten blijven
 * alleen voor boekingen vanaf het startmoment.
 */
export function beginSchooljaar(nu: Date = new Date()): string {
  const jaar = nu.getUTCMonth() >= 7 ? nu.getUTCFullYear() : nu.getUTCFullYear() - 1;
  return `${jaar}-08-01`;
}

/**
 * Vanaf welke datum hoort een factuur in het overzicht van deze locatie?
 * Het vroegste van het startmoment en het begin van het schooljaar.
 */
export function overzichtVanaf(startmoment: string, nu: Date = new Date()): string {
  const schooljaar = beginSchooljaar(nu);
  const start = dagInNederland(startmoment);
  return start < schooljaar ? start : schooljaar;
}

/**
 * Hoort dit in het overzicht van de klant? Alles vanaf het begin van het
 * schooljaar, ook van vóór de aanmelding. Dat zegt niets over punten.
 */
export function inOverzicht(
  datum: string | null | undefined,
  enrolledAt: string | null | undefined,
  nu: Date = new Date()
): boolean {
  if (!enrolledAt || !datum) return false;
  return datum.slice(0, 10) >= overzichtVanaf(enrolledAt, nu);
}
