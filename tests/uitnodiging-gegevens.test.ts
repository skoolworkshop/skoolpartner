import { describe, expect, it } from "vitest";

import {
  exactEmailPatroon,
  geldigeContactwaarden,
  leesDetails,
  metadataAlsBron,
  ontbrekendeVelden,
  profielAlsBron,
  samengevoegdeContactgegevens,
  splitsNaam,
  vulAan,
} from "@/lib/organizations/uitnodiging-gegevens";

/**
 * Bij activeren vragen we alleen contactgegevens. Alles wat al ergens over
 * dit e-mailadres bekend is, nemen we over; het adres van de school speelt
 * geen rol.
 */

const persoon = { firstName: "Anne", lastName: "de Vries", jobTitle: "Cultuurcoördinator", phone: "0612345678" };

describe("contactgegevens van een genodigde", () => {
  it("is compleet met naam, functie en telefoon: geen formulier, ook zonder schooladres", () => {
    expect(ontbrekendeVelden(samengevoegdeContactgegevens([persoon]))).toEqual([]);
  });

  it("noemt alleen wat ontbreekt", () => {
    const bekend = samengevoegdeContactgegevens([{ firstName: "Anne" }]);
    expect(ontbrekendeVelden(bekend)).toEqual(["lastName", "jobTitle", "phone"]);
  });

  it("neemt per veld de eerste bron met een waarde", () => {
    const bekend = samengevoegdeContactgegevens([
      profielAlsBron({ full_name: "Anne Baukje Jansen", phone: null, job_title: " " }),
      metadataAlsBron({ first_name: "Annie", phone: "0687654321" }),
      leesDetails({ jobTitle: "Docent CKV", phone: "0611111111" }),
    ]);
    expect(bekend).toEqual({
      firstName: "Anne",
      lastName: "Baukje Jansen",
      jobTitle: "Docent CKV",
      phone: "0687654321",
    });
  });

  it("laat losse naamvelden in het profiel voorgaan op de volledige naam", () => {
    expect(profielAlsBron({ first_name: "Anne", last_name: "Bakker", full_name: "A. Bakker-de Wit" })).toMatchObject({
      firstName: "Anne",
      lastName: "Bakker",
    });
  });

  it("kan een naam van een contactpersoon of budgethouder splitsen", () => {
    expect(splitsNaam("  Jessica   Ratering ")).toEqual({ firstName: "Jessica", lastName: "Ratering" });
    expect(splitsNaam("Jessica")).toEqual({ firstName: "Jessica" });
    expect(splitsNaam(null)).toEqual({});
  });

  it("laat de gebruiker alleen de ontbrekende velden invullen, niet de bekende overschrijven", () => {
    const bekend = samengevoegdeContactgegevens([{ firstName: "Anne", lastName: "de Vries" }]);
    const samen = vulAan(bekend, { firstName: "Iemand anders", jobTitle: "Docent", phone: "06 1234 5678" });
    expect(samen.firstName).toBe("Anne");
    expect(samen.jobTitle).toBe("Docent");
    expect(ontbrekendeVelden(samen)).toEqual([]);
  });

  it("bewaart wat klopt, ook als er nog iets ontbreekt", () => {
    const waarden = geldigeContactwaarden({ firstName: "Anne", lastName: "", jobTitle: "x", phone: "06-12345678" });
    expect(waarden).toEqual({ firstName: "Anne", phone: "+31612345678" });
  });

  it("vraagt een ongeldig bekend telefoonnummer opnieuw", () => {
    expect(ontbrekendeVelden(samengevoegdeContactgegevens([{ ...persoon, phone: "123" }]))).toEqual(["phone"]);
  });

  it("leest alleen bekende tekstvelden uit de uitnodiging", () => {
    expect(leesDetails({ firstName: " Anne ", phone: 12, extra: "x" })).toEqual({
      firstName: "Anne",
      lastName: undefined,
      jobTitle: undefined,
      phone: undefined,
    });
    expect(leesDetails(null)).toEqual({});
    expect(leesDetails(["x"])).toEqual({});
  });

  it("zoekt een e-mailadres exact, zonder jokers", () => {
    expect(exactEmailPatroon(" anne_b%x@school.nl ")).toBe("anne\\_b\\%x@school.nl");
  });
});
