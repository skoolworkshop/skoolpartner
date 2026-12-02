import { describe, expect, it } from "vitest";

import { adresUitTekst, herkenLocatie, type KandidaatLocatie } from "@/lib/organizations/herkenning";
import { beginSchooljaar, inOverzicht, overzichtVanaf } from "@/lib/loyalty/period";
import { bewijsUitFactuur } from "@/lib/integrations/moneybird/sync";
import type { MoneybirdSalesInvoice } from "@/lib/integrations/moneybird/client";

/**
 * Bij welke schoollocatie hoort een factuur of boeking?
 * Verzonnen scholen, verzonnen mensen, verzonnen adressen.
 */

const zonnebloem: KandidaatLocatie = {
  id: "zonnebloem",
  naam: "Zonnebloem Lyceum",
  postcode: "1234 AB",
  huisnummer: "10",
  plaats: "Voorbeeldstad",
  emails: ["sanne.devries@gmail.com"],
  personen: ["Sanne de Vries"],
  moneybirdContacten: [],
};

const klaproos: KandidaatLocatie = {
  id: "klaproos",
  naam: "Klaproos College",
  postcode: "1234 CD",
  huisnummer: "5",
  plaats: "Voorbeeldstad",
  emails: ["p.jansen@stichting-voorbeeld.nl"],
  personen: ["Piet Jansen"],
  moneybirdContacten: [],
};

const kandidaten = [zonnebloem, klaproos];

describe("locatie herkennen", () => {
  it("koppelt op naam van school en contactpersoon, ook met een ander e-mailadres", () => {
    const uitkomst = herkenLocatie(
      {
        sterkeEmails: ["s.devries@zonnebloem.nl"],
        personen: ["Sanne de Vries"],
        organisatieNamen: ["Zonnebloem Lyceum, havo / vwo"],
      },
      kandidaten
    );
    expect(uitkomst).toMatchObject({ soort: "gevonden", organisatieId: "zonnebloem" });
  });

  it("koppelt een factuur aan facturen@ van een stichting via de contactpersoon op de factuur", () => {
    const uitkomst = herkenLocatie(
      {
        sterkeEmails: ["p.jansen@stichting-voorbeeld.nl"],
        zwakkeEmails: ["facturen@stichting-voorbeeld.nl"],
        organisatieNamen: ["Stichting Voorbeeld"],
      },
      kandidaten
    );
    expect(uitkomst).toMatchObject({ soort: "gevonden", organisatieId: "klaproos" });
  });

  it("koppelt op postcode en huisnummer", () => {
    const uitkomst = herkenLocatie({ adressen: [{ postcode: "1234ab", huisnummer: "10" }] }, kandidaten);
    expect(uitkomst).toMatchObject({ soort: "gevonden", organisatieId: "zonnebloem" });
  });

  it("vindt een schoolnaam alleen niet genoeg", () => {
    const uitkomst = herkenLocatie({ organisatieNamen: ["Zonnebloem Lyceum"], plaatsen: ["Voorbeeldstad"] }, kandidaten);
    expect(uitkomst.soort).toBe("geen");
    if (uitkomst.soort === "geen") expect(uitkomst.suggestie).toBe("zonnebloem");
  });

  it("telt een gedeeld e-maildomein nooit mee", () => {
    const uitkomst = herkenLocatie({ sterkeEmails: ["iemand.anders@stichting-voorbeeld.nl"] }, kandidaten);
    expect(uitkomst.soort).toBe("geen");
  });

  it("laat de contactpersoon beslissen als een stichting bij twee scholen hoort", () => {
    const metKoppeling = kandidaten.map((k) => ({ ...k, moneybirdContacten: ["999"] }));
    const uitkomst = herkenLocatie(
      { moneybirdContactId: "999", sterkeEmails: ["sanne.devries@gmail.com"] },
      metKoppeling
    );
    expect(uitkomst).toMatchObject({ soort: "gevonden", organisatieId: "zonnebloem" });
  });

  it("gokt niet als twee scholen even goed passen", () => {
    const metKoppeling = kandidaten.map((k) => ({ ...k, moneybirdContacten: ["999"] }));
    const uitkomst = herkenLocatie({ moneybirdContactId: "999" }, metKoppeling);
    expect(uitkomst.soort).toBe("twijfel");
  });
});

