// Integration tests for R5 Billing Entity — central vs separate billing, site mapping,
// Bill-To resolution onto the challan snapshot, and the Unmapped-DC queue.
import { SELF, env } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";

const migrationModules = import.meta.glob<string>("../migrations/*.sql", { as: "raw", eager: true });
const migrations = Object.entries(migrationModules).sort(([a], [b]) => a.localeCompare(b)).map(([, sql]) => sql);

const BASE = "http://localhost";
const hdr = (t?: string) => ({ "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) });
const post = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "POST", headers: hdr(t), body: JSON.stringify(b) });
const put = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "PUT", headers: hdr(t), body: JSON.stringify(b) });
const get = (p: string, t?: string) => SELF.fetch(`${BASE}${p}`, { headers: hdr(t) });
async function login(email: string, password: string): Promise<string> {
  return (await (await post("/api/auth/login", { email, password })).json() as { token: string }).token;
}
const db = () => env.DB as D1Database;

let superTok: string;

beforeAll(async () => {
  const d = db();
  for (const sql of migrations) {
    for (const stmt of sql.split(";").map((s) => s.replace(/--[^\n]*/g, "").trim()).filter((s) => /^(CREATE|ALTER|INSERT|UPDATE|DELETE|DROP)\s/i.test(s))) {
      for (let a = 0; ; a++) {
        try { await d.prepare(stmt).run(); break; }
        catch (e: any) { const m = String(e);
          if (m.includes("duplicate column") || m.includes("already exists") || m.includes("UNIQUE constraint")) break;
          if (m.includes("internal error") && a < 4) { await new Promise((r) => setTimeout(r, 100 * (a + 1))); continue; }
          throw e; }
      }
    }
  }
  for (const c of ["ALTER TABLE orders ADD COLUMN location_id TEXT",
                   "ALTER TABLE clients ADD COLUMN legal_name TEXT",
                   "ALTER TABLE clients ADD COLUMN display_name TEXT",
                   "ALTER TABLE clients ADD COLUMN gstin TEXT",
                   "ALTER TABLE clients ADD COLUMN billing_mode TEXT",
                   "ALTER TABLE client_locations ADD COLUMN site_code TEXT",
                   "ALTER TABLE client_locations ADD COLUMN billing_entity_id TEXT",
                   "ALTER TABLE delivery_challans ADD COLUMN ship_to_name TEXT",
                   "ALTER TABLE delivery_challans ADD COLUMN ship_to_address TEXT",
                   "ALTER TABLE delivery_challans ADD COLUMN ship_to_gstin TEXT",
                   "ALTER TABLE delivery_challans ADD COLUMN ship_to_code TEXT",
                   "ALTER TABLE delivery_challans ADD COLUMN bill_to_name TEXT",
                   "ALTER TABLE delivery_challans ADD COLUMN bill_to_address TEXT",
                   "ALTER TABLE delivery_challans ADD COLUMN bill_to_gstin TEXT",
                   "ALTER TABLE delivery_challans ADD COLUMN bill_to_entity_id TEXT",
                   "ALTER TABLE delivery_challans ADD COLUMN addr_snapshot_at TEXT"]) {
    await d.prepare(c).run().catch(() => {});
  }
  await d.prepare("CREATE TABLE IF NOT EXISTS client_locations ( id TEXT PRIMARY KEY, client_id TEXT NOT NULL, display_name TEXT NOT NULL, shipping_address TEXT, site_code TEXT, billing_entity_id TEXT, is_default INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT DEFAULT (datetime('now')) )").run();
  await d.prepare("CREATE TABLE IF NOT EXISTS billing_entities ( id TEXT PRIMARY KEY, client_id TEXT NOT NULL, legal_name TEXT NOT NULL, gstin TEXT, address TEXT, zoho_contact_id TEXT, is_default INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_by TEXT, created_at TEXT DEFAULT (datetime('now')) )").run();
  await d.prepare("CREATE TABLE IF NOT EXISTS app_config ( key TEXT PRIMARY KEY, value TEXT, updated_at TEXT DEFAULT (datetime('now')), updated_by TEXT )").run();

  await d.prepare("INSERT OR IGNORE INTO clients (id,name,legal_name,display_name,address,gstin,active) VALUES ('cBE','Acme Retail Pvt Ltd','Acme Retail Private Limited','Acme','Client Addr','29AAAAA0000A1Z5',1)").run();
  // A separate client with NO entities for the create/default assertions (per-test isolation).
  await d.prepare("INSERT OR IGNORE INTO clients (id,name,legal_name,display_name,address,gstin,active) VALUES ('cBE2','Beta Co','Beta Company Limited','Beta','Beta Addr','29CCCCC2222C3Z7',1)").run();
  await d.prepare("INSERT OR IGNORE INTO client_locations (id,client_id,display_name,shipping_address,site_code,is_default,active) VALUES ('sBE','cBE','Acme · North','North Rd','NOR',1,1)").run();
  // A seeded default billing entity for cBE (distinct name/GSTIN so tests prove resolution used it).
  await d.prepare("INSERT OR IGNORE INTO billing_entities (id,client_id,legal_name,gstin,address,is_default,active) VALUES ('beDEF','cBE','Acme Billing Co','29ZZZZZ9999Z9Z9','Billing HQ',1,1)").run();
  await d.prepare("INSERT OR IGNORE INTO orders (id,client_id,status,location_id,created_by,created_at) VALUES ('OBE','cBE','IN_SHIPMENT','sBE','uBE',datetime('now'))").run();
  await d.prepare("INSERT OR IGNORE INTO order_items (id,order_id,sku,name,qty,unit_price,total) VALUES ('oiBE','OBE','SKU-A','Coffee',5,100,500)").run();
  await d.prepare("INSERT OR IGNORE INTO delivery_challans (id,order_id,status,dc_number,total_qty) VALUES ('dcBE','OBE','SCHEDULED','990001',5)").run();
  await d.prepare("INSERT OR IGNORE INTO dc_items (id,dc_id,sku,name,qty_ordered,qty_delivered) VALUES ('diBE','dcBE','SKU-A','Coffee',5,0)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('uBE','be@sp.test','SEED:pw123','super_admin','BE','SP','BE',1,NULL)").run();
  await d.prepare("INSERT OR REPLACE INTO app_config (key,value) VALUES ('billing_entities','1')").run();
  superTok = await login("be@sp.test", "pw123");
});

