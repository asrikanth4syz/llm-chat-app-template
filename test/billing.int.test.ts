// Integration tests for the Billing & Invoice Tracker backend: config, period
// generation, unbilled-DC listing, draft reservation, recording (marks DCs billed,
// dedupes invoice numbers), submission tracking and cancel. Server enforces roles.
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
let finTok: string, cuTok: string, saTok: string, omTok: string, oaTok: string;
const TODAY = new Date().toISOString().slice(0, 10);
const MONTH = TODAY.slice(0, 7);

beforeAll(async () => {
  const d = db();
  for (const sql of migrations) {
    for (const stmt of sql.split(";").map((s) => s.replace(/--[^\n]*/g, "").trim()).filter((s) => /^(CREATE|ALTER|INSERT|UPDATE|DELETE|DROP)\s/i.test(s))) {
      for (let a = 0; ; a++) { try { await d.prepare(stmt).run(); break; } catch (e: any) { const m = String(e);
        if (m.includes("duplicate column") || m.includes("already exists") || m.includes("UNIQUE constraint")) break;
        if (m.includes("internal error") && a < 4) { await new Promise((r) => setTimeout(r, 100 * (a + 1))); continue; } throw e; } }
    }
  }
  // delivery_challans billing columns (ALTERed at runtime in prod).
  for (const s of [
    "CREATE TABLE IF NOT EXISTS delivery_challans ( id TEXT PRIMARY KEY, order_id TEXT, status TEXT, total_qty REAL, delivered_qty REAL, dc_number TEXT, dc_class TEXT, category TEXT, client_name TEXT, billed INTEGER DEFAULT 0, billed_at TEXT, invoice_no TEXT, invoice_date TEXT, dispatched_at TEXT, delivered_at TEXT, created_at TEXT DEFAULT (datetime('now')) )",
    "ALTER TABLE delivery_challans ADD COLUMN billed INTEGER DEFAULT 0",
    "ALTER TABLE delivery_challans ADD COLUMN billed_at TEXT",
    "ALTER TABLE delivery_challans ADD COLUMN invoice_no TEXT",
    "ALTER TABLE delivery_challans ADD COLUMN invoice_date TEXT",
    "ALTER TABLE delivery_challans ADD COLUMN category TEXT",
    "ALTER TABLE delivery_challans ADD COLUMN client_name TEXT",
    "ALTER TABLE delivery_challans ADD COLUMN delivered_at TEXT",
  ]) await d.prepare(s).run().catch(() => {});
  // Billing tables (ensureBillingSchema's ready flag persists across the isolate).
  for (const s of [
    "CREATE TABLE IF NOT EXISTS billing_configs ( client_id TEXT PRIMARY KEY, frequency TEXT NOT NULL DEFAULT 'Monthly', invoice_target_days INTEGER NOT NULL DEFAULT 2, submission_target_days INTEGER NOT NULL DEFAULT 5, default_owner TEXT, req_email INTEGER NOT NULL DEFAULT 1, req_portal INTEGER NOT NULL DEFAULT 0, req_hardcopy INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, updated_at TEXT DEFAULT (datetime('now')) )",
    "CREATE TABLE IF NOT EXISTS billing_periods ( id TEXT PRIMARY KEY, client_id TEXT NOT NULL, frequency TEXT NOT NULL, period_key TEXT NOT NULL, label TEXT, period_start TEXT NOT NULL, period_end TEXT NOT NULL, invoice_target_date TEXT, submission_target_date TEXT, status TEXT NOT NULL DEFAULT 'open', no_billing_reason TEXT, created_at TEXT DEFAULT (datetime('now')), UNIQUE (client_id, period_key) )",
    "CREATE TABLE IF NOT EXISTS billing_invoices ( id TEXT PRIMARY KEY, client_id TEXT NOT NULL, period_id TEXT, owner TEXT, owner_name TEXT, status TEXT NOT NULL DEFAULT 'Draft', submission_status TEXT NOT NULL DEFAULT 'Not Ready', invoice_no TEXT, invoice_date TEXT, taxable_amount REAL, gst_amount REAL, total_amount REAL, allocated_value REAL NOT NULL DEFAULT 0, invoice_target_date TEXT, submission_target_date TEXT, submitted_date TEXT, email_date TEXT, portal_date TEXT, hardcopy_date TEXT, req_email INTEGER NOT NULL DEFAULT 0, req_portal INTEGER NOT NULL DEFAULT 0, req_hardcopy INTEGER NOT NULL DEFAULT 0, remarks TEXT, created_by TEXT, created_by_name TEXT, created_at TEXT DEFAULT (datetime('now')), recorded_at TEXT, cancelled_at TEXT, updated_by TEXT, updated_at TEXT )",
    "CREATE TABLE IF NOT EXISTS billing_invoice_dcs ( id TEXT PRIMARY KEY, invoice_id TEXT NOT NULL, dc_id TEXT NOT NULL, dc_number TEXT, dc_value REAL NOT NULL DEFAULT 0, created_at TEXT DEFAULT (datetime('now')), UNIQUE (dc_id) )",
  ]) await d.prepare(s).run().catch(() => {});

  await d.prepare("INSERT OR IGNORE INTO clients (id,name,monthly_budget,active) VALUES ('cCh','Chaayos',180000,1)").run();
  await d.prepare("INSERT OR IGNORE INTO orders (id,client_id,created_by,status,subtotal,gst,grand_total,created_at) VALUES ('o1','cCh','u-fin','DELIVERED',10000,0,10000,datetime('now'))").run();
  await d.prepare("INSERT OR IGNORE INTO orders (id,client_id,created_by,status,subtotal,gst,grand_total,created_at) VALUES ('o2','cCh','u-fin','DELIVERED',5000,0,5000,datetime('now'))").run();
  // Two delivered, unbilled DCs for Chaayos, delivered today (within the current period).
  await d.prepare("INSERT OR IGNORE INTO delivery_challans (id,order_id,status,dc_number,client_name,billed,delivered_at,dispatched_at) VALUES ('dc1','o1','DELIVERED','DC-1','Chaayos',0,?,?)").bind(TODAY, TODAY).run();
  await d.prepare("INSERT OR IGNORE INTO delivery_challans (id,order_id,status,dc_number,client_name,billed,delivered_at,dispatched_at) VALUES ('dc2','o2','DELIVERED','DC-2','Chaayos',0,?,?)").bind(TODAY, TODAY).run();

  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-fin','fin@sp.test','SEED:pw123','finance_admin','Meera','SP','M',1,NULL)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-cu','cu@sp.test','SEED:pw123','client_user','Sana','Chaayos','S',1,'cCh')").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-sa','sa@sp.test','SEED:pw123','super_admin','Root','SP','R',1,NULL)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-om','om@sp.test','SEED:pw123','ops_manager','Omar','SP','O',1,NULL)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-oa','oa@sp.test','SEED:pw123','ops_admin','Asha','SP','A',1,NULL)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-dead','dead@sp.test','SEED:pw123','finance_admin','Gone','SP','G',0,NULL)").run();
  finTok = await login("fin@sp.test", "pw123"); cuTok = await login("cu@sp.test", "pw123"); saTok = await login("sa@sp.test", "pw123"); omTok = await login("om@sp.test", "pw123"); oaTok = await login("oa@sp.test", "pw123");
});

