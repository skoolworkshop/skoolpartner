import type { MoneybirdInvoiceDetail } from "./client";

/**
 * Herkent of een factuurregel over workshopkosten gaat.
 *
 * Dit wordt uitsluitend gebruikt als AANVULLENDE controle. Het aantal
 * workshopuren wordt nooit uit het factuurbedrag afgeleid: een factuur bevat
 * ook reiskosten, starttarief, materiaal, extra deelnemers en toeslagen.
 */
const NON_WORKSHOP_PATTERNS = [
  /reiskost/i,
  /kilometer/i,
  /starttarief/i,
  /voorrijkost/i,
  /materiaal/i,
  /extra deelnemer/i,
  /toeslag/i,
  /parkeer/i,
  /annulering/i,
  /administratiekost/i,
  /borg/i,
];

const WORKSHOP_PATTERNS = [/workshop/i, /clinic/i, /cultuurdag/i, /projectdag/i, /training/i];

export function isWorkshopLine(description: string | null | undefined): boolean {
  if (!description) return false;
  if (NON_WORKSHOP_PATTERNS.some((pattern) => pattern.test(description))) return false;
  return WORKSHOP_PATTERNS.some((pattern) => pattern.test(description));
}

export interface LineHint {
  workshopName: string | null;
  workshopCount: number | null;
  minutesPerWorkshop: number | null;
}

/**
 * Leest een hint uit een factuurregel zoals "Workshop Graffiti - 4 x 90 minuten".
 * Levert null-waarden op zodra iets niet zeker is; er wordt nooit gegokt.
 */
export function extractLineHint(detail: MoneybirdInvoiceDetail): LineHint {
  const description = detail.description ?? "";
  if (!isWorkshopLine(description)) {
    return { workshopName: null, workshopCount: null, minutesPerWorkshop: null };
  }

  const durationMatch = description.match(/(\d{1,3})\s*(?:x|×)\s*(\d{2,3})\s*(?:min|minuten)/i);
  const singleDuration = description.match(/(\d{2,3})\s*(?:min|minuten)/i);
  const namePart = description.split(/[-–—]/)[0]?.trim() ?? null;

  return {
    workshopName: namePart && namePart.length > 2 ? namePart : null,
    workshopCount: durationMatch ? Number.parseInt(durationMatch[1], 10) : null,
    minutesPerWorkshop: durationMatch
      ? Number.parseInt(durationMatch[2], 10)
      : singleDuration
        ? Number.parseInt(singleDuration[1], 10)
        : null,
  };
}

export interface BookingCandidate {
  id: string;
  reference: string | null;
  workshop_name: string;
  scheduled_date: string | null;
  workshop_count: number;
  minutes_per_workshop: number;
  /** Bevat bij een dag met meerdere workshops de losse namen. */
  notes?: string | null;
}

export interface InvoiceMatchInput {
  reference: string | null;
  invoiceDate: string | null;
  lineHints: LineHint[];
  /** De volledige tekst van de factuurregels, voor workshopnamen die er los in staan. */
  lineTexts?: (string | null | undefined)[];
}

