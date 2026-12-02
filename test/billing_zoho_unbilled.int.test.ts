// Billing "To be billed" now sources pending DCs from the imported Zoho DC tracker
// for Zoho-linked clients, with a from/to month range (multi-month). A client with no
// Zoho contact falls back to internal order-flow challans. Overview/Reports unbilled
// KPIs report the Zoho pending-for-billing total.
import { SELF, env } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";

const migrationModules = import.meta.glob<string>("../migrations/*.sql", { as: "raw", eager: true });
const migrations = Object.entries(migrationModules).sort(([a], [b]) => a.localeCompare(b)).map(([, sql]) => sql);
const BASE = "http://localhost";
const hdr = (t?: string) => ({ "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) });
const post = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "POST", headers: hdr(t), body: JSON.stringify(b) });
const get = (p: string, t?: string) => SELF.fetch(`${BASE}${p}`, { headers: hdr(t) });
async function login(e: string, pw: string): Promise<string> { return (await (await post("/api/auth/login", { email: e, password: pw })).json() as { token: string }).token; }
const db = () => env.DB as D1Database;
let finTok: string;

// Insert a Zoho tracker row. invoiced => carries an invoice (not pending).
async function zdc(id: string, customer: string, ym: string, total: number, opts: { invoiced?: boolean; name?: string; cat?: string } = {}) {
  const inv = opts.invoiced ? `["INV-${id}"]` : "[]";
  const status = opts.invoiced ? "invoiced" : "not_invoiced";
  await db().prepare(
    `INSERT OR REPLACE INTO zoho_delivery_challans (zoho_dc_id,dc_number,dc_date,ym,customer_id,customer_name,total,invoiced_status,invoice_numbers,category)
     VALUES (?,?,?,?,?,?,?,?,?,?)`
  ).bind(id, "DC-" + id, `${ym}-05`, ym, customer, opts.name || "Zoho Cust", total, status, inv, opts.cat || "Consumables").run();
}

beforeAll(async () => {
  const d = db();
  for (const sql of migrations) {
    for (const stmt of sql.split(";").map((s) => s.replace(/--[^\n]*/g, "").trim()).filter((s) => /^(CREATE|ALTER|INSERT|UPDATE|DELETE|DROP)\s/i.test(s))) {
      for (let a = 0; ; a++) { try { await d.prepare(stmt).run(); break; } catch (e: any) { const m = String(e);
        if (m.includes("duplicate column") || m.includes("already exists") || m.includes("UNIQUE constraint")) break;
        if (m.includes("internal error") && a < 4) { await new Promise((r) => setTimeout(r, 100 * (a + 1))); continue; } throw e; } }
    }
  }
  // Runtime-only columns absent from the migration-only harness.
  await d.prepare("ALTER TABLE clients ADD COLUMN zoho_contact_id TEXT").run().catch(() => {});
  await d.prepare("ALTER TABLE clients ADD COLUMN display_name TEXT").run().catch(() => {});
  // A Zoho-linked client and a non-linked one.
  await d.prepare("INSERT OR IGNORE INTO clients (id,name,active,zoho_contact_id) VALUES ('cZ','Zed Foods',1,'ZC-1')").run();
  await d.prepare("INSERT OR IGNORE INTO clients (id,name,active) VALUES ('cPlain','Plain Co',1)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active) VALUES ('u-fz','fz@sp.test','SEED:pw123','finance_admin','Meera','V','M',1)").run();
  finTok = await login("fz@sp.test", "pw123");
  // ZC-1 pending: Dec (1000) + Oct carry-forward (500). Dec invoiced one (999) excluded.
  await zdc("z1", "ZC-1", "2026-12", 1000);
  await zdc("z2", "ZC-1", "2026-10", 500);
  await zdc("z3", "ZC-1", "2026-12", 999, { invoiced: true });
  // A different Zoho customer — pending but not this client.
  await zdc("z4", "ZC-OTHER", "2026-11", 700);
});

describe("Zoho-sourced To-be-billed", () => {
  it("single month: in-range Dec + carry-forward everything older", async () => {
    const r = await (await get("/api/billing/clients/cZ/unbilled?from=2026-12&to=2026-12", finTok)).json() as any;
    expect(r.source).toBe("zoho");
    expect(r.in_period.map((x: any) => x.id)).toEqual(["z1"]);
    expect(r.carry_forward.map((x: any) => x.id)).toEqual(["z2"]);
    expect(r.in_period_value).toBe(1000);
    expect(r.carry_forward_value).toBe(500);
    // Invoiced DC (z3) and another customer's DC (z4) never appear.
    const allIds = [...r.in_period, ...r.carry_forward].map((x: any) => x.id);
    expect(allIds).not.toContain("z3");
    expect(allIds).not.toContain("z4");
  });

  it("multi-month range pulls several months in-range", async () => {
    const r = await (await get("/api/billing/clients/cZ/unbilled?from=2026-10&to=2026-12", finTok)).json() as any;
    expect(r.in_period.map((x: any) => x.id).sort()).toEqual(["z1", "z2"]);
    expect(r.carry_forward.length).toBe(0);
    expect(r.in_period_value).toBe(1500);
  });

  it("creates an invoice from Zoho DC ids and reserves them", async () => {
    const c = await post("/api/billing/invoices", { client_id: "cZ", from: "2026-10", to: "2026-12", dc_ids: ["z1", "z2"] }, finTok);
    expect(c.status).toBe(201);
    const body = await c.json() as any;
    expect(body.dc_count).toBe(2);
    expect(body.allocated_value).toBe(1500);
    const reserved = await db().prepare("SELECT dc_id FROM billing_invoice_dcs WHERE invoice_id=?").bind(body.id).all();
    expect((reserved.results as any[]).map((x) => x.dc_id).sort()).toEqual(["z1", "z2"]);
    // Now reserved → no longer offered.
    const r = await (await get("/api/billing/clients/cZ/unbilled?from=2026-10&to=2026-12", finTok)).json() as any;
    expect([...r.in_period, ...r.carry_forward].map((x: any) => x.id)).not.toContain("z1");
  });

  it("rejects an already-invoiced Zoho DC", async () => {
    const c = await post("/api/billing/invoices", { client_id: "cZ", from: "2026-12", to: "2026-12", dc_ids: ["z3"] }, finTok);
    expect(c.status).toBe(409);
  });

  it("falls back to internal DCs when the client has no Zoho contact", async () => {
    const r = await (await get("/api/billing/clients/cPlain/unbilled?from=2026-12&to=2026-12", finTok)).json() as any;
    expect(r.source).toBe("internal");
  });
});

describe("Unbilled KPI is the Zoho pending total", () => {
  it("overview counts pending Zoho DCs (not invoiced, not reserved)", async () => {
    const o = await (await get("/api/billing/overview", finTok)).json() as any;
    // z1 + z2 + z4 pending; z3 invoiced excluded.
    expect(o.unbilled_dcs).toBe(3);
    expect(o.unbilled_value).toBe(2200);
  });
});
