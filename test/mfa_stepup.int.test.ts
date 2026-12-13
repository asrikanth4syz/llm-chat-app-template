// Integration tests for H2: mandatory-MFA login, the step-up endpoint, and the
// step-up gate on a sensitive action — all behind the mfa_required flag (default off).
import { SELF, env } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";

const migrationModules = import.meta.glob<string>("../migrations/*.sql", { as: "raw", eager: true });
const migrations = Object.entries(migrationModules).sort(([a], [b]) => a.localeCompare(b)).map(([, sql]) => sql);
const BASE = "http://localhost";
const hdr = (t?: string) => ({ "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) });
const post = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "POST", headers: hdr(t), body: JSON.stringify(b) });
const put = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "PUT", headers: hdr(t), body: JSON.stringify(b) });
const get = (p: string, t?: string) => SELF.fetch(`${BASE}${p}`, { headers: hdr(t) });
async function login(email: string, password: string) { return post("/api/auth/login", { email, password }); }
async function token(email: string, password: string): Promise<string> { return (await (await login(email, password)).json() as { token: string }).token; }
const db = () => env.DB as D1Database;
async function enforce(on: boolean) { await db().prepare("INSERT OR REPLACE INTO app_config (key,value) VALUES ('mfa_required',?)").bind(on ? "1" : "0").run(); }
let saTok: string, cliTok: string;

beforeAll(async () => {
  const d = db();
  for (const sql of migrations) {
    for (const stmt of sql.split(";").map((s) => s.replace(/--[^\n]*/g, "").trim()).filter((s) => /^(CREATE|ALTER|INSERT|UPDATE|DELETE|DROP)\s/i.test(s))) {
      for (let a = 0; ; a++) { try { await d.prepare(stmt).run(); break; } catch (e: any) { const m = String(e);
        if (m.includes("duplicate column") || m.includes("already exists") || m.includes("UNIQUE constraint")) break;
        if (m.includes("internal error") && a < 4) { await new Promise((r) => setTimeout(r, 100 * (a + 1))); continue; } throw e; } }
    }
  }
  await d.prepare("CREATE TABLE IF NOT EXISTS app_config (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT, updated_by TEXT)").run();
  await d.prepare("ALTER TABLE users ADD COLUMN step_up_until TEXT").run().catch(() => {});
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active) VALUES ('u-sa','sa@mfa.test','SEED:pw123','super_admin','Root','V','R',1)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-cli','cli@mfa.test','SEED:pw123','client_user','Cli','C','C',1,'cX')").run();
  saTok = await token("sa@mfa.test", "pw123");
  cliTok = await token("cli@mfa.test", "pw123");
});

describe("mfa_required flag endpoint", () => {
  it("defaults off, flips on for a super admin, and is super-admin only", async () => {
    expect((await (await get("/api/admin/mfa", saTok)).json() as any).enabled).toBe(false);
    expect((await put("/api/admin/mfa", { enabled: false }, cliTok)).status).toBe(403);
    const on = await put("/api/admin/mfa", { enabled: true }, saTok);
    expect((await on.json() as any).enabled).toBe(true);
  });
});

describe("step-up re-auth", () => {
  it("rejects a wrong password and accepts the right one", async () => {
    expect((await post("/api/auth/step-up", { password: "nope" }, saTok)).status).toBe(401);
    const ok = await post("/api/auth/step-up", { password: "pw123" }, saTok);
    expect(ok.status).toBe(200);
    expect((await ok.json() as any).ok).toBe(true);
  });
});

describe("sensitive action gate (kill switch) under enforcement", () => {
  it("is open when enforcement is off", async () => {
    await enforce(false);
    expect((await put("/api/admin/multisite", { enabled: true }, saTok)).status).toBe(200);
  });

  it("needs a recent step-up when enforcement is on, then passes after stepping up", async () => {
    await enforce(true);
    await db().prepare("UPDATE users SET step_up_until=NULL WHERE id='u-sa'").run();
    const blocked = await put("/api/admin/multisite", { enabled: true }, saTok);
    expect(blocked.status).toBe(403);
    expect((await blocked.json() as any).code).toBe("STEP_UP_REQUIRED");
    expect((await post("/api/auth/step-up", { password: "pw123" }, saTok)).status).toBe(200);
    expect((await put("/api/admin/multisite", { enabled: true }, saTok)).status).toBe(200);
  });
});

describe("test-email verifier", () => {
  it("reports provider 'none' in a test env with no email configured, and is super-admin only", async () => {
    const r = await (await post("/api/admin/test-email", {}, saTok)).json() as any;
    expect(r.provider).toBe("none");
    expect(r.sent).toBe(false);
    expect((await post("/api/admin/test-email", {}, cliTok)).status).toBe(403);
  });
});

describe("tamper-evident audit (L1)", () => {
  it("chains privileged audit rows; verify reports intact, then detects an edit", async () => {
    await put("/api/admin/multisite", { enabled: true }, saTok);   // feature_flag audit → chained
    let v = await (await get("/api/admin/audit-verify", saTok)).json() as any;
    expect(v.checked).toBeGreaterThan(0);
    expect(v.intact).toBe(true);
    // Edit a chained row directly in the DB → the chain must detect it.
    await db().prepare("UPDATE audit_logs SET new_value='tampered' WHERE id=(SELECT id FROM audit_logs WHERE hash IS NOT NULL ORDER BY created_at DESC LIMIT 1)").run();
    v = await (await get("/api/admin/audit-verify", saTok)).json() as any;
    expect(v.intact).toBe(false);
    expect(v.broken.length).toBeGreaterThan(0);
  });
});

describe("mandatory MFA at login under enforcement", () => {
  it("forces OTP for a privileged role but not for a plain user", async () => {
    await enforce(true);
    const sa = await (await login("sa@mfa.test", "pw123")).json() as any;
    expect(sa.otp_required).toBe(true);
    expect(sa.token).toBeUndefined();
    const cli = await (await login("cli@mfa.test", "pw123")).json() as any;
    expect(cli.token).toBeTruthy();          // plain client_user: no MFA
    expect(cli.otp_required).toBeUndefined();
  });
});
