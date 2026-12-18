// Integration test for the guarded remove-site action
// (POST /api/clients/:id/locations/:locId/remove): refuses while any order is tagged to the
// site or if it's the default; on success deactivates it and clears user/approver links.
import { SELF, env } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";

const migrationModules = import.meta.glob<string>("../migrations/*.sql", { as: "raw", eager: true });
const migrations = Object.entries(migrationModules).sort(([a], [b]) => a.localeCompare(b)).map(([, sql]) => sql);

const BASE = "http://localhost";
const hdr = (t?: string) => ({ "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) });
const post = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "POST", headers: hdr(t), body: JSON.stringify(b) });
async function login(email: string, password: string): Promise<string> {
  return (await (await post("/api/auth/login", { email, password })).json() as { token: string }).token;
}
const db = () => env.DB as D1Database;
const remove = (cid: string, loc: string, t: string) => post(`/api/clients/${cid}/locations/${loc}/remove`, {}, t);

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
  await d.prepare("CREATE TABLE IF NOT EXISTS client_locations ( id TEXT PRIMARY KEY, client_id TEXT NOT NULL, display_name TEXT NOT NULL, is_default INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT DEFAULT (datetime('now')) )").run();
  await d.prepare("CREATE TABLE IF NOT EXISTS user_sites ( user_id TEXT NOT NULL, site_id TEXT NOT NULL, created_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (user_id, site_id) )").run();
  await d.prepare("CREATE TABLE IF NOT EXISTS site_approvers ( site_id TEXT PRIMARY KEY, approver_user_id TEXT NOT NULL, updated_at TEXT DEFAULT (datetime('now')), updated_by TEXT )").run();
  await d.prepare("INSERT OR IGNORE INTO clients (id,name,active) VALUES ('cRM','ServiceNow',1)").run();
  await d.prepare("INSERT OR IGNORE INTO client_locations (id,client_id,display_name,is_default,active) VALUES ('sDEF','cRM','Default',1,1)").run();
  await d.prepare("INSERT OR IGNORE INTO client_locations (id,client_id,display_name,is_default,active) VALUES ('sDUP','cRM','Spurious FW',0,1)").run();
  await d.prepare("INSERT OR IGNORE INTO client_locations (id,client_id,display_name,is_default,active) VALUES ('sBUSY','cRM','Has Orders',0,1)").run();
  await d.prepare("INSERT OR IGNORE INTO orders (id,client_id,status,location_id,created_by,created_at) VALUES ('oRM','cRM','APPROVED','sBUSY','u',datetime('now'))").run();
  await d.prepare("INSERT OR IGNORE INTO user_sites (user_id,site_id) VALUES ('uX','sDUP')").run();
  await d.prepare("INSERT OR IGNORE INTO site_approvers (site_id,approver_user_id) VALUES ('sDUP','uX')").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('uRM','rm@sp.test','SEED:pw123','super_admin','RM','SP','RM',1,NULL)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('uRMc','rmc@sp.test','SEED:pw123','client_admin','RMc','ServiceNow','RC',1,'cRM')").run();
  superTok = await login("rm@sp.test", "pw123");
  clientTok = await login("rmc@sp.test", "pw123");
});

describe("remove site", () => {
  it("removes a spurious site with no orders and clears its user/approver links", async () => {
    const r = await (await remove("cRM", "sDUP", superTok)).json() as any;
    expect(r.ok).toBe(true);
    const loc = await db().prepare("SELECT active FROM client_locations WHERE id='sDUP'").first() as any;
    expect(loc.active).toBe(0);
    const us = await db().prepare("SELECT COUNT(*) n FROM user_sites WHERE site_id='sDUP'").first() as any;
    expect(us.n).toBe(0);
    const ap = await db().prepare("SELECT COUNT(*) n FROM site_approvers WHERE site_id='sDUP'").first() as any;
    expect(ap.n).toBe(0);
  });

  it("refuses while any order is tagged to the site", async () => {
    const res = await remove("cRM", "sBUSY", superTok);
    expect(res.status).toBe(409);
    expect((await res.json() as any).code).toBe("SITE_HAS_ORDERS");
  });

  it("refuses to remove the client's default site", async () => {
    const res = await remove("cRM", "sDEF", superTok);
    expect(res.status).toBe(409);
    expect((await res.json() as any).code).toBe("SITE_IS_DEFAULT");
  });

  it("is forbidden to a client role", async () => {
    const res = await remove("cRM", "sDUP", clientTok);
    expect(res.status).toBe(403);
  });
});