describe("bewijs uit een Moneybird-factuur", () => {
  it("haalt contactpersoon, algemeen adres en schooladres uit de factuur", () => {
    const factuur = {
      id: "1",
      contact_id: "42",
      contact: {
        id: "42",
        company_name: "Zonnebloem Lyceum, havo / vwo",
        firstname: "",
        lastname: "",
        email: "administratie@zonnebloem.nl",
        customer_id: null,
        city: "Voorbeeldstad",
        send_invoices_to_email: "facturen@zonnebloem.nl",
        address1: "Bloemenweg 10",
        zipcode: "1234AB",
        contact_people: [{ firstname: "Sanne", lastname: "de Vries", email: "s.devries@zonnebloem.nl" }],
      },
      contact_person: { firstname: "Sanne", lastname: "de Vries", email: "s.devries@zonnebloem.nl" },
    } as unknown as MoneybirdSalesInvoice;

    const uitkomst = herkenLocatie(bewijsUitFactuur(factuur), kandidaten);
    expect(uitkomst).toMatchObject({ soort: "gevonden", organisatieId: "zonnebloem" });
  });
});

describe("adres uit een vrije regel", () => {
  it("leest straat, postcode en plaats", () => {
    expect(adresUitTekst("Zonnebloem Lyceum, Bloemenweg 10, 1234 AB Voorbeeldstad")).toEqual({
      postcode: "1234AB",
      huisnummer: "10",
      plaats: "Voorbeeldstad",
    });
  });
});

describe("schooljaar", () => {
  it("begint op 1 augustus", () => {
    expect(beginSchooljaar(new Date("2026-12-02T10:00:00Z"))).toBe("2026-08-01");
    expect(beginSchooljaar(new Date("2027-03-15T10:00:00Z"))).toBe("2026-08-01");
    expect(beginSchooljaar(new Date("2026-08-01T10:00:00Z"))).toBe("2026-08-01");
  });

  it("toont een nieuwe school haar facturen vanaf het begin van het schooljaar", () => {
    const nu = new Date("2026-12-02T10:00:00Z");
    expect(overzichtVanaf("2026-12-02T10:13:59Z", nu)).toBe("2026-08-01");
    // Wie al langer meedoet, houdt alles vanaf de eigen start.
    expect(overzichtVanaf("2025-03-10T09:00:00Z", nu)).toBe("2025-03-10");
  });
});

describe("factuur koppelen aan een introductiedag", () => {
  it("vindt de boeking via de workshopnamen in de regels en de datum", async () => {
    const { matchInvoiceToBooking } = await import("@/lib/integrations/moneybird/matching");
    const uitkomst = matchInvoiceToBooking(
      {
        reference: null,
        invoiceDate: "2026-08-12",
        lineHints: [],
        lineTexts: [
          "Starttarief",
          "*4 workshops in 1 ronde*\n- Workshop Theatersport (4 tegelijk)\n- Workshop Drums\n- Workshop Graffiti\n- Workshop Rap",
        ],
      },
      [
        {
          id: "dag",
          reference: null,
          workshop_name: "Workshop Graffiti, Workshop Drums, Workshop Rap, Workshop Theatersport",
          scheduled_date: "2026-08-19",
          workshop_count: 16,
          minutes_per_workshop: 60,
        },
      ]
    );
    expect(uitkomst.bookingId).toBe("dag");
  });
});

describe("overzicht van de klant", () => {
  it("toont een workshop van dit schooljaar, ook van voor de aanmelding", () => {
    const nu = new Date("2026-12-02T10:00:00Z");
    expect(inOverzicht("2026-08-19", "2026-12-02T10:13:59Z", nu)).toBe(true);
    expect(inOverzicht("2026-06-10", "2026-12-02T10:13:59Z", nu)).toBe(false);
    expect(inOverzicht("2026-08-19", null, nu)).toBe(false);
  });
});
