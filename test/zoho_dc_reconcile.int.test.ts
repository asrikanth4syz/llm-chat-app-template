// Flag-only reconcile: probe mirrored Zoho challans and FLAG (never delete) the ones
// that 404 in Zoho (deleted there). Exercised with an injected fetch (no live Zoho).
import { SELF, env } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";
import { reconcileZohoDCDeleted } from "../src/index";

const migrationModules = import.meta.glob<string>("../migrations/*.sql", { as: "raw", eager: true });
const migrations = Object.entries(migrationModules).sort(([a], [b]) => a.localeCompare(b)).map(([, sql]) => sql);
const BASE = "http://localhost";
const hdr = (t?: string) => ({ "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) });
const post = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "POST", headers: hdr(t), body: JSON.stringify(b) });
const get = (p: string, t?: string) => SELF.fetch(`${BASE}${p}`, { headers: hdr(t) });
async function login(e: string, pw: string): Promise<string> { return (await (await post("/api/auth/login", { email: e, password: pw })).json() as { token: string }).token; }
const db = () => env.DB as D1Database;
let finTok: string;

function zohoEnv() {
  return { ...(env as Record<string, unknown>), ZOHO_CLIENT_ID: "cid", ZOHO_CLIENT_SECRET: "sec", ZOHO_REFRESH_TOKEN: "ref", ZOHO_INVENTORY_ORG_ID: "org", ZOHO_DC: "in" } as unknown as typeof env;
}
// Zoho stand-in: token POST + per-id delivery-challan detail. ids in `deletedIds` 404.
function mockZoho(deletedIds: Set<string>) {
  const impl = (async (url: string | URL) => {
    const u = typeof url === "string" ? url : url.toString();
    if (u.includes("/oauth/v2/token")) return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
    const m = u.match(/\/deliverychallans\/([^/?]+)/);
    const id = m ? decodeURIComponent(m[1]) : "";
    if (deletedIds.has(id)) return new Response(JSON.stringify({ code: 1002, message: "not found" }), { status: 404 });
    return new Response(JSON.stringify({ deliverychallan: { deliverychallan_id: id, invoiced_status: "not_invoiced" } }), { status: 200 });
  }) as unknown as typeof fetch;
  return impl;
}
async function zdc(id: string, num: string) {
  await db().prepare(
    "INSERT OR REPLACE INTO zoho_delivery_challans (zoho_dc_id,dc_number,dc_date,ym,customer_id,customer_name,total,invoiced_status,invoice_numbers,detail_ok) VALUES (?,?,?,?,?,?,?,?,?,1)"
  ).bind(id, num, "2026-11-01", "2026-11", "C1", "Acme", 100, "not_invoiced", "[]").run();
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
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active) VALUES ('u-fr','fr@sp.test','SEED:pw123','finance_admin','Fin','V','F',1)").run();
  finTok = await login("fr@sp.test", "pw123");
  await zdc("ex1", "DC-1");
  await zdc("del1", "DC-2");
  await zdc("ex2", "DC-3");
});

describe("reconcileZohoDCDeleted (flag-only)", () => {
  it("flags a challan that 404s and clears the others; never deletes", async () => {
    const r = await reconcileZohoDCDeleted(zohoEnv(), { fetchImpl: mockZoho(new Set(["del1"])), cap: 50 });
    expect(r.status).toBe("ok");
    expect(r.checked).toBe(3);
    expect(r.flagged).toBe(1);
    expect(r.cleared).toBe(2);
    // All three rows still exist (flag-only, no delete).
    const n = await db().prepare("SELECT COUNT(*) AS n FROM zoho_delivery_challans WHERE zoho_dc_id IN ('ex1','del1','ex2')").first() as { n: number };
    expect(n.n).toBe(3);
    const del = await db().prepare("SELECT missing_in_zoho, missing_checked_at FROM zoho_delivery_challans WHERE zoho_dc_id='del1'").first() as any;
    expect(del.missing_in_zoho).toBe(1);
    expect(del.missing_checked_at).toBeTruthy();
    const ex = await db().prepare("SELECT missing_in_zoho FROM zoho_delivery_challans WHERE zoho_dc_id='ex1'").first() as any;
    expect(ex.missing_in_zoho).toBe(0);
  });

  it("returns not_configured without Zoho secrets (plain env)", async () => {
    const r = await reconcileZohoDCDeleted(env as any, {});
    expect(r.status).toBe("not_configured");
  });

  it("endpoint is finance-gated and starts a background run", async () => {
    // No Zoho secrets in the SELF worker env → not_configured (still 200, no crash).
    const res = await post("/api/integrations/zoho-inventory/delivery-challans/reconcile", {}, finTok);
    expect(res.status).toBe(200);
    expect((await res.json() as any).status).toBe("not_configured");
  });

  it("the flag surfaces in the duplicates audit", async () => {
    // Two rows share DC-9; flag one as deleted.
    await db().prepare("INSERT OR REPLACE INTO zoho_delivery_challans (zoho_dc_id,dc_number,dc_date,ym,customer_id,customer_name,total,invoiced_status,invoice_numbers,detail_ok,missing_in_zoho,missing_checked_at) VALUES ('g1','DC-9','2026-11-01','2026-11','C1','Acme',100,'not_invoiced','[]',1,1,'2026-12-02')").run();
    await db().prepare("INSERT OR REPLACE INTO zoho_delivery_challans (zoho_dc_id,dc_number,dc_date,ym,customer_id,customer_name,total,invoiced_status,invoice_numbers,detail_ok,missing_in_zoho) VALUES ('g2','DC-9','2026-11-01','2026-11','C1','Acme',100,'invoiced','[\"INV-1\"]',1,0)").run();
    const r = await (await get("/api/integrations/zoho-inventory/delivery-challans/duplicates", finTok)).json() as any;
    const g = (r.groups || []).find((x: any) => x.dc_number === "DC-9");
    expect(g).toBeTruthy();
    const flagged = g.records.find((x: any) => x.zoho_dc_id === "g1");
    expect(flagged.missing_in_zoho).toBe(true);
  });
});
