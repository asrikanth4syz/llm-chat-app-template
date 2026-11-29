-- Reversal of a finalised invoice and the rejection correction loop.
-- A reversed or sent-back invoice moves to Correction Required, where the owner
-- fixes it and re-records. These columns capture who reversed it, when and why.
-- Also self-healed at runtime by ensureBillingSchema.
ALTER TABLE billing_invoices ADD COLUMN reversed_by TEXT;
ALTER TABLE billing_invoices ADD COLUMN reversed_by_name TEXT;
ALTER TABLE billing_invoices ADD COLUMN reversed_at TEXT;
ALTER TABLE billing_invoices ADD COLUMN reversal_reason TEXT;
