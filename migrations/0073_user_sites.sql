-- Multi-Site R2: a user may belong to more than one site (PRD §2). A join table maps
-- users to the client_locations (sites) they may access. Mirrors the runtime self-heal
-- in ensureUserSitesSchema (the deploy pipeline does not apply migrations/*.sql, so that
-- path is authoritative; this file keeps a fresh DB and the test harness in sync).
--
-- Enforcement is gated by the multisite_r2 flag (default off): until it is turned on,
-- access stays client-level (R1 behaviour) and this table is only populated/backfilled.

-- The composite primary key (user_id, site_id) already indexes the WHERE user_id=?
-- lookups, so no separate index is needed.
CREATE TABLE IF NOT EXISTS user_sites (
  user_id  TEXT NOT NULL,
  site_id  TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, site_id)
);

-- The backfill (every existing client user keeps access to their current site via
-- users.location_id) is NOT inlined here: D1 cannot reference a just-created table in the
-- same session, so it runs as a guarded runtime step (ensureUserSitesBackfill) on a later
-- request, once the table is visible.
