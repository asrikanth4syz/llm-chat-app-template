// Sales (Zoho) details — super-admin only, read from the Zoho Books invoice mirror
// (ar_invoices / ar_credit_notes). Excludes Void and Draft, counts by invoice date,
// returns rupees. Covers the dashboard feed, period→client breakdown, and invoice
// drill / search.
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
let superTok: string, opsTok: string;

async function inv(id: string, cid: string, num: string, date: string, sub: number, gst: number, total: number, books: string, status = "open", einv = 0) {
  await db().prepare(
    "INSERT OR REPLACE INTO ar_invoices (id,zoho_invoice_id,number,client_id,date,subtotal,gst,total,status,books_status,e_invoiced,currency_code) VALUES (?,?,?,?,?,?,?,?,?,?,?, 'INR')"
  ).bind(id, "z" + id, num, cid, date, sub, gst, total, status, books, einv).run();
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
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active) VALUES ('u-sa','sa@sp.test','SEED:pw123','super_admin','Root','V','R',1)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active) VALUES ('u-op','op@sp.test','SEED:pw123','ops_admin','Ops','V','O',1)").run();
  superTok = await login("sa@sp.test", "pw123");
  opsTok = await login("op@sp.test", "pw123");
  // Touch the endpoint so ensureArSchema builds ar_invoices (+ books_status) / ar_credit_notes / ar_clients.
  await get("/api/analytics/sales/details", superTok);
  await d.prepare("INSERT OR REPLACE INTO ar_clients (client_id,name) VALUES ('C1','ServiceNow')").run();
  await d.prepare("INSERT OR REPLACE INTO ar_clients (client_id,name) VALUES ('C2','Chaayos')").run();
  // Paise. Nov 2026: I1 (C1, sent), I3 (C2, sent); I4 (C1, DRAFT→excluded); I5 (C2, VOID→excluded).
  await inv("I1", "C1", "INV-N1", "2026-11-05", 1000000, 180000, 1180000, "sent");
  await inv("I2", "C1", "INV-O2", "2026-10-10", 500000, 90000, 590000, "paid");
  await inv("I3", "C2", "INV-N3", "2026-11-20", 200000, 36000, 236000, "sent");
  await inv("I4", "C1", "INV-N4", "2026-11-25", 300000, 54000, 354000, "draft");          // draft, NOT e-invoiced → excluded
  await inv("I7", "C1", "INV-N7", "2026-11-06", 100000, 18000, 118000, "draft", "open", 1); // draft BUT e-invoiced → counts
  await inv("I5", "C2", "INV-N5", "2026-11-28", 400000, 72000, 472000, "sent", "void");
  await inv("I6", "C1", "INV-P6", "2025-11-05", 800000, 144000, 944000, "paid");  // prev FY (YoY)
  await d.prepare("INSERT OR REPLACE INTO ar_credit_notes (id,zoho_creditnote_id,number,client_id,invoice_id,amount,date) VALUES ('CN1','zCN1','CN-1','C1','I1',100000,'2026-11-15')").run();
});

describe("Sales details — access", () => {
  it("is super-admin only", async () => {
    expect((await get("/api/analytics/sales/details", opsTok)).status).toBe(403);
    expect((await get("/api/analytics/sales/details", superTok)).status).toBe(200);
  });
});

