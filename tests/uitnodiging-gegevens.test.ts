import { describe, expect, it } from "vitest";

import {
  leesDetails,
  ontbrekendeVelden,
  samengevoegdeGegevens,
  vulAan,
} from "@/lib/organizations/uitnodiging-gegevens";

/**
 * Wat we al weten van een genodigde, en wat hij nog moet aanvullen. Dezelfde
 * lat als bij zelf registreren.
 */

const school = {
  name: "Kandinsky College Molenhoek",
  street: "Kerkstraat",
  house_number: "10",
  house_number_addition: null,
  postal_code: "6584 AA",
  city: "Molenhoek",
  has_cjp: null,
  cjp_school_number: null,
};
const persoon = { firstName: "Anne", lastName: "de Vries", jobTitle: "Cultuurcoördinator", phone: "0612345678" };

describe("gegevens van een genodigde", () => {
  it("is compleet als school en persoon bekend zijn: geen formulier", () => {
    const bekend = samengevoegdeGegevens({ profiel: null, details: persoon, organisatie: school });
    expect(ontbrekendeVelden(bekend)).toEqual([]);
  });

  it("noemt alleen wat ontbreekt", () => {
    const bekend = samengevoegdeGegevens({
      profiel: null,
      details: { firstName: "Anne" },
      organisatie: { ...school, street: null, house_number: null, postal_code: null },
    });
    expect(new Set(ontbrekendeVelden(bekend))).toEqual(
      new Set(["lastName", "jobTitle", "phone", "street", "houseNumber", "postalCode"]),
    );
  });

  it("gebruikt eerst het eigen profiel, dan de uitnodiging", () => {
    const bekend = samengevoegdeGegevens({
      profiel: { full_name: "Anne Baukje Jansen", phone: "0687654321", job_title: null },
      details: persoon,
      organisatie: school,
    });
    expect(bekend.firstName).toBe("Anne");
    expect(bekend.lastName).toBe("Baukje Jansen");
    expect(bekend.phone).toBe("0687654321");
    expect(bekend.jobTitle).toBe("Cultuurcoördinator");
  });

  it("laat de gebruiker alleen de ontbrekende velden invullen, niet de bekende overschrijven", () => {
    const bekend = samengevoegdeGegevens({
      profiel: null,
      details: persoon,
      organisatie: { ...school, street: null, house_number: null, postal_code: null },
    });
    const samen = vulAan(bekend, {
      street: "Dorpsstraat",
      houseNumber: "5",
      houseNumberAddition: "a",
      postalCode: "6584ab",
      organizationName: "Andere school",
      firstName: "Iemand anders",
    });
    expect(samen.street).toBe("Dorpsstraat");
    expect(samen.houseNumberAddition).toBe("a");
    expect(samen.organizationName).toBe("Kandinsky College Molenhoek");
    expect(samen.firstName).toBe("Anne");
    expect(ontbrekendeVelden(samen)).toEqual([]);
  });

  it("leest alleen bekende tekstvelden uit de uitnodiging", () => {
    expect(leesDetails({ firstName: " Anne ", phone: 12, extra: "x" })).toEqual({
      firstName: "Anne",
      lastName: undefined,
      jobTitle: undefined,
      phone: undefined,
    });
    expect(leesDetails(null)).toEqual({});
    expect(leesDetails(["a"])).toEqual({});
  });
});
