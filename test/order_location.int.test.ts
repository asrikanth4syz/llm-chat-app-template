// Integration tests for P2c — choosing the ship-to location when creating an order.
// Covers the order-locations read endpoint (role scope) and that handleCreateOrder
// honours an explicit location_id, falls back to the client's default location, and
// ignores a location_id that doesn't belong to the client.
import { SELF, env } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";

const migrationModules = import.meta.glob<string>("../migrations/*.sql", { as: "raw", eager: true });
const migrations = Object.entries(migrationModules).sort(([a], [b]) => a.localeCompare(b)).map(([, sql]) => sql);

const BASE = "http://localhost";
const hdr = (t?: string) => ({ "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) });
const post = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "POST", headers: hdr(t), body: JSON.stringify(b) });
const patch = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "PATCH", headers: hdr(t), body: JSON.stringify(b) });
const put = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "PUT", headers: hdr(t), body: JSON.stringify(b) });
const get = (p: string, t?: string) => SELF.fetch(`${BASE}${p}`, { headers: hdr(t) });
async function login(email: string, password: string): Promise<string> {
  return (await (await post("/api/auth/login", { email, password })).json() as { token: string }).token;
}
const db = () => env.DB as D1Database;
const items = [{ sku: "LOC-WIDGET", name: "Widget", qty: 2, unit_price: 100 }];
let opsTok: string, cliTok: string, cli2Tok: string, cliuTok: string;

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
  for (const sql of ["ALTER TABLE orders ADD COLUMN location_id TEXT"]) await d.prepare(sql).run().catch(() => {});
  await d.prepare("CREATE TABLE IF NOT EXISTS client_locations ( id TEXT PRIMARY KEY, client_id TEXT NOT NULL, display_name TEXT NOT NULL, shipping_address TEXT, contact_name TEXT, contact_phone TEXT, zoho_address_id TEXT, is_default INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT DEFAULT (datetime('now')) )").run();
  // Pre-create user_sites in the shared DB so the worker never has to create-then-query it
  // in one D1 session (not reliably visible), matching how app_config/client_locations are seeded.
  await d.prepare("CREATE TABLE IF NOT EXISTS user_sites ( user_id TEXT NOT NULL, site_id TEXT NOT NULL, created_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (user_id, site_id) )").run();
  await d.prepare("CREATE TABLE IF NOT EXISTS site_approvers ( site_id TEXT PRIMARY KEY, approver_user_id TEXT NOT NULL, updated_at TEXT DEFAULT (datetime('now')), updated_by TEXT )").run();
  // R4: the resolver queries site_price_history when an order has a site; create it so a
  // same-session create-then-query on a cold isolate doesn't 500 in the test runtime.
  await d.prepare("CREATE TABLE IF NOT EXISTS site_price_history ( id TEXT PRIMARY KEY, site_id TEXT NOT NULL, sku TEXT NOT NULL, price REAL NOT NULL, effective_from TEXT NOT NULL, created_by TEXT, created_by_name TEXT, note TEXT, created_at TEXT DEFAULT (datetime('now')) )").run();

  await d.prepare("INSERT OR IGNORE INTO inventory (sku,name,category,unit_price,stock,reserved,gst_rate) VALUES ('LOC-WIDGET','Widget','Misc',100,1000,0,18)").run();
  // Multi-location client cM (EGL default + Bagmane); single-location client is seeded by the server default.
  await d.prepare("INSERT OR IGNORE INTO clients (id,name,address,active) VALUES ('cM','ServiceNow India','Manyata EGL',1)").run();
  // Explicit ALTERs so these INSERTs see the R1 Site columns (D1 does not surface a
  // migration-added column to a same-session statement).
  for (const s of ["ALTER TABLE client_locations ADD COLUMN site_code TEXT", "ALTER TABLE client_locations ADD COLUMN city TEXT"]) await d.prepare(s).run().catch(() => {});
  await d.prepare("INSERT OR IGNORE INTO client_locations (id,client_id,display_name,site_code,city,shipping_address,is_default,active) VALUES ('locEGL','cM','ServiceNow · EGL','EGL','Bengaluru','Manyata EGL',1,1)").run();
  await d.prepare("INSERT OR IGNORE INTO client_locations (id,client_id,display_name,site_code,city,shipping_address,is_default,active) VALUES ('locBAG','cM','ServiceNow · Bagmane','BAG','Bengaluru','Bagmane',0,1)").run();
  await d.prepare("INSERT OR IGNORE INTO clients (id,name,address,active) VALUES ('cOther','Globex','HQ',1)").run();

  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-ops','ops@sp.test','SEED:pw123','super_admin','Ops','SP','OP',1,NULL)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-cli','cli@sp.test','SEED:pw123','client_admin','Cli','ServiceNow India','CL',1,'cM')").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-cli2','cli2@sp.test','SEED:pw123','client_admin','Cli2','Globex','C2',1,'cOther')").run();
  // A regular client USER for cM (site-restricted under R2, unlike the client_admin above).
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-cliu','cliu@sp.test','SEED:pw123','client_user','CliU','ServiceNow India','CU',1,'cM')").run();
  opsTok = await login("ops@sp.test", "pw123");
  cliTok = await login("cli@sp.test", "pw123");
  cliuTok = await login("cliu@sp.test", "pw123");
  cli2Tok = await login("cli2@sp.test", "pw123");
});

