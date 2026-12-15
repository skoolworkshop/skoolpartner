import { describe, expect, it } from "vitest";

import { actiefAdres, navVoor } from "@/components/portal/nav-items";

describe("menu-item CJP-tegoed in het klantportaal", () => {
  it("staat direct onder SkoolPartner en heet CJP-tegoed", () => {
    for (const metInschrijvingen of [false, true]) {
      const items = navVoor(metInschrijvingen);
      const plek = items.findIndex((item) => item.href === "/skoolpartner");
      expect(items[plek + 1]).toMatchObject({ href: "/skoolpartner/cjp-tegoed", label: "CJP-tegoed" });
    }
  });

  it("is altijd zichtbaar, ook zonder inschrijfdagen", () => {
    expect(navVoor(false).map((item) => item.href)).toContain("/skoolpartner/cjp-tegoed");
  });

  it("laat op de CJP-pagina alleen CJP-tegoed oplichten, niet ook SkoolPartner", () => {
    const items = navVoor(false);
    expect(actiefAdres("/skoolpartner/cjp-tegoed", items)).toBe("/skoolpartner/cjp-tegoed");
    expect(actiefAdres("/skoolpartner", items)).toBe("/skoolpartner");
    expect(actiefAdres("/skoolpartner/inwisselen", items)).toBe("/skoolpartner");
    expect(actiefAdres("/boekingen/123", items)).toBe("/boekingen");
    expect(actiefAdres("/onbekend", items)).toBeNull();
  });
});
