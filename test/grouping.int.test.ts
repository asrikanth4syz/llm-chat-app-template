// Multi-Site R1b (PRD §13) Slice 1 — the read-only "prepare the grouping" endpoints:
// GET /api/admin/grouping/candidates and POST /api/admin/grouping/impact. Both are Super-Admin
// only and never mutate. The ServiceNow-shaped fixture mirrors the real consolidation case
// (separate records per location, shared PAN and domain, differing Zoho customers).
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
let saTok: string, cliTok: string;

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
  // Columns the grouping signals read (idempotent — may already exist from other suites).
  for (const col of ["gstin TEXT", "pan TEXT", "legal_name TEXT", "zoho_contact_id TEXT", "display_name TEXT", "address TEXT", "active INTEGER DEFAULT 1"]) {
    await d.prepare(`ALTER TABLE clients ADD COLUMN ${col}`).run().catch(() => {});
  }
  // Startup-created tables (same-session D1 caveat: create them explicitly in the shared DB).
  await d.prepare("CREATE TABLE IF NOT EXISTS client_groups ( id TEXT PRIMARY KEY, legal_group_name TEXT NOT NULL, display_name TEXT, code TEXT, state TEXT NOT NULL DEFAULT 'proposed', prepared_by TEXT, prepared_at TEXT, approved_by TEXT, approved_at TEXT, executed_at TEXT, undone_at TEXT, first_txn_after TEXT, reconciliation TEXT )").run();
  await d.prepare("CREATE TABLE IF NOT EXISTS client_group_members ( group_id TEXT NOT NULL, client_id TEXT NOT NULL, site_name TEXT, site_code TEXT, delivery_address TEXT, billing_entity_key TEXT, before_snapshot TEXT, PRIMARY KEY (group_id, client_id) )").run();

  // Three ServiceNow records (separate per location): shared PAN + domain, distinct Zoho ids.
  const sn: Array<[string, string, string, string, string]> = [
    ["cg-fw", "ServiceNow ... - FW", "ServiceNow Software Development India Pvt Ltd - FW", "29AAUCS0795B1ZW", "ZC-FW"],
    ["cg-pv", "ServiceNow ... - PV", "ServiceNow Software Development India Pvt Ltd - PV", "29AAUCS0795B1ZW", "ZC-PV"],
    ["cg-mw", "ServiceNow ... - MoveWorks", "ServiceNow Software Development India Pvt Ltd - MoveWorks", "29AAUCS0795B1ZW", "ZC-MW"],
  ];
  for (const [id, name, legal, gstin, zc] of sn) {
    await d.prepare("INSERT OR IGNORE INTO clients (id,name,legal_name,gstin,contact_email,zoho_contact_id,address,active) VALUES (?,?,?,?,?,?,?,1)")
      .bind(id, name, legal, gstin, "ops@servicenow.com", zc, "Embassy Golf Links, Bengaluru").run();
  }
  // An unrelated client that must NOT be suggested.
  await d.prepare("INSERT OR IGNORE INTO clients (id,name,legal_name,gstin,contact_email,zoho_contact_id,active) VALUES ('cg-x','Service Masters','Service Masters Ltd','27ZZZZZ9999Z1Z0','hi@servicemasters.in','ZC-X',1)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-sag','sag@sp.test','SEED:pw123','super_admin','SA','SP','SA',1,NULL)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-clig','clig@sp.test','SEED:pw123','client_admin','CL','SP','CL',1,'cg-fw')").run();
  saTok = await login("sag@sp.test", "pw123");
  cliTok = await login("clig@sp.test", "pw123");
});

describe("R1b grouping — candidates (read-only suggestion)", () => {
  it("is Super-Admin only", async () => {
    expect((await get("/api/admin/grouping/candidates?seed=cg-fw", cliTok)).status).toBe(403);
  });
  it("suggests the sibling records and excludes the unrelated client", async () => {
    const r = await (await get("/api/admin/grouping/candidates?seed=cg-fw", saTok)).json() as any;
    const ids = r.candidates.map((c: any) => c.id);
    expect(ids).toEqual(expect.arrayContaining(["cg-pv", "cg-mw"]));
    expect(ids).not.toContain("cg-x");           // lookalike name, different PAN/domain → not suggested
    expect(ids).not.toContain("cg-fw");           // never suggests the seed itself
    expect(r.seed.pan).toBe("AAUCS0795B");
    const pv = r.candidates.find((c: any) => c.id === "cg-pv");
    expect(pv.signals).toEqual(expect.arrayContaining(["pan", "email_domain", "legal_name_stem"]));
  });
  it("404s for an unknown seed", async () => {
    expect((await get("/api/admin/grouping/candidates?seed=nope", saTok)).status).toBe(404);
  });
});

describe("R1b grouping — impact preview (read-only)", () => {
  it("rejects fewer than two records", async () => {
    const r = await post("/api/admin/grouping/impact", { client_ids: ["cg-fw"] }, saTok);
    expect(r.status).toBe(400);
  });
  it("returns per-record counts and proposes separate billing for distinct Zoho customers", async () => {
    const r = await (await post("/api/admin/grouping/impact", { client_ids: ["cg-fw", "cg-pv", "cg-mw"] }, saTok)).json() as any;
    expect(r.records).toHaveLength(3);
    const fw = r.records.find((x: any) => x.client_id === "cg-fw");
    expect(fw.pan).toBe("AAUCS0795B");
    expect(typeof fw.open_orders).toBe("number");   // count fields present (open-order logic tested in site_deactivation)
    expect(typeof fw.total_orders).toBe("number");
    expect(typeof fw.users).toBe("number");
    // Same PAN but three different Zoho customers → three separate billing entities.
    expect(r.billing.mode).toBe("separate");
    expect(r.billing.entities).toBe(3);
    expect(r.flags).toContain("SEPARATE_BILLING_PROPOSED");
  });
});
