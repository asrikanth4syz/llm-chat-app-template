// Billing workflow controls: On Hold (pause/release) and signed-DC enforcement
// before billing (opt-in per rule via req_signed_dc, with a global kill-switch).
import { SELF, env } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";

const migrationModules = import.meta.glob<string>("../migrations/*.sql", { as: "raw", eager: true });
const migrations = Object.entries(migrationModules).sort(([a], [b]) => a.localeCompare(b)).map(([, sql]) => sql);
const BASE = "http://localhost";
const hdr = (t?: string) => ({ "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) });
const post = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "POST", headers: hdr(t), body: JSON.stringify(b) });
async function login(e: string, pw: string): Promise<string> { return (await (await post("/api/auth/login", { email: e, password: pw })).json() as { token: string }).token; }
const db = () => env.DB as D1Database;
let finTok: string;

beforeAll(async () => {
  const d = db();
  for (const sql of migrations) {
    for (const stmt of sql.split(";").map((s) => s.replace(/--[^\n]*/g, "").trim()).filter((s) => /^(CREATE|ALTER|INSERT|UPDATE|DELETE|DROP)\s/i.test(s))) {
      for (let a = 0; ; a++) { try { await d.prepare(stmt).run(); break; } catch (e: any) { const m = String(e);
        if (m.includes("duplicate column") || m.includes("already exists") || m.includes("UNIQUE constraint")) break;
        if (m.includes("internal error") && a < 4) { await new Promise((r) => setTimeout(r, 100 * (a + 1))); continue; } throw e; } }
    }
  }
  await d.prepare("INSERT OR IGNORE INTO clients (id,name,active) VALUES ('cX','Acme',1)").run();
  await d.prepare("INSERT OR IGNORE INTO orders (id,client_id,status,created_by,subtotal,gst,grand_total) VALUES ('O-cx','cX','DELIVERED','u-fin',500,90,590)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active) VALUES ('u-fin','fin@sp.test','SEED:pw123','finance_admin','Meera','V','M',1)").run();
  finTok = await login("fin@sp.test", "pw123");
});

async function seedInvoice(id: string, extra: Record<string, unknown> = {}) {
  const cols = ["id", "client_id", "status", "allocated_value", ...Object.keys(extra)];
  const vals = [id, "cX", "Draft", 0, ...Object.values(extra)];
  await db().prepare(`INSERT OR REPLACE INTO billing_invoices (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`).bind(...vals).run();
}

describe("On Hold", () => {
  it("holds a task (reason required), blocks recording, then releases", async () => {
    await seedInvoice("i-hold");
    expect((await post("/api/billing/invoices/i-hold/hold", {}, finTok)).status).toBe(400); // reason required
    const h = await (await post("/api/billing/invoices/i-hold/hold", { reason: "awaiting PO" }, finTok)).json() as any;
    expect(h.exception).toBe("On Hold");
    const rec = await post("/api/billing/invoices/i-hold/record", { invoice_no: "H1", invoice_date: "2026-11-10", total_amount: 100 }, finTok);
    expect(rec.status).toBe(400);
    expect((await rec.json() as any).code).toBe("ON_HOLD");
    expect((await post("/api/billing/invoices/i-hold/unhold", {}, finTok)).status).toBe(200);
    const rec2 = await post("/api/billing/invoices/i-hold/record", { invoice_no: "H1", invoice_date: "2026-11-10", total_amount: 100 }, finTok);
    expect(rec2.status).toBe(200);
    expect((await rec2.json() as any).status).toBe("Recorded");
  });
});

describe("Signed-DC enforcement before billing", () => {
  it("blocks recording when a rule requires a signed DC and a linked DC is unsigned", async () => {
    await db().prepare("INSERT OR IGNORE INTO billing_rules (id,client_id,rule_name,frequency,req_signed_dc) VALUES ('rSX','cX','Signed rule','Monthly',1)").run();
    await db().prepare("INSERT OR REPLACE INTO delivery_challans (id,order_id,status,dc_number,dc_scan_uploaded,pod_uploaded) VALUES ('dcS','O-cx','DELIVERED','DCS-1',0,0)").run();
    await seedInvoice("i-sign", { rule_id: "rSX" });
    await db().prepare("INSERT OR REPLACE INTO billing_invoice_dcs (id,invoice_id,dc_id,dc_number,dc_value) VALUES ('bidS','i-sign','dcS','DCS-1',500)").run();
    const rec = await post("/api/billing/invoices/i-sign/record", { invoice_no: "S1", invoice_date: "2026-11-10", total_amount: 500 }, finTok);
    expect(rec.status).toBe(400);
    const body = await rec.json() as any;
    expect(body.code).toBe("SIGNED_DC_REQUIRED");
    expect(body.unsigned_dcs).toContain("DCS-1");
    // Upload a signed copy (scan) → billing proceeds.
    await db().prepare("UPDATE delivery_challans SET dc_scan_uploaded=1 WHERE id='dcS'").run();
    const rec2 = await post("/api/billing/invoices/i-sign/record", { invoice_no: "S1", invoice_date: "2026-11-10", total_amount: 500 }, finTok);
    expect(rec2.status).toBe(200);
  });

  it("does not block when the rule does not require a signed DC", async () => {
    await db().prepare("INSERT OR IGNORE INTO billing_rules (id,client_id,rule_name,frequency,req_signed_dc) VALUES ('rNX','cX','No-sign rule','Monthly',0)").run();
    await db().prepare("INSERT OR REPLACE INTO delivery_challans (id,order_id,status,dc_number,dc_scan_uploaded,pod_uploaded) VALUES ('dcN','O-cx','DELIVERED','DCN-1',0,0)").run();
    await seedInvoice("i-nosign", { rule_id: "rNX" });
    await db().prepare("INSERT OR REPLACE INTO billing_invoice_dcs (id,invoice_id,dc_id,dc_number,dc_value) VALUES ('bidN','i-nosign','dcN','DCN-1',500)").run();
    const rec = await post("/api/billing/invoices/i-nosign/record", { invoice_no: "N1", invoice_date: "2026-11-10", total_amount: 500 }, finTok);
    expect(rec.status).toBe(200);
  });
});

const get = (p: string, t?: string) => SELF.fetch(`${BASE}${p}`, { headers: hdr(t) });
const del = (p: string, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "DELETE", headers: hdr(t) });

describe("Invoice attachments", () => {
  it("uploads, lists (metadata only), downloads the content, and deletes", async () => {
    await seedInvoice("i-doc");
    const up = await post("/api/billing/invoices/i-doc/documents", { doc_type: "invoice_pdf", filename: "inv.pdf", mime_type: "application/pdf", content_b64: "SGVsbG8=", file_size: 5 }, finTok);
    expect(up.status).toBe(200);
    const docId = (await up.json() as any).id;
    const list = await (await get("/api/billing/invoices/i-doc/documents", finTok)).json() as any;
    expect(list.documents.length).toBe(1);
    expect(list.documents[0]).toMatchObject({ doc_type: "invoice_pdf", filename: "inv.pdf" });
    expect(list.documents[0].content_b64).toBeUndefined(); // list is metadata only
    const one = await (await get(`/api/billing/invoices/i-doc/documents/${docId}`, finTok)).json() as any;
    expect(one.content_b64).toBe("SGVsbG8=");
    expect((await del(`/api/billing/invoices/i-doc/documents/${docId}`, finTok)).status).toBe(200);
    expect((await (await get("/api/billing/invoices/i-doc/documents", finTok)).json() as any).documents.length).toBe(0);
  });
});