async function currentPeriodId(): Promise<string> {
  const r = await (await get("/api/billing/clients/cCh/periods", finTok)).json() as any;
  return r.periods.find((p: any) => p.period_key === r.current_key).id;
}

describe("billing config", () => {
  it("returns defaults, then accepts an update", async () => {
    const c = await (await get("/api/billing/clients/cCh/config", finTok)).json() as any;
    expect(c.frequency).toBe("Monthly");
    const u = await (await put("/api/billing/clients/cCh/config", { frequency: "Fortnightly", submission_target_days: 7, req_portal: true }, finTok)).json() as any;
    expect(u.frequency).toBe("Fortnightly");
    expect(u.submission_target_days).toBe(7);
    expect(u.req_portal).toBe(1);
  });
  it("a client user cannot touch billing", async () => {
    expect((await get("/api/billing/clients/cCh/config", cuTok)).status).toBe(403);
  });
});

describe("periods + unbilled DCs", () => {
  it("generates the current month's period(s) and flags the current one", async () => {
    const r = await (await get("/api/billing/clients/cCh/periods", finTok)).json() as any;
    expect(r.periods.length).toBeGreaterThan(0);
    expect(r.periods.some((p: any) => p.period_key === r.current_key)).toBe(true);
  });
  it("lists the two delivered, unbilled DCs in the current period", async () => {
    const pid = await currentPeriodId();
    const r = await (await get(`/api/billing/clients/cCh/unbilled?period_id=${pid}`, finTok)).json() as any;
    const ids = r.in_period.map((x: any) => x.id).sort();
    expect(ids).toEqual(["dc1", "dc2"]);
    expect(r.in_period_value).toBe(15000);
  });
});

