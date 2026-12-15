import { describe, it, expect } from "vitest";
import { pickEffectivePrice, pickEffectivePriceTiered, priceSourceLabel } from "../src/pricing";

describe("pickEffectivePrice — effective-dated resolution", () => {
  const hist = [
    { price: 100, effective_from: "2026-01-01" },
    { price: 120, effective_from: "2026-06-01" },
    { price: 150, effective_from: "2027-03-01" }, // future relative to the Nov 2026 refs below
  ];
  it("uses the dated client price in effect on the reference date", () => {
    expect(pickEffectivePrice(hist, null, 200, "2026-11-26")).toMatchObject({ price: 120, source: "client", effective_from: "2026-06-01" });
  });
  it("ignores history dated after the reference date", () => {
    expect(pickEffectivePrice(hist, null, 200, "2026-03-15")).toMatchObject({ price: 100, effective_from: "2026-01-01" });
    // a price effective in the future never applies to an earlier order date
    expect(pickEffectivePrice(hist, null, 200, "2027-03-02").price).toBe(150);
  });
  it("falls back to the legacy undated catalog price when no history applies", () => {
    expect(pickEffectivePrice([], 90, 200, "2026-11-26")).toMatchObject({ price: 90, source: "client", effective_from: null });
    // history exists but is all in the future → catalog price is the fallback
    expect(pickEffectivePrice([{ price: 150, effective_from: "2027-01-01" }], 90, 200, "2026-11-26").price).toBe(90);
  });
  it("falls back to the standard price when there is no client price", () => {
    expect(pickEffectivePrice([], null, 200, "2026-11-26")).toMatchObject({ price: 200, source: "standard", known: true });
  });
  it("reports not-known when neither a client nor a standard price exists", () => {
    expect(pickEffectivePrice([], null, null, "2026-11-26")).toMatchObject({ source: "standard", known: false, price: 0 });
  });
});

describe("pickEffectivePriceTiered — R4 site → client → universal", () => {
  const ref = "2026-11-26";
  const siteHist = [{ price: 80, effective_from: "2026-05-01" }];
  const clientHist = [{ price: 100, effective_from: "2026-01-01" }];
  const tiers = (s: typeof siteHist | null, c: typeof clientHist | null, cCatalog: number | null = null) => [
    ...(s ? [{ source: "site" as const, history: s, catalogPrice: null }] : []),
    ...(c || cCatalog != null ? [{ source: "client" as const, history: c, catalogPrice: cCatalog }] : []),
  ];
  it("a site price beats a client price", () => {
    expect(pickEffectivePriceTiered(tiers(siteHist, clientHist), 200, ref)).toMatchObject({ price: 80, source: "site", effective_from: "2026-05-01" });
  });
  it("a client price beats the universal price when the site has none", () => {
    expect(pickEffectivePriceTiered(tiers(null, clientHist), 200, ref)).toMatchObject({ price: 100, source: "client" });
  });
  it("the universal price is used when neither a site nor a client price applies", () => {
    expect(pickEffectivePriceTiered(tiers(null, null), 200, ref)).toMatchObject({ price: 200, source: "standard", known: true });
  });
  it("a future-dated site price does not apply yet; the client price wins", () => {
    const future = [{ price: 70, effective_from: "2027-01-01" }];
    expect(pickEffectivePriceTiered(tiers(future, clientHist), 200, ref)).toMatchObject({ price: 100, source: "client" });
  });
  it("falls through a site tier with no applicable price to the client catalog price", () => {
    expect(pickEffectivePriceTiered(tiers([], null, 95), 200, ref)).toMatchObject({ price: 95, source: "client" });
  });
});

describe("priceSourceLabel", () => {
  it("labels each source clearly", () => {
    expect(priceSourceLabel("site")).toBe("Site price");
    expect(priceSourceLabel("client")).toBe("Client price");
    expect(priceSourceLabel("override")).toBe("Manual override");
    expect(priceSourceLabel("standard")).toContain("no agreed price for this client");
  });
});
