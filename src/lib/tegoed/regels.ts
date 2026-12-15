/**
 * De rekenregels en controles rond geparkeerd CJP-tegoed.
 *
 * Bewust zonder database en zonder server: alles hier is pure logica, zodat
 * het te testen is en zodat de klant precies dezelfde uitkomst ziet als de
 * server berekent.
 *
 * Belangrijk om te onthouden bij het lezen: euro's en SkoolPoints zijn twee
 * verschillende dingen. In dit bestand staat geen enkele omrekening tussen
 * die twee, en die hoort er ook nooit in te komen.
 */

export type ParkingStatus = "requested" | "in_review" | "confirmed" | "rejected";

export const PARKING_STATUS_LABELS: Record<ParkingStatus, string> = {
  requested: "Aangevraagd",
  in_review: "In behandeling",
  confirmed: "Bevestigd",
  rejected: "Afgewezen",
};

export const PARKING_STATUS_ORDER: ParkingStatus[] = [
  "requested",
  "in_review",
  "confirmed",
  "rejected",
];

export type CreditType = "parking" | "spend" | "correction" | "refund";

export const CREDIT_TYPE_LABELS: Record<CreditType, string> = {
  parking: "Tegoed geparkeerd",
  spend: "Tegoed gebruikt",
  correction: "Correctie",
  refund: "Terugboeking",
};

/**
 * Geen maximumbedrag voor scholen. Dit is alleen de technische grens van het
 * getal in de database (ruim 21 miljoen euro), zodat een veel te lang getal
 * een nette melding geeft in plaats van een fout.
 */
export const MAX_AMOUNT_CENTS = 2_147_483_647;

/* -------------------------------------------------------------------------- */
/* Bedragen                                                                    */
/* -------------------------------------------------------------------------- */

export interface AmountResult {
  ok: boolean;
  cents?: number;
  message?: string;
}

/**
 * Leest een bedrag zoals iemand het intypt en maakt er hele centen van.
 *
 * Mensen typen bedragen op allerlei manieren: "1250", "1.250,00", "1250,50",
 * "€ 1250", "1250.50". Die willen wij allemaal begrijpen, want een school
 * afwijzen op een punt of komma is onnodig vervelend.
 *
 * De enige echt lastige gevallen zijn punt en komma. Eén of twee cijfers
 * achter het laatste scheidingsteken zijn centen; groepjes van drie zijn
 * duizendtallen. Meer dan twee decimalen of losse groepjes weigeren wij met een
 * duidelijke melding, in plaats van te raden wat iemand bedoelde.
 *
 * Er is geen commercieel minimum of maximum: alleen groter dan nul, en niet
 * groter dan wat de database kan opslaan.
 */
