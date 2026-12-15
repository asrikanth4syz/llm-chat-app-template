// Single source of truth for resolving an order line's unit price for a client.
// Pure logic (no env/DB) so it can be unit-tested and reused everywhere a line gets
// a price: new order, quick reorder, provider-placed order, and amendment.
//
// Resolution order (Multi-Site R4), as of a reference date (the order date, or the
// amendment date):
//   1. the SITE's dated agreed price in effect on that date (site price history), else
//   2. the client's dated agreed price in effect on that date (price history), else
//   3. the client's legacy undated agreed price (client_catalog.client_price), else
//   4. the universal / standard price (inventory.unit_price).

export type PriceSource = "site" | "client" | "standard" | "override";

export interface PriceHistoryRow { price: number; effective_from: string; } // effective_from = YYYY-MM-DD

export interface ResolvedPrice {
  price: number;
  source: Exclude<PriceSource, "override">; // "site" | "client" | "standard"
  effective_from: string | null;            // the dated history row used, if any
  known: boolean;                           // false when neither a site/client nor a standard price exists (e.g. ad-hoc SKU)
}

// One pricing tier: a dated history (effective-dated agreed prices) and/or a legacy
// undated catalog price, tagged with the source it represents ("site" or "client").
export interface PriceTier {
  source: "site" | "client";
  history?: PriceHistoryRow[] | null;
  catalogPrice?: number | null;
}

// The single resolver: walk the tiers in priority order (site before client); within a
// tier prefer the dated price in effect on `refDate`, else that tier's undated catalog
// price; if no tier matches, fall back to the universal/standard price. This is the one
// place the site→client→universal order is encoded.
export function pickEffectivePriceTiered(
  tiers: Array<PriceTier> | null | undefined,
  standardPrice: number | null,
  refDate: string,
): ResolvedPrice {
  for (const t of tiers || []) {
    const applicable = (t.history || [])
      .filter(h => h && typeof h.price === "number" && h.effective_from && h.effective_from <= refDate)
      .sort((a, b) => (a.effective_from < b.effective_from ? 1 : a.effective_from > b.effective_from ? -1 : 0));
    if (applicable.length) return { price: applicable[0].price, source: t.source, effective_from: applicable[0].effective_from, known: true };
    if (t.catalogPrice != null) return { price: t.catalogPrice, source: t.source, effective_from: null, known: true };
  }
  if (standardPrice != null) return { price: standardPrice, source: "standard", effective_from: null, known: true };
  return { price: 0, source: "standard", effective_from: null, known: false };
}

// Backward-compatible client-only resolver (no site tier). Kept so existing callers and
// tests are unaffected; it delegates to the tiered resolver with a single client tier.
export function pickEffectivePrice(
  history: PriceHistoryRow[] | null | undefined,
  catalogPrice: number | null,
  standardPrice: number | null,
  refDate: string,
): ResolvedPrice {
  return pickEffectivePriceTiered([{ source: "client", history, catalogPrice }], standardPrice, refDate);
}

// Human label for a price source, shown on the line so an agreed price is never
// confused with a fallback.
export function priceSourceLabel(src: PriceSource): string {
  if (src === "site") return "Site price";
  if (src === "client") return "Client price";
  if (src === "override") return "Manual override";
  return "Standard price (no agreed price for this client)";
}
