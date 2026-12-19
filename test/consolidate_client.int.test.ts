// Integration test for client consolidation (fragmented same-entity records → one client,
// many sites): dry-run preview, execute (re-point orders by client_id, re-parent sites,
// resolve untagged to each record's primary site, retire the others), and undo.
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
const preview = (b: unknown, t: string) => post("/api/admin/consolidate-client/preview", b, t);
const execute = (b: unknown, t: string) => post("/api/admin/consolidate-client/execute", b, t);

let superTok: string, clientTok: string;

async function seed() {
  const d = db();
  // Three same-GSTIN records: PV (survivor, default site PV), FW (default site FW), MW (default site MW).
  await d.prepare("INSERT OR REPLACE INTO clients (id,name,display_name,legal_name,gstin,active) VALUES ('cPV','SNOW-PV','ServiceNow','SN Pvt Ltd - PV','29AAUCS0795B1ZW',1)").run();
  await d.prepare("INSERT OR REPLACE INTO clients (id,name,display_name,legal_name,gstin,active) VALUES ('cFW','SNOW-FW','ServiceNow FW','SN Pvt Ltd - FW','29AAUCS0795B1ZW',1)").run();
  await d.prepare("INSERT OR REPLACE INTO clients (id,name,display_name,legal_name,gstin,active) VALUES ('cMW','SNOW-MW','ServiceNow MW','Moveworks','29AAUCS0795B1ZW',1)").run();
  await d.prepare("INSERT OR REPLACE INTO client_locations (id,client_id,display_name,site_code,is_default,active) VALUES ('sPV','cPV','PineValley','SNOW-PV',1,1)").run();
  await d.prepare("INSERT OR REPLACE INTO client_locations (id,client_id,display_name,site_code,is_default,active) VALUES ('sPVstray','cPV','Stray FW','SNOW-FWX',0,1)").run(); // 0 orders → dropped
  await d.prepare("INSERT OR REPLACE INTO client_locations (id,client_id,display_name,site_code,is_default,active) VALUES ('sFW','cFW','FW','SNOW-FW',1,1)").run();
  await d.prepare("INSERT OR REPLACE INTO client_locations (id,client_id,display_name,site_code,is_default,active) VALUES ('sMW','cMW','MoveWorks','SNOW-MW',1,1)").run();
  // Orders: cPV 2 (1 tagged sPV + 1 untagged), cFW 3 (1 tagged sFW + 2 untagged), cMW 1 (tagged sMW).
  await d.prepare("INSERT OR REPLACE INTO orders (id,client_id,status,location_id,created_by,created_at) VALUES ('opv1','cPV','APPROVED','sPV','u','2026-12-01')").run();
  await d.prepare("INSERT OR REPLACE INTO orders (id,client_id,status,location_id,created_by,created_at) VALUES ('opv2','cPV','APPROVED',NULL,'u','2026-12-01')").run();
  await d.prepare("INSERT OR REPLACE INTO orders (id,client_id,status,location_id,created_by,created_at) VALUES ('ofw1','cFW','APPROVED','sFW','u','2026-12-01')").run();
  await d.prepare("INSERT OR REPLACE INTO orders (id,client_id,status,location_id,created_by,created_at) VALUES ('ofw2','cFW','APPROVED',NULL,'u','2026-12-01')").run();
  await d.prepare("INSERT OR REPLACE INTO orders (id,client_id,status,location_id,created_by,created_at) VALUES ('ofw3','cFW','APPROVED',NULL,'u','2026-12-01')").run();
  await d.prepare("INSERT OR REPLACE INTO orders (id,client_id,status,location_id,created_by,created_at) VALUES ('omw1','cMW','APPROVED','sMW','u','2026-12-01')").run();
  await d.prepare("INSERT OR REPLACE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('uFWc','fwc@sp.test','SEED:pw','client_admin','FWc','ServiceNow FW','FC',1,'cFW')").run();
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
  await d.prepare("ALTER TABLE orders ADD COLUMN location_id TEXT").run().catch(() => {});
  await d.prepare("ALTER TABLE clients ADD COLUMN legal_name TEXT").run().catch(() => {});
  await d.prepare("ALTER TABLE clients ADD COLUMN display_name TEXT").run().catch(() => {});
  await d.prepare("ALTER TABLE clients ADD COLUMN gstin TEXT").run().catch(() => {});
  await d.prepare("CREATE TABLE IF NOT EXISTS client_locations ( id TEXT PRIMARY KEY, client_id TEXT NOT NULL, display_name TEXT NOT NULL, site_code TEXT, is_default INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT DEFAULT (datetime('now')) )").run();
  await d.prepare("ALTER TABLE client_locations ADD COLUMN site_code TEXT").run().catch(() => {});
  // The production UNIQUE index that the collision test (and the real bug) depends on.
  await d.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_client_locations_disp ON client_locations (client_id, display_name)").run().catch(() => {});
  await d.prepare("CREATE TABLE IF NOT EXISTS billing_entities ( id TEXT PRIMARY KEY, client_id TEXT NOT NULL, legal_name TEXT NOT NULL, gstin TEXT, address TEXT, zoho_contact_id TEXT, is_default INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_by TEXT, created_at TEXT DEFAULT (datetime('now')) )").run();
  await d.prepare("CREATE TABLE IF NOT EXISTS consolidation_log ( id TEXT PRIMARY KEY, survivor_id TEXT NOT NULL, members TEXT, snapshot TEXT, reason TEXT, created_by TEXT, created_at TEXT DEFAULT (datetime('now')), undone_at TEXT )").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('uCO','co@sp.test','SEED:pw','super_admin','CO','SP','CO',1,NULL)").run();
  await d.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,role,name,org,initials,active,client_id) VALUES ('uCOc','coc@sp.test','SEED:pw','client_admin','COc','x','CC',1,'cPV')").run();
  superTok = await login("co@sp.test", "pw");
  clientTok = await login("coc@sp.test", "pw");
  await seed();
});