export function parseAmountToCents(raw: string): AmountResult {
  const schoon = raw.replace(/[€\s ]/g, "").trim();

  if (schoon === "") return { ok: false, message: "Vul een bedrag in." };
  if (!/^-?[\d.,]+$/.test(schoon)) {
    return { ok: false, message: "Vul het bedrag in cijfers in, bijvoorbeeld 1250,00." };
  }
  if (schoon.startsWith("-")) {
    return { ok: false, message: "Vul een bedrag groter dan nul in." };
  }

  // Alleen schrijfwijzen die eenduidig een bedrag zijn: hele euro's, met of
  // zonder duizendtallen in groepjes van drie, en hooguit twee cijfers achter
  // de decimaal. "1.250,50", "1250.50", "1,250.50" en "75.000" mogen dus;
  // "12,5055" of "1.2.3" niet, want daar valt niet zeker uit op te maken wat
  // iemand bedoelt.
  const vormen: { patroon: RegExp; decimaal: "," | "." | null }[] = [
    { patroon: /^\d+$/, decimaal: null },
    { patroon: /^\d+,\d{1,2}$/, decimaal: "," },
    { patroon: /^\d+\.\d{1,2}$/, decimaal: "." },
    { patroon: /^\d{1,3}(\.\d{3})+(,\d{1,2})?$/, decimaal: "," },
    { patroon: /^\d{1,3}(,\d{3})+(\.\d{1,2})?$/, decimaal: "." },
  ];
  const vorm = vormen.find((v) => v.patroon.test(schoon));
  if (!vorm) {
    // Te veel decimalen: één scheidingsteken met drie of meer cijfers erachter
    // ("1250,555"), of een komma na duizendtallen ("1.250,555").
    const teVeelDecimalen =
      /^\d+[.,]\d{3,}$/.test(schoon) || /^\d{1,3}(\.\d{3})+,\d{3,}$/.test(schoon);
    if (teVeelDecimalen) {
      return { ok: false, message: "Gebruik maximaal twee cijfers achter de komma, bijvoorbeeld 1250,00." };
    }
    return { ok: false, message: "Vul het bedrag in cijfers in, bijvoorbeeld 1250,00." };
  }

  let heel = schoon;
  let centen = "00";
  if (vorm.decimaal && schoon.lastIndexOf(vorm.decimaal) > -1) {
    const plek = schoon.lastIndexOf(vorm.decimaal);
    const staart = schoon.slice(plek + 1);
    // Bij "75.000" is de punt een duizendtal, geen decimaal.
    if (staart.length <= 2) {
      heel = schoon.slice(0, plek);
      centen = staart.padEnd(2, "0");
    }
  }

  const heelSchoon = heel.replace(/[.,]/g, "");
  if (heelSchoon === "" || !/^\d+$/.test(heelSchoon)) {
    return { ok: false, message: "Vul het bedrag in cijfers in, bijvoorbeeld 1250,00." };
  }

  const cents = Number.parseInt(heelSchoon, 10) * 100 + Number.parseInt(centen, 10);

  if (!Number.isFinite(cents) || cents <= 0) {
    return { ok: false, message: "Vul een bedrag groter dan nul in." };
  }
  if (cents > MAX_AMOUNT_CENTS) {
    return {
      ok: false,
      message: "Dit bedrag is te groot om te verwerken. Controleer het bedrag.",
    };
  }

  return { ok: true, cents };
}

/* -------------------------------------------------------------------------- */
/* De aanvraag                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * De gegevens die als momentopname bij de aanvraag worden bewaard.
 *
 * Wisselt de budgethouder later van baan, dan blijft bij een oude aanvraag
 * gewoon zichtbaar wie het destijds was. Daarom zijn dit losse velden en geen
 * verwijzing naar een gebruiker.
 */
export interface ParkingInput {
  schoolName: string;
  cjpSchoolNumber: string;
  holderName: string;
  holderEmail: string;
  holderPhone: string;
  amount: string;
}

export interface ParkingSnapshot {
  schoolName: string;
  cjpSchoolNumber: string;
  holderName: string;
  holderEmail: string;
  holderPhone: string | null;
  amountCents: number;
}

export interface ParkingValidation {
  ok: boolean;
  snapshot?: ParkingSnapshot;
  /** Per veld, zodat het formulier de fout op de goede plek kan tonen. */
  errors: Partial<Record<keyof ParkingInput, string>>;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

/**
 * Er is geen minimum- en geen maximumbedrag: elk bedrag groter dan nul mag
 * geparkeerd worden.
 */
export function validateParkingInput(input: ParkingInput): ParkingValidation {
  const errors: ParkingValidation["errors"] = {};

  const schoolName = input.schoolName.trim().replace(/\s+/g, " ");
  if (schoolName.length < 2) errors.schoolName = "Vul de naam van de school in.";
  if (schoolName.length > 200) errors.schoolName = "Deze naam is te lang.";

  // Voor deze aanvraag is het CJP-nummer wél verplicht. Zonder dat nummer
  // kunnen wij het budget bij CJP niet terugvinden.
  const cjp = input.cjpSchoolNumber.trim().replace(/\s+/g, " ");
  if (cjp.length < 3) {
    errors.cjpSchoolNumber =
      "Vul het CJP-schoolnummer in. Dat hebben wij nodig om het budget bij CJP terug te vinden.";
  } else if (cjp.length > 40) {
    errors.cjpSchoolNumber = "Dit CJP-schoolnummer lijkt te lang.";
  }

  const holderName = input.holderName.trim().replace(/\s+/g, " ");
  if (holderName.length < 2) errors.holderName = "Vul de naam van de budgethouder in.";
  if (holderName.length > 120) errors.holderName = "Deze naam is te lang.";

  const holderEmail = input.holderEmail.trim().toLowerCase();
  if (!EMAIL.test(holderEmail)) {
    errors.holderEmail = "Vul een geldig e-mailadres van de budgethouder in.";
  }

  const telefoon = input.holderPhone.trim();
  if (telefoon.length > 30) errors.holderPhone = "Dit telefoonnummer lijkt te lang.";

  const bedrag = parseAmountToCents(input.amount);
  if (!bedrag.ok) errors.amount = bedrag.message;

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    errors: {},
    snapshot: {
      schoolName,
      cjpSchoolNumber: cjp,
      holderName,
      holderEmail,
      holderPhone: telefoon === "" ? null : telefoon,
      amountCents: bedrag.cents!,
    },
  };
}

