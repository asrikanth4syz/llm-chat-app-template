// Integration tests for item 9 — voiding an already-DELIVERED challan
// (POST /api/delivery-challans/:id/void-delivered) and the billed-DC guard that
// item 9 adds to the delivered-qty correction path. Covers: the feature-flag gate,
// the full reversal (warehouse stock + reserved restored, client store reduced,
// reversing stock_movement, order re-opened), the role gate, the delivered-only and
// billed guards, and the mandatory reason.
import { SELF, env } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";

const migrationModules = import.meta.glob<string>("../migrations/*.sql", { as: "raw", eager: true });
const migrations = Object.entries(migrationModules).sort(([a], [b]) => a.localeCompare(b)).map(([, sql]) => sql);

const BASE = "http://localhost";
const hdr = (t?: string) => ({ "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) });
const post = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "POST", headers: hdr(t), body: JSON.stringify(b) });
async function login(email: string, password: string): Promise<string> {
  return (await (await post("/api/auth/login", { email, password })).json() as { token: string }).token;
}
const db = () => env.DB as D1Database;
const voidDc = (dcId: string, body: unknown, tok: string) => post(`/api/delivery-challans/${dcId}/void-delivered`, body, tok);
const correct = (dcId: string, body: unknown, tok: string) => post(`/api/delivery-challans/${dcId}/correct`, body, tok);

let superTok: string, opsTok: string, clientTok: string;

// Fresh order + a DELIVERED challan with one line (ordered=delivered=288 → order CLOSED).
async function seed(opts: { ordered?: number; delivered?: number; status?: string; orderStatus?: string; billed?: number } = {}) {
  const ordered = opts.ordered ?? 288, delivered = opts.delivered ?? 288;
  const d = db();
  await d.prepare("INSERT OR REPLACE INTO inventory (sku,name,category,unit_price,stock,reserved) VALUES ('YB-PROT','Yogabar Protein Bar','Snacks',100,1000,500)").run();
  await d.prepare("INSERT OR REPLACE INTO orders (id,client_id,status,created_by,created_at) VALUES ('O1','c1',?, 'u-ops', datetime('now'))").bind(opts.orderStatus ?? "CLOSED").run();
  await d.prepare("INSERT OR REPLACE INTO order_items (id,order_id,sku,name,qty,unit_price,total) VALUES ('oi1','O1','YB-PROT','Yogabar Protein Bar',?,100,?)").bind(ordered, ordered * 100).run();
  await d.prepare("INSERT OR REPLACE INTO delivery_challans (id,order_id,status,dc_number,delivered_qty,delivered_at,billed) VALUES ('dc1','O1',?, '705641',?, datetime('now'),?)").bind(opts.status ?? "DELIVERED", delivered, opts.billed ?? 0).run();
  await d.prepare("INSERT OR REPLACE INTO dc_items (id,dc_id,sku,name,qty_ordered,qty_delivered) VALUES ('di1','dc1','YB-PROT','Yogabar Protein Bar',?,?)").bind(ordered, delivered).run();
  await d.prepare("INSERT OR REPLACE INTO client_inventory (client_id,sku,item_name,qty_on_hand) VALUES ('c1','YB-PROT','Yogabar Protein Bar',?)").bind(delivered).run();
}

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
  await d.prepare("INSERT OR IGNORE INTO clients (id,name,contact_email,active) VALUES ('c1','Meta India','x@y.z',1)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-ops','sup@sp.test','SEED:pw123','super_admin','Sup','SP','SU',1,NULL)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-ops2','ops@sp.test','SEED:pw123','ops_admin','Ops','SP','OP',1,NULL)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-cli','cli@sp.test','SEED:pw123','client_admin','Cli','SP','CL',1,'c1')").run();
  // app_config is a runtime-ensured table (not in migrations/*.sql); create it here so the
  // feature flag can be set. Flag ON for the baseline (item 9 is behind delivered_dc_edit).
  await d.prepare("CREATE TABLE IF NOT EXISTS app_config ( key TEXT PRIMARY KEY, value TEXT, updated_at TEXT DEFAULT (datetime('now')), updated_by TEXT )").run();
  await d.prepare("INSERT OR REPLACE INTO app_config (key,value) VALUES ('delivered_dc_edit','1')").run();
  superTok = await login("sup@sp.test", "pw123");
  opsTok = await login("ops@sp.test", "pw123");
  clientTok = await login("cli@sp.test", "pw123");
  await seed();
});

