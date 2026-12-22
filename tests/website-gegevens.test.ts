import { describe, expect, it } from "vitest";

import { contactLinks, vindGegevensOpWebsite } from "@/lib/organizations/website-gegevens";

/** Een voettekst zoals op veel schoolsites, met het adres op twee regels. */
const voettekst = `
<html><body>
<nav><a href="/contact/">Contact</a></nav>
<main><p>Nieuws: excursie naar Museumstraat 1, 1234 AB Elders.</p></main>
<footer>
  <h4>Adresgegevens</h4>
  <p>Singel 124<br>6584 BK Molenhoek</p>
  <a href="https://maps.google.com">Plan je route</a>
  <ul>
    <li><a href="tel:024 – 3584186">024 – 3584186</a></li>
    <li>Mail <a href="mailto:info@kandinskymolenhoek.nl">info@kandinskymolenhoek.nl</a></li>
  </ul>
</footer>
<div class="mobiel"><p>Singel 124<br>6584 BK Molenhoek</p></div>
</body></html>`;

describe("gegevens van een schoolwebsite", () => {
  it("vindt adres, telefoon en e-mail in de voettekst", () => {
    expect(vindGegevensOpWebsite(voettekst, "https://kandinskymolenhoek.nl")).toEqual({
      street: "Singel",
      houseNumber: "124",
      houseNumberAddition: "",
      postalCode: "6584 BK",
      city: "Molenhoek",
      phone: "+31243584186",
      email: "info@kandinskymolenhoek.nl",
    });
  });

  it("kiest het adres dat het vaakst voorkomt", () => {
    expect(vindGegevensOpWebsite(voettekst).street).toBe("Singel");
  });

  it("leest een adres op één regel met een toevoeging", () => {
    const g = vindGegevensOpWebsite("<p>Bezoekadres: </p><p>Dorpsstraat 12a, 4811 AB Breda</p>");
    expect(g).toMatchObject({ street: "Dorpsstraat", houseNumber: "12", houseNumberAddition: "a", postalCode: "4811 AB", city: "Breda" });
  });

  it("gebruikt schema.org als dat er is", () => {
    const html = `<script type="application/ld+json">{"@type":"School","address":{"@type":"PostalAddress","streetAddress":"Kerkweg 5","postalCode":"1234ab","addressLocality":"Gouda"},"telephone":"0182-123456","email":"info@school.nl"}</script>`;
    expect(vindGegevensOpWebsite(html)).toEqual({
      street: "Kerkweg",
      houseNumber: "5",
      houseNumberAddition: "",
      postalCode: "1234 AB",
      city: "Gouda",
      phone: "+31182123456",
      email: "info@school.nl",
    });
  });

  it("geeft niets terug als er niets te vinden is", () => {
    expect(vindGegevensOpWebsite("<p>Welkom op onze site</p>")).toEqual({});
  });

  it("vindt de contactpagina op dezelfde site", () => {
    expect(contactLinks(voettekst, "https://kandinskymolenhoek.nl")).toEqual(["https://kandinskymolenhoek.nl/contact/"]);
  });
});
