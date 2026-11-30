// Integration tests for the pre-dispatch amend (POST /api/orders/:id/amend)
// validating only the lines that actually changed. The key case: an over-delivered
// line left untouched must not block amending other lines, a true no-op must change
// nothing, and the delivered-quantity floor applies only to lines whose quantity is
// changed. Mirrors the seeding style of order_adjust.int.test.ts.
import { SELF, env } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";

const migrationModules = import.meta.glob<string>("../migrations/*.sql", { as: "raw", eager: true });
const migrations = Object.entries(migrationModules).sort(([a], [b]) => a.localeCompare(b)).map(([, sql]) => sql);
const BASE = "http://localhost";
const hdr = (t?: string) => ({ "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) });
const post = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "POST", headers: hdr(t), body: JSON.stringify(b) });
async function login(e: string, pw: string): Promise<string> { return (await (await post("/api/auth/login", { email: e, password: pw })).json() as { token: string }).token; }
const db = () => env.DB as D1Database;
const amend = (id: string, b: unknown, t: string) => post(`/api/orders/${id}/amend`, b, t);
let opsTok: string;

// Order OAP with two lines: OVER is over-delivered (ordered 240, delivered 252);
// NORM is a plain undelivered line (ordered 5). Seeded in beforeAll; each `it` gets
// a fresh copy (storage is reset from the snapshot per test).
async function seed() {
  const d = db();
  await d.prepare("INSERT OR REPLACE INTO inventory (sku,name,category,unit_price,stock,reserved,gst_rate) VALUES ('OVER','Coco Mama Organic coconut water 250ml','Beverages',50,10000,0,18)").run();
  await d.prepare("INSERT OR REPLACE INTO inventory (sku,name,category,unit_price,stock,reserved,gst_rate) VALUES ('NORM','Almond pack 200g','Snacks',50,10000,0,18)").run();
  await d.prepare("INSERT OR REPLACE INTO orders (id,client_id,status,created_by,subtotal,gst,grand_total,revision,created_at) VALUES ('OAP','c1','APPROVED','u-ops',12250,2205,14455,1,datetime('now'))").run();
  await d.prepare("INSERT OR REPLACE INTO order_items (id,order_id,sku,name,qty,unit_price,total) VALUES ('oi-over','OAP','OVER','Coco Mama Organic coconut water 250ml',240,50,12000)").run();
  await d.prepare("INSERT OR REPLACE INTO order_items (id,order_id,sku,name,qty,unit_price,total) VALUES ('oi-norm','OAP','NORM','Almond pack 200g',5,50,250)").run();
  await d.prepare("INSERT OR REPLACE INTO delivery_challans (id,order_id,status,dc_number,delivered_qty,delivered_at) VALUES ('dc-oap','OAP','DELIVERED','DC-OAP',252,datetime('now'))").run();
  await d.prepare("INSERT OR REPLACE INTO dc_items (id,dc_id,sku,name,qty_ordered,qty_delivered) VALUES ('di-oap','dc-oap','OVER','Coco Mama Organic coconut water 250ml',252,252)").run();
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
  await d.prepare("INSERT OR IGNORE INTO clients (id,name,contact_email,active,monthly_budget) VALUES ('c1','Meta India','x@y.z',1,5000000)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-ops','ops@sp.test','SEED:pw123','super_admin','Ops','Vistarone','OP',1,NULL)").run();
  opsTok = await login("ops@sp.test", "pw123");
  await seed();
});

const OVER = { sku: "OVER", name: "Coco Mama Organic coconut water 250ml", unit_price: 50 };
const NORM = { sku: "NORM", name: "Almond pack 200g", unit_price: 50 };

describe("amend validates only the lines that changed", () => {
  it("amends the normal line while the untouched over-delivered line (ordered 240 < delivered 252) does NOT block the save", async () => {
    const res = await amend("OAP", { reason: "increase almonds", items: [
      { ...OVER, qty: 240 },          // unchanged — must be ignored by the floor check
      { ...NORM, qty: 8 },            // the only real change
    ] }, opsTok);
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.status).toBe("PENDING_APPROVAL");
    expect(body.revision).toBe(2);
    // The over-delivered line is preserved exactly; the normal line is updated.
    expect((await db().prepare("SELECT qty FROM order_items WHERE order_id='OAP' AND sku='OVER'").first() as any).qty).toBe(240);
    expect((await db().prepare("SELECT qty FROM order_items WHERE order_id='OAP' AND sku='NORM'").first() as any).qty).toBe(8);
  });

  it("a no-op save succeeds and changes nothing (no re-approval, no revision bump, no amendment record)", async () => {
    const res = await amend("OAP", { reason: "no change", items: [ { ...OVER, qty: 240 }, { ...NORM, qty: 5 } ] }, opsTok);
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.unchanged).toBe(true);
    const ord = await db().prepare("SELECT status,revision FROM orders WHERE id='OAP'").first() as any;
    expect(ord.status).toBe("APPROVED");
    expect(ord.revision).toBe(1);
    expect((await db().prepare("SELECT COUNT(*) c FROM order_amendments WHERE order_id='OAP'").first() as any).c).toBe(0);
  });

  it("blocks reducing the over-delivered line below delivered and names the line", async () => {
    const res = await amend("OAP", { reason: "try reduce", items: [ { ...OVER, qty: 245 }, { ...NORM, qty: 5 } ] }, opsTok);
    expect(res.status).toBe(400);
    const body = await res.json() as any;
    expect(Array.isArray(body.line_errors)).toBe(true);
    expect(body.line_errors[0]).toMatchObject({ sku: "OVER", ordered: 240, delivered: 252, min: 252, submitted: 245 });
    // Nothing was written.
    expect((await db().prepare("SELECT qty FROM order_items WHERE order_id='OAP' AND sku='OVER'").first() as any).qty).toBe(240);
  });

  it("allows raising the over-delivered line to at least the delivered quantity", async () => {
    const res = await amend("OAP", { reason: "align to delivered", items: [ { ...OVER, qty: 260 }, { ...NORM, qty: 5 } ] }, opsTok);
    expect(res.status).toBe(200);
    expect((await db().prepare("SELECT qty FROM order_items WHERE order_id='OAP' AND sku='OVER'").first() as any).qty).toBe(260);
  });

  it("still blocks removing a part-delivered line (reports it with submitted=null)", async () => {
    const res = await amend("OAP", { reason: "try remove", items: [ { ...NORM, qty: 5 } ] }, opsTok);
    expect(res.status).toBe(400);
    const body = await res.json() as any;
    expect(body.line_errors[0]).toMatchObject({ sku: "OVER", delivered: 252, submitted: null });
  });

  it("allows removing an undelivered line", async () => {
    const res = await amend("OAP", { reason: "drop almonds", items: [ { ...OVER, qty: 240 } ] }, opsTok);
    expect(res.status).toBe(200);
    expect((await db().prepare("SELECT COUNT(*) c FROM order_items WHERE order_id='OAP' AND sku='NORM'").first() as any).c).toBe(0);
    expect((await db().prepare("SELECT qty FROM order_items WHERE order_id='OAP' AND sku='OVER'").first() as any).qty).toBe(240);
  });
});
