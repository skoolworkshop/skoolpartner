import { describe, expect, it } from "vitest";

import {
  CREDIT_TYPE_LABELS,
  PARKING_STATUS_LABELS,
  amountFieldValue,
  checkSpend,
  formatCentsPlain,
  parseAmountToCents,
  remainingAfter,
  validateParkingInput,
  type ParkingInput,
} from "@/lib/tegoed/regels";

describe("bedragen inlezen", () => {
  it("kent geen minimum en geen maximum voor het parkeren", () => {
    expect(parseAmountToCents("0,01").cents).toBe(1);
    expect(parseAmountToCents("25").cents).toBe(2500);
    expect(parseAmountToCents("75.000").cents).toBe(7500000);
    expect(parseAmountToCents("250.000,00").cents).toBe(25000000);
    expect(parseAmountToCents("0").ok).toBe(false);
  });

  it("leest een rond bedrag", () => {
    expect(parseAmountToCents("1250").cents).toBe(125000);
  });

  it("leest een Nederlands bedrag met punt en komma", () => {
    expect(parseAmountToCents("1.250,50").cents).toBe(125050);
    expect(parseAmountToCents("1.250,00").cents).toBe(125000);
    expect(parseAmountToCents("10.000").cents).toBe(1000000);
  });

  it("leest ook de Engelse schrijfwijze", () => {
    expect(parseAmountToCents("1250.50").cents).toBe(125050);
    expect(parseAmountToCents("1,250.50").cents).toBe(125050);
  });

  it("negeert het euroteken en spaties", () => {
    expect(parseAmountToCents("€ 750,00").cents).toBe(75000);
    expect(parseAmountToCents(" 750 ").cents).toBe(75000);
  });

  it("vult één cijfer achter de komma aan tot centen", () => {
    expect(parseAmountToCents("12,5").cents).toBe(1250);
  });

  it("weigert wat geen bedrag is", () => {
    expect(parseAmountToCents("").ok).toBe(false);
    expect(parseAmountToCents("veel").ok).toBe(false);
    expect(parseAmountToCents("-500").ok).toBe(false);
    expect(parseAmountToCents("0").ok).toBe(false);
    expect(parseAmountToCents("0,00").ok).toBe(false);
  });

  it("weigert een bedrag dat overduidelijk een typefout is", () => {
    expect(parseAmountToCents("99999999").ok).toBe(false);
  });

  it("laat het invulveld leeg als er nog geen bedrag is", () => {
    expect(amountFieldValue(null)).toBe("");
    expect(amountFieldValue(0)).toBe("");
    expect(amountFieldValue(125000)).toBe(formatCentsPlain(125000));
  });
});

describe("de aanvraag controleren", () => {
  const goed: ParkingInput = {
    schoolName: "De Goudse Waarden",
    cjpSchoolNumber: "123456",
    holderName: "Sanne de Vries",
    holderEmail: "s.devries@goudsewaarden.nl",
    holderPhone: "+31612345678",
    amount: "750,00",
  };

  it("keurt een volledig ingevulde aanvraag goed", () => {
    const uitkomst = validateParkingInput(goed);
    expect(uitkomst.ok).toBe(true);
    expect(uitkomst.snapshot).toEqual({
      schoolName: "De Goudse Waarden",
      cjpSchoolNumber: "123456",
      holderName: "Sanne de Vries",
      holderEmail: "s.devries@goudsewaarden.nl",
      holderPhone: "+31612345678",
      amountCents: 75000,
      purpose: null,
    });
  });

  it("maakt het e-mailadres klein en haalt dubbele spaties weg", () => {
    const uitkomst = validateParkingInput(
      { ...goed, holderEmail: "  S.DeVries@Goudsewaarden.NL ", holderName: "Sanne   de Vries" }
    );
    expect(uitkomst.snapshot?.holderEmail).toBe("s.devries@goudsewaarden.nl");
    expect(uitkomst.snapshot?.holderName).toBe("Sanne de Vries");
  });

  it("laat de telefoon leeg als die niet is ingevuld", () => {
    const uitkomst = validateParkingInput({ ...goed, holderPhone: "  " });
    expect(uitkomst.ok).toBe(true);
    expect(uitkomst.snapshot?.holderPhone).toBeNull();
  });

  it("eist een CJP-schoolnummer, want daar draait deze aanvraag om", () => {
    const uitkomst = validateParkingInput({ ...goed, cjpSchoolNumber: "" });
    expect(uitkomst.ok).toBe(false);
    expect(uitkomst.errors.cjpSchoolNumber).toBeTruthy();
  });

  it("weigert een adres dat geen e-mailadres is", () => {
    const uitkomst = validateParkingInput(
      { ...goed, holderEmail: "sanne apenstaartje school" }
    );
    expect(uitkomst.errors.holderEmail).toBeTruthy();
  });

  it("kent geen minimumbedrag: ook een klein bedrag mag", () => {
    expect(validateParkingInput({ ...goed, amount: "20,00" }).ok).toBe(true);
    expect(validateParkingInput({ ...goed, amount: "0,50" }).snapshot?.amountCents).toBe(50);
    // Nul of minder blijft natuurlijk niet kunnen.
    expect(validateParkingInput({ ...goed, amount: "0" }).ok).toBe(false);
  });

  it("noemt alle ontbrekende velden tegelijk, niet één voor één", () => {
    const uitkomst = validateParkingInput(
      { schoolName: "", cjpSchoolNumber: "", holderName: "", holderEmail: "", holderPhone: "", amount: "" }
    );
    expect(Object.keys(uitkomst.errors).sort()).toEqual([
      "amount",
      "cjpSchoolNumber",
      "holderEmail",
      "holderName",
      "schoolName",
    ]);
  });
});

