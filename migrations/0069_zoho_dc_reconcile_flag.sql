-- Reconcile flag for the Zoho delivery-challan mirror. The sync only upserts what
-- Zoho's list returns and never deletes rows that drop out, so a challan deleted in
-- Zoho lingers here. A bounded background reconcile probes each DC's detail and, on a
-- 404, FLAGS it (missing_in_zoho=1) for a super admin to review and delete. It never
-- auto-deletes. missing_checked_at records the last probe so the pass cycles through
-- the least-recently-checked rows. Self-healed at runtime in ensureZohoDCTable.
ALTER TABLE zoho_delivery_challans ADD COLUMN missing_in_zoho INTEGER DEFAULT 0;
ALTER TABLE zoho_delivery_challans ADD COLUMN missing_checked_at TEXT;
