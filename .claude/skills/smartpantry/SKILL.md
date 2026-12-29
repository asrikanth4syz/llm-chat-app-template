---
name: smartpantry
description: Work on the VistarOne SmartPantry ERP in this repo (Cloudflare Workers + D1 backend in src/index.ts, the 22-module public/app.NN-*.js SPA, deploy flow, tests, and the non-negotiable invariants). Load before editing backend routes, frontend modules, index.html/_headers, or deploying. Triggers — "add an endpoint", "new page/tab", "fix the SPA", "deploy", "why did the app break", anything touching src/index.ts or public/.
---

# SmartPantry — codebase working guide

VistarOne SmartPantry is a multi-tenant pantry/supplies ERP. See
`docs/FEATURES.md` for the full feature catalogue; this skill is **how to work on
it safely**.

- **Backend:** `src/index.ts` — one ~24.7k-line module, flat router. Entry is
  `src/worker.ts` (thin re-export; keep the entry's exports to just the default
  handler or `workerd` aborts).
- **Frontend:** `public/index.html` + `public/app.css` + **22 ordered
  `public/app.NN-*.js` classic scripts** sharing ONE global scope, loaded in
  document order. Plus three `type="module"` helpers (mo-status, order-recon,
  client-order).
- **Data:** Cloudflare **D1** (`smart-pantry-db`), ~150 tables. **Money is INTEGER
  paise** everywhere; divide by 100 for display only.
- **Live:** https://llm-chat-app-template.asrikanth.workers.dev

---

## Non-negotiable invariants

1. **No inline JS on the frontend (strict CSP).** Every handler is a top-level
   global wired through delegation helpers in `app.01-core.js`:
   `dataAct(fn,...args)`, `dataActEl`, `dataChange/dataChangeVal/dataChangeEl`,
   `dataInput/dataInputVal/dataInputEl`, `dataEnter`, `dataBlur`,
   `data-keydown`. Dispatch resolves `window[name]` at **event time**; page
   render fns resolve `window[PAGE_MAP[page]]` at **nav time**. So a handler/render
   fn must be a real global (a `function foo(){}` or `window.foo = …` at module top
   level). Never write `onclick="…"`.

2. **The smoke test is the gate for anything frontend.** `npm run test:smoke`
   loads every `<script src>` from `index.html` in document order in one shared
   global scope (DOM/fetch stubbed) and asserts: every script parses & runs its top
   level with **zero errors** (catches missing/duplicate declarations and wrong
   load order), the core globals exist, and a render fn works. **Every `dataAct`
   target must resolve to a real global** — the smoke test enforces it. Run it
   before pushing any `public/` change.

3. **Shared global scope = load order matters.** All 22 modules execute in order
   into one scope. A module's top-level *statements* (not hoisted function decls)
   may depend on globals defined by an earlier module. **Do not lazy-load or
   reorder these scripts** without proving load order is preserved — doing so broke
   production (post-login render failed) because out-of-order execution hit an
   undefined cross-module global. If you attempt code-splitting again: keep the
   fixed order, test a **logged-in** session (the smoke test only covers pre-login
   boot), and ship behind an instant-rollback flag.

4. **D1 bound-parameter cap (~100).** Chunk any `IN (…)` list (use ~80). There are
   helpers like `userSitesMap` that already chunk — follow that pattern. A 500 from
   "too many SQL variables" means an unchunked list.

5. **Money = integer paise.** Store/compute in paise; format for display only.
   Never persist floats for money.

6. **Secrets & prod data are off-limits to code/Claude.** Worker secrets (Zoho
   tokens, JWT secret) are set via `wrangler secret`/dashboard — not readable or
   writable here. Production D1 writes happen only through the authenticated app;
   data edits (renames, role changes) need the user's super-admin session + step-up.

7. **CI stamps `?v=` on every deploy.** `.github/workflows/deploy.yml` rewrites
   every `?v=` token in `public/index.html` to the commit sha. This is why
   `public/_headers` can cache `/*.js` and `/*.css` as `immutable` while
   `/`, `/index.html`, `/version.json` stay `no-cache`. New assets referenced from
   index.html should carry a `?v=…` token so they get stamped.

8. **No model identifiers** in commits, PRs, code, or any repo artifact.

---

## Where things live

- **Add/modify an API route:** edit the flat router inside `fetch()` in
  `src/index.ts` (search `const route = async`). Order matters — **specific paths
  before wildcard `/:id` regex routes**. Pattern:
  `if (path==="/api/x" && method==="POST") return handleX(request,env);` or
  `if (path.match(/^\/api\/x\/[^/]+$/) && method==="GET") return handleX(request,env,path);`
  Add the `handleX` fn nearby. Gate with the right `require*` helper and, for
  sensitive writes, `requireStepUp`.