describe("order-locations endpoint (P2c)", () => {
  it("lists a client's active ship-to locations, default first", async () => {
    const r = await (await get("/api/clients/cM/order-locations", opsTok)).json() as any;
    expect(r.locations.length).toBe(2);
    expect(r.locations[0].id).toBe("locEGL");       // default ordered first
    expect(r.locations[0].is_default).toBe(1);
    expect(r.locations[0].site_code).toBe("EGL");   // R1 item #5: code shown in the order picker
    expect(r).toHaveProperty("client_name");         // order UI shows "<client> · <site>" for all clients
    expect(r).toHaveProperty("client_display_name");
  });
  it("a client user may read their own client's locations", async () => {
    const res = await get("/api/clients/cM/order-locations", cliTok);
    expect(res.status).toBe(200);
  });
  it("a client user may NOT read another client's locations", async () => {
    const res = await get("/api/clients/cM/order-locations", cli2Tok);
    expect(res.status).toBe(403);
  });
});

describe("create order with a chosen location (P2c)", () => {
  it("honours an explicit location_id", async () => {
    const r = await (await post("/api/orders", { client_id: "cM", items, location_id: "locBAG" }, opsTok)).json() as any;
    const o = await db().prepare("SELECT location_id FROM orders WHERE id=?").bind(r.id).first() as any;
    expect(o.location_id).toBe("locBAG");
  });
  it("falls back to the default location when none is given", async () => {
    const r = await (await post("/api/orders", { client_id: "cM", items }, opsTok)).json() as any;
    const o = await db().prepare("SELECT location_id FROM orders WHERE id=?").bind(r.id).first() as any;
    expect(o.location_id).toBe("locEGL");
  });
  it("ignores a location_id that is not this client's (falls back to default)", async () => {
    const r = await (await post("/api/orders", { client_id: "cM", items, location_id: "locELSEWHERE" }, opsTok)).json() as any;
    const o = await db().prepare("SELECT location_id FROM orders WHERE id=?").bind(r.id).first() as any;
    expect(o.location_id).toBe("locEGL");
  });
  it("tags a draft order with the chosen location too", async () => {
    const r = await (await post("/api/orders", { client_id: "cM", items, location_id: "locBAG", save_as_draft: true }, opsTok)).json() as any;
    expect(r.status).toBe("DRAFT");
    const o = await db().prepare("SELECT location_id FROM orders WHERE id=?").bind(r.id).first() as any;
    expect(o.location_id).toBe("locBAG");
  });
});