describe("billing entities — admin", () => {
  it("creates entities (first is default) and switches billing mode", async () => {
    const c1 = await (await post("/api/clients/cBE2/billing-entities", { legal_name: "Beta Company Limited", gstin: "29CCCCC2222C3Z7" }, superTok)).json() as any;
    expect(c1.entities.length).toBe(1);
    expect(Number(c1.entities[0].is_default)).toBe(1); // first entity defaults
    await post("/api/clients/cBE2/billing-entities", { legal_name: "Beta North LLP", gstin: "29BBBBB1111B2Z6" }, superTok);
    const list = await (await get("/api/clients/cBE2/billing-entities", superTok)).json() as any;
    expect(list.entities.length).toBe(2);
    const mode = await (await put("/api/clients/cBE2/billing-mode", { mode: "separate" }, superTok)).json() as any;
    expect(mode.billing_mode).toBe("separate");
  });
});

describe("billing entities — Bill-To resolution onto the challan", () => {
  it("central mode freezes the default entity as Bill-To at dispatch", async () => {
    await put("/api/clients/cBE/billing-mode", { mode: "central" }, superTok);
    const res = await post("/api/delivery-challans/dcBE/dispatch", { vehicle_no: "KA01" }, superTok);
    expect(res.status).toBe(200);
    const dc = await db().prepare("SELECT bill_to_name, bill_to_entity_id, ship_to_name FROM delivery_challans WHERE id='dcBE'").first() as any;
    expect(dc.bill_to_name).toBe("Acme Billing Co"); // the billing entity, NOT the client legal entity "Acme Retail Private Limited"
    expect(dc.bill_to_entity_id).toBe("beDEF");
    expect(dc.ship_to_name).toBe("Acme · North");
  });
});

describe("billing entities — unmapped-DC queue", () => {
  it("lists a separate-billing challan whose site has no mapped entity, and clears once mapped", async () => {
    await put("/api/clients/cBE/billing-mode", { mode: "separate" }, superTok);
    // Fresh dispatched challan on an unmapped site.
    await db().prepare("INSERT OR REPLACE INTO delivery_challans (id,order_id,status,dc_number,total_qty) VALUES ('dcBE2','OBE','IN_TRANSIT','990002',5)").run();
    const q1 = await (await get("/api/billing/unmapped-dcs", superTok)).json() as any;
    expect(q1.rows.some((r: any) => r.dc_id === "dcBE2")).toBe(true);
    // Map the site to an entity → it clears from the queue.
    const list = await (await get("/api/clients/cBE/billing-entities", superTok)).json() as any;
    const entId = list.entities[0].id;
    const map = await put("/api/sites/sBE/billing-entity", { billing_entity_id: entId }, superTok);
    expect(map.status).toBe(200);
    const q2 = await (await get("/api/billing/unmapped-dcs", superTok)).json() as any;
    expect(q2.rows.some((r: any) => r.dc_id === "dcBE2")).toBe(false);
  });
});