describe("draft → record → submission", () => {
  it("creates a draft reserving a DC; a second draft cannot reserve the same DC", async () => {
    const pid = await currentPeriodId();
    const c = await (await post("/api/billing/invoices", { client_id: "cCh", period_id: pid, dc_ids: ["dc1"] }, finTok)).json() as any;
    expect(c.status).toBe("Draft");
    expect(c.allocated_value).toBe(10000);
    // dc1 no longer appears in unbilled (reserved)
    const un = await (await get(`/api/billing/clients/cCh/unbilled?period_id=${pid}`, finTok)).json() as any;
    expect(un.in_period.map((x: any) => x.id)).toEqual(["dc2"]);
    // second draft with dc1 is rejected
    expect((await post("/api/billing/invoices", { client_id: "cCh", period_id: pid, dc_ids: ["dc1"] }, finTok)).status).toBe(409);
  });
  it("records the invoice (marks the DC billed), dedupes the invoice number, then tracks submission", async () => {
    const pid = await currentPeriodId();
    // Require both email and portal so the draft snapshots both channels.
    await put("/api/billing/clients/cCh/config", { req_email: true, req_portal: true }, finTok);
    const c = await (await post("/api/billing/invoices", { client_id: "cCh", period_id: pid, dc_ids: ["dc1", "dc2"] }, finTok)).json() as any;
    // record
    const rec = await post(`/api/billing/invoices/${c.id}/record`, { invoice_no: "INV-100", invoice_date: TODAY, taxable_amount: 15000, gst_amount: 0, total_amount: 15000 }, finTok);
    expect(rec.status).toBe(200);
    expect((await rec.json() as any).status).toBe("Recorded");
    // the DCs are now billed and leave the unbilled list
    const un = await (await get(`/api/billing/clients/cCh/unbilled?period_id=${pid}`, finTok)).json() as any;
    expect(un.in_period.length).toBe(0);
    expect((await db().prepare("SELECT billed,invoice_no FROM delivery_challans WHERE id='dc1'").first() as any).invoice_no).toBe("INV-100");
    // a second draft recorded with the same invoice number is rejected
    await db().prepare("INSERT INTO delivery_challans (id,order_id,status,dc_number,client_name,billed,delivered_at) VALUES ('dc3','o1','DELIVERED','DC-3','Chaayos',0,?)").bind(TODAY).run();
    const c2 = await (await post("/api/billing/invoices", { client_id: "cCh", period_id: pid, dc_ids: ["dc3"] }, finTok)).json() as any;
    expect((await post(`/api/billing/invoices/${c2.id}/record`, { invoice_no: "INV-100", invoice_date: TODAY, total_amount: 500 }, finTok)).status).toBe(409);
    // submission: config requires email (default) + portal (set earlier) → email only = Partially
    const s1 = await (await post(`/api/billing/invoices/${c.id}/submission`, { email_date: TODAY }, finTok)).json() as any;
    expect(s1.submission_status).toBe("Partially Submitted");
    const s2 = await (await post(`/api/billing/invoices/${c.id}/submission`, { portal_date: TODAY }, finTok)).json() as any;
    expect(s2.submission_status).toBe("Submitted");
    expect(s2.submitted_date).toBe(TODAY);
  });
  it("cancelling a draft releases its DCs back to unbilled", async () => {
    const pid = await currentPeriodId();
    await db().prepare("INSERT INTO delivery_challans (id,order_id,status,dc_number,client_name,billed,delivered_at) VALUES ('dc4','o2','DELIVERED','DC-4','Chaayos',0,?)").bind(TODAY).run();
    const c = await (await post("/api/billing/invoices", { client_id: "cCh", period_id: pid, dc_ids: ["dc4"] }, finTok)).json() as any;
    const reserved = await (await get(`/api/billing/clients/cCh/unbilled?period_id=${pid}`, finTok)).json() as any;
    expect(reserved.in_period.some((y: any) => y.id === "dc4")).toBe(false); // reserved → hidden
    const cancel = await post(`/api/billing/invoices/${c.id}/cancel`, {}, finTok);
    expect((await cancel.json() as any).status).toBe("Cancelled");
    const un = await (await get(`/api/billing/clients/cCh/unbilled?period_id=${pid}`, finTok)).json() as any;
    expect(un.in_period.some((x: any) => x.id === "dc4")).toBe(true);
  });
});

