-- Multi-Site R4: a site's own effective-dated agreed prices. Mirrors ensurePricingSchema
-- (runtime self-heal is authoritative in production; this keeps a fresh DB / tests in sync).
-- The single resolver reads this FIRST (site price), then client_price_history /
-- client_catalog (client price), then inventory.unit_price (universal/standard price).

CREATE TABLE IF NOT EXISTS site_price_history (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,          -- a client_locations.id (the order's ship-to site)
  sku TEXT NOT NULL,
  price REAL NOT NULL,
  effective_from TEXT NOT NULL,   -- YYYY-MM-DD the site price takes effect
  created_by TEXT,
  created_by_name TEXT,
  note TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
-- NOTE: the index is created at runtime by ensurePricingSchema. It is intentionally NOT here:
-- D1 does not make a just-created table visible to a later statement in the same session, so a
-- CREATE INDEX on it in this same migration batch would fail with "no such table".
