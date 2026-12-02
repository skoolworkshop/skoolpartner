import { describe, expect, it } from "vitest";

import { tokenVorm } from "@/lib/integrations/health";

/**
 * Bij een geweigerd Moneybird-token laten we zien wat er aan de waarde opvalt,
 * zonder de waarde zelf te tonen.
 */
describe("tokenVorm", () => {
  it("noemt alleen de lengte bij een normaal ogend token", () => {
    const uitkomst = tokenVorm("a".repeat(43));
    expect(uitkomst).toEqual(["Het token in Vercel is 43 tekens lang."]);
  });

  it("herkent Bearer, aanhalingstekens en spaties", () => {
    const uitkomst = tokenVorm('Bearer "abc def"').join(" ");
    expect(uitkomst).toContain("Bearer");
    expect(uitkomst).toContain("aanhalingstekens");
    expect(uitkomst).toContain("spatie");
  });

  it("toont het token zelf nooit", () => {
    const geheim = "geheimtoken1234567890abcdef";
    expect(tokenVorm(geheim).join(" ")).not.toContain(geheim);
  });
});
