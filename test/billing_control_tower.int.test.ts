// Integration tests for the Monthly Billing Control Tower (PRD v1.2 slice 1):
// GET /api/billing/control-tower aggregates billing tasks by client+location for a
// month, folds in the unbilled DC backlog, breaks down by category, and totals it.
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
let finTok: string, cuTok: string;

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
  await d.prepare("INSERT OR IGNORE INTO clients (id,name,display_name,active) VALUES ('cCT','Acme Foods India','Acme',1)").run();
  await d.prepare("INSERT OR IGNORE INTO client_locations (id,client_id,display_name,active) VALUES ('loc-A','cCT','Bangalore',1)").run();
  await d.prepare("INSERT OR IGNORE INTO client_locations (id,client_id,display_name,active) VALUES ('loc-B','cCT','Hyderabad',1)").run();
  await d.prepare("INSERT OR IGNORE INTO billing_rules (id,client_id,location_id,rule_name,frequency) VALUES ('rule-A','cCT','loc-A','Acme BLR','Monthly')").run();
  await d.prepare("INSERT OR IGNORE INTO billing_rules (id,client_id,location_id,rule_name,frequency) VALUES ('rule-B','cCT','loc-B','Acme HYD','Monthly')").run();
  // Month 2026-11 tasks.
  const inv = (id: string, rule: string, cat: string, status: string, sub: string, total: number, tgt: string, subTgt: string, subDate: string | null, alloc: number, owner: string, no: string | null) =>
    d.prepare("INSERT OR IGNORE INTO billing_invoices (id,client_id,rule_id,category,status,submission_status,total_amount,allocated_value,invoice_target_date,submission_target_date,submitted_date,invoice_date,owner_name,invoice_no) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(id, "cCT", rule, cat, status, sub, total, alloc, tgt, subTgt, subDate, tgt, owner, no).run();
  await inv("i1", "rule-A", "Pantry", "Recorded", "Submitted", 10000, "2026-11-05", "2026-11-10", "2026-11-08", 10000, "Meera", "INV-1");
  await inv("i2", "rule-A", "Water", "Recorded", "Pending", 5000, "2026-11-05", "2026-11-10", null, 5000, "Meera", null);     // submission overdue
  await inv("i3", "rule-B", "Pantry", "Draft", "Not Ready", 0, "2026-11-15", "2026-11-20", null, 3000, "Raj", null);           // prep overdue
  await inv("i4", "rule-A", "Pantry", "Recorded", "Submitted", 9999, "2026-10-05", "2026-10-10", "2026-10-08", 9999, "Meera", "INV-4"); // other month, submitted
  // Unbilled DC backlog for cCT @ loc-A: 7000 delivered this month + 4000 delivered last month (carry-forward).
  await d.prepare("INSERT OR IGNORE INTO orders (id,client_id,location_id,status,created_by,subtotal,gst,grand_total) VALUES ('O-ub','cCT','loc-A','DELIVERED','u-fin',7000,0,7000)").run();
  await d.prepare("INSERT OR IGNORE INTO delivery_challans (id,order_id,status,dc_number,billed,delivered_at) VALUES ('dc-ub','O-ub','DELIVERED','DCUB',0,datetime('now'))").run();
  await d.prepare("INSERT OR IGNORE INTO orders (id,client_id,location_id,status,created_by,subtotal,gst,grand_total) VALUES ('O-ub2','cCT','loc-A','DELIVERED','u-fin',4000,0,4000)").run();
  await d.prepare("INSERT OR IGNORE INTO delivery_challans (id,order_id,status,dc_number,billed,delivered_at) VALUES ('dc-ub2','O-ub2','DELIVERED','DCUB2',0,'2026-10-15')").run();
  // DC line items (slice 4): L6 drill + unbilled-by-UOM.
  await d.prepare("INSERT OR IGNORE INTO inventory (sku,name,category,unit_price,uom,brand) VALUES ('SKU-W','Water 1L','Beverages',50,'case','AquaCo')").run();
  await d.prepare("INSERT OR IGNORE INTO dc_items (id,dc_id,sku,name,qty_ordered,qty_delivered) VALUES ('dci-ub','dc-ub','SKU-W','Water 1L',10,10)").run();
  await d.prepare("INSERT OR IGNORE INTO dc_items (id,dc_id,sku,name,qty_ordered,qty_delivered) VALUES ('dci-ub2','dc-ub2','SKU-W','Water 1L',4,4)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-fin','fin@sp.test','SEED:pw123','finance_admin','Meera','V','M',1,NULL)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-cu','cu@sp.test','SEED:pw123','client_user','Sana','V','S',1,'cCT')").run();
  finTok = await login("fin@sp.test", "pw123"); cuTok = await login("cu@sp.test", "pw123");
});

