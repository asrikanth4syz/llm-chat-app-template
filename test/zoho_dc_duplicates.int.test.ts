// Zoho DC duplicate audit + super-admin delete. A DC number mapping to more than one
// Zoho challan id (duplicate / recreation / stale ghost of a deleted Zoho challan) is
// surfaced for reconciliation; only a super admin may delete a mirrored row, and never
// one already reserved in a billing invoice.
import { SELF, env } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";

const migrationModules = import.meta.glob<string>("../migrations/*.sql", { as: "raw", eager: true });
const migrations = Object.entries(migrationModules).sort(([a], [b]) => a.localeCompare(b)).map(([, sql]) => sql);
const BASE = "http://localhost";
const hdr = (t?: string) => ({ "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) });
const post = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "POST", headers: hdr(t), body: JSON.stringify(b) });
const get = (p: string, t?: string) => SELF.fetch(`${BASE}${p}`, { headers: hdr(t) });
const del = (p: string, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "DELETE", headers: hdr(t) });
async function login(e: string, pw: string): Promise<string> { return (await (await post("/api/auth/login", { email: e, password: pw })).json() as { token: string }).token; }
const db = () => env.DB as D1Database;
let superTok: string, finTok: string;

async function zdc(id: string, cust: string, num: string, total: number, invoiced: boolean) {
  await db().prepare(
    `INSERT OR REPLACE INTO zoho_delivery_challans (zoho_dc_id,dc_number,dc_date,ym,customer_id,customer_name,total,invoiced_status,invoice_numbers,line_count,qty_count,detail_ok)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,1)`
  ).bind(id, num, "2026-11-01", "2026-11", cust, "ServiceNow", total, invoiced ? "invoiced" : "not_invoiced", invoiced ? `["INV-${id}"]` : "[]", 3, 28).run();
}

beforeAll(async () => {
  const d = db();
  for (const sql of migrations) {
    for (const stmt of sql.split(";").map((s) => s.replace(/--[^\n]*/g, "").trim()).filter((s) => /^(CREATE|ALTER|INSERT|UPDATE|DELETE|DROP)\s/i.test(s))) {
      for (let a = 0; ; a++) { try { await d.prepare(stmt).run(); break; } catch (e: any) { const m = String(e);
        if (m.includes("duplicate column") || m.includes("already exists") || m.includes("UNIQUE constraint")) break;
        if (m.includes("internal error") && a < 4) { await new Promise((r) => setTimeout(r, 100 * (a + 1))); continue; } throw e; } }
    }
  }
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active) VALUES ('u-sa','sa@sp.test','SEED:pw123','super_admin','Root','V','R',1)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active) VALUES ('u-fa','fa@sp.test','SEED:pw123','finance_admin','Fin','V','F',1)").run();
  superTok = await login("sa@sp.test", "pw123");
  finTok = await login("fa@sp.test", "pw123");
  // One DC number (DC-900) under two Zoho ids — one invoiced, one not. Plus a solo DC.
  await zdc("dA1", "CUST1", "DC-900", 7392, false);
  await zdc("dA2", "CUST1", "DC-900", 7392, true);
  await zdc("dS1", "CUST1", "DC-901", 500, false);
});

describe("Zoho DC duplicates audit", () => {
  it("groups a shared DC number and reports the split", async () => {
    const r = await (await get("/api/integrations/zoho-inventory/delivery-challans/duplicates", finTok)).json() as any;
    expect(r.count).toBe(1);
    const g = r.groups[0];
    expect(g.dc_number).toBe("DC-900");
    expect(g.records.length).toBe(2);
    expect(g.invoiced_count).toBe(1);
    expect(g.total_value).toBe(14784);
    // The solo DC (DC-901) is not in any group.
    expect(JSON.stringify(r).includes("DC-901")).toBe(false);
  });

  it("verify returns not_configured when Zoho secrets are absent (test env)", async () => {
    const r = await (await get("/api/integrations/zoho-inventory/delivery-challans/verify?id=dA1", finTok)).json() as any;
    expect(r.status).toBe("not_configured");
  });
});

describe("Super-admin delete", () => {
  it("non-super-admin is forbidden", async () => {
    expect((await del("/api/integrations/zoho-inventory/delivery-challans/row?id=dA1", finTok)).status).toBe(403);
  });

  it("refuses to delete a DC reserved in a billing invoice", async () => {
    // Touch the endpoint once so ensureBillingSchema creates the billing tables.
    await get("/api/integrations/zoho-inventory/delivery-challans/duplicates", superTok);
    await db().prepare("INSERT OR REPLACE INTO billing_invoices (id,client_id,status,allocated_value) VALUES ('inv-x','CUST1','Draft',7392)").run();
    await db().prepare("INSERT OR REPLACE INTO billing_invoice_dcs (id,invoice_id,dc_id,dc_number,dc_value) VALUES ('bid-x','inv-x','dA2','DC-900',7392)").run();
    const res = await del("/api/integrations/zoho-inventory/delivery-challans/row?id=dA2", superTok);
    expect(res.status).toBe(409);
    expect((await res.json() as any).code).toBe("RESERVED");
  });

  it("deletes an unreserved mirrored row and its line items", async () => {
    await get("/api/integrations/zoho-inventory/delivery-challans/duplicates", superTok); // ensure tables
    await db().prepare("INSERT INTO zoho_dc_items (zoho_dc_id,sku,name,qty) VALUES ('dA1','S1','Item',3)").run();
    const res = await del("/api/integrations/zoho-inventory/delivery-challans/row?id=dA1", superTok);
    expect(res.status).toBe(200);
    expect((await db().prepare("SELECT zoho_dc_id FROM zoho_delivery_challans WHERE zoho_dc_id='dA1'").first())).toBeNull();
    expect((await db().prepare("SELECT id FROM zoho_dc_items WHERE zoho_dc_id='dA1'").first())).toBeNull();
    // Audit row written.
    const a = await db().prepare("SELECT action FROM audit_logs WHERE entity_id='dA1' AND action='ZOHO_DC_DELETE'").first();
    expect(a).not.toBeNull();
  });

  it("404 for an id not in the mirror", async () => {
    await get("/api/integrations/zoho-inventory/delivery-challans/duplicates", superTok);
    expect((await del("/api/integrations/zoho-inventory/delivery-challans/row?id=nope", superTok)).status).toBe(404);
  });
});

describe("Re-pull details (redetail)", () => {
  const PATH = "/api/integrations/zoho-inventory/delivery-challans/redetail";
  it("is super-admin only and resets detail_ok so the next sync re-pulls detail", async () => {
    await db().prepare("UPDATE zoho_delivery_challans SET detail_ok=1 WHERE zoho_dc_id IN ('dA1','dA2','dS1')").run();
    expect((await post(PATH, {}, finTok)).status).toBe(403); // finance_admin cannot
    const r = await post(PATH, {}, superTok);
    expect(r.status).toBe(200);
    const body = await r.json() as any; expect(body.ok).toBe(true); expect(body.reset).toBeGreaterThanOrEqual(3);
    const rows = await db().prepare("SELECT detail_ok FROM zoho_delivery_challans WHERE zoho_dc_id IN ('dA1','dA2','dS1')").all();
    expect((rows.results as any[]).every((x) => x.detail_ok === 0)).toBe(true);
  });
});
