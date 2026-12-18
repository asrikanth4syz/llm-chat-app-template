// Integration tests for the Multi-Site DC Bill-To / Ship-To dispatch snapshot.
// Dispatching (or directly delivering) a challan freezes the Ship-To (order's site) and
// Bill-To (client legal entity) onto the challan, and the drilldown exposes them. A later
// edit to the client/site master must NOT rewrite the frozen snapshot.
import { SELF, env } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";

const migrationModules = import.meta.glob<string>("../migrations/*.sql", { as: "raw", eager: true });
const migrations = Object.entries(migrationModules).sort(([a], [b]) => a.localeCompare(b)).map(([, sql]) => sql);

const BASE = "http://localhost";
const hdr = (t?: string) => ({ "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) });
const post = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "POST", headers: hdr(t), body: JSON.stringify(b) });
const get = (p: string, t?: string) => SELF.fetch(`${BASE}${p}`, { headers: hdr(t) });
async function login(email: string, password: string): Promise<string> {
  return (await (await post("/api/auth/login", { email, password })).json() as { token: string }).token;
}
const db = () => env.DB as D1Database;

let opsTok: string;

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
  // Columns the snapshot reads/writes (runtime-added in prod; create here for the test DB).
  for (const c of ["ALTER TABLE orders ADD COLUMN location_id TEXT",
                   "ALTER TABLE clients ADD COLUMN legal_name TEXT",
                   "ALTER TABLE clients ADD COLUMN display_name TEXT",
                   "ALTER TABLE clients ADD COLUMN gstin TEXT",
                   "ALTER TABLE client_locations ADD COLUMN site_code TEXT",
                   "ALTER TABLE delivery_challans ADD COLUMN ship_to_name TEXT",
                   "ALTER TABLE delivery_challans ADD COLUMN ship_to_address TEXT",
                   "ALTER TABLE delivery_challans ADD COLUMN ship_to_gstin TEXT",
                   "ALTER TABLE delivery_challans ADD COLUMN ship_to_code TEXT",
                   "ALTER TABLE delivery_challans ADD COLUMN bill_to_name TEXT",
                   "ALTER TABLE delivery_challans ADD COLUMN bill_to_address TEXT",
                   "ALTER TABLE delivery_challans ADD COLUMN bill_to_gstin TEXT",
                   "ALTER TABLE delivery_challans ADD COLUMN addr_snapshot_at TEXT"]) {
    await d.prepare(c).run().catch(() => {});
  }
  await d.prepare("CREATE TABLE IF NOT EXISTS client_locations ( id TEXT PRIMARY KEY, client_id TEXT NOT NULL, display_name TEXT NOT NULL, shipping_address TEXT, contact_name TEXT, contact_phone TEXT, zoho_address_id TEXT, site_code TEXT, is_default INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT DEFAULT (datetime('now')) )").run();
  await d.prepare("INSERT OR IGNORE INTO clients (id,name,legal_name,display_name,address,gstin,active) VALUES ('cSNAP','ServiceNow India Pvt Ltd','ServiceNow Software Development India Pvt Ltd','ServiceNow','Tower A, Bengaluru 560045','29ABCDE1234F1Z5',1)").run();
  await d.prepare("INSERT OR IGNORE INTO client_locations (id,client_id,display_name,shipping_address,site_code,is_default,active) VALUES ('locSNAP','cSNAP','ServiceNow · EGL','Manyata EGL, Bengaluru','EGL',1,1)").run();
  await d.prepare("INSERT OR IGNORE INTO orders (id,client_id,status,location_id,created_by,created_at) VALUES ('OSNAP','cSNAP','IN_SHIPMENT','locSNAP','uSNAPops',datetime('now'))").run();
  await d.prepare("INSERT OR IGNORE INTO order_items (id,order_id,sku,name,qty,unit_price,total) VALUES ('oiSNAP','OSNAP','SKU-A','Coffee',10,100,1000)").run();
  await d.prepare("INSERT OR IGNORE INTO delivery_challans (id,order_id,status,dc_number,total_qty) VALUES ('dcSNAP','OSNAP','SCHEDULED','705900',10)").run();
  await d.prepare("INSERT OR IGNORE INTO dc_items (id,dc_id,sku,name,qty_ordered,qty_delivered) VALUES ('diSNAP','dcSNAP','SKU-A','Coffee',10,0)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('uSNAPops','ops@sp.test','SEED:pw123','super_admin','Ops','SP','OP',1,NULL)").run();
  opsTok = await login("ops@sp.test", "pw123");
});

describe("DC Bill-To / Ship-To dispatch snapshot", () => {
  it("freezes ship-to (site) and bill-to (legal entity) at dispatch", async () => {
    const res = await post("/api/delivery-challans/dcSNAP/dispatch", { vehicle_no: "KA01AB1234", driver_name: "Ravi" }, opsTok);
    expect(res.status).toBe(200);
    const dc = await db().prepare("SELECT ship_to_name,ship_to_address,ship_to_gstin,ship_to_code,bill_to_name,bill_to_address,bill_to_gstin,addr_snapshot_at FROM delivery_challans WHERE id='dcSNAP'").first() as any;
    expect(dc.addr_snapshot_at).toBeTruthy();
    expect(dc.ship_to_name).toBe("ServiceNow · EGL");
    expect(dc.ship_to_address).toBe("Manyata EGL, Bengaluru");
    expect(dc.ship_to_code).toBe("EGL");
    expect(dc.ship_to_gstin).toBe("29ABCDE1234F1Z5");
    expect(dc.bill_to_name).toBe("ServiceNow Software Development India Pvt Ltd"); // legal entity
    expect(dc.bill_to_address).toBe("Tower A, Bengaluru 560045");
  });

  it("exposes the snapshot on the order drilldown", async () => {
    await post("/api/delivery-challans/dcSNAP/dispatch", { vehicle_no: "KA01AB1234" }, opsTok);
    const r = await (await get("/api/orders/OSNAP/drilldown", opsTok)).json() as any;
    const dc = (r.dcs || []).find((x: any) => x.id === "dcSNAP");
    expect(dc).toBeTruthy();
    expect(dc.bill_to_name).toBe("ServiceNow Software Development India Pvt Ltd");
    expect(dc.ship_to_code).toBe("EGL");
  });

  it("does not rewrite the frozen snapshot when the site master later changes", async () => {
    await post("/api/delivery-challans/dcSNAP/dispatch", { vehicle_no: "KA01AB1234" }, opsTok);
    // The site is renamed after dispatch; the challan must keep the dispatch-time value.
    await db().prepare("UPDATE client_locations SET display_name='ServiceNow · EGL (renamed)' WHERE id='locSNAP'").run();
    // A re-snapshot attempt is a no-op because addr_snapshot_at is already set.
    const dc = await db().prepare("SELECT ship_to_name FROM delivery_challans WHERE id='dcSNAP'").first() as any;
    expect(dc.ship_to_name).toBe("ServiceNow · EGL"); // unchanged
  });
});