describe("Sales details — monthly feed (default counts drafts, excludes void)", () => {
  it("aggregates by month counting drafts, excluding only void", async () => {
    const r = await (await get("/api/analytics/sales/details", superTok)).json() as any;
    expect(r.basis).toBe("invoice_date");
    expect(r.drafts).toBe("all");
    // Default: I1 + I3 + I4 (draft) + I7 (draft) counted; I5 (void) excluded.
    expect(r.months["2026-11"]).toMatchObject({ invoices: 4, subtotal: 16000, gst: 2880, total: 18880, credit_notes: 1000 });
    expect(r.months["2026-10"]).toMatchObject({ invoices: 1, subtotal: 5000 });
    expect(r.months["2025-11"]).toMatchObject({ subtotal: 8000 });
    expect(r.fys).toEqual(expect.arrayContaining([2025, 2026]));
    expect(r.clients.map((c: any) => c.id).sort()).toEqual(["C1", "C2"]);
  });
  it("drafts=final excludes non-e-invoiced drafts", async () => {
    const r = await (await get("/api/analytics/sales/details?drafts=final", superTok)).json() as any;
    expect(r.drafts).toBe("final");
    // I1 + I3 + I7 (draft e-invoiced); I4 (draft not e-invoiced) + I5 (void) excluded.
    expect(r.months["2026-11"]).toMatchObject({ invoices: 3, subtotal: 13000, gst: 2340, total: 15340 });
  });
  it("diagnostic: default counts drafts (only void excluded)", async () => {
    const r = await (await get("/api/analytics/sales/details", superTok)).json() as any;
    expect(r.diag).toMatchObject({ total_invoices: 7, void: 1, draft: 2, draft_einvoiced: 1, counted: 6, excluded: 1, credit_notes: 1 });
    const fin = await (await get("/api/analytics/sales/details?drafts=final", superTok)).json() as any;
    expect(fin.diag).toMatchObject({ counted: 5, excluded: 2 });
  });
  it("client filter narrows the aggregate", async () => {
    const r = await (await get("/api/analytics/sales/details?clients=C2", superTok)).json() as any;
    expect(r.months["2026-11"]).toMatchObject({ invoices: 1, subtotal: 2000 });
    expect(r.months["2026-10"]).toBeUndefined();
  });
  it("a large client selection does not overflow the DB parameter cap (ids inlined, not bound)", async () => {
    // 150 clients each with one Sep-2026 invoice; filtering by all 150 at once must not 500.
    const ids: string[] = [];
    for (let i = 0; i < 150; i++) {
      const cid = `BULK${i}`; ids.push(cid);
      await db().prepare("INSERT OR REPLACE INTO ar_clients (client_id,name) VALUES (?,?)").bind(cid, `Bulk ${i}`).run();
      await inv(`B${i}`, cid, `INV-B${i}`, "2026-09-09", 1000, 180, 1180, "sent");
    }
    const res = await get("/api/analytics/sales/details?clients=" + ids.join(","), superTok);
    expect(res.status).toBe(200);
    const r = await res.json() as any;
    expect(r.months["2026-09"]).toMatchObject({ invoices: 150 });
    // a filter with only invalid tokens matches nothing rather than falling back to "all"
    const none = await (await get("/api/analytics/sales/details?clients=" + encodeURIComponent("bad';DROP"), superTok)).json() as any;
    expect(none.months["2026-09"]).toBeUndefined();
  });
});

describe("Sales details — breakdown & invoices", () => {
  it("period→client breakdown counts drafts by default and nets credit notes", async () => {
    const r = await (await get("/api/analytics/sales/details/breakdown?from=2026-11-01&to=2026-11-30", superTok)).json() as any;
    const c1 = r.clients.find((x: any) => x.id === "C1");
    expect(c1).toMatchObject({ invoices: 3, subtotal: 14000, gst: 2520, total: 16520, credit_notes: 1000 }); // I1+I4+I7
    const c2 = r.clients.find((x: any) => x.id === "C2");
    expect(c2).toMatchObject({ invoices: 1, subtotal: 2000 });
  });
  it("client→invoice drill counts drafts by default; drafts=final excludes non-e-invoiced", async () => {
    const all = await (await get("/api/analytics/sales/details/invoices?from=2026-11-01&to=2026-11-30&client_id=C1", superTok)).json() as any;
    expect(all.invoices.map((x: any) => x.number).sort()).toEqual(["INV-N1", "INV-N4", "INV-N7"]);
    const fin = await (await get("/api/analytics/sales/details/invoices?from=2026-11-01&to=2026-11-30&client_id=C1&drafts=final", superTok)).json() as any;
    expect(fin.invoices.map((x: any) => x.number).sort()).toEqual(["INV-N1", "INV-N7"]); // I4 excluded
  });
  it("invoice-number search matches across the scope", async () => {
    const r = await (await get("/api/analytics/sales/details/invoices?from=0000&to=9999&q=N3", superTok)).json() as any;
    expect(r.invoices.length).toBe(1);
    expect(r.invoices[0].number).toBe("INV-N3");
    expect(r.invoices[0].client_name).toBe("Chaayos");
  });
});