describe("overview", () => {
  it("reports KPIs for the finance user", async () => {
    const r = await (await get("/api/billing/overview", finTok)).json() as any;
    expect(typeof r.unbilled_dcs).toBe("number");
    expect(typeof r.pending_submission).toBe("number");
    expect((await get("/api/billing/overview", cuTok)).status).toBe(403);
  });
});

describe("rules + scheduler (phase 2)", () => {
  const EFF = new Date(Date.now() - 75 * 86400000).toISOString().slice(0, 10); // ~75 days ago → backfills a few cycles
  async function seedRuleAndGenerate(extra = {}) {
    await post("/api/billing/rules", { client_id: "cCh", rule_name: "Chaayos monthly", frequency: "Monthly", primary_owner: "u-fin", effective_start: EFF, ...extra }, finTok);
    await post("/api/billing/generate", { client_id: "cCh" }, finTok);
    // the current-month auto task has eligible DCs (dc1/dc2 delivered today)
    return await db().prepare("SELECT * FROM billing_invoices WHERE client_id='cCh' AND auto_generated=1 AND lifecycle='To Be Billed' ORDER BY created_at DESC LIMIT 1").first() as any;
  }

  it("creates a rule, lists it, and a client user is blocked", async () => {
    const c = await post("/api/billing/rules", { client_id: "cCh", rule_name: "Monthly bill", frequency: "Monthly", primary_owner: "u-fin" }, finTok);
    expect(c.status).toBe(201);
    const list = await (await get("/api/billing/rules?client_id=cCh", finTok)).json() as any;
    expect(list.rules.some((r: any) => r.rule_name === "Monthly bill" && r.primary_owner_name === "Meera")).toBe(true);
    expect((await get("/api/billing/rules", cuTok)).status).toBe(403);
    expect((await post("/api/billing/rules", { client_id: "cCh", rule_name: "x" }, cuTok)).status).toBe(403);
  });

  it("generation creates cycles + one initial task per cycle, idempotently", async () => {
    const g1 = await (await post("/api/billing/generate", { client_id: "cCh" }, finTok)).json() as any;
    // no rules yet → nothing
    expect(g1.tasksCreated).toBe(0);
    await post("/api/billing/rules", { client_id: "cCh", rule_name: "Monthly", frequency: "Monthly", primary_owner: "u-fin" }, finTok);
    const g2 = await (await post("/api/billing/generate", { client_id: "cCh" }, finTok)).json() as any;
    expect(g2.cyclesCreated).toBeGreaterThan(0);
    expect(g2.tasksCreated).toBe(g2.cyclesCreated); // one task per cycle
    const g3 = await (await post("/api/billing/generate", { client_id: "cCh" }, finTok)).json() as any;
    expect(g3.cyclesCreated).toBe(0); // idempotent
    expect(g3.tasksCreated).toBe(0);
  });

  it("the current-period task inherits owner + targets and shows 'To Be Billed' when DCs exist", async () => {
    const t = await seedRuleAndGenerate();
    expect(t).toBeTruthy();
    expect(t.owner).toBe("u-fin");
    expect(t.lifecycle).toBe("To Be Billed");
    expect(t.submission_target_date).toBeTruthy();
    // an older cycle with no DCs is flagged No DCs Available
    const noDc = await db().prepare("SELECT COUNT(*) AS n FROM billing_invoices WHERE client_id='cCh' AND exception='No DCs Available'").first() as any;
    expect(Number(noDc.n)).toBeGreaterThan(0);
  });

  it("DCs can be added to an auto task and then recorded", async () => {
    const t = await seedRuleAndGenerate();
    const add = await post(`/api/billing/invoices/${t.id}/add-dcs`, { dc_ids: ["dc1", "dc2"] }, finTok);
    expect(add.status).toBe(200);
    const j = await add.json() as any;
    expect(j.dc_count).toBe(2);
    expect(j.allocated_value).toBe(15000);
    expect((await db().prepare("SELECT lifecycle FROM billing_invoices WHERE id=?").bind(t.id).first() as any).lifecycle).toBe("Under Preparation");
    const rec = await post(`/api/billing/invoices/${t.id}/record`, { invoice_no: "INV-A1", invoice_date: TODAY, total_amount: 15000 }, finTok);
    expect(rec.status).toBe(200);
    expect((await db().prepare("SELECT billed FROM delivery_challans WHERE id='dc1'").first() as any).billed).toBe(1);
  });

  it("Weekly and Quarterly rules generate cycles", async () => {
    await post("/api/billing/rules", { client_id: "cCh", rule_name: "Weekly", frequency: "Weekly", closing_weekday: 0, primary_owner: "u-fin", effective_start: EFF }, finTok);
    await post("/api/billing/rules", { client_id: "cCh", rule_name: "Qtr", frequency: "Quarterly", anchor_month: 1, primary_owner: "u-fin", effective_start: EFF }, finTok);
    const g = await (await post("/api/billing/generate", { client_id: "cCh" }, finTok)).json() as any;
    expect(g.cyclesCreated).toBeGreaterThan(3); // several weeks + a quarter
  });
});

