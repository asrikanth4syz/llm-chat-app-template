// The DC list and detail expose the client display name and the delivery site, so
// every DC surface can show "display name · site" with the legal name as secondary.
import { SELF, env } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";

const migrationModules = import.meta.glob<string>("../migrations/*.sql", { as: "raw", eager: true });
const migrations = Object.entries(migrationModules).sort(([a], [b]) => a.localeCompare(b)).map(([, sql]) => sql);
const BASE = "http://localhost";
const hdr = (t?: string) => ({ "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) });
const post = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "POST", headers: hdr(t), body: JSON.stringify(b) });
const get = (p: string, t?: string) => SELF.fetch(`${BASE}${p}`, { headers: hdr(t) });
async function login(e: string, pw: string): Promise<string> { return (await (await post("/api/auth/login", { email: e, password: pw })).json() as { token: string }).token; }
const db = () => env.DB as D1Database;
let saTok: string;

beforeAll(async () => {
  const d = db();
  for (const sql of migrations) {
    for (const stmt of sql.split(";").map((s) => s.replace(/--[^\n]*/g, "").trim()).filter((s) => /^(CREATE|ALTER|INSERT|UPDATE|DELETE|DROP)\s/i.test(s))) {
      for (let a = 0; ; a++) { try { await d.prepare(stmt).run(); break; } catch (e: any) { const m = String(e);
        if (m.includes("duplicate column") || m.includes("already exists") || m.includes("UNIQUE constraint")) break;
        if (m.includes("internal error") && a < 4) { await new Promise((r) => setTimeout(r, 100 * (a + 1))); continue; } throw e; } }
    }
  }
  // Explicit ALTERs so the seed INSERT below sees these columns: D1 does not reliably
  // surface a column added during the migration replay to a statement in the same
  // session, so re-adding them here (no-op if present) refreshes the session schema.
  for (const s of ["ALTER TABLE clients ADD COLUMN display_name TEXT", "ALTER TABLE orders ADD COLUMN location_id TEXT",
                   "ALTER TABLE client_locations ADD COLUMN site_code TEXT", "ALTER TABLE client_locations ADD COLUMN city TEXT"]) await d.prepare(s).run().catch(() => {});
  await d.prepare("INSERT OR IGNORE INTO clients (id,name,display_name,active) VALUES ('cD','ServiceNow Software Development India Pvt Ltd','ServiceNow',1)").run();
  await d.prepare("INSERT OR IGNORE INTO client_locations (id,client_id,display_name,site_code,city,shipping_address,contact_name,contact_phone,active) VALUES ('loc1','cD','Hyderabad','HYD','Hyderabad','Plot 5, HITEC City','Ravi','+91 90000 00000',1)").run();
  await d.prepare("INSERT OR IGNORE INTO orders (id,client_id,location_id,status,created_by,subtotal,gst,grand_total) VALUES ('O1','cD','loc1','IN_SHIPMENT','u-sa',1000,180,1180)").run();
  await d.prepare("INSERT OR IGNORE INTO delivery_challans (id,order_id,status,dc_number) VALUES ('dc1','O1','SCHEDULED','DCN-00090')").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active) VALUES ('u-sa','sa@sp.test','SEED:pw123','super_admin','Root','V','R',1)").run();
  // R2 DC-read scope fixtures: a client user for cD + the user_sites table (pre-created so
  // the worker never creates-then-queries it in one D1 session).
  await d.prepare("CREATE TABLE IF NOT EXISTS user_sites ( user_id TEXT NOT NULL, site_id TEXT NOT NULL, created_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (user_id, site_id) )").run();
  await d.prepare("CREATE TABLE IF NOT EXISTS app_config (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT, updated_by TEXT)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-cd','cd@sp.test','SEED:pw123','client_admin','CD','ServiceNow','CD',1,'cD')").run();
  saTok = await login("sa@sp.test", "pw123");
});

describe("DC identity fields", () => {
  it("the DC list returns the client display name and delivery site", async () => {
    const rows = await (await get("/api/delivery-challans", saTok)).json() as any[];
    const dc = rows.find((x) => x.id === "dc1");
    expect(dc).toBeTruthy();
    expect(dc.client_name).toBe("ServiceNow Software Development India Pvt Ltd");
    expect(dc.client_display_name).toBe("ServiceNow");
    expect(dc.site_name).toBe("Hyderabad");
    expect(dc.site_code).toBe("HYD");   // R1 item #4: site code for "Hyderabad (HYD)" + search
  });
  it("the single DC detail returns display name, site and the deliver-to address/contact", async () => {
    const dc = await (await get("/api/delivery-challans/dc1", saTok)).json() as any;
    expect(dc.client_display_name).toBe("ServiceNow");
    expect(dc.site_name).toBe("Hyderabad");
    expect(dc.site_code).toBe("HYD");
    expect(dc.site_address).toBe("Plot 5, HITEC City");
    expect(dc.site_contact).toBe("Ravi");
  });
});

// R2 (H1): a client user's DC list is scoped to their assigned sites when multisite_r2 is on.
describe("DC read scope (R2)", () => {
  const putSites = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "PUT", headers: hdr(t), body: JSON.stringify(b) });
  async function r2(on: boolean) { await db().prepare("INSERT OR REPLACE INTO app_config (key,value) VALUES ('multisite_r2',?)").bind(on ? "1" : "0").run(); }

  it("hides DCs for sites the client user is not assigned to, and shows them once assigned", async () => {
    const tok = await login("cd@sp.test", "pw123");
    await r2(true);
    await db().prepare("DELETE FROM user_sites WHERE user_id='u-cd'").run();   // assigned to nothing
    let rows = await (await get("/api/delivery-challans", tok)).json() as any[];
    expect(rows.find((x) => x.id === "dc1")).toBeFalsy();
    // assign loc1 (dc1's site) → now visible
    await putSites("/api/users/u-cd/sites", { site_ids: ["loc1"] }, saTok);
    rows = await (await get("/api/delivery-challans", tok)).json() as any[];
    expect(rows.find((x) => x.id === "dc1")).toBeTruthy();
  });
});
