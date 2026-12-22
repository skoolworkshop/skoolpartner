/**
 * Adres, telefoon en e-mail van een school herkennen op haar eigen website.
 *
 * Puur tekstwerk zonder netwerk, zodat het los te testen is. Eerst kijken we
 * naar gestructureerde gegevens (schema.org in JSON-LD), daarna naar de
 * zichtbare tekst. Wat het vaakst voorkomt, wint: een adres staat meestal in
 * de voettekst van elke pagina, een toevallig ander adres in een nieuwsbericht
 * maar één keer.
 */
import { normalizePhone } from "@/lib/phone";
import { normalizePostalCode } from "@/lib/registration";

export interface WebsiteGegevens {
  street?: string;
  houseNumber?: string;
  houseNumberAddition?: string;
  postalCode?: string;
  city?: string;
  phone?: string;
  email?: string;
}

const ENTITEITEN: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  quot: '"',
  apos: "'",
  lt: "<",
  gt: ">",
  ndash: "-",
  mdash: "-",
  euml: "ë",
  eacute: "é",
  egrave: "è",
  iuml: "ï",
  ouml: "ö",
  uuml: "ü",
};

function ontsleutel(tekst: string): string {
  return tekst
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (geheel, naam) => ENTITEITEN[naam.toLowerCase()] ?? geheel);
}

