// Integration tests for the Account / Location model (P1):
// GET/POST/PATCH /api/clients/:id/locations and POST /api/clients/:id/rename.
import { SELF, env } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";

const migrationModules = import.meta.glob<string>("../migrations/*.sql", { as: "raw", eager: true });
const migrations = Object.entries(migrationModules).sort(([a], [b]) => a.localeCompare(b)).map(([, sql]) => sql);

const BASE = "http://localhost";
const hdr = (t?: string) => ({ "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) });
const post = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "POST", headers: hdr(t), body: JSON.stringify(b) });
const patch = (p: string, b: unknown, t?: string) => SELF.fetch(`${BASE}${p}`, { method: "PATCH", headers: hdr(t), body: JSON.stringify(b) });
const get = (p: string, t?: string) => SELF.fetch(`${BASE}${p}`, { headers: hdr(t) });
async function login(email: string, password: string): Promise<string> {
  return (await (await post("/api/auth/login", { email, password })).json() as { token: string }).token;
}
const db = () => env.DB as D1Database;
let saTok: string, opsTok: string, cliTok: string;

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
  await d.prepare("CREATE TABLE IF NOT EXISTS site_approvers ( site_id TEXT PRIMARY KEY, approver_user_id TEXT NOT NULL, updated_at TEXT DEFAULT (datetime('now')), updated_by TEXT )").run();
  await d.prepare("INSERT OR IGNORE INTO clients (id,name,contact_email,active) VALUES ('cL','Loco Foods','l@y.z',1)").run();
  await d.prepare("ALTER TABLE clients ADD COLUMN address TEXT").run().catch(() => {});
  await d.prepare("UPDATE clients SET address='12 Main Rd, Bengaluru' WHERE id='cL'").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-sa2','sa2@sp.test','SEED:pw123','super_admin','SA','SP','SA',1,NULL)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-ops2','ops2@sp.test','SEED:pw123','ops_admin','OP','SP','OP',1,NULL)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('u-cli3','cli3@sp.test','SEED:pw123','client_admin','CL','SP','CL',1,'cL')").run();
  saTok = await login("sa2@sp.test", "pw123");
  opsTok = await login("ops2@sp.test", "pw123");
  cliTok = await login("cli3@sp.test", "pw123");
});

describe("client locations", () => {
  it("rejects a client role", async () => {
    expect((await get("/api/clients/cL/locations", cliTok)).status).toBe(403);
  });

  it("seeds a default location from the client address on first read, idempotently", async () => {
    const r1 = await (await get("/api/clients/cL/locations", opsTok)).json() as any;
    expect(r1.locations.length).toBe(1);
    expect(r1.locations[0].is_default).toBe(1);
    expect(r1.locations[0].shipping_address).toBe("12 Main Rd, Bengaluru");
    const r2 = await (await get("/api/clients/cL/locations", opsTok)).json() as any;
    expect(r2.locations.length).toBe(1); // no duplicate seed
  });

  it("adds a location as default and clears the previous default (exactly one)", async () => {
    await get("/api/clients/cL/locations", opsTok); // seed default
    const add = await (await post("/api/clients/cL/locations", { display_name: "Site B", shipping_address: "Addr B", is_default: true }, opsTok)).json() as any;
    expect(add.is_default).toBe(1);
    const r = await (await get("/api/clients/cL/locations", opsTok)).json() as any;
    const defaults = r.locations.filter((l: any) => l.is_default === 1);
    expect(defaults.length).toBe(1);
    expect(defaults[0].display_name).toBe("Site B");
  });

  it("swaps the default via PATCH", async () => {
    await get("/api/clients/cL/locations", opsTok);
    await post("/api/clients/cL/locations", { display_name: "Site B", shipping_address: "Addr B" }, opsTok);
    const r = await (await get("/api/clients/cL/locations", opsTok)).json() as any;
    const seeded = r.locations.find((l: any) => l.display_name !== "Site B");
    const siteB = r.locations.find((l: any) => l.display_name === "Site B");
    expect(seeded.is_default).toBe(1);
    await patch(`/api/clients/cL/locations/${siteB.id}`, { is_default: true }, opsTok);
    const r2 = await (await get("/api/clients/cL/locations", opsTok)).json() as any;
    expect(r2.locations.find((l: any) => l.id === siteB.id).is_default).toBe(1);
    expect(r2.locations.filter((l: any) => l.is_default === 1).length).toBe(1);
  });
});

