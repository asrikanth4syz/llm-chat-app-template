-- Multi-Site R1: formalize client_locations as the PRD "Site" by adding two Site fields.
-- Mirrors the runtime self-heal in ensureClientLocationSchema (the deploy pipeline does
-- not apply migrations/*.sql, so that path is authoritative; this file keeps a fresh DB
-- and the test harness in sync). Both columns are nullable and additive — no data loss,
-- and the feature stays inert until the UI surfaces them (behavior is gated by the
-- multisite_r1 flag elsewhere).

-- A short human code for the site (e.g. "HYD"), and its city for display/search.
-- site_code filtering is always scoped to one client, already covered by
-- idx_client_locations_client, so no dedicated index is needed.
--
-- The one-time backfill that derives a code for existing codeless sites is NOT inlined
-- here: D1 cannot reference a just-added column in the same session, so the backfill runs
-- as its own guarded step (ensureSiteCodeBackfill) on a later request/session, and new
-- sites get a derived code at insert time in handleAddClientLocation / ensureDefaultLocation.
ALTER TABLE client_locations ADD COLUMN site_code TEXT;
ALTER TABLE client_locations ADD COLUMN city TEXT;
