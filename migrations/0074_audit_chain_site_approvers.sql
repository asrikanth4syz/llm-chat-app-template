-- L1: tamper-evident audit — a SHA-256 hash chain over privileged audit rows (null for
-- ordinary rows). R2 Slice 2: per-site approver designation. Mirrors the runtime
-- self-heal (the deploy pipeline does not apply migrations/*.sql; those paths are
-- authoritative; this keeps a fresh DB and the test harness in sync).

ALTER TABLE audit_logs ADD COLUMN hash TEXT;
ALTER TABLE audit_logs ADD COLUMN prev_hash TEXT;

CREATE TABLE IF NOT EXISTS site_approvers (
  site_id TEXT PRIMARY KEY,
  approver_user_id TEXT NOT NULL,
  updated_at TEXT DEFAULT (datetime('now')),
  updated_by TEXT
);
