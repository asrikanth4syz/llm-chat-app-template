-- Monthly billing closure (PRD v1.2 slice 3). A row marks a client-month as closed
-- (or closed with an exception) and its absence means the month is open. A closed
-- month locks its billing tasks from silent edits. Also self-healed at runtime.
CREATE TABLE IF NOT EXISTS billing_closures (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  month TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'closed',
  checklist TEXT,
  remarks TEXT,
  closed_by TEXT,
  closed_by_name TEXT,
  closed_at TEXT DEFAULT (datetime('now')),
  UNIQUE (client_id, month)
);
CREATE INDEX IF NOT EXISTS idx_billing_closures_month ON billing_closures (month);