// Multi-Site R1: the Site fields added by migration 0072 / ensureClientLocationSchema.
// Derivation correctness lives in the pure unit test site_code.test.ts; here one direct-DB
// check that the columns exist and the SQL backfill rule works.
describe("client locations — Site fields (R1)", () => {
  it("columns exist and the SQL backfill rule derives a code for a codeless site", async () => {
    await db().prepare("INSERT INTO client_locations (id,client_id,display_name,site_code,city,is_default,active) VALUES ('loc-nocode','cL','Chennai OMR',NULL,'Chennai',0,1)").run();
    await db().prepare("UPDATE client_locations SET site_code = UPPER(SUBSTR(REPLACE(display_name,' ',''),1,3)) WHERE (site_code IS NULL OR site_code='') AND display_name IS NOT NULL AND display_name<>''").run();
    const row = await db().prepare("SELECT site_code, city FROM client_locations WHERE id='loc-nocode'").first() as any;
    expect(row.site_code).toBe("CHE");
    expect(row.city).toBe("Chennai");
  });

  it("caps an over-long site_code on add (M1 — server-side, not just the UI maxlength)", async () => {
    const add = await (await post("/api/clients/cL/locations", { display_name: "Capped Site", site_code: "X".repeat(40) }, opsTok)).json() as any;
    expect(add.site_code.length).toBe(16);
    const r = await (await get("/api/clients/cL/locations", opsTok)).json() as any;
    expect(r.locations.find((l: any) => l.id === add.id).site_code.length).toBe(16);
  });

  it("auto-dedups a derived code and rejects a duplicate explicit code (collision fix)", async () => {
    const a = await (await post("/api/clients/cL/locations", { display_name: "Alpha One" }, opsTok)).json() as any;
    expect(a.site_code).toBe("ONE");
    const b = await (await post("/api/clients/cL/locations", { display_name: "Beta One" }, opsTok)).json() as any;
    expect(b.site_code).toBe("ONE2");                         // de-duplicated, not a second "ONE"
    const dup = await post("/api/clients/cL/locations", { display_name: "Gamma", site_code: "ONE" }, opsTok);
    expect(dup.status).toBe(409);
    expect((await dup.json() as any).code).toBe("E_SITE_CODE_DUP");
  });

  it("auto-fills city from the shipping address when none is given, but keeps an explicit one", async () => {
    const auto = await (await post("/api/clients/cL/locations", { display_name: "Auto City", shipping_address: "Prestige Tech Park, Bangalore 560103" }, opsTok)).json() as any;
    const explicit = await (await post("/api/clients/cL/locations", { display_name: "Explicit City", city: "Mysuru", shipping_address: "Somewhere, Bengaluru" }, opsTok)).json() as any;
    const r = await (await get("/api/clients/cL/locations", opsTok)).json() as any;
    expect(r.locations.find((l: any) => l.id === auto.id).city).toBe("Bengaluru");       // derived + canonicalized
    expect(r.locations.find((l: any) => l.id === explicit.id).city).toBe("Mysuru");       // explicit wins over derivable
  });

  it("lists each site's approver and the client's members (R2 Slice 2 picker)", async () => {
    const add = await (await post("/api/clients/cL/locations", { display_name: "Appr Site" }, opsTok)).json() as any;
    const put = (p: string, b: unknown) => SELF.fetch(`${BASE}${p}`, { method: "PUT", headers: hdr(saTok), body: JSON.stringify(b) });
    await put(`/api/sites/${add.id}/approver`, { approver_user_id: "u-cli3" });
    const r = await (await get("/api/clients/cL/locations", opsTok)).json() as any;
    expect(r.locations.find((l: any) => l.id === add.id).approver_user_id).toBe("u-cli3");
    expect((r.members || []).some((m: any) => m.id === "u-cli3")).toBe(true);
  });
});

