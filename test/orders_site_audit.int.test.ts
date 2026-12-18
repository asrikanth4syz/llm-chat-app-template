// Integration test for the read-only orders-by-site audit
// (GET /api/clients/:id/orders-site-audit) — classifies each order by where its location_id
// is tagged so a "0 orders" site can be explained (untagged / old / other-client / inactive).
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
  await d.prepare("CREATE TABLE IF NOT EXISTS client_locations ( id TEXT PRIMARY KEY, client_id TEXT NOT NULL, display_name TEXT NOT NULL, site_code TEXT, is_default INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT DEFAULT (datetime('now')) )").run();
  await d.prepare("ALTER TABLE client_locations ADD COLUMN site_code TEXT").run().catch(() => {}); // runtime column on a migrated table
  await d.prepare("INSERT OR IGNORE INTO clients (id,name,active) VALUES ('cAUD','ServiceNow',1)").run();
  await d.prepare("INSERT OR IGNORE INTO client_locations (id,client_id,display_name,site_code,is_default,active) VALUES ('sFW','cAUD','ServiceNow FW','SNOW-FW',1,1)").run();
  await d.prepare("INSERT OR IGNORE INTO client_locations (id,client_id,display_name,site_code,is_default,active) VALUES ('sMW','cAUD','ServiceNow MoveWorks','SNOW-MW',0,1)").run();
  // Orders: one correctly tagged to sFW, two untagged (location_id NULL), one on an old/deleted site id.
  await d.prepare("INSERT OR IGNORE INTO orders (id,client_id,status,location_id,grand_total,created_by,created_at) VALUES ('oA','cAUD','APPROVED','sFW',1000,'u','2026-12-01')").run();
  await d.prepare("INSERT OR IGNORE INTO orders (id,client_id,status,location_id,grand_total,created_by,created_at) VALUES ('oB','cAUD','APPROVED',NULL,500,'u','2026-12-02')").run();
  await d.prepare("INSERT OR IGNORE INTO orders (id,client_id,status,location_id,grand_total,created_by,created_at) VALUES ('oC','cAUD','APPROVED',NULL,700,'u','2026-12-03')").run();
  await d.prepare("INSERT OR IGNORE INTO orders (id,client_id,status,location_id,grand_total,created_by,created_at) VALUES ('oD','cAUD','APPROVED','locOLD',900,'u','2026-12-04')").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('uAUD','aud@sp.test','SEED:pw123','super_admin','Aud','SP','AU',1,NULL)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('uCLI','cliaud@sp.test','SEED:pw123','client_admin','Cli','ServiceNow','CL',1,'cAUD')").run();
  superTok = await login("aud@sp.test", "pw123");
  clientTok = await login("cliaud@sp.test", "pw123");
});

describe("orders-site audit", () => {
  it("classifies orders by where they are tagged", async () => {
    const r = await (await get("/api/clients/cAUD/orders-site-audit", superTok)).json() as any;
    expect(r.order_count).toBe(4);
    const by = Object.fromEntries(r.rollup.map((b: any) => [b.kind, b.count]));
    expect(by.ok).toBe(1);        // oA → sFW
    expect(by.untagged).toBe(2);  // oB, oC → NULL
    expect(by.missing).toBe(1);   // oD → locOLD (no such location row)
    expect(r.current_sites.length).toBe(2);
  });

  it("is forbidden to a client role (internal diagnostic)", async () => {
    const res = await get("/api/clients/cAUD/orders-site-audit", clientTok);
    expect(res.status).toBe(403);
  });
});

describe("re-tag orders", () => {
  it("moves untagged orders onto a chosen site of the same client", async () => {
    const r = await (await post("/api/clients/cAUD/retag-orders", { from: "__untagged__", to: "sFW" }, superTok)).json() as any;
    expect(r.moved).toBe(2); // oB, oC
    const cnt = await db().prepare("SELECT COUNT(*) n FROM orders WHERE client_id='cAUD' AND location_id='sFW'").first() as any;
    expect(cnt.n).toBe(3); // oA already + oB + oC
    const untag = await db().prepare("SELECT COUNT(*) n FROM orders WHERE client_id='cAUD' AND (location_id IS NULL OR location_id='')").first() as any;
    expect(untag.n).toBe(0);
  });

  it("moves an old/deleted-site bucket onto a current site", async () => {
    const r = await (await post("/api/clients/cAUD/retag-orders", { from: "locOLD", to: "sMW" }, superTok)).json() as any;
    expect(r.moved).toBe(1); // oD
    const cnt = await db().prepare("SELECT COUNT(*) n FROM orders WHERE client_id='cAUD' AND location_id='sMW'").first() as any;
    expect(cnt.n).toBe(1);
  });

  it("refuses a destination that isn't an active site of the client", async () => {
    const res = await post("/api/clients/cAUD/retag-orders", { from: "__untagged__", to: "not-a-site" }, superTok);
    expect(res.status).toBe(400);
    expect((await res.json() as any).code).toBe("E_BAD_DEST");
  });

  it("is forbidden to a client role", async () => {
    const res = await post("/api/clients/cAUD/retag-orders", { from: "__untagged__", to: "sFW" }, clientTok);
    expect(res.status).toBe(403);
  });
});
