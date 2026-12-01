import { describe, expect, it } from "vitest";

import { maakMailHtml, metDomein, STANDAARD_HANDTEKENING } from "@/lib/inschrijving/handtekening";
import { aanhef, voornaam } from "@/lib/mail/aanhef";

/**
 * Elke mail van Skool Workshop: Hoi met de voornaam, het logo bovenaan, een
 * oranje knop als er iets te doen is, de handtekening en onderaan de gegevens
 * van Skool Workshop.
 */

describe("de aanhef", () => {
  it("gebruikt de voornaam", () => {
    expect(aanhef("Marieke de Vries")).toBe("Hoi Marieke,");
    expect(aanhef("Fenna")).toBe("Hoi Fenna,");
  });

  it("maakt een naam in hoofdletters of kleine letters netjes", () => {
    expect(voornaam("MARIEKE DE VRIES")).toBe("Marieke");
    expect(voornaam("marieke")).toBe("Marieke");
    expect(voornaam("Anne-Marie")).toBe("Anne-Marie");
  });

  it("zegt alleen Hoi als er geen bruikbare naam is", () => {
    expect(aanhef(null)).toBe("Hoi,");
    expect(aanhef("")).toBe("Hoi,");
    expect(aanhef("   ")).toBe("Hoi,");
    expect(aanhef("marieke@school.test")).toBe("Hoi,");
    expect(aanhef("J. de Vries")).toBe("Hoi,");
    expect(aanhef("123")).toBe("Hoi,");
  });
});

describe("de mail in huisstijl", () => {
  const html = maakMailHtml({
    tekst: "Hoi Marieke,\n\nDe resultaten staan klaar.",
    handtekening: metDomein(STANDAARD_HANDTEKENING, "https://mijn.skoolworkshop.nl"),
    naschrift: { tekst: "Bekijk de resultaten", url: "https://mijn.skoolworkshop.nl/resultaten" },
    reden: "Je krijgt deze mail omdat je contactpersoon bent.",
  });

  it("begint met het logo, met een oranje streep erboven", () => {
    const logo = html.indexOf("https://mijn.skoolworkshop.nl/brand/skool-workshop-logo.png");
    const aanhefPlek = html.indexOf("Hoi Marieke,");
    expect(logo).toBeGreaterThan(0);
    expect(logo).toBeLessThan(aanhefPlek);
    expect(html).toContain("background:#F39200");
  });

  it("zet het logo maar één keer in de mail", () => {
    expect(html.split("skool-workshop-logo.png").length - 1).toBe(1);
  });

  it("maakt van de link een oranje knop", () => {
    expect(html).toMatch(/<a href="https:\/\/mijn\.skoolworkshop\.nl\/resultaten"[^>]*>Bekijk de resultaten<\/a>/);
  });

  it("heeft onderaan de gegevens van Skool Workshop en de reden", () => {
    const voet = html.slice(html.lastIndexOf("Met vriendelijke groet,"));
    expect(voet).toContain("Goeseelsstraat 27, Breda");
    expect(voet).toContain("www.skoolworkshop.nl");
    expect(voet).toContain("Je krijgt deze mail omdat je contactpersoon bent.");
    for (const kanaal of STANDAARD_HANDTEKENING.social) expect(voet).toContain(`href="${kanaal.url}"`);
  });

  it("blijft Outlook-proof: tabellen en opmaak inline", () => {
    expect(html).not.toContain("<style");
    expect(html).not.toContain("class=");
    expect(html).not.toContain("display:flex");
  });

  it("laat een onveilige knop weg in plaats van hem te tonen", () => {
    const zonder = maakMailHtml({ tekst: "Hoi,", naschrift: { tekst: "Klik", url: "javascript:alert(1)" } });
    expect(zonder).not.toContain("javascript:");
  });
});