describe("my tasks + reminders (phase 2)", () => {
  async function seedRule(extra = {}) {
    const EFF = new Date(Date.now() - 75 * 86400000).toISOString().slice(0, 10);
    await post("/api/billing/rules", { client_id: "cCh", rule_name: "Monthly", frequency: "Monthly", primary_owner: "u-fin", effective_start: EFF, ...extra }, finTok);
    await post("/api/billing/generate", { client_id: "cCh" }, finTok);
  }
  it("my-tasks returns the owner's tasks, bucketed with a next action", async () => {
    await seedRule();
    const r = await (await get("/api/billing/my-tasks", finTok)).json() as any;
    expect(r.tasks.length).toBeGreaterThan(0);
    const cur = r.tasks.find((t: any) => t.lifecycle === "To Be Billed");
    expect(cur).toBeTruthy();
    expect(cur.next_action).toBe("Select DCs");
    expect(r.counts).toHaveProperty("overdue");
    // an owner with no tasks sees an empty list
    const none = await (await get("/api/billing/my-tasks", saTok)).json() as any;
    expect(none.tasks.length).toBe(0);
  });
  it("reminders fire once (deduped), escalate overdue tasks, and are super-admin-only", async () => {
    await seedRule();
    expect((await post("/api/billing/run-reminders", {}, finTok)).status).toBe(403);
    const r1 = await (await post("/api/billing/run-reminders", {}, saTok)).json() as any;
    expect(r1.sent).toBeGreaterThan(0);           // overdue old-cycle tasks escalate
    const r2 = await (await post("/api/billing/run-reminders", {}, saTok)).json() as any;
    expect(r2.sent).toBe(0);                       // deduped on the second pass
  });
});

describe("register + history (phase 2 slice 3)", () => {
  it("lists invoices with frequency/period and returns task history", async () => {
    const EFF = new Date(Date.now() - 40 * 86400000).toISOString().slice(0, 10);
    await post("/api/billing/rules", { client_id: "cCh", rule_name: "Monthly", frequency: "Monthly", primary_owner: "u-fin", effective_start: EFF }, finTok);
    await post("/api/billing/generate", { client_id: "cCh" }, finTok);
    const t = await db().prepare("SELECT id FROM billing_invoices WHERE client_id='cCh' AND lifecycle='To Be Billed' LIMIT 1").first() as any;
    await post(`/api/billing/invoices/${t.id}/add-dcs`, { dc_ids: ["dc1"] }, finTok);
    await post(`/api/billing/invoices/${t.id}/record`, { invoice_no: "INV-H1", invoice_date: TODAY, total_amount: 10000 }, finTok);
    const list = await (await get("/api/billing/invoices?client_id=cCh", finTok)).json() as any;
    const row = list.invoices.find((x: any) => x.id === t.id);
    expect(row.frequency).toBe("Monthly");
    expect(row.invoice_no).toBe("INV-H1");
    const hist = await (await get(`/api/billing/invoices/${t.id}/history`, finTok)).json() as any;
    expect(hist.history.length).toBeGreaterThan(0); // add-dcs + record audited
  });
});

