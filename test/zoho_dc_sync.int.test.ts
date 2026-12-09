// Resumable Delivery-Challan header crawl. The old crawl re-paged from 1 every run
// and silently dropped everything past MAX_PAGES_PER_RUN (10k), so a large org was
// permanently under-mirrored. The crawl now: (1) a newest-first HEAD pass so recent
// challans are always current, and (2) a resumable ascending BACKFILL driven by a
// persisted page cursor, so the whole back catalogue converges over runs — on reaching
// the end the cursor resets to 1 and a completion time is stamped. Exercised with an
// injected fetch (no live Zoho).
import { env } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";
import { zohoDCSyncHeaders } from "../src/index";

const db = () => env.DB as D1Database;
function zohoEnv() {
  return { ...(env as Record<string, unknown>), ZOHO_CLIENT_ID: "cid", ZOHO_CLIENT_SECRET: "sec", ZOHO_REFRESH_TOKEN: "ref", ZOHO_INVENTORY_ORG_ID: "org", ZOHO_DC: "in" } as unknown as typeof env;
}
const newResult = () => ({ status: "ok", mirrored: 0, reported_total: 0, detailed_now: 0, pending: 0, failed: 0, errors: [] as string[] });
const getCfg = async (k: string) => ((await db().prepare("SELECT value FROM app_config WHERE key=?").bind(k).first() as { value?: string } | null)?.value ?? null);
const setCfg = (k: string, v: string) => db().prepare("INSERT INTO app_config (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(k, v).run();

// A finite Zoho list stand-in: `total` challans, 200/page, same underlying ids under
// either sort order (ascending created_time vs descending date), so re-fetches dedupe.
// Records every (page, sort_order) requested.
function mockList(total: number) {
  const calls: { page: number; order: string | null }[] = [];
  const impl = (async (url: string | URL) => {
    const u = typeof url === "string" ? url : url.toString();
    if (u.includes("/oauth/v2/token")) return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
    const q = new URL(u).searchParams;
    const page = parseInt(q.get("page") || "1", 10);
    const order = q.get("sort_order");
    calls.push({ page, order });
    const per = 200, start = (page - 1) * per;
    const items: Record<string, unknown>[] = [];
    for (let i = start; i < Math.min(start + per, total); i++) {
      const idx = order === "D" ? total - 1 - i : i; // same DC, either direction
      items.push({ deliverychallan_id: `dc${idx}`, deliverychallan_number: `DC-${idx}`, date: "2026-11-01", customer_id: "C1", customer_name: "Acme", invoiced_status: "not_invoiced", total: 100, last_modified_time: "2026-11-01T00:00:00Z" });
    }
    return new Response(JSON.stringify({ deliverychallans: items, page_context: { has_more_page: start + per < total, total } }), { status: 200 });
  }) as unknown as typeof fetch;
  return { impl, calls };
}
// An endless list (2 rows/page, always has_more_page) to exercise the per-run page cap.
function mockEndless() {
  const calls: { page: number; order: string | null }[] = [];
  const impl = (async (url: string | URL) => {
    const u = typeof url === "string" ? url : url.toString();
    if (u.includes("/oauth/v2/token")) return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
    const q = new URL(u).searchParams;
    const page = parseInt(q.get("page") || "1", 10);
    const order = q.get("sort_order");
    calls.push({ page, order });
    const items = [0, 1].map((j) => ({ deliverychallan_id: `${order}${page}_${j}`, deliverychallan_number: `X${page}_${j}`, date: "2026-11-01", customer_id: "C1", customer_name: "Acme", invoiced_status: "not_invoiced", total: 1, last_modified_time: "2026-11-01T00:00:00Z" }));
    return new Response(JSON.stringify({ deliverychallans: items, page_context: { has_more_page: true, total: 999999 } }), { status: 200 });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

beforeAll(async () => {
  const d = db();
  await d.prepare("CREATE TABLE IF NOT EXISTS app_config (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT, updated_by TEXT)").run().catch(() => {});
  await d.prepare(
    `CREATE TABLE IF NOT EXISTS zoho_delivery_challans ( zoho_dc_id TEXT PRIMARY KEY, dc_number TEXT, dc_date TEXT, ym TEXT,
       customer_id TEXT, customer_name TEXT, line_count INTEGER DEFAULT 0, qty_count REAL DEFAULT 0, invoiced_status TEXT,
       invoice_numbers TEXT DEFAULT '[]', total REAL DEFAULT 0, currency_code TEXT, zoho_modified TEXT, synced_at TEXT,
       detail_ok INTEGER DEFAULT 0, category TEXT )`
  ).run().catch(() => {});
});

describe("Zoho DC header crawl — resumable + fresh head", () => {
  it("mirrors the whole catalogue, pulls newest-first head + ascending backfill, resets cursor + stamps complete", async () => {
    await db().prepare("DELETE FROM zoho_delivery_challans").run();
    await setCfg("zoho_dc_sync_page", "1");
    await db().prepare("DELETE FROM app_config WHERE key='zoho_dc_headers_complete_at'").run();
    const { impl, calls } = mockList(450); // 3 pages
    const r = newResult();
    await zohoDCSyncHeaders(zohoEnv(), impl, Math.floor(Date.now() / 1000), r as any);
    // Every challan mirrored (head + backfill cover the same ids; upsert dedupes).
    const n = await db().prepare("SELECT COUNT(*) AS n FROM zoho_delivery_challans").first() as { n: number };
    expect(n.n).toBe(450);
    expect(r.reported_total).toBe(450);
    // Head pass requested newest-first (descending); backfill requested ascending.
    expect(calls.some((c) => c.order === "D" && c.page === 1)).toBe(true);
    expect(calls.some((c) => c.order === "A" && c.page === 1)).toBe(true);
    // Reached the end → cursor reset to 1 and completion stamped.
    expect(await getCfg("zoho_dc_sync_page")).toBe("1");
    expect(await getCfg("zoho_dc_headers_complete_at")).toBeTruthy();
  });

  it("resumes the ascending backfill from the persisted cursor", async () => {
    await setCfg("zoho_dc_sync_page", "2");
    const { impl, calls } = mockList(450);
    const r = newResult();
    await zohoDCSyncHeaders(zohoEnv(), impl, Math.floor(Date.now() / 1000), r as any);
    // The first ascending (backfill) page requested is the persisted cursor, not page 1.
    const firstAsc = calls.find((c) => c.order === "A");
    expect(firstAsc?.page).toBe(2);
    // Still reaches the end this run → cursor resets.
    expect(await getCfg("zoho_dc_sync_page")).toBe("1");
  });

  it("carries the cursor forward (no silent drop) when a run hits the per-run page cap", async () => {
    await setCfg("zoho_dc_sync_page", "1");
    await db().prepare("DELETE FROM app_config WHERE key='zoho_dc_headers_complete_at'").run();
    const { impl, calls } = mockEndless();
    const r = newResult();
    await zohoDCSyncHeaders(zohoEnv(), impl, Math.floor(Date.now() / 1000), r as any);
    // Backfill ran the full per-run budget (50 ascending pages 1..50) and advanced the cursor.
    const ascPages = calls.filter((c) => c.order === "A").map((c) => c.page);
    expect(Math.max(...ascPages)).toBe(50);
    expect(await getCfg("zoho_dc_sync_page")).toBe("51"); // resumes here next run
    expect(await getCfg("zoho_dc_headers_complete_at")).toBeNull(); // not complete
    expect(r.errors.some((e) => /catching up/i.test(e))).toBe(true);
  });
});
