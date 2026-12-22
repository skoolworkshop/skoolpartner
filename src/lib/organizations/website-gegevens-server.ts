import "server-only";

import { haalOp } from "@/lib/organizations/logo";
import { domeinNaarUrl } from "@/lib/organizations/logo-parse";
import { contactLinks, vindGegevensOpWebsite, type WebsiteGegevens } from "@/lib/organizations/website-gegevens";

const MAX_HTML_BYTES = 768 * 1024;

async function pagina(url: string): Promise<string | null> {
  const antwoord = await haalOp(url, "text/html,application/xhtml+xml");
  if (!antwoord) return null;
  const type = antwoord.headers.get("content-type") ?? "";
  if (type && !type.includes("html")) return null;
  return (await antwoord.text()).slice(0, MAX_HTML_BYTES);
}

/**
 * Haalt adres, telefoon en e-mail van de eigen website van een school: eerst
 * de startpagina, en ontbreekt daar iets, dan de contactpagina. Alleen van
 * het opgegeven domein, met dezelfde veilige ophaalroute als het logo.
 * Lukt het niet, dan een leeg resultaat; het opslaan gaat altijd door.
 */
export async function haalGegevensVanWebsite(website: string): Promise<WebsiteGegevens> {
  const url = domeinNaarUrl(website);
  if (!url) return {};
  try {
    const html = await pagina(url);
    if (!html) return {};
    let gegevens = vindGegevensOpWebsite(html, url);
    if (!gegevens.postalCode || !gegevens.phone || !gegevens.email) {
      for (const link of contactLinks(html, url)) {
        const contactHtml = await pagina(link);
        if (!contactHtml) continue;
        const extra = vindGegevensOpWebsite(contactHtml, url);
        gegevens = {
          ...(gegevens.postalCode ? {} : pickAdres(extra)),
          ...gegevens,
          ...(gegevens.phone || !extra.phone ? {} : { phone: extra.phone }),
          ...(gegevens.email || !extra.email ? {} : { email: extra.email }),
        };
        if (gegevens.postalCode && gegevens.phone && gegevens.email) break;
      }
    }
    return gegevens;
  } catch (error) {
    console.error("[organisatie] gegevens van website ophalen mislukt", error instanceof Error ? error.message : "");
    return {};
  }
}

function pickAdres(g: WebsiteGegevens): WebsiteGegevens {
  return g.postalCode
    ? {
        street: g.street,
        houseNumber: g.houseNumber,
        houseNumberAddition: g.houseNumberAddition,
        postalCode: g.postalCode,
        city: g.city,
      }
    : {};
}
