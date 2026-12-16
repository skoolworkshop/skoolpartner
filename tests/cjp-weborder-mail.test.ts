import { describe, expect, it } from "vitest";

import { weborderMailInhoud, weborderOntvangers } from "@/lib/tegoed/weborder-tekst";

describe("mail aan de budgethouder over de CJP-weborder", () => {
  it("noemt school, bedrag, doel en webordernummer, en zegt waar hij moet goedkeuren", () => {
    const mail = weborderMailInhoud({
      schoolName: "Kandinsky College",
      amountCents: 158370,
      purpose: "Cultuurdag klas 3",
      weborderNumber: "WO-123",
    });
    expect(mail.onderwerp).toBe("Graag goedkeuren: CJP-weborder WO-123 van Skool Workshop");
    expect(mail.tekst).toContain("€ 1.583,70");
    expect(mail.tekst).toContain("Waarvoor: Cultuurdag klas 3");
    expect(mail.tekst).toContain("met nummer WO-123");
    expect(mail.tekst).toContain("Log daarvoor in bij CJP");
    expect(mail.tekst).not.toMatch(/https?:\/\//);
    expect(mail.tekst).not.toContain("—");
  });

  it("werkt ook zonder doel en zonder nummer", () => {
    const mail = weborderMailInhoud({ schoolName: "Kandinsky College", amountCents: 50000 });
    expect(mail.onderwerp).toContain("voor Kandinsky College");
    expect(mail.tekst).not.toContain("Waarvoor");
    expect(mail.tekst).not.toContain("nummer");
  });

  it("stuurt naar de budgethouder met contactpersonen in kopie, zonder dubbelen", () => {
    expect(weborderOntvangers("Budget@School.nl", ["budget@school.nl", "anne@school.nl", "", "ANNE@school.nl"])).toEqual({
      naar: ["budget@school.nl"],
      kopie: ["anne@school.nl"],
    });
  });
});