describe("reports + role split (phase 2 slice 4)", () => {
  async function seedRecorded() {
    const EFF = new Date(Date.now() - 40 * 86400000).toISOString().slice(0, 10);
    await post("/api/billing/rules", { client_id: "cCh", rule_name: "Monthly", frequency: "Monthly", primary_owner: "u-fin", effective_start: EFF }, finTok);
    await post("/api/billing/generate", { client_id: "cCh" }, finTok);
    const t = await db().prepare("SELECT id FROM billing_invoices WHERE client_id='cCh' AND lifecycle='To Be Billed' LIMIT 1").first() as any;
    await post(`/api/billing/invoices/${t.id}/add-dcs`, { dc_ids: ["dc1"] }, finTok);
    await post(`/api/billing/invoices/${t.id}/record`, { invoice_no: "INV-R1", invoice_date: TODAY, total_amount: 10000 }, finTok);
    return t.id;
  }
  it("reports returns KPIs and grouped datasets", async () => {
    await seedRecorded();
    const r = await (await get("/api/billing/reports", finTok)).json() as any;
    expect(r.kpis.generated_count).toBeGreaterThanOrEqual(1);
    expect(r.kpis).toHaveProperty("submission_completion_pct");
    expect(r.reports.by_client.some((g: any) => g.actual >= 10000)).toBe(true);
    expect(Array.isArray(r.reports.overdue)).toBe(true);
  });
  it("ops_manager is read-only: can view overview/reports, cannot create or record", async () => {
    expect((await get("/api/billing/overview", omTok)).status).toBe(200);
    expect((await get("/api/billing/reports", omTok)).status).toBe(200);
    expect((await post("/api/billing/invoices", { client_id: "cCh", dc_ids: ["dc1"] }, omTok)).status).toBe(403);
    expect((await post("/api/billing/rules", { client_id: "cCh", rule_name: "x" }, omTok)).status).toBe(403);
  });
  it("ops_admin can bill but not manage rules; finance_admin (manager) can", async () => {
    // ops_admin: write allowed (create a draft), rules forbidden
    const pid = (await (await get("/api/billing/clients/cCh/periods", oaTok)).json() as any);
    const cur = pid.periods.find((p: any) => p.period_key === pid.current_key);
    const c = await post("/api/billing/invoices", { client_id: "cCh", period_id: cur.id, dc_ids: ["dc1"] }, oaTok);
    expect(c.status).toBe(201);
    expect((await post("/api/billing/rules", { client_id: "cCh", rule_name: "nope", frequency: "Monthly" }, oaTok)).status).toBe(403);
    expect((await post("/api/billing/generate", { client_id: "cCh" }, oaTok)).status).toBe(403);
    // finance_admin manager can
    expect((await post("/api/billing/rules", { client_id: "cCh", rule_name: "ok", frequency: "Monthly" }, finTok)).status).toBe(201);
  });
});

describe("ownership reassignment (phase 2)", () => {
  it("manager reassigns (audited, notified); ops_admin cannot; reason + active target enforced; bulk works", async () => {
    const EFF = new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10);
    await post("/api/billing/rules", { client_id: "cCh", rule_name: "Monthly", frequency: "Monthly", primary_owner: "u-fin", effective_start: EFF }, finTok);
    await post("/api/billing/generate", { client_id: "cCh" }, finTok);
    const t = await db().prepare("SELECT id FROM billing_invoices WHERE client_id='cCh' AND owner='u-fin' LIMIT 1").first() as any;
    // ops_admin (write, not manager) cannot reassign
    expect((await post(`/api/billing/invoices/${t.id}/reassign`, { owner: "u-oa", reason: "x" }, oaTok)).status).toBe(403);
    // reason required
    expect((await post(`/api/billing/invoices/${t.id}/reassign`, { owner: "u-oa" }, finTok)).status).toBe(400);
    // inactive target blocked
    expect((await post(`/api/billing/invoices/${t.id}/reassign`, { owner: "u-dead", reason: "x" }, finTok)).status).toBe(400);
    // manager reassigns ok
    expect((await post(`/api/billing/invoices/${t.id}/reassign`, { owner: "u-oa", reason: "cover leave" }, finTok)).status).toBe(200);
    expect((await db().prepare("SELECT owner,owner_name FROM billing_invoices WHERE id=?").bind(t.id).first() as any).owner).toBe("u-oa");
    const aud = await db().prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action='BILLING_REASSIGN' AND entity_id=?").bind(t.id).first() as any;
    expect(Number(aud.n)).toBeGreaterThan(0);
    // bulk reassign back
    const b = await (await post("/api/billing/invoices/reassign", { ids: [t.id], owner: "u-fin", reason: "back" }, finTok)).json() as any;
    expect(b.reassigned).toBe(1);
  });
});

