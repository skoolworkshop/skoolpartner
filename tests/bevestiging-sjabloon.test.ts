import { describe, expect, it } from "vitest";

import { parseConfirmationEmail } from "@/lib/bookings/parser";

/**
 * De standaard bevestigingsmail van Skool Workshop, zoals die echt verstuurd
 * wordt. Verzonnen school, verzonnen persoon, verzonnen telefoonnummer.
 */
const MAIL = [
  "Beste Sanne,",
  "",
  "Bedankt voor je akkoord! Hierbij bevestigen wij de details van de door jou geboekte workshops op 08-12-2026 bij Zonnebloem Lyceum. Hieronder vind je een overzicht van de planning en afspraken:",
  "",
  "Naam workshop(s): Workshop Vlog & Workshop Videoclip Maken​",
  "",
  "Tijdstip workshop: 12:00 uur",
  "",
  "Aantal workshoprondes:2",
  "",
  "Aantal personen: 14​",
  "",
  "Locatie",
  "",
  "Zonnebloem Lyceum",
  "",
  "Bloemenweg 10, 1234 AB Voorbeeldstad",
  "",
  "Zonnebloem Lyceum",
  "",
  "Contact",
  "",
  "Opdrachtgever: Sanne de Vries, 0600000000",
  "",
  "Skool Workshop: 085-0000000",
  "",
  "Tijdschema",
  "",
  "11:45u Aankomst workshopdocent",
  "",
  "11:45u-12:00u Voorbereiding workshopruimte",
  "",
  "12:00u-12:45u Workshopronde 1 (Vloggen)",
  "",
  "13:15u-14:00u Workshopronde 2 (Videoclip Maken)",
  "",
  "14:00u-14:15u Afbouw / vertrek workshopdocent",
  "",
  "Financiën",
  "",
  "De factuur wordt zeven dagen voor aanvang van de workshop verstuurd.",
  "",
  "Met vriendelijke groet,",
  "",
  "Afwezig: vrijdag",
].join("\n");

const INSTELLINGEN = {
  confirmationLabel: "Mijn Skool/Boekingsbevestiging",
  allowedFromDomains: ["skoolworkshop.nl"],
  minimumBookingMinutes: 60,
};

function lees(overschrijf: Partial<Parameters<typeof parseConfirmationEmail>[0]> = {}) {
  return parseConfirmationEmail(
    {
      messageId: "m1",
      threadId: "t1",
      from: "boekingen@skoolworkshop.nl",
      to: ["s.devries@zonnebloem.nl"],
      subject: "Bevestiging workshop Vlog & Videoclip op 08-12-2026 in Voorbeeldstad",
      bodyText: MAIL,
      ...overschrijf,
    },
    INSTELLINGEN
  );
}

describe("standaard bevestigingsmail van Skool Workshop", () => {
  it("herkent hem als definitieve bevestiging, ook zonder label", () => {
    const uitkomst = lees();
    expect(uitkomst.isConfirmation).toBe(true);
    expect(uitkomst.confidence).toBeGreaterThanOrEqual(0.95);
    expect(uitkomst.reviewReasons).toEqual([]);
  });

  it("haalt alle boekingsgegevens eruit", () => {
    const { extracted } = lees();
    expect(extracted).toMatchObject({
      organizationName: "Zonnebloem Lyceum",
      contactName: "Sanne de Vries",
      contactEmail: "s.devries@zonnebloem.nl",
      workshopName: "Workshop Vlog & Videoclip - Zonnebloem Lyceum",
      workshops: ["Workshop Vlog", "Workshop Videoclip Maken", "Vloggen"],
      workshopCount: 2,
      minutesPerWorkshop: 45,
      date: "2026-12-08",
      startTime: "12:00",
      endTime: "14:00",
      participants: 14,
    });
    expect(extracted.location).toBe("Zonnebloem Lyceum, Bloemenweg 10, 1234 AB Voorbeeldstad");
  });

  it("vertrouwt het sjabloon niet als iemand anders het doorstuurt", () => {
    const uitkomst = lees({ from: "iemand@zonnebloem.nl" });
    expect(uitkomst.confidence).toBeLessThan(0.95);
  });

  it("ziet een antwoord van de klant niet als nieuwe boeking", () => {
    const uitkomst = lees({ from: "s.devries@zonnebloem.nl", subject: "Re: Bevestiging workshop Vlog & Videoclip op 08-12-2026 in Voorbeeldstad" });
    expect(uitkomst.isConfirmation).toBe(false);
  });

  it("vraagt om controle als er meer workshops dan rondes staan", () => {
    const uitkomst = lees({
      bodyText: MAIL.replace("Workshop Vlog & Workshop Videoclip Maken", "Graffiti, Rap, Theatersport")
        .replace("13:15u-14:00u Workshopronde 2 (Videoclip Maken)\n", ""),
    });
    expect(uitkomst.reviewReasons.join(" ")).toContain("meer workshops dan rondes");
  });
});

describe("tekst die de database accepteert", () => {
  it("haalt nultekens en halve emoji weg, en laat hele emoji staan", async () => {
    const { schoneTekst } = await import("@/lib/bookings/ingest");
    const halfEmoji = "😀".slice(0, 1);
    expect(schoneTekst(`a\u0000b${halfEmoji}c😀`)).toBe("abc😀");
    expect(schoneTekst(null)).toBeNull();
  });
});