// Multi-Site R1 (item #3): a draft order's site can change (re-resolving prices through
// the one resolver); it is locked at first submission, through the API.
describe("order site change on draft, locked after submit (R1)", () => {
  it("changes a draft's site and re-resolves prices through the one resolver", async () => {
    const r = await (await post("/api/orders", { client_id: "cM", items, location_id: "locEGL", save_as_draft: true }, opsTok)).json() as any;
    let line = await db().prepare("SELECT unit_price FROM order_items WHERE order_id=?").bind(r.id).first() as any;
    expect(line.unit_price).toBe(100); // standard price at create (no client price yet)

    // A client price added afterwards is picked up when the site changes (one resolver).
    await db().prepare("INSERT INTO client_price_history (id,client_id,sku,price,effective_from) VALUES ('cph-r1','cM','LOC-WIDGET',80,'2020-01-01')").run();
    const res = await patch(`/api/orders/${r.id}`, { location_id: "locBAG" }, opsTok);
    expect(res.status).toBe(200);
    expect((await res.json() as any).repriced).toBe(true);

    const o = await db().prepare("SELECT location_id, subtotal FROM orders WHERE id=?").bind(r.id).first() as any;
    expect(o.location_id).toBe("locBAG");
    expect(o.subtotal).toBe(160); // 2 × 80
    line = await db().prepare("SELECT unit_price, price_source FROM order_items WHERE order_id=?").bind(r.id).first() as any;
    expect(line.unit_price).toBe(80);
    expect(line.price_source).toBe("client");
  });

  it("rejects a site that is not this client's (E_SITE_INVALID)", async () => {
    const r = await (await post("/api/orders", { client_id: "cM", items, save_as_draft: true }, opsTok)).json() as any;
    const res = await patch(`/api/orders/${r.id}`, { location_id: "locELSEWHERE" }, opsTok);
    expect(res.status).toBe(400);
    expect((await res.json() as any).code).toBe("E_SITE_INVALID");
  });

  it("locks the site after submission (SITE_LOCKED) and leaves it unchanged", async () => {
    const r = await (await post("/api/orders", { client_id: "cM", items, location_id: "locEGL" }, opsTok)).json() as any;
    expect(r.status).not.toBe("DRAFT");
    const res = await patch(`/api/orders/${r.id}`, { location_id: "locBAG" }, opsTok);
    expect(res.status).toBe(409);
    expect((await res.json() as any).code).toBe("SITE_LOCKED");
    const o = await db().prepare("SELECT location_id FROM orders WHERE id=?").bind(r.id).first() as any;
    expect(o.location_id).toBe("locEGL");
  });
});

// Multi-Site R1 (item #6): the master kill switch. Default on; the admin endpoint flips
// it; when off, an order PATCH ignores location_id (pre-R1 behaviour).
describe("multisite_r1 kill switch (R1)", () => {
  it("defaults on and the admin toggle reports and flips it (super admin)", async () => {
    expect((await (await get("/api/admin/multisite", opsTok)).json() as any).enabled).toBe(true);
    const off = await put("/api/admin/multisite", { enabled: false }, opsTok);
    expect(off.status).toBe(200);
    expect((await off.json() as any).enabled).toBe(false);
  });

  it("is super-admin only", async () => {
    expect((await put("/api/admin/multisite", { enabled: false }, cliTok)).status).toBe(403);
  });

  it("when off, an order PATCH ignores location_id (no change, no SITE_LOCKED)", async () => {
    await put("/api/admin/multisite", { enabled: false }, opsTok);
    const r = await (await post("/api/orders", { client_id: "cM", items, location_id: "locEGL", save_as_draft: true }, opsTok)).json() as any;
    const res = await patch(`/api/orders/${r.id}`, { location_id: "locBAG" }, opsTok);
    expect(res.status).toBe(200);                       // not 409 — the block is skipped
    const o = await db().prepare("SELECT location_id FROM orders WHERE id=?").bind(r.id).first() as any;
    expect(o.location_id).toBe("locEGL");               // unchanged — flag off
  });
});