describe("Sales details — gifting segment (FY-aware, configurable prefix)", () => {
  beforeAll(async () => {
    await db().prepare("INSERT OR REPLACE INTO ar_clients (client_id,name) VALUES ('CG','Gift Co')").run();
    // May 2026 → FY2026 (Apr-2026…Mar-2027); default rule: 426G- = gifting.
    await inv("G1", "CG", "426G-001", "2026-05-10", 5000, 900, 5900, "sent");  // gifting
    await inv("G2", "CG", "426-050", "2026-05-12", 3000, 540, 3540, "sent");   // regular
    // Same prefix but May 2027 → FY2027, which has no rule → NOT gifting.
    await inv("G3", "CG", "426G-777", "2027-05-10", 1000, 180, 1180, "sent");
  });
  it("defaults to all; gifting keeps only the FY-prefixed invoice; regular excludes it", async () => {
    const all = await (await get("/api/analytics/sales/details?clients=CG", superTok)).json() as any;
    expect(all.segment).toBe("all");
    expect(all.months["2026-05"].invoices).toBe(2);
    expect(all.gifting_prefixes).toMatchObject({ "2026": "426G-" });
    const gift = await (await get("/api/analytics/sales/details?clients=CG&segment=gifting", superTok)).json() as any;
    expect(gift.segment).toBe("gifting");
    expect(gift.months["2026-05"].invoices).toBe(1);        // only 426G-001
    expect(gift.months["2027-05"]).toBeUndefined();          // 426G-777 is FY2027, no rule
    const reg = await (await get("/api/analytics/sales/details?clients=CG&segment=regular", superTok)).json() as any;
    expect(reg.months["2026-05"].invoices).toBe(1);          // only 426-050
    expect(reg.months["2027-05"].invoices).toBe(1);          // 426G-777 counts as regular
  });
  it("gifting drill + breakdown respect the segment", async () => {
    const iv = await (await get("/api/analytics/sales/details/invoices?from=2026-04-01&to=2027-03-31&client_id=CG&segment=gifting", superTok)).json() as any;
    expect(iv.invoices.map((x: any) => x.number).sort()).toEqual(["426G-001"]);
    const bk = await (await get("/api/analytics/sales/details/breakdown?from=2026-04-01&to=2027-03-31&clients=CG&segment=gifting", superTok)).json() as any;
    expect(bk.clients.find((c: any) => c.id === "CG")).toMatchObject({ invoices: 1, total: 59 });
  });
  it("exposes and validates the configurable FY→prefix map", async () => {
    const cfg = await (await get("/api/analytics/sales/gifting-config", superTok)).json() as any;
    expect(cfg.prefixes).toMatchObject({ "2026": "426G-" });
    const save = await post("/api/analytics/sales/gifting-config",
      { prefixes: { "2026": "426G-", "2027": "427G-", "bad": "x", "2028": "has space" } }, superTok);
    expect(save.status).toBe(200);
    expect((await save.json() as any).prefixes).toEqual({ "2026": "426G-", "2027": "427G-" });
    // restore the default so later reads are stable
    await post("/api/analytics/sales/gifting-config", { prefixes: { "2026": "426G-" } }, superTok);
  });
  it("gifting config is super-admin only", async () => {
    expect((await get("/api/analytics/sales/gifting-config", opsTok)).status).toBe(403);
    expect((await post("/api/analytics/sales/gifting-config", { prefixes: {} }, opsTok)).status).toBe(403);
  });
});