describe("void delivered DC — happy path (full reversal)", () => {
  it("reverses stock + client inventory, soft-voids the DC, re-opens the order", async () => {
    const res = await voidDc("dc1", { reason: "raised against the wrong order" }, superTok);
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.ok).toBe(true);
    expect(body.status).toBe("CANCELLED");
    expect(body.reversed[0]).toMatchObject({ sku: "YB-PROT", qty: 288 });

    const dc = await db().prepare("SELECT status,cancel_reason,cancelled_by FROM delivery_challans WHERE id='dc1'").first() as any;
    expect(dc.status).toBe("CANCELLED");
    expect(String(dc.cancel_reason)).toContain("VOID DELIVERED");
    const inv = await db().prepare("SELECT stock,reserved FROM inventory WHERE sku='YB-PROT'").first() as any;
    expect(inv.stock).toBe(1288);    // 1000 + 288 restored
    expect(inv.reserved).toBe(788);  // 500 + 288 restored
    const ci = await db().prepare("SELECT qty_on_hand FROM client_inventory WHERE client_id='c1' AND sku='YB-PROT'").first() as any;
    expect(ci.qty_on_hand).toBe(0);  // 288 - 288
    const mv = await db().prepare("SELECT type,qty_change FROM stock_movements WHERE reference_id='dc1' AND type='DELIVERY_VOID'").first() as any;
    expect(mv).toBeTruthy();
    expect(mv.qty_change).toBe(288);
    // Nothing delivered now and no live challan → order re-opens to READY_TO_PICK.
    const ord = await db().prepare("SELECT status,closed_at FROM orders WHERE id='O1'").first() as any;
    expect(ord.status).toBe("READY_TO_PICK");
    expect(ord.closed_at).toBeNull();
    expect(body.order_status).toBe("READY_TO_PICK");
  });
});

describe("void delivered DC — guards", () => {
  it("is blocked when the feature flag is off (E_DISABLED)", async () => {
    await db().prepare("DELETE FROM app_config WHERE key='delivered_dc_edit'").run();
    const res = await voidDc("dc1", { reason: "x" }, superTok);
    expect(res.status).toBe(403);
    expect((await res.json() as any).code).toBe("E_DISABLED");
  });

  it("requires a written reason", async () => {
    const res = await voidDc("dc1", {}, superTok);
    expect(res.status).toBe(400);
    expect((await res.json() as any).code).toBe("REASON_REQUIRED");
  });

  it("is forbidden to an ops admin (super-admin only)", async () => {
    const res = await voidDc("dc1", { reason: "x" }, opsTok);
    expect(res.status).toBe(403);
  });

  it("is forbidden to a client role", async () => {
    const res = await voidDc("dc1", { reason: "x" }, clientTok);
    expect(res.status).toBe(403);
  });

  it("only applies to a DELIVERED challan", async () => {
    await db().prepare("UPDATE delivery_challans SET status='SCHEDULED' WHERE id='dc1'").run();
    const res = await voidDc("dc1", { reason: "x" }, superTok);
    expect(res.status).toBe(409);
    expect((await res.json() as any).code).toBe("NOT_DELIVERED");
  });

  it("refuses a billed challan until it is unbilled", async () => {
    await db().prepare("UPDATE delivery_challans SET billed=1 WHERE id='dc1'").run();
    const res = await voidDc("dc1", { reason: "x" }, superTok);
    expect(res.status).toBe(409);
    expect((await res.json() as any).code).toBe("E_DC_BILLED");
  });
});

describe("delivered-qty correction — billed guard (item 9)", () => {
  it("refuses to correct a billed challan", async () => {
    await db().prepare("UPDATE delivery_challans SET billed=1 WHERE id='dc1'").run();
    const res = await correct("dc1", { items: [{ sku: "YB-PROT", qty_delivered: 200 }], reason: "x" }, superTok);
    expect(res.status).toBe(409);
    expect((await res.json() as any).code).toBe("E_DC_BILLED");
  });
});
