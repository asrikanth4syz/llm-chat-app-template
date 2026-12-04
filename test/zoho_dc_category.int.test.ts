// Integration tests for the Zoho Delivery Challans screen additions: the list
// returns the client's display name (joined by zoho_contact_id) and a category
// that can be set/cleared from a fixed list. Finance/ops gated.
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
let finTok: string, cuTok: string;

beforeAll(async () => {
  const d = db();
  for (const sql of migrations) {
    for (const stmt of sql.split(";").map((s) => s.replace(/--[^\n]*/g, "").trim()).filter((s) => /^(CREATE|ALTER|INSERT|UPDATE|DELETE|DROP)\s/i.test(s))) {
      for (let a = 0; ; a++) { try { await d.prepare(stmt).run(); break; } catch (e: any) { const m = String(e);
        if (m.includes("duplicate column") || m.includes("already exists") || m.includes("UNIQUE constraint")) break;
        if (m.includes("internal error") && a < 4) { await new Promise((r) => setTimeout(r, 100 * (a + 1))); continue; } throw e; } }
    }
  }
  await d.prepare("CREATE TABLE IF NOT EXISTS zoho_delivery_challans ( zoho_dc_id TEXT PRIMARY KEY, dc_number TEXT, dc_date TEXT, ym TEXT, customer_id TEXT, customer_name TEXT, line_count INTEGER DEFAULT 0, qty_count REAL DEFAULT 0, invoiced_status TEXT, invoice_numbers TEXT DEFAULT '[]', total REAL DEFAULT 0, currency_code TEXT, zoho_modified TEXT, synced_at TEXT, detail_ok INTEGER DEFAULT 0, ship_address TEXT, ship_address_id TEXT, category TEXT )").run().catch(() => {});
  for (const s of ["ALTER TABLE clients ADD COLUMN zoho_contact_id TEXT", "ALTER TABLE clients ADD COLUMN display_name TEXT",
    "ALTER TABLE zoho_delivery_challans ADD COLUMN missing_in_zoho INTEGER DEFAULT 0",
    "ALTER TABLE zoho_delivery_challans ADD COLUMN missing_checked_at TEXT",
    "ALTER TABLE zoho_delivery_challans ADD COLUMN display_name_override TEXT"]) await d.prepare(s).run().catch(() => {});
  await d.prepare("INSERT OR IGNORE INTO clients (id,name,display_name,zoho_contact_id,active) VALUES ('cSN','ServiceNow Software Development India Pvt','ServiceNow BLR','ZC-99',1)").run();
  await d.prepare("INSERT OR IGNORE INTO zoho_delivery_challans (zoho_dc_id,dc_number,dc_date,ym,customer_id,customer_name,detail_ok,total) VALUES ('ZDC1','DC-900','2026-11-10','2026-11','ZC-99','ServiceNow Software Development India Pvt',1,5000)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-fin','fin@sp.test','SEED:pw123','finance_admin','Meera','SP','M',1,NULL)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-cu','cu@sp.test','SEED:pw123','client_user','Sana','SN','S',1,'cSN')").run();
  finTok = await login("fin@sp.test", "pw123"); cuTok = await login("cu@sp.test", "pw123");
});

describe("Zoho DC — display name + category", () => {
  it("the list joins the client display name and starts with no category", async () => {
    const r = await (await get("/api/integrations/zoho-inventory/delivery-challans", finTok)).json() as any;
    const row = (r.rows || []).find((x: any) => x.zoho_dc_id === "ZDC1");
    expect(row).toBeTruthy();
    expect(row.client_display_name).toBe("ServiceNow BLR");
    expect(row.category == null || row.category === "").toBe(true);
  });
  it("resolves the display name by legal-name match when the client has no Zoho contact id", async () => {
    const d = db();
    // A SmartPantry client with a display name but NOT linked by Zoho contact id,
    // and a DC whose customer_id matches no client but whose legal name matches.
    await d.prepare("INSERT OR IGNORE INTO clients (id,name,display_name,active) VALUES ('cNN','Nourish Networks Pvt Ltd','Nourish BLR',1)").run();
    await d.prepare("INSERT OR IGNORE INTO zoho_delivery_challans (zoho_dc_id,dc_number,dc_date,ym,customer_id,customer_name,detail_ok,total) VALUES ('ZDC2','DC-901','2026-11-11','2026-11','ZC-UNLINKED','Nourish Networks Pvt Ltd',1,7000)").run();
    const r = await (await get("/api/integrations/zoho-inventory/delivery-challans", finTok)).json() as any;
    const row = (r.rows || []).find((x: any) => x.zoho_dc_id === "ZDC2");
    expect(row).toBeTruthy();
    expect(row.client_display_name).toBe("Nourish BLR");
  });
  it("sets a category from the list, rejects an unknown one, and a client user is blocked", async () => {
    expect((await post("/api/integrations/zoho-inventory/delivery-challans/category", { zoho_dc_id: "ZDC1", category: "Pantry" }, finTok)).status).toBe(200);
    expect((await db().prepare("SELECT category FROM zoho_delivery_challans WHERE zoho_dc_id='ZDC1'").first() as any).category).toBe("Pantry");
    expect((await post("/api/integrations/zoho-inventory/delivery-challans/category", { zoho_dc_id: "ZDC1", category: "Rocket" }, finTok)).status).toBe(400);
    expect((await post("/api/integrations/zoho-inventory/delivery-challans/category", { zoho_dc_id: "ZDC1", category: "Water" }, cuTok)).status).toBe(403);
    // clearing works
    expect((await post("/api/integrations/zoho-inventory/delivery-challans/category", { zoho_dc_id: "ZDC1", category: "" }, finTok)).status).toBe(200);
    const after = await (await get("/api/integrations/zoho-inventory/delivery-challans", finTok)).json() as any;
    expect((after.rows.find((x: any) => x.zoho_dc_id === "ZDC1")).category == null).toBe(true);
  });
});
