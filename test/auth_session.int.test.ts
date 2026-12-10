// Integration tests for session revocation (token_version): the per-request check
// is gated by the "auth_session_check" config flag (cached per isolate); bumping a
// user's token_version (logout-all, account disable, admin revoke) invalidates their
// existing JWTs. The flag cache is reset after each flip so the effect is immediate.
import { SELF, env } from "cloudflare:test";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { __resetSessionFlagCache } from "../src/index";

const migrationModules = import.meta.glob<string>("../migrations/*.sql", { as: "raw", eager: true });
const migrations = Object.entries(migrationModules).sort(([a], [b]) => a.localeCompare(b)).map(([, sql]) => sql);
const BASE = "http://localhost";
const hdr = (t?: string) => ({ "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) });
const post = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "POST", headers: hdr(t), body: JSON.stringify(b) });
const patch = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "PATCH", headers: hdr(t), body: JSON.stringify(b) });
const get = (p: string, t?: string) => SELF.fetch(`${BASE}${p}`, { headers: hdr(t) });
async function login(e: string, pw: string): Promise<string> {
  return (await (await post("/api/auth/login", { email: e, password: pw })).json() as { token: string }).token;
}
const db = () => env.DB as D1Database;

// Flip the flag and clear the per-isolate cache so the change takes effect at once.
async function setFlag(v: string) {
  await db().prepare("CREATE TABLE IF NOT EXISTS app_config (key TEXT PRIMARY KEY, value TEXT)").run().catch(() => {});
  await db().prepare("INSERT OR REPLACE INTO app_config (key,value) VALUES ('auth_session_check',?)").bind(v).run();
  __resetSessionFlagCache();
}
const seed = (id: string, email: string, role = "ops_admin") =>
  db().prepare("INSERT OR REPLACE INTO users (id,email,password_hash,role,name,org,initials,active,token_version) VALUES (?,?,?,?,?,?,?,1,0)")
    .bind(id, email, "SEED:pw123", role, id, "SP", "X").run();

let adminTok: string;

beforeAll(async () => {
  const d = db();
  for (const sql of migrations) {
    for (const stmt of sql.split(";").map((s) => s.replace(/--[^\n]*/g, "").trim()).filter((s) => /^(CREATE|ALTER|INSERT|UPDATE|DELETE|DROP)\s/i.test(s))) {
      for (let a = 0; ; a++) { try { await d.prepare(stmt).run(); break; } catch (e: any) { const m = String(e);
        if (m.includes("duplicate column") || m.includes("already exists") || m.includes("UNIQUE constraint")) break;
        if (m.includes("internal error") && a < 4) { await new Promise((r) => setTimeout(r, 100 * (a + 1))); continue; } throw e; } }
    }
  }
  await d.prepare("ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0").run().catch(() => {});
  await seed("u-rev-sa", "revsa@sp.test", "super_admin");
  adminTok = await login("revsa@sp.test", "pw123");
});

afterAll(async () => { await setFlag(""); });

describe("session revocation (token_version)", () => {
  it("flag OFF: an old token keeps working after a token_version bump", async () => {
    await setFlag("");
    await seed("u-rev-off", "revoff@sp.test");
    const t = await login("revoff@sp.test", "pw123");
    expect((await get("/api/auth/me", t)).status).toBe(200);
    await db().prepare("UPDATE users SET token_version = token_version + 1 WHERE id='u-rev-off'").run();
    expect((await get("/api/auth/me", t)).status).toBe(200); // not enforced while off
  });

  it("flag ON: logout-all invalidates the current token; a fresh login works again", async () => {
    await setFlag("1");
    await seed("u-rev-lo", "revlo@sp.test");
    const t = await login("revlo@sp.test", "pw123");
    expect((await get("/api/auth/me", t)).status).toBe(200);
    expect((await post("/api/auth/logout-all", {}, t)).status).toBe(200);
    expect((await get("/api/auth/me", t)).status).toBe(401);
    const t2 = await login("revlo@sp.test", "pw123");
    expect((await get("/api/auth/me", t2)).status).toBe(200);
  });

  it("flag ON: disabling an account cuts its token immediately", async () => {
    await setFlag("1");
    await seed("u-rev-dis", "revdis@sp.test");
    const victim = await login("revdis@sp.test", "pw123");
    expect((await get("/api/auth/me", victim)).status).toBe(200);
    expect((await patch("/api/users/u-rev-dis", { active: 0 }, adminTok)).status).toBe(200);
    expect((await get("/api/auth/me", victim)).status).toBe(401);
  });

  it("flag ON: admin revoke-sessions cuts a token without disabling the account", async () => {
    await setFlag("1");
    await seed("u-rev-r", "revr@sp.test");
    const vtok = await login("revr@sp.test", "pw123");
    expect((await get("/api/auth/me", vtok)).status).toBe(200);
    expect((await post("/api/users/u-rev-r/revoke-sessions", {}, adminTok)).status).toBe(200);
    expect((await get("/api/auth/me", vtok)).status).toBe(401);
    expect((await get("/api/auth/me", await login("revr@sp.test", "pw123"))).status).toBe(200); // still active
  });
});
