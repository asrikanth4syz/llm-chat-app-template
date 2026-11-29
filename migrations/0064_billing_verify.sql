-- Billing & Invoice Tracker — verification gate + variance control (PRD FR-009).
-- A client can require manager verification before an invoice is finalised, and a
-- recorded invoice that differs from its allocated DC value must carry a reason.
ALTER TABLE billing_configs ADD COLUMN verify_required INTEGER NOT NULL DEFAULT 0;
ALTER TABLE billing_invoices ADD COLUMN variance_reason TEXT;
ALTER TABLE billing_invoices ADD COLUMN verified_by TEXT;
ALTER TABLE billing_invoices ADD COLUMN verified_by_name TEXT;
ALTER TABLE billing_invoices ADD COLUMN verified_at TEXT;
