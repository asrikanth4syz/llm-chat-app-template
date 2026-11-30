// Integration tests for Monthly Closure (PRD v1.2 slice 3): close / reopen a
// client-month, the configurable authoriser, the closed-month lock on edits, and the
// closure status surfaced on the Control Tower.
import { SELF, env } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";

const migrationModules = import.meta.glob<string>("../migrations/*.sql", { as: "raw", eager: true });
const migrations = Object.entries(migrationModules).sort(([a], [b]) => a.localeCompare(b)).map(([, sql]) => sql);
const BASE = "http://localhost";
const hdr = (t?: string) => ({ "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) });
const post = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "POST", headers: hdr(t), body: JSON.stringify(b) });
const put = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "PUT", headers: hdr(t), body: JSON.stringify(b) });
const get = (p: string, t?: string) => SELF.fetch(`${BASE}${p}`, { headers: hdr(t) });
async function login(e: string, pw: string): Promise<string> { return (await (await post("/api/auth/login", { email: e, password: pw })).json() as { token: string }).token; }
const db = () => env.DB as D1Database;
let saTok: string, faTok: string;
const M = "2026-11";

beforeAll(async () => {
  const d = db();
  for (const sql of migrations) {
    for (const stmt of sql.split(";").map((s) => s.replace(/--[^\n]*/g, "").trim()).filter((s) => /^(CREATE|ALTER|INSERT|UPDATE|DELETE|DROP)\s/i.test(s))) {
      for (let a = 0; ; a++) { try { await d.prepare(stmt).run(); break; } catch (e: any) { const m = String(e);
        if (m.includes("duplicate column") || m.includes("already exists") || m.includes("UNIQUE constraint")) break;
        if (m.includes("internal error") && a < 4) { await new Promise((r) => setTimeout(r, 100 * (a + 1))); continue; } throw e; } }
    }
  }
  for (const s of ["ALTER TABLE clients ADD COLUMN display_name TEXT", "ALTER TABLE orders ADD COLUMN location_id TEXT"]) await d.prepare(s).run().catch(() => {});
  await d.prepare("INSERT OR IGNORE INTO clients (id,name,display_name,active) VALUES ('cC','Acme Foods India','Acme',1)").run();
  // A draft billing task in the closed month, for the lock + tower-status checks.
  await d.prepare("INSERT OR IGNORE INTO billing_invoices (id,client_id,category,status,allocated_value,invoice_target_date) VALUES ('i-lock','cC','Pantry','Draft',1000,'2026-11-10')").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active) VALUES ('u-sa','sa@sp.test','SEED:pw123','super_admin','Root','V','R',1)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active) VALUES ('u-fa','fa@sp.test','SEED:pw123','finance_admin','Meera','V','M',1)").run();
  saTok = await login("sa@sp.test", "pw123"); faTok = await login("fa@sp.test", "pw123");
});

describe("Monthly closure", () => {
  it("exposes the matrix; super admin may close, finance admin may not (default authorisers)", async () => {
    const r = await (await get("/api/billing/closures", saTok)).json() as any;
    expect(r.months.includes(M)).toBe(true);
    expect(r.can_close).toBe(true);
    expect(r.roles).toEqual(["super_admin"]);
    const rf = await (await get("/api/billing/closures", faTok)).json() as any;
    expect(rf.can_close).toBe(false);
    expect((await post("/api/billing/closures", { client_id: "cC", month: M, status: "closed" }, faTok)).status).toBe(403);
  });

  it("closes a month, surfaces it in the matrix and on the Control Tower, and locks edits", async () => {
    expect((await post("/api/billing/closures", { client_id: "cC", month: M, status: "closed" }, saTok)).status).toBe(200);
    const r = await (await get("/api/billing/closures", saTok)).json() as any;
    expect((r.closures || []).find((c: any) => c.client_id === "cC" && c.month === M).status).toBe("closed");
    // Control Tower row for cC shows the closure.
    const ct = await (await get(`/api/billing/control-tower?month=${M}`, saTok)).json() as any;
    expect((ct.rows || []).find((x: any) => x.client_id === "cC").closure_status).toBe("closed");
    // The closed month locks recording.
    const rec = await post("/api/billing/invoices/i-lock/record", { invoice_no: "X", invoice_date: "2026-11-11", total_amount: 1000 }, saTok);
    expect(rec.status).toBe(400);
    expect((await rec.json() as any).code).toBe("MONTH_CLOSED");
  });

  it("an exception needs a reason; reopening needs a reason and unlocks edits", async () => {
    expect((await post("/api/billing/closures", { client_id: "cC", month: M, status: "exception" }, saTok)).status).toBe(400);
    expect((await post("/api/billing/closures", { client_id: "cC", month: M, status: "exception", remarks: "one DC disputed" }, saTok)).status).toBe(200);
    expect((await post("/api/billing/closures/reopen", { client_id: "cC", month: M }, saTok)).status).toBe(400); // reason required
    expect((await post("/api/billing/closures/reopen", { client_id: "cC", month: M, reason: "late DC arrived" }, saTok)).status).toBe(200);
    // After reopen the lock is gone (record now fails for a different reason, not MONTH_CLOSED).
    const rec = await post("/api/billing/invoices/i-lock/record", { invoice_no: "", invoice_date: "", total_amount: 0 }, saTok);
    expect((await rec.json() as any).code).not.toBe("MONTH_CLOSED");
  });

  it("the authoriser set is configurable (super admin only) and takes effect", async () => {
    expect((await put("/api/billing/closure-config", { roles: ["finance_admin"] }, faTok)).status).toBe(403); // not super admin
    const up = await (await put("/api/billing/closure-config", { roles: ["finance_admin"] }, saTok)).json() as any;
    expect(up.roles.sort()).toEqual(["finance_admin", "super_admin"]); // super_admin always retained
    // Finance admin can now close.
    expect((await post("/api/billing/closures", { client_id: "cC", month: M, status: "closed" }, faTok)).status).toBe(200);
  });
});
