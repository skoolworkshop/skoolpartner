/**
 * De korte inschrijflink: naam van de school en naam van de dag.
 *
 *   mijn.skoolworkshop.nl/inschrijven/curio-effent-cultuurdag
 *
 * WAAROM ZONDER WILLEKEURIGE TEKENS
 *
 *   Een link die een school uit een mail overtypt of op een bord zet, moet
 *   kort en leesbaar zijn. De bescherming zit niet in de link maar in de
 *   toegangscode van de dag: zonder die code kom je niet verder dan de naam
 *   van de dag en het programma. Namen van leerlingen staan er nooit op.
 *
 * ALS DE NAAM AL BESTAAT
 *
 *   Dezelfde school met nog een Cultuurdag krijgt het jaartal erachter, en
 *   daarna een volgnummer. Een link die ooit is ingetrokken of vervangen,
 *   wordt nooit opnieuw uitgegeven: dan zou een oude link opeens weer werken.
 *
 * Dit bestand rekent alleen. Welke links al bezet zijn, haalt de aanroeper op.
 */

const MAXIMUM = 64;

/** Een datum als JJJJ-MM-DD, ook als hij als Date binnenkomt. */
function alsDatum(waarde: string | Date): string {
  return typeof waarde === "string" ? waarde.slice(0, 10) : waarde.toISOString().slice(0, 10);
}

const MINIMUM = 8;

/** Tekst naar de tekens die in een link mogen: a tot z, cijfers en streepjes. */
export function linkDeel(tekst: string): string {
  return tekst
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " en ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function afgekapt(tekst: string, lengte: number): string {
  return tekst.slice(0, lengte).replace(/-+$/g, "");
}

/** Het begin van de link: school en dag. Altijd minstens acht tekens. */
export function linkBasis(school: string, dag: string): string {
  const schoolDeel = linkDeel(school);
  const dagDeel = linkDeel(dag);
  // Staat de school al in de naam van de dag, dan niet twee keer.
  const delen = dagDeel.startsWith(schoolDeel) && schoolDeel ? [dagDeel] : [schoolDeel, dagDeel];
  // Ruimte laten voor "-2027-12" achteraan.
  let basis = afgekapt(delen.filter(Boolean).join("-"), MAXIMUM - 8);
  if (basis.length < MINIMUM) basis = afgekapt(`inschrijven-${basis}`.replace(/-+$/g, ""), MAXIMUM - 8);
  return basis.length >= MINIMUM ? basis : "inschrijven-dag";
}

/**
 * De eerste link die nog nergens voor gebruikt is of is geweest.
 *
 * @param bezet alle huidige, vorige en ingetrokken links van alle dagen
 */
export function vrijeLink(params: {
  school: string;
  dag: string;
  datum: string | Date;
  bezet: Iterable<string>;
}): string {
  const bezet = new Set(params.bezet);
  const basis = linkBasis(params.school, params.dag);
  const jaar = alsDatum(params.datum).slice(0, 4);

  const kandidaten = [basis, `${basis}-${jaar}`];
  for (let nummer = 2; nummer < 100; nummer += 1) kandidaten.push(`${basis}-${jaar}-${nummer}`);

  for (const kandidaat of kandidaten) {
    const link = afgekapt(kandidaat, MAXIMUM);
    if (!bezet.has(link)) return link;
  }
  // Honderd dagen met dezelfde naam in één jaar: dan maar een tijdstempel.
  return afgekapt(`${basis}-${Date.now().toString(36)}`, MAXIMUM);
}

/** Vandaag in Nederland, als JJJJ-MM-DD. */
export function vandaagInNederland(nu: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Amsterdam",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(nu);
}

/** Na de dag zelf werkt de link niet meer. Op de dag zelf nog wel. */
export function linkVerlopen(datum: string | Date, nu: Date = new Date()): boolean {
  return alsDatum(datum) < vandaagInNederland(nu);
}