describe("acknowledgement + category (phase 2)", () => {
  it("stores acknowledgement on submission and carries the rule category onto the task", async () => {
    const EFF = new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10);
    await db().prepare("UPDATE delivery_challans SET category='Pantry' WHERE id='dc1'").run(); // match the category-scoped rule
    await post("/api/billing/rules", { client_id: "cCh", rule_name: "Pantry monthly", frequency: "Monthly", category: "Pantry", primary_owner: "u-fin", effective_start: EFF, req_email: true }, finTok);
    await post("/api/billing/generate", { client_id: "cCh" }, finTok);
    const t = await db().prepare("SELECT id,category FROM billing_invoices WHERE client_id='cCh' AND lifecycle='To Be Billed' LIMIT 1").first() as any;
    expect(t.category).toBe("Pantry");                         // category inherited from the rule
    await post(`/api/billing/invoices/${t.id}/add-dcs`, { dc_ids: ["dc1"] }, finTok);
    await post(`/api/billing/invoices/${t.id}/record`, { invoice_no: "INV-ACK1", invoice_date: TODAY, taxable_amount: 9000, gst_amount: 1000, total_amount: 10000 }, finTok);
    const s = await (await post(`/api/billing/invoices/${t.id}/submission`, { email_date: TODAY, ack_reference: "PORTAL-9931", ack_date: TODAY }, finTok)).json() as any;
    expect(s.submission_status).toBe("Submitted");            // only email required
    const row = await db().prepare("SELECT ack_reference,ack_date,taxable_amount,gst_amount FROM billing_invoices WHERE id=?").bind(t.id).first() as any;
    expect(row.ack_reference).toBe("PORTAL-9931");
    expect(row.ack_date).toBe(TODAY);
    expect(row.taxable_amount).toBe(9000); expect(row.gst_amount).toBe(1000);
    // detail returns client GSTIN field (null here, but present)
    const det = await (await get(`/api/billing/invoices/${t.id}`, finTok)).json() as any;
    expect("client_gstin" in det).toBe(true);
  });
});

describe("verification gate + variance block (phase 2)", () => {
  it("records require a reason when the total differs from the allocated DC value", async () => {
    const pid = await currentPeriodId();
    const c = await (await post("/api/billing/invoices", { client_id: "cCh", period_id: pid, dc_ids: ["dc1"] }, finTok)).json() as any; // allocated 10000
    const bad = await post(`/api/billing/invoices/${c.id}/record`, { invoice_no: "INV-V1", invoice_date: TODAY, total_amount: 12000 }, finTok);
    expect(bad.status).toBe(400);
    expect((await bad.json() as any).needs_variance_reason).toBe(true);
    const ok = await post(`/api/billing/invoices/${c.id}/record`, { invoice_no: "INV-V1", invoice_date: TODAY, total_amount: 12000, variance_reason: "agreed price revision" }, finTok);
    expect(ok.status).toBe(200);
    expect((await ok.json() as any).status).toBe("Recorded");
    expect((await db().prepare("SELECT variance_reason FROM billing_invoices WHERE id=?").bind(c.id).first() as any).variance_reason).toBe("agreed price revision");
  });
  it("when verification is required, recording parks it and a manager must finalise; DCs bill only on approve", async () => {
    await put("/api/billing/clients/cCh/config", { verify_required: true }, finTok);
    const pid = await currentPeriodId();
    const c = await (await post("/api/billing/invoices", { client_id: "cCh", period_id: pid, dc_ids: ["dc1"] }, finTok)).json() as any;
    const rec = await (await post(`/api/billing/invoices/${c.id}/record`, { invoice_no: "INV-VR1", invoice_date: TODAY, total_amount: 10000 }, finTok)).json() as any;
    expect(rec.status).toBe("PendingVerification");
    expect(Number((await db().prepare("SELECT billed FROM delivery_challans WHERE id='dc1'").first() as any).billed || 0)).toBe(0); // not billed yet
    expect((await post(`/api/billing/invoices/${c.id}/verify`, { decision: "approve" }, oaTok)).status).toBe(403); // ops_admin not a manager
    const v = await post(`/api/billing/invoices/${c.id}/verify`, { decision: "approve" }, finTok);
    expect(v.status).toBe(200);
    expect((await db().prepare("SELECT status FROM billing_invoices WHERE id=?").bind(c.id).first() as any).status).toBe("Recorded");
    expect((await db().prepare("SELECT billed FROM delivery_challans WHERE id='dc1'").first() as any).billed).toBe(1);
  });
  it("verification reject needs a reason and sends the invoice into the correction loop without billing", async () => {
    await put("/api/billing/clients/cCh/config", { verify_required: true }, finTok);
    const pid = await currentPeriodId();
    const c = await (await post("/api/billing/invoices", { client_id: "cCh", period_id: pid, dc_ids: ["dc1"] }, finTok)).json() as any;
    await post(`/api/billing/invoices/${c.id}/record`, { invoice_no: "INV-VR2", invoice_date: TODAY, total_amount: 10000 }, finTok);
    expect((await post(`/api/billing/invoices/${c.id}/verify`, { decision: "reject" }, finTok)).status).toBe(400); // reason required
    const v = await post(`/api/billing/invoices/${c.id}/verify`, { decision: "reject", comment: "wrong PO" }, finTok);
    expect(v.status).toBe(200);
    const row = await db().prepare("SELECT status, reversal_reason FROM billing_invoices WHERE id=?").bind(c.id).first() as any;
    expect(row.status).toBe("CorrectionRequired");
    expect(row.reversal_reason).toBe("wrong PO");
    expect(Number((await db().prepare("SELECT billed FROM delivery_challans WHERE id='dc1'").first() as any).billed || 0)).toBe(0);
    // Correction loop: the owner re-records it (verify_required still parks it again).
    const re = await (await post(`/api/billing/invoices/${c.id}/record`, { invoice_no: "INV-VR2", invoice_date: TODAY, total_amount: 10000 }, finTok)).json() as any;
    expect(re.status).toBe("PendingVerification");
  });
});