// Multi-Site R2 (H1): per-site access. The assignment API + the order site-change gate,
// behind multisite_r2 (default off). cli is a client_admin for cM.
describe("per-site access (R2)", () => {
  async function r2(on: boolean) { await db().prepare("CREATE TABLE IF NOT EXISTS app_config (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT, updated_by TEXT)").run(); await db().prepare("INSERT OR REPLACE INTO app_config (key,value) VALUES ('multisite_r2',?)").bind(on ? "1" : "0").run(); }

  it("assigns sites to a user (dropping sites of another client) and reads them back", async () => {
    const r = await (await put("/api/users/u-cli/sites", { site_ids: ["locEGL", "locBAG", "locELSEWHERE"] }, opsTok)).json() as any;
    expect(new Set(r.site_ids)).toEqual(new Set(["locEGL", "locBAG"])); // locELSEWHERE (not cM's) dropped
    const g = await (await get("/api/users/u-cli/sites", opsTok)).json() as any;
    expect(new Set(g.site_ids)).toEqual(new Set(["locEGL", "locBAG"]));
  });

  it("with R2 off, a client user may move a draft to any of the client's sites", async () => {
    await r2(false);
    await put("/api/users/u-cli/sites", { site_ids: ["locEGL"] }, opsTok); // only EGL assigned
    const o = await (await post("/api/orders", { client_id: "cM", items, location_id: "locEGL", save_as_draft: true }, cliTok)).json() as any;
    expect((await patch(`/api/orders/${o.id}`, { location_id: "locBAG" }, cliTok)).status).toBe(200); // not restricted
  });

  it("with R2 on, a client USER is limited to assigned sites; ops is unrestricted", async () => {
    await r2(true);
    await put("/api/users/u-cliu/sites", { site_ids: ["locEGL"] }, opsTok);
    const o = await (await post("/api/orders", { client_id: "cM", items, location_id: "locEGL", save_as_draft: true }, cliuTok)).json() as any;
    const blocked = await patch(`/api/orders/${o.id}`, { location_id: "locBAG" }, cliuTok);
    expect(blocked.status).toBe(403);
    expect((await blocked.json() as any).code).toBe("SITE_NOT_IN_SCOPE");
    // ops (internal, unrestricted) can still move it
    expect((await patch(`/api/orders/${o.id}`, { location_id: "locBAG" }, opsTok)).status).toBe(200);
  });

  it("with R2 on, the order-locations picker shows only a client USER's assigned sites", async () => {
    await r2(true);
    await put("/api/users/u-cliu/sites", { site_ids: ["locEGL"] }, opsTok);
    const mine = await (await get("/api/clients/cM/order-locations", cliuTok)).json() as any;
    expect(mine.locations.map((l: any) => l.id)).toEqual(["locEGL"]);
  });

  it("a CLIENT ADMIN sees ALL of the client's sites even with R2 on (all-sites view)", async () => {
    await r2(true);
    await put("/api/users/u-cli/sites", { site_ids: ["locEGL"] }, opsTok); // only one assigned...
    const mine = await (await get("/api/clients/cM/order-locations", cliTok)).json() as any;
    expect(mine.locations.length).toBe(2); // ...but a client_admin is unrestricted within the client
    // and may move a draft to any of the client's sites
    const o = await (await post("/api/orders", { client_id: "cM", items, location_id: "locEGL", save_as_draft: true }, cliTok)).json() as any;
    expect((await patch(`/api/orders/${o.id}`, { location_id: "locBAG" }, cliTok)).status).toBe(200);
  });

  it("with R2 on, a client USER creating an order to an unassigned site is blocked", async () => {
    await r2(true);
    await put("/api/users/u-cliu/sites", { site_ids: ["locEGL"] }, opsTok);
    const res = await post("/api/orders", { client_id: "cM", items, location_id: "locBAG", save_as_draft: true }, cliuTok);
    expect(res.status).toBe(403);
    expect((await res.json() as any).code).toBe("SITE_NOT_IN_SCOPE");
  });
});