// Multi-Site R1 (item #2): a site cannot be deactivated while it has open orders.
// The allow/block rule is unit-tested in site_deactivation.test.ts; this proves the
// end-to-end guard, including the open-orders query, through the PATCH endpoint.
describe("client locations — deactivation guard (R1)", () => {
  it("blocks deactivating a site with an open order, then allows it once the order is terminal", async () => {
    await db().prepare("INSERT INTO client_locations (id,client_id,display_name,is_default,active) VALUES ('loc-guard','cL','Guard Site',0,1)").run();
    await db().prepare("INSERT INTO orders (id,client_id,created_by,status,location_id) VALUES ('ord-open','cL','u-ops2','SUBMITTED','loc-guard')").run();

    const blocked = await patch("/api/clients/cL/locations/loc-guard", { active: false }, opsTok);
    expect(blocked.status).toBe(409);
    const body = await blocked.json() as any;
    expect(body.code).toBe("SITE_HAS_OPEN_ORDERS");
    expect(body.open_orders).toBe(1);
    expect(((await db().prepare("SELECT active FROM client_locations WHERE id='loc-guard'").first()) as any).active).toBe(1);

    // Making the order terminal clears the guard.
    await db().prepare("UPDATE orders SET status='CLOSED' WHERE id='ord-open'").run();
    const ok = await patch("/api/clients/cL/locations/loc-guard", { active: false }, opsTok);
    expect(ok.status).toBe(200);
    expect(((await db().prepare("SELECT active FROM client_locations WHERE id='loc-guard'").first()) as any).active).toBe(0);
  });

  it("still blocks deactivation when multisite_r1 is OFF (M3 — the guard is flag-independent)", async () => {
    await db().prepare("CREATE TABLE IF NOT EXISTS app_config (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT, updated_by TEXT)").run();
    await db().prepare("INSERT OR REPLACE INTO app_config (key,value) VALUES ('multisite_r1','0')").run();
    await db().prepare("INSERT INTO client_locations (id,client_id,display_name,is_default,active) VALUES ('loc-guard2','cL','Guard Site 2',0,1)").run();
    await db().prepare("INSERT INTO orders (id,client_id,created_by,status,location_id) VALUES ('ord-open2','cL','u-ops2','SUBMITTED','loc-guard2')").run();
    const res = await patch("/api/clients/cL/locations/loc-guard2", { active: false }, opsTok);
    expect(res.status).toBe(409);
    expect((await res.json() as any).code).toBe("SITE_HAS_OPEN_ORDERS");
  });
});

describe("client rename", () => {
  it("requires a reason", async () => {
    expect((await post("/api/clients/cL/rename", { name: "Loco Foods Pvt Ltd" }, saTok)).status).toBe(400);
  });
  it("rejects a non-super-admin", async () => {
    expect((await post("/api/clients/cL/rename", { name: "X", reason: "r" }, opsTok)).status).toBe(403);
  });
  it("renames, preserves the old name in legal_name, and audits", async () => {
    const r = await (await post("/api/clients/cL/rename", { name: "Loco Foods Pvt Ltd", reason: "Legal name correction" }, saTok)).json() as any;
    expect(r.name).toBe("Loco Foods Pvt Ltd");
    expect(r.previous).toBe("Loco Foods");
    const row = await db().prepare("SELECT name, legal_name FROM clients WHERE id='cL'").first() as any;
    expect(row.name).toBe("Loco Foods Pvt Ltd");
    expect(row.legal_name).toBe("Loco Foods");
    const aud = await db().prepare("SELECT COUNT(*) c FROM audit_logs WHERE action='RENAME_CLIENT' AND entity_id='cL'").first() as any;
    expect(aud.c).toBeGreaterThan(0);
  });
});
