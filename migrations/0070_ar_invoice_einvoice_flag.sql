-- E-invoice flag on the Zoho Books invoice mirror. Set to 1 by the Books sync once
-- Zoho has generated the invoice's e-invoice (IRN). The Sales (Zoho) dashboard counts
-- a Draft invoice only when this flag is 1; non-draft invoices count regardless.
-- Self-healed at runtime in ensureArSchema.
ALTER TABLE ar_invoices ADD COLUMN e_invoiced INTEGER DEFAULT 0;
