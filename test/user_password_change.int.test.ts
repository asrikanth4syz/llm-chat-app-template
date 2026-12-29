// Regression: changing a user's password must not 500 when the users table is
// missing the self-healed `token_version` column (prod schema drift — it is added
// only by the post-response fixCategoryNames/waitUntil self-heal, never by a
// migration). handlePatchUser now ensures the column synchronously before the write.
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
let saTok: string;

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
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-sa','sa@sp.test','SEED:pw123','super_admin','SA','SP','SA',1,NULL)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-t','t@sp.test','SEED:pw123','ops_admin','T','SP','T',1,NULL)").run();
  saTok = await login("sa@sp.test", "pw123");
});

describe("admin user password change", () => {
  it("resets another user's password via PATCH /api/users/:id", async () => {
    const r = await patch("/api/users/u-t", { password: "NewPass!234" }, saTok);
    expect(r.status).toBe(200);
  });
  it("still succeeds when the self-healed token_version column is absent (prod drift)", async () => {
    await db().prepare("ALTER TABLE users DROP COLUMN token_version").run();
    const info = await db().prepare("PRAGMA table_info(users)").all();
    expect((info.results as Array<{ name: string }>).some(c => c.name === "token_version")).toBe(false);
    // Before the fix this 500s ("no such column: token_version"); the handler now
    // re-adds the column synchronously before the UPDATE.
    const r = await patch("/api/users/u-t", { password: "Another!2345" }, saTok);
    expect(r.status).toBe(200);
    const after = await db().prepare("PRAGMA table_info(users)").all();
    expect((after.results as Array<{ name: string }>).some(c => c.name === "token_version")).toBe(true);
  });
  it("self password change via PATCH /api/profile still works", async () => {
    const r = await patch("/api/profile", { current_password: "pw123", new_password: "NewPass!234" }, saTok);
    expect(r.status).toBe(200);
  });
});
