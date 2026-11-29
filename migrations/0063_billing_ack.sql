-- Billing & Invoice Tracker — acknowledgement tracking (PRD FR-010). The client's
-- receipt acknowledgement is tracked separately from submission completion.
ALTER TABLE billing_invoices ADD COLUMN ack_reference TEXT;
ALTER TABLE billing_invoices ADD COLUMN ack_date TEXT;
