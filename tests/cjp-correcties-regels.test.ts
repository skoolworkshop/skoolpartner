import { describe, expect, it } from "vitest";

import { checkCorrectie, checkTerugboeking, validateFinancieel } from "@/lib/tegoed/regels";

/** De formuliercontroles voor correcties, terugboekingen en de financiële administratie. */

describe("correctie", () => {
  it("geeft een bedrag met teken terug", () => {
    expect(checkCorrectie("25,00", "erbij", "Verkeerd overgenomen", 0)).toMatchObject({ ok: true, cents: 2500 });
    expect(checkCorrectie("25,00", "eraf", "Verkeerd overgenomen", 10000)).toMatchObject({ ok: true, cents: -2500 });
  });
  it("eist een reden en een richting", () => {
    expect(checkCorrectie("25", "erbij", " a ", 0).ok).toBe(false);
    expect(checkCorrectie("25", "", "Reden", 0).ok).toBe(false);
  });
  it("laat het saldo niet onder nul gaan", () => {
    const r = checkCorrectie("100,01", "eraf", "Reden", 10000);
    expect(r.ok).toBe(false);
    expect(r.message).toContain("€ 100,00");
  });
});

describe("terugboeking", () => {
  it("staat een deel of het geheel toe, niet meer", () => {
    expect(checkTerugboeking("150", "Geannuleerd", 40000)).toMatchObject({ ok: true, cents: 15000 });
    expect(checkTerugboeking("400", "Geannuleerd", 40000).ok).toBe(true);
    expect(checkTerugboeking("400,01", "Geannuleerd", 40000).ok).toBe(false);
    expect(checkTerugboeking("1", "Geannuleerd", 0).message).toContain("volledig teruggeboekt");
  });
});

describe("financiële administratie", () => {
  const leeg = { status: "aanvraag", webordernummer: "", goedgekeurdOp: "", ontvangenOp: "", moneybirdFactuur: "", notitie: "" };

  it("accepteert een aanvraag zonder verdere gegevens", () => {
    expect(validateFinancieel(leeg)).toMatchObject({ ok: true, waarden: { financial_status: "aanvraag", weborder_number: null } });
  });
  it("vraagt bij een goedgekeurde weborder om nummer en datum", () => {
    expect(validateFinancieel({ ...leeg, status: "weborder_goedgekeurd" }).ok).toBe(false);
    expect(validateFinancieel({ ...leeg, status: "weborder_goedgekeurd", webordernummer: "WO-1", goedgekeurdOp: "2026-12-10" }).ok).toBe(true);
  });
  it("vraagt bij ontvangen geld om een ontvangstdatum, niet voor de goedkeuring", () => {
    const basis = { ...leeg, status: "ontvangen", webordernummer: "WO-1", goedgekeurdOp: "2026-12-10" };
    expect(validateFinancieel(basis).ok).toBe(false);
    expect(validateFinancieel({ ...basis, ontvangenOp: "2026-12-09" }).ok).toBe(false);
    expect(validateFinancieel({ ...basis, ontvangenOp: "2026-12-14", moneybirdFactuur: "2026-0101" })).toMatchObject({
      ok: true,
      waarden: { received_at: "2026-12-14", moneybird_invoice_number: "2026-0101" },
    });
  });
  it("weigert een ontvangstdatum zonder status Geld ontvangen en een onmogelijke datum", () => {
    expect(validateFinancieel({ ...leeg, ontvangenOp: "2026-12-14" }).ok).toBe(false);
    expect(validateFinancieel({ ...leeg, status: "weborder_goedgekeurd", webordernummer: "WO-1", goedgekeurdOp: "2026-02-30" }).ok).toBe(false);
  });
});
