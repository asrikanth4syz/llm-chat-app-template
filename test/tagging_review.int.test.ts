// Integration test for the tenant-wide tagging review (GET /api/admin/tagging-review):
// finds fragmented client records (one org split across rows) and per-client tagging issues.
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
  await d.prepare("ALTER TABLE orders ADD COLUMN location_id TEXT").run().catch(() => {});
  await d.prepare("ALTER TABLE clients ADD COLUMN legal_name TEXT").run().catch(() => {});
  await d.prepare("ALTER TABLE clients ADD COLUMN display_name TEXT").run().catch(() => {});
  await d.prepare("ALTER TABLE clients ADD COLUMN gstin TEXT").run().catch(() => {});
  await d.prepare("CREATE TABLE IF NOT EXISTS client_locations ( id TEXT PRIMARY KEY, client_id TEXT NOT NULL, display_name TEXT NOT NULL, site_code TEXT, is_default INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT DEFAULT (datetime('now')) )").run();
  await d.prepare("ALTER TABLE client_locations ADD COLUMN site_code TEXT").run().catch(() => {});
  // Two client records that are really one org (shared PAN in GSTIN + same name token).
  await d.prepare("INSERT OR IGNORE INTO clients (id,name,display_name,gstin,contact_email,active) VALUES ('cSN1','ServiceNow India Pvt Ltd','ServiceNow','29AAAAA1234A1Z5','ops@servicenow.example',1)").run();
  await d.prepare("INSERT OR IGNORE INTO clients (id,name,display_name,gstin,contact_email,active) VALUES ('cSN2','ServiceNow FW','ServiceNow FW','27AAAAA1234A1Z9','ap@servicenow.example',1)").run();
  // An unrelated client.
  await d.prepare("INSERT OR IGNORE INTO clients (id,name,display_name,gstin,active) VALUES ('cECO','ECO Foods','ECO','29ZZZZZ9999Z1Z5',1)").run();
  await d.prepare("INSERT OR IGNORE INTO client_locations (id,client_id,display_name,site_code,is_default,active) VALUES ('snFW','cSN1','ServiceNow FW','SNOW-FW',1,1)").run();
  // cSN1: 1 tagged, 2 untagged. cECO: clean.
  await d.prepare("INSERT OR IGNORE INTO orders (id,client_id,status,location_id,created_by,created_at) VALUES ('o1','cSN1','APPROVED','snFW','u','2026-12-01')").run();
  await d.prepare("INSERT OR IGNORE INTO orders (id,client_id,status,location_id,created_by,created_at) VALUES ('o2','cSN1','APPROVED',NULL,'u','2026-12-02')").run();
  await d.prepare("INSERT OR IGNORE INTO orders (id,client_id,status,location_id,created_by,created_at) VALUES ('o3','cSN1','APPROVED',NULL,'u','2026-12-03')").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('uTR','tr@sp.test','SEED:pw123','super_admin','TR','SP','TR',1,NULL)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('uTRc','trc@sp.test','SEED:pw123','client_admin','TRc','ServiceNow','TC',1,'cSN1')").run();
  superTok = await login("tr@sp.test", "pw123");
  clientTok = await login("trc@sp.test", "pw123");
});

describe("tenant-wide tagging review", () => {
  it("flags fragmented client records and per-client issues", async () => {
    const r = await (await get("/api/admin/tagging-review", superTok)).json() as any;
    // cSN1 + cSN2 cluster (shared PAN AAAAA1234A + name token servicenow + domain).
    const frag = (r.fragments || []).find((f: any) => f.members.some((m: any) => m.id === 'cSN1') && f.members.some((m: any) => m.id === 'cSN2'));
    expect(frag).toBeTruthy();
    expect(frag.members.length).toBeGreaterThanOrEqual(2); // cSN1 + cSN2 (a seeded ServiceNow demo client may also join)
    // cSN1 has 2 untagged orders.
    const sn1 = (r.clients || []).find((c: any) => c.id === 'cSN1');
    expect(sn1.untagged).toBe(2);
    expect(sn1.orders).toBe(3);
    // ECO is not part of the ServiceNow cluster.
    const ecoClustered = (r.fragments || []).some((f: any) => f.members.some((m: any) => m.id === 'cECO'));
    expect(ecoClustered).toBe(false);
  });

  it("is forbidden to a client role", async () => {
    const res = await get("/api/admin/tagging-review", clientTok);
    expect(res.status).toBe(403);
  });
});