function normaal(tekst: string): string {
  return tekst
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** "Workshop Graffiti, Workshop Rap" wordt ["graffiti", "rap"]. */
function workshopNamen(naam: string): string[] {
  return naam
    .split(/\s*(?:,|&|\+|\s+en\s+)\s*/i)
    .map((deel) => normaal(deel).replace(/^workshops?\s+/, ""))
    .filter((deel) => deel.length >= 3);
}

function dagenTussen(a: string, b: string): number {
  return Math.abs((new Date(a).getTime() - new Date(b).getTime()) / 86_400_000);
}

export interface MatchOutcome {
  bookingId: string | null;
  confidence: number;
  method: string;
  reasons: string[];
}

/**
 * Koppelt een factuur aan de meest waarschijnlijke boeking.
 *
 * De score is opgebouwd uit meerdere onafhankelijke signalen. Bij twijfel
 * (score onder de drempel) wordt er niets gekoppeld en komt de factuur in de
 * wachtrij "Controle nodig".
 */
export function matchInvoiceToBooking(
  invoice: InvoiceMatchInput,
  candidates: BookingCandidate[],
  { threshold = 0.6 }: { threshold?: number } = {}
): MatchOutcome {
  if (candidates.length === 0) {
    return { bookingId: null, confidence: 0, method: "none", reasons: ["Geen boekingen gevonden"] };
  }

  let best: { booking: BookingCandidate; score: number; reasons: string[] } | null = null;

  for (const booking of candidates) {
    let score = 0;
    const reasons: string[] = [];

    // 1. Exacte boekingsreferentie op de factuur.
    if (
      booking.reference &&
      invoice.reference &&
      invoice.reference.toLowerCase().includes(booking.reference.toLowerCase())
    ) {
      score += 0.6;
      reasons.push("Boekingsreferentie komt overeen");
    }

    // 2. Workshopnaam in een van de factuurregels.
    const nameHit = invoice.lineHints.some(
      (hint) =>
        hint.workshopName &&
        booking.workshop_name.toLowerCase().includes(hint.workshopName.toLowerCase().replace(/^workshop\s+/i, ""))
    );
    if (nameHit) {
      score += 0.25;
      reasons.push("Workshopnaam komt overeen met een factuurregel");
    }

    // 3. Aantal en duur komen overeen.
    const durationHit = invoice.lineHints.some(
      (hint) =>
        hint.workshopCount === booking.workshop_count &&
        hint.minutesPerWorkshop === booking.minutes_per_workshop
    );
    if (durationHit) {
      score += 0.2;
      reasons.push("Aantal rondes en duur komen overeen");
    }

    // 2b. Workshopnamen die los in de regels staan, bijvoorbeeld bij een
    // introductiedag: "4 workshops in 1 ronde - Workshop Theatersport ...".
    if (!nameHit && invoice.lineTexts?.length) {
      const regels = ` ${normaal(invoice.lineTexts.filter(Boolean).join(" "))} `;
      const namen = workshopNamen(
        [booking.workshop_name, (booking.notes ?? "").replace(/^geboekte workshops:\s*/i, "")].join(", ")
      );
      const treffers = [...new Set(namen)].filter((naam) => regels.includes(` ${naam} `));
      if (treffers.length >= 2) {
        score += 0.35;
        reasons.push("Meerdere workshops van de boeking staan op de factuur");
      } else if (treffers.length === 1) {
        score += 0.25;
        reasons.push("Een workshop van de boeking staat op de factuur");
      }
    }

    // 2c. De enige boeking van deze school rond de factuurdatum.
    if (invoice.invoiceDate && booking.scheduled_date) {
      const inDeBuurt = candidates.filter(
        (ander) => ander.scheduled_date && dagenTussen(invoice.invoiceDate!, ander.scheduled_date) <= 30
      );
      if (inDeBuurt.length === 1 && inDeBuurt[0].id === booking.id) {
        score += 0.25;
        reasons.push("Enige boeking van deze school rond de factuurdatum");
      }
    }

    // 4. Factuurdatum ligt dicht bij de workshopdatum.
    if (invoice.invoiceDate && booking.scheduled_date) {
      const days = Math.abs(
        (new Date(invoice.invoiceDate).getTime() - new Date(booking.scheduled_date).getTime()) /
          86_400_000
      );
      if (days <= 21) {
        score += 0.2;
        reasons.push("Factuurdatum ligt binnen drie weken van de workshopdatum");
      } else if (days <= 60) {
        score += 0.08;
        reasons.push("Factuurdatum ligt binnen twee maanden van de workshopdatum");
      }
    }

    if (!best || score > best.score) best = { booking, score, reasons };
  }

  if (!best || best.score < threshold) {
    return {
      bookingId: null,
      confidence: best?.score ?? 0,
      method: "uncertain",
      reasons: best?.reasons.length
        ? [...best.reasons, "Onvoldoende zekerheid voor automatische koppeling"]
        : ["Onvoldoende signalen voor automatische koppeling"],
    };
  }

  return {
    bookingId: best.booking.id,
    confidence: Math.min(1, best.score),
    method: "automatic",
    reasons: best.reasons,
  };
}

const STATE_MAP: Record<string, string> = {
  draft: "draft",
  scheduled: "open",
  open: "open",
  pending_payment: "pending_payment",
  reminded: "reminded",
  late: "late",
  paid: "paid",
  uncollectible: "uncollectible",
};

export function mapInvoiceState(state: string | null | undefined): string {
  if (!state) return "unknown";
  return STATE_MAP[state] ?? "unknown";
}