// R2 Slice 2: per-site approvers. Approval of a normal order is restricted to the site's
// approver chain (site approver → site admins → client admins) when multisite_r2 is on.
describe("per-site approvers (R2 Slice 2)", () => {
  async function r2on() { await db().prepare("CREATE TABLE IF NOT EXISTS app_config (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT, updated_by TEXT)").run(); await db().prepare("INSERT OR REPLACE INTO app_config (key,value) VALUES ('multisite_r2','1')").run(); }

  it("blocks a client user not in the chain, allows a client admin", async () => {
    await r2on();
    await db().prepare("INSERT INTO orders (id,client_id,created_by,status,location_id,revision) VALUES ('ord-ap1','cM','u-ops','PENDING_APPROVAL','locEGL',1)").run();
    const blocked = await post("/api/orders/ord-ap1/transition", { to: "APPROVED" }, cliuTok); // client_user
    expect(blocked.status).toBe(403);
    expect((await blocked.json() as any).code).toBe("E_NOT_SITE_APPROVER");
    const ok = await post("/api/orders/ord-ap1/transition", { to: "APPROVED" }, cliTok); // client_admin ∈ chain
    expect(ok.status).toBe(200);
  });

  it("lets a designated site approver approve, and GET/PUT the approver (super-admin only)", async () => {
    await r2on();
    const put1 = await put("/api/sites/locEGL/approver", { approver_user_id: "u-cliu" }, opsTok);
    expect((await put1.json() as any).approver_user_id).toBe("u-cliu");
    expect((await put("/api/sites/locEGL/approver", { approver_user_id: "u-cliu" }, cliuTok)).status).toBe(403); // not internal admin
    await db().prepare("INSERT INTO orders (id,client_id,created_by,status,location_id,revision) VALUES ('ord-ap2','cM','u-ops','PENDING_APPROVAL','locEGL',1)").run();
    const ok = await post("/api/orders/ord-ap2/transition", { to: "APPROVED" }, cliuTok); // now the site approver
    expect(ok.status).toBe(200);
  });

  it("rejects an approver who is not a member of the site's client", async () => {
    await r2on();
    const res = await put("/api/sites/locEGL/approver", { approver_user_id: "u-cli2" }, opsTok); // cli2 belongs to cOther
    expect(res.status).toBe(400);
  });

  it("blocks the requester from approving their own order, even a client admin in the chain (§11/§14)", async () => {
    await r2on();
    // The client_admin u-cli is in the approver chain, but here they are also the requester.
    await db().prepare("INSERT INTO orders (id,client_id,created_by,status,location_id,revision) VALUES ('ord-self','cM','u-cli','PENDING_APPROVAL','locEGL',1)").run();
    const self = await post("/api/orders/ord-self/transition", { to: "APPROVED" }, cliTok);
    expect(self.status).toBe(403);
    expect((await self.json() as any).code).toBe("E_SELF_APPROVAL");
    // A different client admin (not the requester) can still approve it.
    await db().prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-cli3','cli3b@sp.test','SEED:pw123','client_admin','Cli3','ServiceNow India','C3',1,'cM')").run();
    const other = await post("/api/orders/ord-self/transition", { to: "APPROVED" }, await login("cli3b@sp.test", "pw123"));
    expect(other.status).toBe(200);
  });
});

