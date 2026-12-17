// Integration tests for item 1 — Site Admin ↔ Client Admin promotion
// (POST /api/users/:id/client-admin-role). Covers the feature-flag gate, the super-admin-
// only rule, the mandatory reason, promote (role change + role_promotions record + preserved
// site assignments), demote (role restored + record cleared + site rows intact), the
// last-Client-Admin protection (dedicated endpoint and the general PATCH path), and the role
// guards.
import { SELF, env } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";

const migrationModules = import.meta.glob<string>("../migrations/*.sql", { as: "raw", eager: true });
const migrations = Object.entries(migrationModules).sort(([a], [b]) => a.localeCompare(b)).map(([, sql]) => sql);

const BASE = "http://localhost";
const hdr = (t?: string) => ({ "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) });
const post = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "POST", headers: hdr(t), body: JSON.stringify(b) });
const patch = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "PATCH", headers: hdr(t), body: JSON.stringify(b) });
async function login(email: string, password: string): Promise<string> {
  return (await (await post("/api/auth/login", { email, password })).json() as { token: string }).token;
}
const db = () => env.DB as D1Database;
const role = (id: string, body: unknown, t: string) => post(`/api/users/${id}/client-admin-role`, body, t);

let superTok: string, opsTok: string;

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
  await d.prepare("CREATE TABLE IF NOT EXISTS user_sites ( user_id TEXT NOT NULL, site_id TEXT NOT NULL, created_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (user_id, site_id) )").run();
  await d.prepare("CREATE TABLE IF NOT EXISTS role_promotions ( user_id TEXT PRIMARY KEY, prior_role TEXT NOT NULL, promoted_by TEXT, promoted_at TEXT DEFAULT (datetime('now')), reason TEXT )").run();
  await d.prepare("INSERT OR IGNORE INTO clients (id,name,contact_email,active) VALUES ('c1','Meta India','x@y.z',1)").run();
  await d.prepare("INSERT OR IGNORE INTO clients (id,name,contact_email,active) VALUES ('c2','Solo Corp','s@y.z',1)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-super','sup@sp.test','SEED:pw123','super_admin','Sup','SP','SU',1,NULL)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-ops','ops@sp.test','SEED:pw123','ops_admin','Ops','SP','OP',1,NULL)").run();
  // c1: a plain Client Admin + a Site Admin (target of promote) with a site assignment.
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-admin2','a2@sp.test','SEED:pw123','client_admin','Admin Two','Meta India','A2',1,'c1')").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-sa','sa@sp.test','SEED:pw123','site_admin','Site Admin','Meta India','SA',1,'c1')").run();
  await d.prepare("INSERT OR IGNORE INTO user_sites (user_id,site_id) VALUES ('u-sa','s1')").run();
  // c1: a promoted Client Admin (demote target, with u-admin2 remaining).
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-promoted','pr@sp.test','SEED:pw123','client_admin','Promoted One','Meta India','PO',1,'c1')").run();
  await d.prepare("INSERT OR IGNORE INTO user_sites (user_id,site_id) VALUES ('u-promoted','s1')").run();
  await d.prepare("INSERT OR REPLACE INTO role_promotions (user_id,prior_role,promoted_by) VALUES ('u-promoted','site_admin','u-super')").run();
  // c2: the only Client Admin (last-admin demote test).
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-solo','solo@sp.test','SEED:pw123','client_admin','Solo Admin','Solo Corp','SO',1,'c2')").run();
  await d.prepare("INSERT OR REPLACE INTO role_promotions (user_id,prior_role,promoted_by) VALUES ('u-solo','site_admin','u-super')").run();
  // Flag ON for the baseline.
  await d.prepare("INSERT OR REPLACE INTO app_config (key,value) VALUES ('client_admin_promotion','1')").run();
  superTok = await login("sup@sp.test", "pw123");
  opsTok = await login("ops@sp.test", "pw123");
});

describe("client-admin promotion — promote", () => {
  it("promotes a Site Admin to Client Admin, keeps the client + site rows, records it", async () => {
    const res = await role("u-sa", { action: "promote", reason: "client-wide admin" }, superTok);
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body).toMatchObject({ ok: true, role: "client_admin" });
    const u = await db().prepare("SELECT role,client_id FROM users WHERE id='u-sa'").first() as any;
    expect(u.role).toBe("client_admin");
    expect(u.client_id).toBe("c1"); // client preserved
    const sites = await db().prepare("SELECT COUNT(*) n FROM user_sites WHERE user_id='u-sa'").first() as any;
    expect(sites.n).toBe(1); // site assignment preserved (inert while client_admin)
    const rp = await db().prepare("SELECT prior_role FROM role_promotions WHERE user_id='u-sa'").first() as any;
    expect(rp.prior_role).toBe("site_admin");
  });

  it("requires a reason", async () => {
    const res = await role("u-sa", { action: "promote" }, superTok);
    expect(res.status).toBe(400);
    expect((await res.json() as any).code).toBe("REASON_REQUIRED");
  });

  it("refuses to promote a non Site Admin", async () => {
    const res = await role("u-admin2", { action: "promote", reason: "x" }, superTok);
    expect(res.status).toBe(409);
    expect((await res.json() as any).code).toBe("NOT_SITE_ADMIN");
  });

  it("is forbidden to a non super admin", async () => {
    const res = await role("u-sa", { action: "promote", reason: "x" }, opsTok);
    expect(res.status).toBe(403);
  });

  it("is blocked when the feature flag is off (E_DISABLED)", async () => {
    await db().prepare("DELETE FROM app_config WHERE key='client_admin_promotion'").run();
    const res = await role("u-sa", { action: "promote", reason: "x" }, superTok);
    expect(res.status).toBe(403);
    expect((await res.json() as any).code).toBe("E_DISABLED");
  });
});

describe("client-admin promotion — demote", () => {
  it("demotes a promoted Client Admin back to Site Admin, clears the record, keeps site rows", async () => {
    const res = await role("u-promoted", { action: "demote", reason: "stepping back" }, superTok);
    expect(res.status).toBe(200);
    expect((await res.json() as any).role).toBe("site_admin");
    const u = await db().prepare("SELECT role FROM users WHERE id='u-promoted'").first() as any;
    expect(u.role).toBe("site_admin");
    const sites = await db().prepare("SELECT COUNT(*) n FROM user_sites WHERE user_id='u-promoted'").first() as any;
    expect(sites.n).toBe(1); // prior site access restored
    const rp = await db().prepare("SELECT user_id FROM role_promotions WHERE user_id='u-promoted'").first() as any;
    expect(rp).toBeFalsy();
  });

  it("refuses to demote the only Client Admin (LAST_CLIENT_ADMIN)", async () => {
    const res = await role("u-solo", { action: "demote", reason: "x" }, superTok);
    expect(res.status).toBe(409);
    expect((await res.json() as any).code).toBe("LAST_CLIENT_ADMIN");
  });
});

describe("last-Client-Admin guard on the general PATCH path (flag on)", () => {
  it("blocks deactivating the only Client Admin", async () => {
    const res = await patch("/api/users/u-solo", { active: 0 }, superTok);
    expect(res.status).toBe(409);
    expect((await res.json() as any).code).toBe("LAST_CLIENT_ADMIN");
  });

  it("blocks changing the only Client Admin's role away from client_admin", async () => {
    const res = await patch("/api/users/u-solo", { role: "client_user" }, superTok);
    expect(res.status).toBe(409);
    expect((await res.json() as any).code).toBe("LAST_CLIENT_ADMIN");
  });
});