/** "1.250,00" zonder euroteken. Voor gebruik binnen een zin. */
export function formatCentsPlain(cents: number): string {
  return new Intl.NumberFormat("nl-NL", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format((cents ?? 0) / 100);
}

/**
 * Wat er in het invulveld komt te staan als de klant het formulier opent.
 * Een leeg veld is prettiger dan een nul die je eerst moet weghalen.
 */
export function amountFieldValue(cents: number | null | undefined): string {
  if (!cents || cents <= 0) return "";
  return formatCentsPlain(cents);
}

/* -------------------------------------------------------------------------- */
/* Afboeken                                                                    */
/* -------------------------------------------------------------------------- */

export interface SpendCheck {
  ok: boolean;
  cents?: number;
  message?: string;
}

/**
 * Controleert een afboeking voordat die naar de database gaat.
 *
 * De database controleert het saldo nog een keer, met een slot op de
 * organisatie. Deze controle is er voor een nette melding, niet als
 * beveiliging: die zit in de database.
 */
export function checkSpend(raw: string, availableCents: number): SpendCheck {
  const bedrag = parseAmountToCents(raw);
  if (!bedrag.ok) return { ok: false, message: bedrag.message };

  if (availableCents <= 0) {
    return { ok: false, message: "Deze organisatie heeft geen tegoed staan." };
  }
  if (bedrag.cents! > availableCents) {
    return {
      ok: false,
      message: `Er staat maar ${formatCentsPlain(availableCents)} tegoed. Meer afboeken kan niet.`,
    };
  }

  return { ok: true, cents: bedrag.cents };
}

/** Het bedrag dat na deze afboeking overblijft. */
export function remainingAfter(availableCents: number, spendCents: number): number {
  return Math.max(0, availableCents - spendCents);
}

/* -------------------------------------------------------------------------- */
/* Correcties en terugboekingen (migratie 057)                                 */
/* -------------------------------------------------------------------------- */

export interface CorrectieCheck {
  ok: boolean;
  message?: string;
  /** Met teken: positief is erbij, negatief is eraf. */
  cents?: number;
  reden?: string;
}

/**
 * Controleert een correctie voordat de database haar krijgt. De database
 * controleert het saldo opnieuw onder een slot; dit is voor een duidelijke
 * melding in het formulier.
 */
export function checkCorrectie(
  raw: string,
  richting: string,
  reden: string,
  availableCents: number,
): CorrectieCheck {
  if (richting !== "erbij" && richting !== "eraf") {
    return { ok: false, message: "Kies of de correctie erbij of eraf gaat." };
  }
  const bedrag = parseAmountToCents(raw);
  if (!bedrag.ok) return { ok: false, message: bedrag.message };
  const schoon = reden.trim();
  if (schoon.length < 3) return { ok: false, message: "Geef de reden van de correctie (minimaal drie tekens)." };
  if (richting === "eraf" && bedrag.cents! > availableCents) {
    return {
      ok: false,
      message: `Er staat maar € ${formatCentsPlain(Math.max(0, availableCents))} tegoed. Een correctie mag het saldo niet onder nul brengen.`,
    };
  }
  return { ok: true, cents: richting === "eraf" ? -bedrag.cents! : bedrag.cents!, reden: schoon.slice(0, 1000) };
}

/** Controleert een terugboeking op een afboeking. */
export function checkTerugboeking(raw: string, reden: string, nogTerugTeBoekenCents: number): CorrectieCheck {
  const bedrag = parseAmountToCents(raw);
  if (!bedrag.ok) return { ok: false, message: bedrag.message };
  const schoon = reden.trim();
  if (schoon.length < 3) return { ok: false, message: "Geef de reden van de terugboeking (minimaal drie tekens)." };
  if (nogTerugTeBoekenCents <= 0) return { ok: false, message: "Deze afboeking is al volledig teruggeboekt." };
  if (bedrag.cents! > nogTerugTeBoekenCents) {
    return {
      ok: false,
      message: `Van deze afboeking kan nog € ${formatCentsPlain(nogTerugTeBoekenCents)} worden teruggeboekt.`,
    };
  }
  return { ok: true, cents: bedrag.cents!, reden: schoon.slice(0, 1000) };
}

/* -------------------------------------------------------------------------- */
/* Financiële administratie (migratie 057)                                     */
/* -------------------------------------------------------------------------- */

export type FinancieleStatus = "aanvraag" | "weborder_goedgekeurd" | "ontvangen";

export const FINANCIELE_STATUS_LABELS: Record<FinancieleStatus, string> = {
  aanvraag: "Aanvraag",
  weborder_goedgekeurd: "Weborder goedgekeurd",
  ontvangen: "Geld ontvangen",
};

export const FINANCIELE_STATUS_UITLEG: Record<FinancieleStatus, string> = {
  aanvraag: "De school heeft het aangevraagd. Er is nog geen goedgekeurde weborder bij CJP.",
  weborder_goedgekeurd: "De budgethouder heeft de weborder bij CJP goedgekeurd. Het geld is nog niet binnen.",
  ontvangen: "Het geld van CJP is daadwerkelijk bij Skool Workshop binnengekomen.",
};

export interface FinancieelInput {
  status: string;
  webordernummer: string;
  goedgekeurdOp: string;
  ontvangenOp: string;
  moneybirdFactuur: string;
  notitie: string;
}

export interface FinancieelWaarden {
  financial_status: FinancieleStatus;
  weborder_number: string | null;
  holder_approved_at: string | null;
  received_at: string | null;
  moneybird_invoice_number: string | null;
  internal_note: string | null;
}

const DATUM = /^\d{4}-\d{2}-\d{2}$/;

function geldigeDatum(waarde: string): boolean {
  if (!DATUM.test(waarde)) return false;
  const d = new Date(`${waarde}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === waarde;
}

/**
 * Controleert de financiële gegevens van een aanvraag. Dezelfde regels staan
 * ook in de database; hier geven ze een begrijpelijke melding.
 */
export function validateFinancieel(
  input: FinancieelInput,
): { ok: true; waarden: FinancieelWaarden } | { ok: false; message: string } {
  const status = input.status as FinancieleStatus;
  if (!(status in FINANCIELE_STATUS_LABELS)) return { ok: false, message: "Kies een financiële status." };

  const weborder = input.webordernummer.trim();
  const goedgekeurd = input.goedgekeurdOp.trim();
  const ontvangen = input.ontvangenOp.trim();
  const factuur = input.moneybirdFactuur.trim();
  const notitie = input.notitie.trim();

  if (weborder.length > 100 || factuur.length > 100) {
    return { ok: false, message: "Een nummer mag hooguit 100 tekens zijn." };
  }
  if (goedgekeurd && !geldigeDatum(goedgekeurd)) return { ok: false, message: "De datum van goedkeuring klopt niet." };
  if (ontvangen && !geldigeDatum(ontvangen)) return { ok: false, message: "De datum van ontvangst klopt niet." };

  if (status !== "aanvraag" && (!weborder || !goedgekeurd)) {
    return {
      ok: false,
      message: "Vul voor een goedgekeurde weborder het CJP-webordernummer en de datum van goedkeuring in.",
    };
  }
  if (status === "ontvangen" && !ontvangen) {
    return { ok: false, message: "Vul de datum in waarop het geld is ontvangen." };
  }
  if (status !== "ontvangen" && ontvangen) {
    return { ok: false, message: "Een ontvangstdatum hoort alleen bij de status Geld ontvangen." };
  }
  if (ontvangen && goedgekeurd && ontvangen < goedgekeurd) {
    return { ok: false, message: "De datum van ontvangst ligt voor de datum van goedkeuring." };
  }

  return {
    ok: true,
    waarden: {
      financial_status: status,
      weborder_number: weborder || null,
      holder_approved_at: goedgekeurd || null,
      received_at: ontvangen || null,
      moneybird_invoice_number: factuur || null,
      internal_note: notitie ? notitie.slice(0, 1000) : null,
    },
  };
}