// R3: all-sites overview + the site→users assignment inverse.
describe("R3 all-sites overview and per-site user assignment", () => {
  it("returns a per-site overview with metrics and org totals (internal admin only)", async () => {
    expect((await get("/api/clients/cM/sites-overview", cliuTok)).status).toBe(403); // client user cannot
    const r = await (await get("/api/clients/cM/sites-overview", opsTok)).json() as any;
    expect(r.client.id).toBe("cM");
    expect(Array.isArray(r.sites)).toBe(true);
    const egl = r.sites.find((s: any) => s.id === "locEGL");
    expect(egl).toBeTruthy();
    for (const k of ["open_orders", "awaiting_approval", "total_orders", "spend_mtd", "users"]) expect(typeof egl[k]).toBe("number");
    expect(typeof r.totals.spend_mtd).toBe("number");
    expect(r.totals.sites).toBeGreaterThanOrEqual(2);
  });

  it("assigns users to a site (site→users inverse) and reads them back; only client members stick", async () => {
    const putRes = await (await put("/api/sites/locEGL/users", { user_ids: ["u-cliu", "u-cli2"] }, opsTok)).json() as any;
    // u-cli2 belongs to cOther, not cM → dropped; only the assignable cM user remains.
    expect(putRes.assigned_user_ids).toContain("u-cliu");
    expect(putRes.assigned_user_ids).not.toContain("u-cli2");
    const g = await (await get("/api/sites/locEGL/users", opsTok)).json() as any;
    expect(g.assigned_user_ids).toContain("u-cliu");
    expect(Array.isArray(g.members)).toBe(true);     // the picker list of assignable members
    // The overview now reflects the assigned user count.
    const ov = await (await get("/api/clients/cM/sites-overview", opsTok)).json() as any;
    expect(ov.sites.find((s: any) => s.id === "locEGL").users).toBeGreaterThanOrEqual(1);
  });

  it("the site→users endpoint is internal-admin only", async () => {
    expect((await get("/api/sites/locEGL/users", cliuTok)).status).toBe(403);
  });

  it("creating a Site Admin links it to the client (regression: site_admin is a client role)", async () => {
    const r = await (await post("/api/users", { email: "sadm2@sp.test", name: "Site Admin 2", role: "site_admin", location_id: "locEGL", password: "pw123" }, opsTok)).json() as any;
    expect(r.id).toBeTruthy();
    const row = await db().prepare("SELECT client_id, location_id, role FROM users WHERE id=?").bind(r.id).first() as any;
    expect(row.role).toBe("site_admin");
    expect(row.client_id).toBe("cM");           // linked, not null → My Sites / site scoping work
    expect(row.location_id).toBe("locEGL");
  });

  it("a Site Admin's orders list is scoped to their client AND assigned sites (R2)", async () => {
    await db().prepare("CREATE TABLE IF NOT EXISTS app_config (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT, updated_by TEXT)").run();
    await db().prepare("INSERT OR REPLACE INTO app_config (key,value) VALUES ('multisite_r2','1')").run();
    await db().prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-sao','sao@sp.test','SEED:pw123','site_admin','SAO','ServiceNow India','SO',1,'cM')").run();
    await db().prepare("CREATE TABLE IF NOT EXISTS user_sites ( user_id TEXT NOT NULL, site_id TEXT NOT NULL, created_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (user_id, site_id) )").run();
    await db().prepare("DELETE FROM user_sites WHERE user_id='u-sao'").run();
    await db().prepare("INSERT OR IGNORE INTO user_sites (user_id, site_id) VALUES ('u-sao','locEGL')").run();
    // Two cM orders on different sites, plus one for another client.
    await db().prepare("INSERT OR IGNORE INTO orders (id,client_id,created_by,status,location_id,created_at) VALUES ('o-egl','cM','u-ops','APPROVED','locEGL',datetime('now'))").run();
    await db().prepare("INSERT OR IGNORE INTO orders (id,client_id,created_by,status,location_id,created_at) VALUES ('o-bag','cM','u-ops','APPROVED','locBAG',datetime('now'))").run();
    await db().prepare("INSERT OR IGNORE INTO orders (id,client_id,created_by,status,location_id,created_at) VALUES ('o-oth','cOther','u-ops','APPROVED',NULL,datetime('now'))").run();
    const tok = await login("sao@sp.test", "pw123");
    const list = await (await get("/api/orders", tok)).json() as any[];
    const ids = list.map(o => o.id);
    expect(ids).toContain("o-egl");         // assigned site
    expect(ids).not.toContain("o-bag");     // same client, unassigned site → hidden
    expect(ids).not.toContain("o-oth");     // another client → never
  });

  it("login self-heals a Site Admin left with no client_id (derives it from their assigned site)", async () => {
    // Simulate an account orphaned by the old bug: a site_admin with NO client_id, but assigned to a site.
    await db().prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-orph','orph@sp.test','SEED:pw123','site_admin','Orphan','ServiceNow India','OR',1,NULL)").run();
    await db().prepare("UPDATE users SET client_id=NULL WHERE id='u-orph'").run();
    await db().prepare("CREATE TABLE IF NOT EXISTS user_sites ( user_id TEXT NOT NULL, site_id TEXT NOT NULL, created_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (user_id, site_id) )").run();
    await db().prepare("INSERT OR IGNORE INTO user_sites (user_id, site_id) VALUES ('u-orph','locEGL')").run();
    // Login resolves + persists the client from the assigned site (locEGL → cM).
    const res = await (await post("/api/auth/login", { email: "orph@sp.test", password: "pw123" })).json() as any;
    expect(res.user.client_id).toBe("cM");
    const row = await db().prepare("SELECT client_id FROM users WHERE id='u-orph'").first() as any;
    expect(row.client_id).toBe("cM");
  });

  it("editing a user to Site Admin keeps (does not wipe) their client link", async () => {
    await db().prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id,location_id) VALUES ('u-tosa','tosa@sp.test','SEED:pw123','client_user','ToSA','ServiceNow India','TS',1,'cM','locEGL')").run();
    const res = await patch("/api/users/u-tosa", { role: "site_admin", location_id: "locEGL" }, opsTok);
    expect(res.status).toBe(200);
    const row = await db().prepare("SELECT client_id, role FROM users WHERE id='u-tosa'").first() as any;
    expect(row.role).toBe("site_admin");
    expect(row.client_id).toBe("cM");           // not cleared
  });

  it("a Client Admin may read their OWN client's overview (read-only self-serve) but not another's", async () => {
    const mine = await get("/api/clients/cM/sites-overview", cliTok); // u-cli is client_admin of cM
    expect(mine.status).toBe(200);
    expect((await mine.json() as any).client.id).toBe("cM");
    const other = await get("/api/clients/cOther/sites-overview", cliTok); // tampered id → blocked
    expect(other.status).toBe(403);
  });

  it("a plain client user cannot read the overview", async () => {
    expect((await get("/api/clients/cM/sites-overview", cliuTok)).status).toBe(403);
  });

  it("a Site Admin sees only their assigned sites in the overview", async () => {
    await db().prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-sadm','sadm@sp.test','SEED:pw123','site_admin','SAdm','ServiceNow India','SA',1,'cM')").run();
    await db().prepare("CREATE TABLE IF NOT EXISTS user_sites ( user_id TEXT NOT NULL, site_id TEXT NOT NULL, created_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (user_id, site_id) )").run();
    await db().prepare("DELETE FROM user_sites WHERE user_id='u-sadm'").run();
    await db().prepare("INSERT OR IGNORE INTO user_sites (user_id, site_id) VALUES ('u-sadm','locEGL')").run();
    const tok = await login("sadm@sp.test", "pw123");
    const r = await (await get("/api/clients/cM/sites-overview", tok)).json() as any;
    const ids = r.sites.map((s: any) => s.id);
    expect(ids).toContain("locEGL");
    expect(ids).not.toContain("locBAG");   // not assigned → not shown
  });
});

