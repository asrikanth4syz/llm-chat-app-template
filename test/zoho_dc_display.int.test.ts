// Display-name resolution for Zoho DCs: the durable fix (link a Zoho customer to one
// client, super-admin) and the per-DC override escape hatch (finance). Covers the
// same-legal-name ambiguity that made the auto-pick wrong.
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
let superTok: string, finTok: string;
const REG = "/api/integrations/zoho-inventory/delivery-challans";
const LEGAL = "ServiceNow Software Development India Pvt Ltd";
async function regRow(id: string, tok: string) {
  const r = await (await get(REG, tok)).json() as any;
  return (r.rows || []).find((x: any) => x.zoho_dc_id === id);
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
  await d.prepare("ALTER TABLE clients ADD COLUMN display_name TEXT").run().catch(() => {});
  await d.prepare("ALTER TABLE clients ADD COLUMN zoho_contact_id TEXT").run().catch(() => {});
  await d.prepare("ALTER TABLE zoho_delivery_challans ADD COLUMN display_name_override TEXT").run().catch(() => {});
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active) VALUES ('u-sa','sa@sp.test','SEED:pw123','super_admin','Root','V','R',1)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active) VALUES ('u-fa','fa@sp.test','SEED:pw123','finance_admin','Fin','V','F',1)").run();
  superTok = await login("sa@sp.test", "pw123"); finTok = await login("fa@sp.test", "pw123");
  // Two clients share the same legal name — this is what made the auto-pick ambiguous.
  await d.prepare("INSERT OR REPLACE INTO clients (id,name,display_name,active) VALUES ('cSN1',?,'ServiceNow HYD',1)").bind(LEGAL).run();
  await d.prepare("INSERT OR REPLACE INTO clients (id,name,display_name,active) VALUES ('cSN2',?,'ServiceNow BLR',1)").bind(LEGAL).run();
  await d.prepare("INSERT OR REPLACE INTO zoho_delivery_challans (zoho_dc_id,dc_number,dc_date,ym,customer_id,customer_name,detail_ok) VALUES ('dcSN','DC-SN','2026-11-01','2026-11','ZC-SN',?,1)").bind(LEGAL).run();
});

describe("Zoho DC display name — ambiguity", () => {
  it("before linking: not id-linked, legal name is shared by 2 clients", async () => {
    const row = await regRow("dcSN", finTok);
    expect(row.client_linked_id).toBeNull();
    expect(Number(row.name_match_count)).toBe(2);
    expect(["ServiceNow HYD", "ServiceNow BLR"]).toContain(row.client_display_name); // arbitrary without a link
  });
});

describe("Customer → client link (super-admin)", () => {
  it("is super-admin only", async () => {
    expect((await post(REG + "/link-client", { customer_id: "ZC-SN", client_id: "cSN1" }, finTok)).status).toBe(403);
  });
  it("links one client, resolves display name deterministically, and is 1:1", async () => {
    expect((await post(REG + "/link-client", { customer_id: "ZC-SN", client_id: "cSN1" }, superTok)).status).toBe(200);
    let row = await regRow("dcSN", superTok);
    expect(row.client_linked_id).toBe("cSN1");
    expect(row.client_display_name).toBe("ServiceNow HYD");
    // Re-link to the other client → the id moves (1:1), display name follows.
    await post(REG + "/link-client", { customer_id: "ZC-SN", client_id: "cSN2" }, superTok);
    row = await regRow("dcSN", superTok);
    expect(row.client_linked_id).toBe("cSN2");
    expect(row.client_display_name).toBe("ServiceNow BLR");
    const sn1 = await db().prepare("SELECT zoho_contact_id FROM clients WHERE id='cSN1'").first() as any;
    expect(sn1.zoho_contact_id).toBeNull(); // cleared from the previous client
    // Unlink.
    await post(REG + "/link-client", { customer_id: "ZC-SN", client_id: "" }, superTok);
    expect((await db().prepare("SELECT zoho_contact_id FROM clients WHERE id='cSN2'").first() as any).zoho_contact_id).toBeNull();
  });
});

describe("Per-DC display-name override", () => {
  it("overrides one DC and clears back", async () => {
    expect((await post(REG + "/display-name", { zoho_dc_id: "dcSN", display_name: "ServiceNow · Hyderabad" }, finTok)).status).toBe(200);
    let row = await regRow("dcSN", finTok);
    expect(row.display_name_override).toBe("ServiceNow · Hyderabad");
    expect(row.client_display_name).toBe("ServiceNow · Hyderabad"); // override wins
    await post(REG + "/display-name", { zoho_dc_id: "dcSN", display_name: "" }, finTok);
    row = await regRow("dcSN", finTok);
    expect(row.display_name_override).toBeNull();
  });
});
