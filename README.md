# VistarOne SmartPantry

A multi-tenant pantry/supplies **ERP** for corporate clients, running on
Cloudflare Workers + D1. It covers the full operational chain — ordering →
fulfilment → delivery → billing → finance — plus procurement, vendor management,
quotations, analytics, and a Zoho Books/Inventory mirror.

- **Live:** https://llm-chat-app-template.asrikanth.workers.dev
- **Feature catalogue:** [`docs/FEATURES.md`](docs/FEATURES.md)
- **Working guide / invariants:** [`.claude/skills/smartpantry/SKILL.md`](.claude/skills/smartpantry/SKILL.md)

> The repository name (`llm-chat-app-template`) and the Cloudflare Worker name are
> inherited from the original scaffold; the application is SmartPantry.

## Architecture

| Layer | What / where |
|---|---|
| Backend | `src/index.ts` — one module, a flat `if (path===… && method===…)` router (~485 handlers) inside `fetch()`. Entry is `src/worker.ts` (thin re-export). |
| Frontend | SPA: `public/index.html` + `public/app.css` + **22 ordered `public/app.NN-*.js`** classic scripts sharing one global scope. Name-based page dispatch (`PAGE_MAP`/`navigate`) in `app.01-core.js`. |
| Data | Cloudflare **D1** (`smart-pantry-db`), ~150 tables. Money stored as **INTEGER paise**. |
| AI | Workers AI binding (`AI`) — paste parsing, product enrichment, catalogue extraction. |
| Email | MailChannels (flag-gated). |
| Integrations | **Zoho Books** (AR/invoices) and **Zoho Inventory** (items + delivery challans). |
| Scheduled jobs | Reminders 08:00 IST, recurring orders 09:30 IST, Zoho Books sync 22:30 IST. |

## What it does (high level)

Ordering (incl. Smart Paste and recurring plans) · Orders Hub & pipeline control
tower · fulfilment, warehouse, delivery challans & routes · procurement & vendor
portal · clients, multi-site access & budgets · billing & invoice tracking ·
finance AR/AP with reminders & reconciliation · sales analytics · reports & BI ·
quotations · product-intelligence catalogue · gifting. 13 roles, each with a
scoped navigation set and server-side access control.

See [`docs/FEATURES.md`](docs/FEATURES.md) for the full catalogue.

## Getting started

### Prerequisites
- [Node.js](https://nodejs.org/) 18+
- [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/install-and-update/)
- A Cloudflare account with access to the `smart-pantry-db` D1 database and the
  configured Worker secrets (Zoho tokens, JWT secret, etc.)

### Install & run
```bash
npm install
npm run cf-typegen     # generate Worker type definitions
npm run dev            # local dev server (http://localhost:8787)
```
Worker secrets are set via `wrangler secret` / the Cloudflare dashboard — they are
not stored in the repo.

### Checks & tests
```bash
npx tsc --noEmit       # typecheck
npx vitest run         # full backend suite (@cloudflare/vitest-pool-workers)
npm run test:smoke     # frontend: every script parses + all delegated globals resolve
```

> **Frontend invariant:** strict CSP means **no inline JS** — every handler is a
> top-level global wired through the `dataAct`/`dataChange`/… delegation helpers in
> `app.01-core.js`, and the smoke test enforces that every target resolves. The 22
> modules share one global scope and are loaded in a fixed order; do not reorder or
> lazy-load them without preserving that order. See the skill doc for the full set
> of invariants.

### Deploy
Deployment is a fast-forward of `main` to the reviewed dev-branch commit; CI
(`.github/workflows/deploy.yml`) runs typecheck → tests → stamps every `?v=` asset
token to the commit sha → `wrangler deploy`. See
[`.claude/skills/smartpantry/SKILL.md`](.claude/skills/smartpantry/SKILL.md) for the
exact flow and rollback procedure.

## Project structure

```
/
├── public/                     # SPA — index.html, app.css, app.NN-*.js modules, _headers
├── src/
│   ├── worker.ts               # Worker entrypoint (re-exports index)
│   └── index.ts                # Backend: router + all handlers
├── test/                       # vitest suite + smoke.mjs
├── docs/FEATURES.md            # Feature reference
├── .claude/skills/smartpantry/ # Working guide / invariants
├── wrangler.jsonc              # Worker config (D1, AI, assets, cron triggers)
└── README.md
```

## Resources
- [Cloudflare Workers](https://developers.cloudflare.com/workers/)
- [Cloudflare D1](https://developers.cloudflare.com/d1/)
- [Workers AI](https://developers.cloudflare.com/workers-ai/)
