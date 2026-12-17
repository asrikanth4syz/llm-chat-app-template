// Integration tests for Multi-Site R4 remainder — per-site catalogue exclusions.
// Covers the admin GET/PUT (super-admin, replace-set), the order-time guard (a SKU excluded
// at the ship-to site is refused), the pass-through when the SKU is allowed, the role gate,
// and the flag-off fallback (whole catalogue everywhere).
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

let superTok: string, clientTok: string;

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
  await d.prepare("CREATE TABLE IF NOT EXISTS app_config ( key TEXT PRIMARY KEY, value TEXT, updated_at TEXT DEFAULT (datetime('now')), updated_by TEXT )").run();
  await d.prepare("CREATE TABLE IF NOT EXISTS site_catalog_excludes ( site_id TEXT NOT NULL, sku TEXT NOT NULL, excluded_by TEXT, excluded_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (site_id, sku) )").run();
  // The price resolver queries these on order create; pre-create so a same-session
  // create-then-query on a cold isolate doesn't 500 (D1 same-session DDL caveat).
  await d.prepare("CREATE TABLE IF NOT EXISTS site_price_history ( id TEXT PRIMARY KEY, site_id TEXT NOT NULL, sku TEXT NOT NULL, price REAL NOT NULL, effective_from TEXT NOT NULL, created_by TEXT, created_by_name TEXT, note TEXT, created_at TEXT DEFAULT (datetime('now')) )").run();
  await d.prepare("CREATE TABLE IF NOT EXISTS client_price_history ( id TEXT PRIMARY KEY, client_id TEXT NOT NULL, sku TEXT NOT NULL, price REAL NOT NULL, effective_from TEXT NOT NULL, created_by TEXT, created_by_name TEXT, note TEXT, created_at TEXT DEFAULT (datetime('now')) )").run();
  await d.prepare("INSERT OR IGNORE INTO clients (id,name,contact_email,active) VALUES ('c1','Meta India','x@y.z',1)").run();
  await d.prepare("INSERT OR IGNORE INTO client_locations (id,client_id,display_name,is_default,active) VALUES ('site1','c1','HQ',1,1)").run();
  await d.prepare("INSERT OR IGNORE INTO inventory (sku,name,category,unit_price,stock,active) VALUES ('SKU-A','Coffee','Beverages',100,1000,1)").run();
  await d.prepare("INSERT OR IGNORE INTO inventory (sku,name,category,unit_price,stock,active) VALUES ('SKU-B','Biscuits','Snacks',50,1000,1)").run();
  await d.prepare("INSERT OR IGNORE INTO client_catalog (client_id,sku) VALUES ('c1','SKU-A')").run();
  await d.prepare("INSERT OR IGNORE INTO client_catalog (client_id,sku) VALUES ('c1','SKU-B')").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-super','sup@sp.test','SEED:pw123','super_admin','Sup','SP','SU',1,NULL)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id,location_id) VALUES ('u-cli','cli@sp.test','SEED:pw123','client_admin','Cli','Meta India','CL',1,'c1','site1')").run();
  await d.prepare("INSERT OR REPLACE INTO app_config (key,value) VALUES ('site_catalog_scope','1')").run();
  superTok = await login("sup@sp.test", "pw123");
  clientTok = await login("cli@sp.test", "pw123");
});

describe("site catalogue — admin GET/PUT", () => {
  it("lists the client catalogue and stores the exclusion set (super-admin, replace)", async () => {
    const put1 = await put("/api/sites/site1/catalog", { excluded: ["SKU-B"] }, superTok);
    expect(put1.status).toBe(200);
    const r = await (await get("/api/sites/site1/catalog", superTok)).json() as any;
    expect(r.catalog.map((c: any) => c.sku).sort()).toEqual(["SKU-A", "SKU-B"]);
    expect(r.excluded).toEqual(["SKU-B"]);
    // PUT replaces the whole set.
    await put("/api/sites/site1/catalog", { excluded: [] }, superTok);
    const r2 = await (await get("/api/sites/site1/catalog", superTok)).json() as any;
    expect(r2.excluded).toEqual([]);
  });

  it("is forbidden to a client role", async () => {
    const res = await put("/api/sites/site1/catalog", { excluded: ["SKU-A"] }, clientTok);
    expect(res.status).toBe(403);
  });
});

describe("site catalogue — order-time guard", () => {
  it("refuses an order to a site for a SKU excluded there", async () => {
    await put("/api/sites/site1/catalog", { excluded: ["SKU-B"] }, superTok);
    const res = await post("/api/orders", { location_id: "site1", order_reference: "PO1", items: [{ sku: "SKU-B", name: "Biscuits", qty: 2, unit_price: 50 }] }, clientTok);
    expect(res.status).toBe(400);
    const body = await res.json() as any;
    expect(body.code).toBe("E_SKU_NOT_AT_SITE");
    expect(body.skus).toContain("SKU-B");
  });

  it("allows an order to a site for an allowed SKU", async () => {
    await put("/api/sites/site1/catalog", { excluded: ["SKU-B"] }, superTok);
    const res = await post("/api/orders", { location_id: "site1", order_reference: "PO2", items: [{ sku: "SKU-A", name: "Coffee", qty: 1, unit_price: 100 }] }, clientTok);
    expect(res.status).toBe(201);
  });

  it("flag off → excluded SKU is allowed (whole catalogue)", async () => {
    await put("/api/sites/site1/catalog", { excluded: ["SKU-B"] }, superTok);
    await db().prepare("DELETE FROM app_config WHERE key='site_catalog_scope'").run();
    const res = await post("/api/orders", { location_id: "site1", order_reference: "PO3", items: [{ sku: "SKU-B", name: "Biscuits", qty: 1, unit_price: 50 }] }, clientTok);
    expect(res.status).toBe(201);
  });
});
