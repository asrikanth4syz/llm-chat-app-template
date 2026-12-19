// Integration test for the read-only Site access review (/clients/:id/site-access-review):
// per-user effective order visibility given roles, site assignments and the tenant-wide
// Multi-Site R2 flag. Client-admins/approvers always see all; site_admin/client_user are
// scoped only when R2 is on (and see nothing when restricted with no assignment).
import { SELF, env } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";

const migrationModules = import.meta.glob<string>("../migrations/*.sql", { as: "raw", eager: true });
const migrations = Object.entries(migrationModules).sort(([a], [b]) => a.localeCompare(b)).map(([, sql]) => sql);

const BASE = "http://localhost";
const hdr = (t?: string) => ({ "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) });
const post = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "POST", headers: hdr(t), body: JSON.stringify(b) });
const get = (p: string, t?: string) => SELF.fetch(`${BASE}${p}`, { headers: hdr(t) });
const db = () => env.DB as D1Database;
async function login(email: string, password: string): Promise<string> {
  return (await (await post("/api/auth/login", { email, password })).json() as { token: string }).token;
}
async function r2(on: boolean) {
  await db().prepare("CREATE TABLE IF NOT EXISTS app_config (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT, updated_by TEXT)").run();
  await db().prepare("INSERT OR REPLACE INTO app_config (key,value) VALUES ('multisite_r2',?)").bind(on ? "1" : "0").run();
}
const review = async (id: string, t: string) => (await get(`/api/clients/${id}/site-access-review`, t)).json() as any;
const byName = (r: any, name: string) => (r.users || []).find((u: any) => u.name === name);

let superTok: string, cliTok: string;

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
  await d.prepare("ALTER TABLE clients ADD COLUMN display_name TEXT").run().catch(() => {});
  await d.prepare("CREATE TABLE IF NOT EXISTS client_locations ( id TEXT PRIMARY KEY, client_id TEXT NOT NULL, display_name TEXT NOT NULL, site_code TEXT, is_default INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT DEFAULT (datetime('now')) )").run();
  await d.prepare("ALTER TABLE client_locations ADD COLUMN site_code TEXT").run().catch(() => {});
  await d.prepare("CREATE TABLE IF NOT EXISTS user_sites ( user_id TEXT NOT NULL, site_id TEXT NOT NULL, PRIMARY KEY (user_id, site_id) )").run();
  await d.prepare("CREATE TABLE IF NOT EXISTS app_config (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT, updated_by TEXT)").run();
  // One client, two sites.
  await d.prepare("INSERT OR REPLACE INTO clients (id,name,display_name,active) VALUES ('cR','ServiceNow','ServiceNow',1)").run();
  await d.prepare("INSERT OR REPLACE INTO client_locations (id,client_id,display_name,site_code,is_default,active) VALUES ('sR1','cR','FW','SN-FW',1,1)").run();
  await d.prepare("INSERT OR REPLACE INTO client_locations (id,client_id,display_name,site_code,is_default,active) VALUES ('sR2','cR','MoveWorks','SN-MW',0,1)").run();
  // Users: an admin (unrestricted), a site_admin assigned to sR1, a client_user with no site.
  await d.prepare("INSERT OR REPLACE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('uAdm','adm@sn.test','SEED:pw','client_admin','Anusha','ServiceNow','AN',1,'cR')").run();
  await d.prepare("INSERT OR REPLACE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('uSite','site@sn.test','SEED:pw','site_admin','Lava','ServiceNow','LA',1,'cR')").run();
  await d.prepare("INSERT OR REPLACE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('uUser','user@sn.test','SEED:pw','client_user','Keerthana','ServiceNow','KE',1,'cR')").run();
  await d.prepare("INSERT OR REPLACE INTO user_sites (user_id,site_id) VALUES ('uSite','sR1')").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('uSU','su@sn.test','SEED:pw','super_admin','SU','SP','SU',1,NULL)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('uCLI','cli@sn.test','SEED:pw','client_admin','CLI','x','CL',1,'cR')").run();
  superTok = await login("su@sn.test", "pw");
  cliTok = await login("cli@sn.test", "pw");
});

describe("site access review", () => {
  it("with R2 OFF, every user sees all sites regardless of assignment", async () => {
    await r2(false);
    const r = await review("cR", superTok);
    expect(r.r2_enabled).toBe(false);
    expect(byName(r, "Anusha").sees).toBe("all");  // client_admin — unrestricted by role
    expect(byName(r, "Lava").sees).toBe("all");     // site_admin — but flag off
    expect(byName(r, "Keerthana").sees).toBe("all"); // client_user — but flag off
  });

  it("with R2 ON, scopes site-restricted roles; admins still see all; unassigned sees nothing", async () => {
    await r2(true);
    const r = await review("cR", superTok);
    expect(r.r2_enabled).toBe(true);
    const adm = byName(r, "Anusha"), site = byName(r, "Lava"), usr = byName(r, "Keerthana");
    expect(adm.restricted).toBe(false);
    expect(adm.sees).toBe("all");
    expect(site.restricted).toBe(true);
    expect(site.sees).toBe("assigned");
    expect(site.assigned_site_labels).toContain("FW (SN-FW)");
    expect(usr.restricted).toBe(true);
    expect(usr.sees).toBe("none");                   // restricted role, no site assigned
    await r2(false);                                 // leave the flag off for other suites
  });

  it("is forbidden to a client role", async () => {
    expect((await get("/api/clients/cR/site-access-review", cliTok)).status).toBe(403);
  });
});