/** De zichtbare tekst, met een nieuwe regel waar een blok of regelafbreking stond. */
export function zichtbareRegels(html: string): string[] {
  const tekst = ontsleutel(
    html
      .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/td|\/tr|\/address|\/span|\/a|p|div|li|address)\b[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  );
  return tekst
    .split(/\n|\s[|•·]\s/)
    .map((regel) => regel.replace(/[\u2013\u2014]/g, "-").replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

const STRAAT = /^([\p{L}][\p{L}'’.\- ]{1,60}?)\s+(\d{1,5})(?:\s*-?\s*([a-zA-Z]{1,3}|\d{1,3}))?$/u;
const POSTCODE_PLAATS = /^([1-9]\d{3}\s?[A-Za-z]{2})\s+([\p{L}][\p{L}'’.\- ]{1,40})$/u;

function telOp<T>(lijst: T[], sleutel: (t: T) => string): T | undefined {
  const tellingen = new Map<string, { item: T; aantal: number; eerste: number }>();
  lijst.forEach((item, i) => {
    const k = sleutel(item);
    const huidig = tellingen.get(k);
    if (huidig) huidig.aantal += 1;
    else tellingen.set(k, { item, aantal: 1, eerste: i });
  });
  return [...tellingen.values()].sort((a, b) => b.aantal - a.aantal || a.eerste - b.eerste)[0]?.item;
}

interface Adres {
  street: string;
  houseNumber: string;
  houseNumberAddition: string;
  postalCode: string;
  city: string;
}

function maakAdres(straat: RegExpMatchArray, postcodePlaats: RegExpMatchArray): Adres | null {
  const postcode = normalizePostalCode(postcodePlaats[1]);
  if (!postcode) return null;
  const plaats = postcodePlaats[2].trim().split(" ").slice(0, 4).join(" ");
  return {
    street: straat[1].trim(),
    houseNumber: String(Number(straat[2])),
    houseNumberAddition: (straat[3] ?? "").trim(),
    postalCode: postcode,
    city: plaats,
  };
}

/** Adressen in de tekst: straat en huisnummer, gevolgd door postcode en plaats. */
function adressenInTekst(regels: string[]): Adres[] {
  const gevonden: Adres[] = [];
  // Stukjes per regel, ook gesplitst op komma's: "Singel 124, 6584 BK Molenhoek".
  const stukken = regels.flatMap((regel) => regel.split(/\s*,\s*/)).filter(Boolean);
  for (let i = 0; i < stukken.length; i++) {
    const postcodePlaats = stukken[i].match(POSTCODE_PLAATS);
    if (postcodePlaats && i > 0) {
      const straat = stukken[i - 1].match(STRAAT);
      if (straat) {
        const adres = maakAdres(straat, postcodePlaats);
        if (adres) gevonden.push(adres);
        continue;
      }
    }
    // Alles op één regel zonder komma: "Singel 124 6584 BK Molenhoek".
    const samen = stukken[i].match(
      /^([\p{L}][\p{L}'’.\- ]{1,60}?)\s+(\d{1,5})(?:\s*([a-zA-Z]{1,2}))?\s+([1-9]\d{3}\s?[A-Z]{2})\s+([\p{L}][\p{L}'’.\- ]{1,40})$/u,
    );
    if (samen) {
      const adres = maakAdres(
        [samen[0], samen[1], samen[2], samen[3]] as unknown as RegExpMatchArray,
        [samen[0], samen[4], samen[5]] as unknown as RegExpMatchArray,
      );
      if (adres) gevonden.push(adres);
    }
  }
  return gevonden;
}

/** Gegevens uit schema.org (JSON-LD), als de site die heeft. */
function uitJsonLd(html: string): { adressen: Adres[]; telefoons: string[]; emails: string[] } {
  const adressen: Adres[] = [];
  const telefoons: string[] = [];
  const emails: string[] = [];
  const blokken = html.match(/<script[^>]+application\/ld\+json[^>]*>[\s\S]*?<\/script>/gi) ?? [];

  const bekijk = (waarde: unknown, diepte: number): void => {
    if (diepte > 8 || !waarde || typeof waarde !== "object") return;
    if (Array.isArray(waarde)) {
      waarde.forEach((w) => bekijk(w, diepte + 1));
      return;
    }
    const o = waarde as Record<string, unknown>;
    const adres = o.address;
    if (adres && typeof adres === "object" && !Array.isArray(adres)) {
      const a = adres as Record<string, unknown>;
      const straatTekst = typeof a.streetAddress === "string" ? a.streetAddress.trim() : "";
      const straat = straatTekst.match(STRAAT);
      const postcode = typeof a.postalCode === "string" ? normalizePostalCode(a.postalCode) : null;
      const plaats = typeof a.addressLocality === "string" ? a.addressLocality.trim() : "";
      if (straat && postcode && plaats) {
        adressen.push({
          street: straat[1].trim(),
          houseNumber: String(Number(straat[2])),
          houseNumberAddition: (straat[3] ?? "").trim(),
          postalCode: postcode,
          city: plaats,
        });
      }
    }
    if (typeof o.telephone === "string") telefoons.push(o.telephone);
    if (typeof o.email === "string") emails.push(o.email.replace(/^mailto:/i, ""));
    Object.values(o).forEach((w) => bekijk(w, diepte + 1));
  };

  for (const blok of blokken) {
    const inhoud = blok.replace(/^<script[^>]*>/i, "").replace(/<\/script>$/i, "");
    try {
      bekijk(JSON.parse(inhoud), 0);
    } catch {
      // Kapotte JSON-LD komt voor; dan gewoon de tekst.
    }
  }
  return { adressen, telefoons, emails };
}

function telefoonnummers(html: string, regels: string[]): string[] {
  const uitLinks = [...html.matchAll(/href=["']tel:([^"']+)["']/gi)].map((m) => decodeURIComponent(m[1]));
  const uitTekst = regels.flatMap((regel) =>
    [...regel.matchAll(/(?:\+31|0031|\b0)[\s\-()]*(?:\d[\s\-()]*){8,9}\d?/g)].map((m) => m[0]),
  );
  return [...uitLinks, ...uitTekst]
    .map((n) => {
      const cijfers = n.replace(/[^\d+]/g, "");
      // Alleen een Nederlands nummer van de juiste lengte.
      const nl = cijfers.replace(/^\+31|^0031/, "0");
      if (!/^0\d{9}$/.test(nl)) return null;
      const r = normalizePhone(nl);
      return r.ok && r.value ? r.value : null;
    })
    .filter((n): n is string => Boolean(n));
}

const EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;

function emailadressen(html: string, regels: string[]): string[] {
  const uitLinks = [...html.matchAll(/href=["']mailto:([^"'?]+)/gi)].map((m) => decodeURIComponent(m[1]));
  const uitTekst = regels.flatMap((regel) => regel.match(EMAIL) ?? []);
  return [...uitLinks, ...uitTekst]
    .map((e) => e.trim().toLowerCase())
    .filter((e) => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(e))
    .filter((e) => !/(noreply|no-reply|example\.|sentry|wixpress|\.png|\.jpg)/.test(e));
}

/** Haalt adres, telefoon en e-mail uit de HTML van een pagina. Domein: om eigen e-mailadressen voorrang te geven. */
export function vindGegevensOpWebsite(html: string, domein?: string): WebsiteGegevens {
  const regels = zichtbareRegels(html);
  const ld = uitJsonLd(html);

  const adres =
    telOp(ld.adressen, (a) => `${a.postalCode}|${a.houseNumber}`) ??
    telOp(adressenInTekst(regels), (a) => `${a.postalCode}|${a.houseNumber}`);

  const telefoon = telOp([...telefoonnummers(ld.telefoons.join(" "), ld.telefoons), ...telefoonnummers(html, regels)], (t) => t);

  const alleMails = [...ld.emails.map((e) => e.toLowerCase()), ...emailadressen(html, regels)];
  const eigenDomein = (domein ?? "").replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").toLowerCase();
  const eigen = eigenDomein ? alleMails.filter((e) => e.endsWith(`@${eigenDomein}`) || e.endsWith(`.${eigenDomein}`)) : [];
  const email = telOp(eigen.length > 0 ? eigen : alleMails, (e) => e);

  return {
    ...(adres ?? {}),
    ...(telefoon ? { phone: telefoon } : {}),
    ...(email ? { email } : {}),
  };
}

/** Links op deze pagina naar een contactpagina op dezelfde site. */
export function contactLinks(html: string, basisUrl: string): string[] {
  const basis = new URL(basisUrl);
  const links = [...html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
    .filter((m) => /contact|adres|bereikbaar|locatie/i.test(`${m[1]} ${m[2].replace(/<[^>]+>/g, " ")}`))
    .map((m) => {
      try {
        return new URL(m[1], basis).toString();
      } catch {
        return null;
      }
    })
    .filter((u): u is string => Boolean(u) && new URL(u!).hostname.replace(/^www\./, "") === basis.hostname.replace(/^www\./, ""));
  return [...new Set(links)].slice(0, 2);
}