describe("order transitions are staff-only for client roles (security)", () => {
  it("a client role cannot drive staff transitions, but CAN submit/discard its own draft", async () => {
    // Staff-only transitions on a fulfilment-stage order → 403 for a client user.
    await db().prepare("INSERT OR REPLACE INTO orders (id,client_id,created_by,status,location_id,revision,created_at) VALUES ('o-appr','cM','u-ops','APPROVED','locEGL',1,datetime('now'))").run();
    const ack = await post("/api/orders/o-appr/transition", { to: "ACKNOWLEDGED" }, cliuTok);
    expect(ack.status).toBe(403);
    expect((await ack.json() as any).code).toBe("E_STAFF_ONLY");
    const cancel = await post("/api/orders/o-appr/transition", { to: "CANCELLED" }, cliuTok);   // cancel after approval = staff only
    expect(cancel.status).toBe(403);
    // A client MAY submit their own draft.
    await db().prepare("INSERT OR REPLACE INTO orders (id,client_id,created_by,status,location_id,revision,created_at) VALUES ('o-draft','cM','u-cliu','DRAFT','locEGL',1,datetime('now'))").run();
    const sub = await post("/api/orders/o-draft/transition", { to: "SUBMITTED" }, cliuTok);
    expect(sub.status).toBe(200);
  });
  it("a client cannot transition ANOTHER client's order (object-level scope)", async () => {
    await db().prepare("INSERT OR REPLACE INTO orders (id,client_id,created_by,status,created_at) VALUES ('o-xcl','cOther','u-ops','DRAFT',datetime('now'))").run();
    const r = await post("/api/orders/o-xcl/transition", { to: "SUBMITTED" }, cliuTok);
    expect(r.status).toBe(403);
    expect((await r.json() as any).code).toBe("E_STAFF_ONLY");
  });
  it("internal staff keep the full lifecycle", async () => {
    await db().prepare("INSERT OR REPLACE INTO orders (id,client_id,created_by,status,location_id,revision,created_at) VALUES ('o-staff','cM','u-ops','APPROVED','locEGL',1,datetime('now'))").run();
    expect((await post("/api/orders/o-staff/transition", { to: "ACKNOWLEDGED" }, opsTok)).status).toBe(200);
  });
});

