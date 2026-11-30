-- Billing invoice attachments (invoice PDF and submission proof). Content is kept
-- through the shared document store, exactly like dc_documents. Self-healed at runtime.
CREATE TABLE IF NOT EXISTS billing_invoice_documents (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL,
  doc_type TEXT NOT NULL DEFAULT 'other',
  filename TEXT,
  mime_type TEXT,
  content_b64 TEXT,
  file_size INTEGER,
  uploaded_by TEXT,
  uploaded_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_billinv_docs ON billing_invoice_documents (invoice_id);