describe("Monthly Billing Control Tower", () => {
  it("is view-gated: a client user is blocked", async () => {
    expect((await get("/api/billing/control-tower?month=2026-11", cuTok)).status).toBe(403);
  });

  it("aggregates the month by client+location with category breakdown, backlog and totals", async () => {
    const r = await (await get("/api/billing/control-tower?month=2026-11", finTok)).json() as any;
    expect(r.month).toBe("2026-11");
    const byLoc = Object.fromEntries((r.rows || []).map((x: any) => [x.location_id, x]));
    // Bangalore (loc-A): i1 + i2, both recorded; i2 pending-submission & overdue; backlog 7000.
    const A = byLoc["loc-A"];
    expect(A.location_name).toBe("Bangalore");
    expect(A).toMatchObject({ tasks: 2, tobill: 0, invoiced: 2, tosubmit: 1, submitted: 1, overdue: 1 });
    expect(A.invoiced_value).toBe(15000);
    expect(A.pending_value).toBe(5000);
    expect(A.submitted_value).toBe(10000);
    expect(A.unbilled_value).toBe(11000);          // 7000 this month + 4000 carried forward
    expect(A.unbilled_count).toBe(2);
    expect(A.prev_outstanding_value).toBe(4000);   // the October DC
    expect(A.prev_outstanding_count).toBe(1);
    expect(A.unbilled_line_count).toBe(2);         // dci-ub + dci-ub2
    expect(A.unbilled_qty).toBe(14);               // 10 + 4
    expect(A.unbilled_qty_by_uom.case).toBe(14);
    expect(A.status).toBe("Overdue");
    // category breakdown within loc-A
    const cats = Object.fromEntries((A.categories || []).map((c: any) => [c.category, c]));
    expect(cats["Pantry"].submitted).toBe(1);
    expect(cats["Water"].tosubmit).toBe(1);
    // Hyderabad (loc-B): i3 draft, prep overdue.
    const B = byLoc["loc-B"];
    expect(B).toMatchObject({ tasks: 1, tobill: 1, invoiced: 0, overdue: 1, status: "Overdue" });
    // Scoped to this client (migration seed data may add other clients' rows).
    const mine = (r.rows || []).filter((x: any) => x.client_id === "cCT");
    const sum = (k: string) => mine.reduce((s: number, x: any) => s + (Number(x[k]) || 0), 0);
    expect(sum("tasks")).toBe(3);              // i1, i2, i3 (October i4 excluded)
    expect(sum("submitted")).toBe(1);
    expect(sum("unbilled_value") + sum("invoiced_value")).toBe(26000); // scope for cCT (11000 + 15000)
    expect((r.months || []).includes("2026-11")).toBe(true);
    expect((r.locations || []).some((l: any) => l.id === "loc-A")).toBe(true);
  });

  it("filters by location", async () => {
    const r = await (await get("/api/billing/control-tower?month=2026-11&location=loc-B", finTok)).json() as any;
    const rows = (r.rows || []).filter((x: any) => x.location_id === "loc-B");
    expect(rows.length).toBe(1);
    expect(rows[0].client_id).toBe("cCT");
    // no loc-A row survives the filter
    expect((r.rows || []).some((x: any) => x.location_id === "loc-A")).toBe(false);
  });

  it("a different month shows only that month's task for the client", async () => {
    const r = await (await get("/api/billing/control-tower?month=2026-10", finTok)).json() as any;
    const tasks = (r.rows || []).filter((x: any) => x.client_id === "cCT").reduce((s: number, x: any) => s + x.tasks, 0);
    expect(tasks).toBe(1); // only i4
  });

  it("returns owner performance (slice 2) across the month's tasks", async () => {
    const r = await (await get("/api/billing/control-tower?month=2026-11", finTok)).json() as any;
    const byOwner = Object.fromEntries((r.owners || []).map((o: any) => [o.owner_name, o]));
    expect(byOwner["Meera"]).toMatchObject({ clients: 1, tasks: 2, invoiced: 2, tosubmit: 1, submitted: 1, overdue: 1 });
    expect(byOwner["Raj"]).toMatchObject({ tasks: 1, tobill: 1, overdue: 1 });
  });

  it("filters by owner (and drops the owner-less unbilled backlog)", async () => {
    const r = await (await get("/api/billing/control-tower?month=2026-11&owner=Meera", finTok)).json() as any;
    const mine = (r.rows || []).filter((x: any) => x.client_id === "cCT");
    expect(mine.length).toBe(1);                 // only loc-A (Meera's tasks)
    expect(mine[0].location_id).toBe("loc-A");
    expect(mine[0].tasks).toBe(2);
    expect(mine[0].unbilled_value).toBe(0);      // backlog has no owner, excluded under an owner filter
  });
});

describe("DC line drill (slice 4)", () => {
  it("returns a challan's product lines with brand and UOM", async () => {
    const r = await (await get("/api/billing/dc/dc-ub/lines", finTok)).json() as any;
    expect(r.dc_id).toBe("dc-ub");
    const l = (r.lines || []).find((x: any) => x.sku === "SKU-W");
    expect(l).toMatchObject({ sku: "SKU-W", brand: "AquaCo", uom: "case", qty_ordered: 10, qty_delivered: 10 });
  });
  it("blocks a client user", async () => {
    expect((await get("/api/billing/dc/dc-ub/lines", cuTok)).status).toBe(403);
  });
});

describe("Client 'My Invoices' landing", () => {
  it("returns only the caller's submitted invoices; internal roles are blocked", async () => {
    expect((await get("/api/billing/client-invoices", finTok)).status).toBe(403); // not a client role
    const r = await (await get("/api/billing/client-invoices", cuTok)).json() as any;
    const nums = (r.invoices || []).map((x: any) => x.invoice_no).sort();
    expect(nums).toEqual(["INV-1", "INV-4"]);    // submitted only (i2 pending, i3 draft excluded)
    expect(r.client_id).toBe("cCT");
  });
});