describe("platte-tekstversie met sterretjes en afgebroken regels", () => {
  it("leest dezelfde gegevens", () => {
    const platte = [
      "Beste Sanne,",
      "",
      "Bedankt voor je akkoord! Hierbij bevestigen wij de details van de door jou",
      "geboekte workshop op 19-01-2027 bij Zonnebloem Lyceum. Hieronder vind je een",
      "overzicht van de planning en afspraken:",
      "",
      "*Naam workshop(s):* Workshop Caribbean Drums",
      "",
      "*Tijdstip workshop:* 10.00-11:00 uur en 11:00-12:00 uur",
      "",
      "*Aantal workshoprondes:* 2",
      "",
      "*Aantal personen:* 24",
      "",
      "*Locatie*",
      "",
      "Zonnebloem Lyceum",
      "",
      "Bloemenweg 10",
      "",
      "1234 AB",
      "",
      "*Contact*",
      "",
      "Opdrachtgever: Sanne de Vries, 06-00000000",
      "",
      "*Tijdschema*",
      "",
      "09:30u Aankomst workshopdocent",
      "10:00u-11:00u Workshopronde 1",
      "11:00u-12:00u Workshopronde 2",
      "12:00u-12:15u Afbouw / vertrek workshopdocent",
    ].join("\n");

    const uitkomst = lees({
      bodyText: platte,
      subject: "Bevestiging Workshop Caribbean Drums op 19-01-2027 in Voorbeeldstad",
    });
    expect(uitkomst.isConfirmation).toBe(true);
    expect(uitkomst.reviewReasons).toEqual([]);
    expect(uitkomst.extracted).toMatchObject({
      organizationName: "Zonnebloem Lyceum",
      contactName: "Sanne de Vries",
      workshopName: "Workshop Caribbean Drums - Zonnebloem Lyceum",
      workshopCount: 2,
      minutesPerWorkshop: 60,
      date: "2027-01-19",
      participants: 24,
    });
  });
});

describe("introductiedag met meerdere groepen en workshops tegelijk", () => {
  it("telt elke workshop apart, over alle tijdschema's", () => {
    const dag = [
      "Beste Sanne,",
      "",
      "Bedankt voor je akkoord! Hierbij bevestigen wij de details van de door jou geboekte workshops op 19-08-2026 bij Zonnebloem Lyceum. Hieronder vind je een overzicht van de planning en afspraken:",
      "",
      "Naam workshop(s): Workshop Graffiti, Workshop Drums, Workshop Rap, Workshop Theatersport",
      "Tijdstip workshop: 11:00 uur",
      "Aantal workshoprondes: 2",
      "Aantal personen: 211",
      "",
      "Locatie",
      "Zonnebloem Lyceum",
      "Bloemenweg 10",
      "1234AB Voorbeeldstad",
      "",
      "Contact",
      "Opdrachtgever: Sanne de Vries, +31 6 00000000",
      "",
      "Tijdschema 4VWO",
      "09:30u Aankomst workshopdocenten Theatersport",
      "09:30u-10:00u Voorbereiding workshopruimtes Theatersport",
      "10:00u-11:00u Workshopronde 1 (4x Workshop Theatersport)",
      "11:15u-12:15u Workshopronde 2 (1x Workshop Drums, 1x Workshop Graffiti, 2x Workshop Rap)",
      "",
      "Tijdschema 4Havo",
      "11:00u-12:00u Workshopronde 1 (4x Workshop Theatersport)",
      "12:15u-13:15u Workshopronde 2 (1x Workshop Drums, 1x Workshop Graffiti, 2x Workshop Rap)",
      "13:15u-13:30u Afbouw / vertrek workshopdocenten",
    ].join("\n");

    const uitkomst = lees({ bodyText: dag, subject: "Bevestiging Introductiedag op 19-08-2026 in Voorbeeldstad" });
    expect(uitkomst.isConfirmation).toBe(true);
    expect(uitkomst.reviewReasons).toEqual([]);
    expect(uitkomst.extracted).toMatchObject({
      organizationName: "Zonnebloem Lyceum",
      workshopName: "Introductiedag - Zonnebloem Lyceum",
      workshops: ["Workshop Graffiti", "Workshop Drums", "Workshop Rap", "Workshop Theatersport"],
      workshopCount: 16,
      minutesPerWorkshop: 60,
      date: "2026-08-19",
      startTime: "10:00",
      endTime: "13:15",
      participants: 211,
      location: "Zonnebloem Lyceum, Bloemenweg 10, 1234AB Voorbeeldstad",
    });
  });
});

describe("tijdschema per groep", () => {
  it("leest de rondes, tijden en workshops per groep", async () => {
    const { extractSkoolSjabloon, leesbareTekst } = await import("@/lib/bookings/parser/extract");
    const tekst = leesbareTekst(
      [
        "Naam workshop(s): Workshop Graffiti, Workshop Rap",
        "Tijdschema 4VWO",
        "09:30u Aankomst workshopdocenten",
        "10:00u-11:00u Workshopronde 1 (4x Workshop Theatersport)",
        "11:15u-12:15u Workshopronde 2 (1x Workshop Graffiti, 2x Workshop Rap)",
        "",
        "Tijdschema 4Havo",
        "11:00u-12:00u Workshopronde 1 (4x Workshop Theatersport)",
        "",
        "Benodigdheden Graffiti",
        "De opdrachtgever zorgt voor afvalbakken.",
      ].join("\n")
    );
    const { programma } = extractSkoolSjabloon(tekst, "Bevestiging Introductiedag op 19-08-2026 in Voorbeeldstad");
    expect(programma.map((groep) => groep.groep)).toEqual(["4VWO", "4Havo"]);
    expect(programma[0].regels).toHaveLength(3);
    expect(programma[0].regels[0]).toMatchObject({ start: "09:30", eind: null, workshops: null });
    expect(programma[0].regels[2]).toMatchObject({
      start: "11:15",
      eind: "12:15",
      workshops: [
        { aantal: 1, naam: "Workshop Graffiti" },
        { aantal: 2, naam: "Workshop Rap" },
      ],
    });
  });
});