- **Add a page/tab (frontend):** add the render fn as a global in the right
  `app.NN` module, register it in `PAGE_MAP` (app.01-core.js), add the nav item in
  the relevant `NAV[...]` set, and ensure `canAccessPage`/role gating. Hubs use
  `registerHub(page, switchFn)` + hash routing (`#page/tab`).
- **Feature flag:** add a `handleXFlag` (GET/PUT) under `/api/admin/*-flag`, read
  it where needed, gate the UI. Existing flags: multisite, mfa, grouping,
  delivered-dc, client-admin-promotion, site-catalog, billing-entities,
  site-visibility.
- **Schema:** tables are created with `CREATE TABLE IF NOT EXISTS …` and
  self-healing `ensure*Schema(env)` guards (e.g. `ensurePiSchema`, `ensureArSchema`)
  awaited before the first handler of a domain on a cold isolate. Follow that
  pattern for new table groups.

---

## Build, test, deploy

```bash
npx tsc --noEmit        # typecheck (backend)
npx vitest run          # full backend suite (~1176 tests, @cloudflare/vitest-pool-workers)
npm run test:smoke      # frontend: scripts parse + globals resolve (REQUIRED for public/ changes)
node --check public/app.NN-*.js   # quick JS syntax check
```

Benign test noise to ignore: `"Can't read from request stream after response has
been sent."` and a D1 "internal error" retry in some `beforeAll`.

**Deploy = fast-forward `main` to the dev-branch commit:**
1. Commit on the dev branch `claude/phase-2-consolidation-34ggxj` with the required
   trailer, push with `git push -u origin <branch>`.
2. Deploy: `git push origin <full-sha>:main 2>&1 | tail -3`. CI then runs
   tsc → vitest → `?v=` stamp → `wrangler deploy`.
3. The `<sha>:main` push is blocked by the auto-mode classifier and must be the
   **last tool call** of the turn so the user is prompted; they grant the **exact**
   command string (exact sha). Use the real full sha (`git rev-parse HEAD`), not a
   guess.
4. Watch CI: `gh api repos/asrikanth4syz/llm-chat-app-template/commits/<sha>/check-runs`
   — wait for `deploy: completed/success`. Verify live with `curl`.

**Rollback:** `git revert <sha>` on the dev branch, then deploy the revert commit
forward to `main` (a clean fast-forward — don't rewind/force-push `main`).

---

## Verifying the live app

- No login creds are available to this session — Playwright/`curl` can only check
  the **pre-login** shell and static asset headers. The smoke test likewise only
  covers boot. A change to post-login behaviour needs the **user** to confirm in
  their browser, or the exact console error if it breaks.
- Playwright + Chromium + ffmpeg are pre-installed; `chromium.launch()` needs no
  options. jsdelivr and Google Fonts are blocked server-side (proxy 403) — expect
  and filter that noise in headless checks.

---

## Gotchas learned the hard way

- **Lazy-loading the SPA modules is NOT viable without a refactor** (proven Dec 2026,
  twice). The 22 modules are a dense **bidirectional dependency mesh**, not a layered
  DAG: there is no self-contained subset to load first.
  - `h()` — the HTML-escape helper used ~30× in **core** (`buildNav`, `statusBadge`,
    `pageHeader`, `tileHtml`) — is defined in **`app.03-ordering.js`**, so core-alone
    throws `h is not defined` at boot.
  - The default page **dashboard (`app.02`)** calls into `app.08`, `app.09`, `app.14`,
    `app.16`, `app.17` at render time (all higher-index), so even "prefix" loading
    (load 02…N in order) can't avoid pulling essentially everything on the first paint.
  - The boot entry point (`DOMContentLoaded → tryAutoLogin()`) also lived in a feature
    module (`app.12`), not core.
  - A differential harness (every module prefix must execute cleanly + boot each role
    and navigate every page, lazy vs fully-eager) is the right gate — it caught both
    the top-level-order break and the render-time `h` break. Pre-login smoke alone does
    **not** catch these; you must test a **logged-in** session.
  - Prerequisite before any future attempt: extract a shared **foundation layer**
    (pure helpers like `h`/formatters, the boot trigger, and the cross-module render
    entry points) into core so a real dependency DAG exists. Until then: keep all 22
    scripts eager + `defer`d (the shipped state). `defer` already makes them
    non-blocking; the only unachieved win is skipping unused modules, which the mesh
    prevents safely.
- **README.md is the stale upstream template** ("LLM Chat Application Template") —
  not SmartPantry. Use `docs/FEATURES.md` as the real overview; consider replacing
  the README.
- **`app.04-orders-delivery.js` is 353 KB** — the heaviest module; be careful
  editing.
- Cron literals in `src/index.ts` must match `wrangler.jsonc` triggers byte-for-byte.