describe("afboeken", () => {
  it("staat een bedrag binnen het saldo toe", () => {
    const uitkomst = checkSpend("250,00", 75000);
    expect(uitkomst.ok).toBe(true);
    expect(uitkomst.cents).toBe(25000);
  });

  it("staat precies het hele saldo toe", () => {
    expect(checkSpend("750,00", 75000).ok).toBe(true);
  });

  it("weigert één cent meer dan er staat", () => {
    const uitkomst = checkSpend("750,01", 75000);
    expect(uitkomst.ok).toBe(false);
    expect(uitkomst.message).toContain("750,00");
  });

  it("weigert afboeken zonder tegoed", () => {
    expect(checkSpend("10,00", 0).ok).toBe(false);
  });

  it("rekent het restant goed uit en gaat nooit onder nul", () => {
    expect(remainingAfter(75000, 25000)).toBe(50000);
    expect(remainingAfter(75000, 75000)).toBe(0);
    expect(remainingAfter(1000, 5000)).toBe(0);
  });
});

describe("de teksten die de klant ziet", () => {
  it("gebruikt gewone woorden, geen databasewaarden", () => {
    expect(PARKING_STATUS_LABELS.requested).toBe("Aangevraagd");
    expect(PARKING_STATUS_LABELS.in_review).toBe("In behandeling");
    expect(PARKING_STATUS_LABELS.confirmed).toBe("Bevestigd");
    expect(PARKING_STATUS_LABELS.rejected).toBe("Afgewezen");
    expect(CREDIT_TYPE_LABELS.parking).toBe("Tegoed geparkeerd");
    expect(CREDIT_TYPE_LABELS.spend).toBe("Tegoed gebruikt");
  });

  it("schrijft bedragen op zijn Nederlands", () => {
    expect(formatCentsPlain(125050)).toBe("1.250,50");
    expect(formatCentsPlain(5000)).toBe("50,00");
  });
});

/**
 * De belangrijkste regel van dit hele onderdeel, hier vastgelegd als test:
 * euro's en punten raken elkaar nergens. Als iemand ooit een omrekening
 * toevoegt, valt deze test om.
 */
describe("euro's en punten blijven gescheiden", () => {
  it("kent geen enkele functie die euro's naar punten omrekent", async () => {
    const regels = await import("@/lib/tegoed/regels");
    const namen = Object.keys(regels).join(" ").toLowerCase();
    expect(namen).not.toContain("point");
    expect(namen).not.toContain("punt");
  });
});

describe("CJP-budget parkeren: elk bedrag boven nul, zonder commerciële grens", () => {
  const basis: ParkingInput = {
    schoolName: "De Goudse Waarden",
    cjpSchoolNumber: "123456",
    holderName: "Sanne de Vries",
    holderEmail: "s.devries@goudsewaarden.nl",
    holderPhone: "",
    amount: "",
  };

  it.each([
    ["250", 25000],
    ["750,00", 75000],
    ["1.000", 100000],
    ["1000,00", 100000],
    ["2.500,50", 250050],
    ["10.000", 1000000],
    ["€ 10.000,00", 1000000],
  ])("accepteert %s", (invoer, centen) => {
    const uitkomst = validateParkingInput({ ...basis, amount: invoer });
    expect(uitkomst.ok).toBe(true);
    expect(uitkomst.snapshot?.amountCents).toBe(centen);
  });

  it.each(["0", "0,00", "-250", "-0,01"])("weigert nul of negatief: %s", (invoer) => {
    const uitkomst = validateParkingInput({ ...basis, amount: invoer });
    expect(uitkomst.ok).toBe(false);
    expect(uitkomst.errors.amount).toBeTruthy();
  });

  it.each(["", "veel", "12a", "1.2.3", "1..250", "1,2,3", "€", "--5"])("weigert ongeldige invoer: %j", (invoer) => {
    expect(parseAmountToCents(invoer).ok).toBe(false);
  });

  it.each(["12,505", "1250,555", "1.250,555", "12.5055", "10,0001"])(
    "weigert meer dan twee decimalen of leest het als duizendtal, nooit stilletjes iets anders: %s",
    (invoer) => {
      const uitkomst = parseAmountToCents(invoer);
      // "12,505" is in de Engelse schrijfwijze twaalfduizend vijfhonderdvijf;
      // dat bedrag ziet de school terug op het controlescherm. Al het andere
      // met drie of meer decimalen wordt geweigerd.
      if (invoer === "12,505") {
        expect(uitkomst.cents).toBe(1250500);
      } else {
        expect(uitkomst.ok).toBe(false);
        expect(uitkomst.message).toMatch(/twee cijfers|cijfers in/);
      }
    },
  );

  it("geeft bij te veel decimalen een duidelijke melding", () => {
    expect(parseAmountToCents("1250,555").message).toBe(
      "Gebruik maximaal twee cijfers achter de komma, bijvoorbeeld 1250,00.",
    );
  });
});