describe("consolidate — preview (dry run)", () => {
  it("plans each record folding into its primary site, resolving untagged", async () => {
    await seed();
    const r = await (await preview({ survivor_id: "cPV", member_ids: ["cPV", "cFW", "cMW"] }, superTok)).json() as any;
    expect(r.dry_run).toBe(true);
    expect(r.ok).toBe(true);
    expect(r.totals.orders).toBe(6);
    expect(r.totals.untagged).toBe(3);   // opv2 + ofw2 + ofw3
    expect(r.totals.retired).toBe(2);
    const fw = r.members.find((m: any) => m.id === 'cFW');
    expect(fw.primary_site_id).toBe('sFW');
    expect(fw.untagged).toBe(2);
    const pv = r.members.find((m: any) => m.id === 'cPV');
    expect(pv.drop_sites.length).toBe(1); // the stray 0-order site
  });

  it("is forbidden to a client role", async () => {
    const res = await preview({ survivor_id: "cPV", member_ids: ["cPV", "cFW"] }, clientTok);
    expect(res.status).toBe(403);
  });
});

describe("consolidate — execute + undo", () => {
  it("folds records into one client, re-points orders & sites, then undoes", async () => {
    await seed();
    const ex = await (await execute({ survivor_id: "cPV", member_ids: ["cPV", "cFW", "cMW"], survivor_display: "ServiceNow", site_names: { sFW: "FW Tower", sMW: "MoveWorks HQ" }, reason: "same GSTIN" }, superTok)).json() as any;
    expect(ex.ok).toBe(true);
    expect(ex.orders_moved).toBeGreaterThan(0);
    // All 6 orders now under cPV, none untagged.
    const under = await db().prepare("SELECT COUNT(*) n FROM orders WHERE client_id='cPV'").first() as any;
    expect(under.n).toBe(6);
    const untag = await db().prepare("SELECT COUNT(*) n FROM orders WHERE client_id='cPV' AND (location_id IS NULL OR location_id='')").first() as any;
    expect(untag.n).toBe(0);
    // FW/MW sites re-parented under cPV; stray dropped.
    const sFW = await db().prepare("SELECT client_id FROM client_locations WHERE id='sFW'").first() as any;
    expect(sFW.client_id).toBe('cPV');
    const stray = await db().prepare("SELECT active FROM client_locations WHERE id='sPVstray'").first() as any;
    expect(stray.active).toBe(0);
    // The Sites editor list must hide the deactivated stray (the user's "(removed) …" clutter).
    const locs = await (await SELF.fetch(`${BASE}/api/clients/cPV/locations`, { headers: hdr(superTok) })).json() as any;
    const locIds = (locs.locations || []).map((l: any) => l.id);
    expect(locIds).not.toContain('sPVstray');
    expect((locs.locations || []).every((l: any) => Number(l.active) === 1)).toBe(true);
    // Non-survivors retired; FW's user moved.
    const fwActive = await db().prepare("SELECT active FROM clients WHERE id='cFW'").first() as any;
    expect(fwActive.active).toBe(0);
    const fwUser = await db().prepare("SELECT client_id FROM users WHERE id='uFWc'").first() as any;
    expect(fwUser.client_id).toBe('cPV');
    const disp = await db().prepare("SELECT display_name FROM clients WHERE id='cPV'").first() as any;
    expect(disp.display_name).toBe('ServiceNow');
    // Each site name assigned during consolidation.
    const fwName = await db().prepare("SELECT display_name FROM client_locations WHERE id='sFW'").first() as any;
    expect(fwName.display_name).toBe('FW Tower');

    // Undo restores the three records.
    const un = await (await post(`/api/admin/consolidate-client/undo/${ex.log_id}`, {}, superTok)).json() as any;
    expect(un.ok).toBe(true);
    const fwBack = await db().prepare("SELECT active FROM clients WHERE id='cFW'").first() as any;
    expect(fwBack.active).toBe(1);
    const ofw1 = await db().prepare("SELECT client_id FROM orders WHERE id='ofw1'").first() as any;
    expect(ofw1.client_id).toBe('cFW');
    const sFWback = await db().prepare("SELECT client_id FROM client_locations WHERE id='sFW'").first() as any;
    expect(sFWback.client_id).toBe('cFW');
    const fwUserBack = await db().prepare("SELECT client_id FROM users WHERE id='uFWc'").first() as any;
    expect(fwUserBack.client_id).toBe('cFW');
  });

  // Reproduces the "Consolidation failed" bug: the UNIQUE (client_id, display_name) index
  // collides when a member's kept site is re-parented under a survivor that already has a site
  // of the same name (and when an inactive stray squats that name). Must succeed, not 500.
  it("re-parents colliding site names without a UNIQUE violation", async () => {
    const d = db();
    await d.prepare("INSERT OR REPLACE INTO clients (id,name,display_name,legal_name,gstin,active) VALUES ('kA','A','Acme','Acme','99ZZZ',1)").run();
    await d.prepare("INSERT OR REPLACE INTO clients (id,name,display_name,legal_name,gstin,active) VALUES ('kB','B','Acme','Acme','99ZZZ',1)").run();
    // Survivor kA: active "HQ" + an inactive stray also named "HQ" squatting the slot.
    await d.prepare("INSERT OR REPLACE INTO client_locations (id,client_id,display_name,site_code,is_default,active) VALUES ('kAhq','kA','HQ','A-HQ',1,1)").run();
    await d.prepare("INSERT OR REPLACE INTO client_locations (id,client_id,display_name,site_code,is_default,active) VALUES ('kAdead','kA','Zombie','DUP',0,1)").run();
    // Member kB: a kept site ALSO named "HQ" (same as survivor's) → collides on re-parent.
    await d.prepare("INSERT OR REPLACE INTO client_locations (id,client_id,display_name,site_code,is_default,active) VALUES ('kBhq','kB','HQ','B-HQ',1,1)").run();
    await d.prepare("INSERT OR REPLACE INTO orders (id,client_id,status,location_id,created_by,created_at) VALUES ('oA1','kA','APPROVED','kAhq','u','2026-12-01')").run();
    await d.prepare("INSERT OR REPLACE INTO orders (id,client_id,status,location_id,created_by,created_at) VALUES ('oB1','kB','APPROVED','kBhq','u','2026-12-01')").run();

    const ex = await (await execute({ survivor_id: "kA", member_ids: ["kA", "kB"], reason: "dedupe" }, superTok)).json() as any;
    expect(ex.ok).toBe(true);
    // kB's "HQ" site is now under kA with a de-duplicated name; both orders under kA.
    const moved = await d.prepare("SELECT client_id, display_name FROM client_locations WHERE id='kBhq'").first() as any;
    expect(moved.client_id).toBe('kA');
    expect(moved.display_name).not.toBe('HQ');       // suffixed to avoid the clash
    const names = await d.prepare("SELECT COUNT(*) n FROM (SELECT display_name FROM client_locations WHERE client_id='kA' AND active=1 GROUP BY lower(display_name) HAVING COUNT(*)>1)").first() as any;
    expect(names.n).toBe(0);                          // no duplicate active names under the survivor
    const under = await d.prepare("SELECT COUNT(*) n FROM orders WHERE client_id='kA'").first() as any;
    expect(under.n).toBe(2);
    // The dropped stray ('kAdead') is now an inactive site still holding code 'DUP'. A deactivated
    // site's code must NOT block an active site from using it — the "Another site already uses the
    // code …" error the user hit when saving a site post-consolidation. PATCH must succeed (200).
    const pr = await SELF.fetch(`${BASE}/api/clients/kA/locations/kBhq`, { method: 'PATCH', headers: hdr(superTok), body: JSON.stringify({ site_code: 'DUP' }) });
    expect(pr.status).toBe(200);
  });
});
