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
async function setScopedRoles(csv: string) {
  await db().prepare("INSERT OR REPLACE INTO app_config (key,value) VALUES ('site_scope_roles',?)").bind(csv).run();
}
const put = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "PUT", headers: hdr(t), body: JSON.stringify(b) });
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
  await d.prepare("INSERT OR REPLACE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('uApp','app@sn.test','SEED:pw','client_approver','Priya','ServiceNow','PR',1,'cR')").run();
  await d.prepare("INSERT OR REPLACE INTO user_sites (user_id,site_id) VALUES ('uSite','sR1')").run();
  await d.prepare("INSERT OR REPLACE INTO user_sites (user_id,site_id) VALUES ('uApp','sR2')").run();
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

  it("with R2 ON (legacy scoped set), site_admin/client_user are scoped; admins & approvers see all", async () => {
    await r2(true); await setScopedRoles("");         // empty → legacy default (client_user, site_admin)
    const r = await review("cR", superTok);
    expect(r.r2_enabled).toBe(true);
    const adm = byName(r, "Anusha"), site = byName(r, "Lava"), usr = byName(r, "Keerthana"), app = byName(r, "Priya");
    expect(adm.sees).toBe("all");                     // client_admin — never scopable
    expect(site.restricted).toBe(true);
    expect(site.sees).toBe("assigned");
    expect(site.assigned_site_labels).toContain("FW (SN-FW)");
    expect(usr.restricted).toBe(true);
    expect(usr.sees).toBe("none");                    // client_user, no site assigned
    expect(app.restricted).toBe(false);               // approver NOT scoped under legacy set
    expect(app.sees).toBe("all");
    await r2(false); await setScopedRoles("");
  });

  it("with a configured set that includes client_approver, approvers are scoped too", async () => {
    await r2(true); await setScopedRoles("client_approver,site_admin,client_user");
    const r = await review("cR", superTok);
    const adm = byName(r, "Anusha"), app = byName(r, "Priya");
    expect(adm.restricted).toBe(false);               // client_admin still always-all
    expect(adm.sees).toBe("all");
    expect(app.restricted).toBe(true);                // approver now scoped
    expect(app.sees).toBe("assigned");
    expect(app.assigned_site_labels).toContain("MoveWorks (SN-MW)");
    await r2(false); await setScopedRoles("");
  });

  it("is forbidden to a client role", async () => {
    expect((await get("/api/clients/cR/site-access-review", cliTok)).status).toBe(403);
  });
});

describe("site-visibility policy endpoint", () => {
  it("GET returns the scopable roles and current policy; client role is 403", async () => {
    await r2(false); await setScopedRoles("");
    const r = await (await get("/api/admin/site-visibility", superTok)).json() as any;
    expect(r.enabled).toBe(false);
    expect(r.scopable_roles).toEqual(["client_approver", "site_admin", "client_user"]);
    expect(r.scoped_roles.sort()).toEqual(["client_user", "site_admin"]); // legacy default
    expect((await get("/api/admin/site-visibility", cliTok)).status).toBe(403);
  });

  it("PUT enables scoping and persists the chosen roles; it rejects non-scopable roles", async () => {
    const ok = await put("/api/admin/site-visibility", { enabled: true, scoped_roles: ["client_approver", "site_admin", "client_user"] }, superTok);
    expect(ok.status).toBe(200);
    const after = await (await get("/api/admin/site-visibility", superTok)).json() as any;
    expect(after.enabled).toBe(true);
    expect(after.scoped_roles).toContain("client_approver");
    // client_admin can never be scoped — the policy refuses it.
    const bad = await put("/api/admin/site-visibility", { enabled: true, scoped_roles: ["client_admin"] }, superTok);
    expect(bad.status).toBe(400);
    await r2(false); await setScopedRoles("");         // restore for other suites
  });
});

describe("site-visibility tenant review", () => {
  it("flags scoped users with no site assigned as 'see nothing'; client role is 403", async () => {
    await r2(true); await setScopedRoles("client_approver,site_admin,client_user");
    const r = await (await get("/api/admin/site-visibility/review", superTok)).json() as any;
    expect(r.enabled).toBe(true);
    expect(r.totals.sees_nothing).toBeGreaterThanOrEqual(1);
    // Keerthana (client_user, cR) has no site assigned → at risk.
    const risk = (r.at_risk || []).find((u: any) => u.user_id === "uUser");
    expect(risk).toBeTruthy();
    expect(risk.role).toBe("client_user");
    // Lava (site_admin, assigned sR1) and Priya (approver, assigned sR2) are NOT at risk.
    expect((r.at_risk || []).some((u: any) => u.user_id === "uSite")).toBe(false);
    expect((r.at_risk || []).some((u: any) => u.user_id === "uApp")).toBe(false);
    expect((await get("/api/admin/site-visibility/review", cliTok)).status).toBe(403);
    await r2(false); await setScopedRoles("");
  });

  it("with scoping OFF, nobody is at risk (everyone sees all)", async () => {
    await r2(false); await setScopedRoles("");
    const r = await (await get("/api/admin/site-visibility/review", superTok)).json() as any;
    expect(r.enabled).toBe(false);
    expect(r.totals.sees_nothing).toBe(0);
    expect((r.at_risk || []).length).toBe(0);
  });
});

describe("access configuration console", () => {
  it("GET returns the editable matrix; a client role is 403", async () => {
    const r = await (await get("/api/clients/cR/access-config", superTok)).json() as any;
    expect(r.client_admin_count).toBeGreaterThanOrEqual(1);
    expect(r.client_roles).toContain("client_admin");
    const site = (r.users || []).find((u: any) => u.id === "uSite");
    expect(site.role).toBe("site_admin");
    expect(site.site_ids).toContain("sR1");
    expect((await get("/api/clients/cR/access-config", cliTok)).status).toBe(403); // client_admin is a client role, not internal
  });

  it("PUT applies role + site assignment changes", async () => {
    const res = await put("/api/clients/cR/access-config", { users: [{ user_id: "uApp", role: "site_admin", site_ids: ["sR2"] }] }, superTok);
    expect(res.status).toBe(200);
    const row = await db().prepare("SELECT role FROM users WHERE id='uApp'").first() as any;
    expect(row.role).toBe("site_admin");
    const asg = await db().prepare("SELECT site_id FROM user_sites WHERE user_id='uApp'").all() as any;
    expect(asg.results.map((x: any) => String(x.site_id))).toContain("sR2");
  });

  it("refuses removing the client's last Client Admin", async () => {
    const res = await put("/api/clients/cR/access-config", { users: [
      { user_id: "uAdm", role: "site_admin", site_ids: ["sR1"] },
      { user_id: "uCLI", role: "site_admin", site_ids: ["sR1"] },
    ] }, superTok);
    expect(res.status).toBe(409);
    expect((await res.json() as any).code).toBe("E_NO_CLIENT_ADMIN");
  });

  it("refuses a site-scoped role with no site assigned", async () => {
    const res = await put("/api/clients/cR/access-config", { users: [{ user_id: "uUser", role: "site_admin", site_ids: [] }] }, superTok);
    expect(res.status).toBe(400);
    expect((await res.json() as any).code).toBe("E_SCOPED_NO_SITE");
  });

  it("PUT is forbidden to a client role", async () => {
    expect((await put("/api/clients/cR/access-config", { users: [] }, cliTok)).status).toBe(403);
  });
});