describe("item 2: View orders is site-specific and access-guarded", () => {
  it("?location_id returns only that site's orders; a site the user can't access returns none", async () => {
    await db().prepare("CREATE TABLE IF NOT EXISTS user_sites ( user_id TEXT NOT NULL, site_id TEXT NOT NULL, created_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (user_id, site_id) )").run();
    await db().prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-sv','sv@sp.test','SEED:pw123','site_admin','SV','ServiceNow India','SV',1,'cM')").run();
    await db().prepare("DELETE FROM user_sites WHERE user_id='u-sv'").run();
    await db().prepare("INSERT OR IGNORE INTO user_sites (user_id, site_id) VALUES ('u-sv','locEGL')").run();
    await db().prepare("INSERT OR REPLACE INTO orders (id,client_id,created_by,status,location_id,created_at) VALUES ('ov-egl','cM','u-ops','APPROVED','locEGL',datetime('now'))").run();
    await db().prepare("INSERT OR REPLACE INTO orders (id,client_id,created_by,status,location_id,created_at) VALUES ('ov-bag','cM','u-ops','APPROVED','locBAG',datetime('now'))").run();
    const tok = await login("sv@sp.test", "pw123");
    const egl = await (await get("/api/orders?location_id=locEGL", tok)).json() as any[];
    expect(egl.map(o => o.id)).toContain("ov-egl");
    expect(egl.map(o => o.id)).not.toContain("ov-bag");
    // A site the Site Admin is NOT assigned → no data, even though it's the same client (§3, regardless of R2).
    const bag = await (await get("/api/orders?location_id=locBAG", tok)).json() as any[];
    expect(bag).toEqual([]);
    // A Client Admin may drill any of their client's sites.
    const adminBag = await (await get("/api/orders?location_id=locBAG", cliTok)).json() as any[];
    expect(adminBag.map(o => o.id)).toContain("ov-bag");
  });
});

describe("orders list exposes the client display name", () => {
  it("returns client_display_name alongside the legal client_name", async () => {
    await db().prepare("UPDATE clients SET display_name='ServiceNow' WHERE id='cM'").run();
    const r = await (await post("/api/orders", { client_id: "cM", items }, opsTok)).json() as any;
    const list = await (await get("/api/orders", opsTok)).json() as any[];
    const row = list.find((o) => o.id === r.id);
    expect(row.client_name).toBe("ServiceNow India");      // legal name
    expect(row.client_display_name).toBe("ServiceNow");     // short display name
  });
  it("item 3: order rows carry site_name/site_code for the '<short> · <site>' label", async () => {
    const r = await (await post("/api/orders", { client_id: "cM", items, location_id: "locEGL" }, opsTok)).json() as any;
    const list = await (await get("/api/orders", opsTok)).json() as any[];
    const row = list.find((o) => o.id === r.id);
    expect(row.site_name).toBe("ServiceNow · EGL");
    expect(row.site_code).toBe("EGL");
  });
});