describe("reversal of a finalised invoice (phase 2)", () => {
  it("reverses a recorded invoice: releases its DCs, needs a reason, manager-only, and re-records clean", async () => {
    const pid = await currentPeriodId();
    const c = await (await post("/api/billing/invoices", { client_id: "cCh", period_id: pid, dc_ids: ["dc1"] }, finTok)).json() as any;
    // Finalise (no verify required) → dc1 billed.
    expect((await (await post(`/api/billing/invoices/${c.id}/record`, { invoice_no: "INV-RV1", invoice_date: TODAY, total_amount: 10000 }, finTok)).json() as any).status).toBe("Recorded");
    expect((await db().prepare("SELECT billed FROM delivery_challans WHERE id='dc1'").first() as any).billed).toBe(1);
    // A draft/unrecorded invoice cannot be reversed.
    const d2 = await (await post("/api/billing/invoices", { client_id: "cCh", period_id: pid, dc_ids: ["dc2"] }, finTok)).json() as any;
    expect((await post(`/api/billing/invoices/${d2.id}/reverse`, { reason: "nope" }, finTok)).status).toBe(400);
    // Reverse needs a reason, and only a manager may do it.
    expect((await post(`/api/billing/invoices/${c.id}/reverse`, {}, finTok)).status).toBe(400);
    expect((await post(`/api/billing/invoices/${c.id}/reverse`, { reason: "client disputed amount" }, oaTok)).status).toBe(403);
    const rv = await (await post(`/api/billing/invoices/${c.id}/reverse`, { reason: "client disputed amount" }, finTok)).json() as any;
    expect(rv.status).toBe("CorrectionRequired");
    expect(rv.released_dcs).toBe(1);
    // DC is released and the invoice carries the reversal reason.
    expect(Number((await db().prepare("SELECT billed FROM delivery_challans WHERE id='dc1'").first() as any).billed || 0)).toBe(0);
    const row = await db().prepare("SELECT status, reversal_reason, reversed_by_name, exception FROM billing_invoices WHERE id=?").bind(c.id).first() as any;
    expect(row.status).toBe("CorrectionRequired");
    expect(row.reversal_reason).toBe("client disputed amount");
    expect(row.exception).toBe("Correction Required");
    // Re-record the corrected invoice → finalised again, DC re-billed, reversal state cleared.
    const re = await (await post(`/api/billing/invoices/${c.id}/record`, { invoice_no: "INV-RV1B", invoice_date: TODAY, total_amount: 10000 }, finTok)).json() as any;
    expect(re.status).toBe("Recorded");
    expect((await db().prepare("SELECT billed FROM delivery_challans WHERE id='dc1'").first() as any).billed).toBe(1);
    const after = await db().prepare("SELECT exception, reversal_reason FROM billing_invoices WHERE id=?").bind(c.id).first() as any;
    expect(after.exception == null).toBe(true);
    expect(after.reversal_reason == null).toBe(true);
  });
});
