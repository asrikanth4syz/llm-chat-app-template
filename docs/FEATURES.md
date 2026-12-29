# VistarOne SmartPantry — Feature Reference

> Reference catalogue of what the product does, organised by domain, role, and
> API surface. Generated from a full read of `src/index.ts` (the backend
> monolith, ~24.7k lines, ~485 route handlers) and the 22 `public/app.NN-*.js`
> frontend modules. Keep this in sync when adding or removing a feature.

**Product:** VistarOne SmartPantry — a multi-tenant pantry/supplies ERP for
corporate clients: ordering → fulfilment → delivery → billing → finance, with
procurement, vendor management, quotations, analytics, and a Zoho Books/Inventory
mirror.

**Live:** https://llm-chat-app-template.asrikanth.workers.dev
**Platform:** Cloudflare Workers + D1 (SQLite) + Workers AI + Workers static Assets.

---

## 1. Platform at a glance

| Layer | What / where |
|---|---|
| Backend | `src/index.ts` — one module, flat `if (path===… && method===…)` router inside `fetch()`. Entry is `src/worker.ts` (thin re-export so `workerd` sees only the default handler). |
| Frontend | SPA. `public/index.html` + `public/app.css` + 22 ordered `public/app.NN-*.js` classic scripts sharing one global scope. Name-based page dispatch via `PAGE_MAP`/`navigate()` in `app.01-core.js`. |
| Data | Cloudflare **D1** (`smart-pantry-db`), ~150 tables. Money stored as **INTEGER paise**; formatted only for display. |
| AI | Workers AI binding (`AI`) — product enrichment / paste parsing / catalogue extraction. |
| Email | MailChannels (`EMAIL_FROM=noreply@smartpantry.4syz.com`), flag-gated. |
| Integrations | **Zoho Books** (invoices/AR mirror) and **Zoho Inventory** (items + delivery challans). |
| Scheduled jobs | `SEND_CRON` 08:00 IST (reminders), `RECURRING_CRON` 09:30 IST (recurring orders), `BOOKS_SYNC_CRON` 22:30 IST (Zoho Books sync). |

---

## 2. Roles & navigation

13 roles, each mapped to one of 9 navigation sets (`ROLES[role].nav` → `NAV[navKey]`
in `app.01-core.js`). Page visibility is enforced both in the sidebar and
server-side.

| Role | Nav set | Scope |
|---|---|---|
| `super_admin` | platform | Everything, incl. Sales Analytics, admin flags, consolidation, Zoho config. |
| `ops_admin` | ops | Operations: orders, fulfilment, delivery, billing/finance, service desk, alerts. |
| `procurement_manager` | procurement | POs, vendors, inventory, consolidated report. |
| `warehouse_exec` | warehouse | Pick & Pack, due items, warehouse, inventory. |
| `delivery_manager` | delivery | Deliveries + DC billing. |
| `delivery_exec` | delivery_exec | Personal "My Deliveries" worklist only. |
| `finance_admin` | finance | DC billing, receivables, payables, reminders, reconciliation, Zoho DCs, reports. |
| `client_admin` | client | Full client surface: order, approve, My Store, reports, billing, support. |
| `site_admin` | client | Client surface scoped to assigned site(s); promotable to client_admin (flagged). |
| `client_approver` | approver | Approve orders + billing view. |
| `client_user` | client_user | Place orders, My Store, billing view. |
| `vendor_admin` | vendor | Vendor portal: POs, invoices, payments. |
| `vendor_user` | vendor_user | Vendor portal (restricted). |

**Role-aware dashboard** (`app.02`): client / vendor / delivery-exec / internal
variants rendered from the same `renderDashboard` entry.

---

## 3. Feature domains

### 3.1 Ordering (`app.03`, `app.13`, `app.18`, `app.19`, `app.21`)
- **Place Order** — search, quick reorder, catalogue browse, cart (persisted to
  localStorage **and** server `/api/cart` for cross-device).
- **Orders & Inventory hub** (`app.13`) — client-first reorder-led view over
  `/orders` + `/client-inventory` + `/inventory`.
- **Order Queue — Operator tab** (`app.18`) — client-grouped "what's my next step"
  worklist for non-technical warehouse operators.
- **Smart Paste** (`app.19`) — paste free text → AI parse + SKU match → review →
  DRAFT order. `POST /api/orders/parse-paste`, `/paste-search`, `/from-paste`.
- **Recurring Orders** (`app.21`) — plans → scheduled occurrences → generated
  (DRAFT or auto-submit) orders. `/api/recurring-plans`, `/api/recurring-occurrences`,
  `/api/recurring/run`; standing orders with skip/materialize.
- **Consolidated orders** — merge multiple orders; `POST /api/orders/consolidated`.
- Order lifecycle: `/api/orders/:id` GET/PATCH, `/transition`, `/reopen`, `/amend`,
  `/adjust-quantity`, `/amend-reject`, `/amendments`, `/reprice`, `/price-preview`,
  `/pick`, `/pick-draft`, `/index`, `/period`, `/allocations`, `/comments`,
  item-level `/items` PUT and `/items/:id/delay` PATCH.

### 3.2 Orders Hub & Pipeline (`app.04`, `app.14`)
- **Orders Hub** — one addressable-tab surface (`#orders/<tab>`) merging the live
  Queue, Pipeline board, and Due Items.
- **Pipeline / control tower** — `/api/pipeline`, `/pipeline/next-actions`,
  `/pipeline/sla`; per-order lifecycle timeline `/api/orders/:id/lifecycle`,
  `/drilldown`, `/client-view`. Projections assembled from existing history/PO/DC
  timestamps (no new data).
- **Over-Delivery Audit** — `/api/reports/over-delivery-audit` (+ `/repair`).

### 3.3 Fulfilment, Warehouse & Delivery (`app.07`, `app.08`, `app.12`, `app.10`)
- **Pick & Pack / Fulfilment & Reconciliation** (`app.12`) — Order-vs-Delivery,
  picklists (`/api/orders/picklist`, `/items-summary`), consolidated due.
- **Warehouse** — bin locations (`/api/bin-locations`), stock movements/transfers
  (`/api/stock-movements`, `/api/stock-transfers`), GRN (`/api/grn`), warehouses
  (`/api/warehouses`).
- **Delivery Challans (DCs)** — full lifecycle: create ad-hoc, bill, deliver,
  correct, void-delivered (flagged), dispatch, reassign, cancel, POD + scan + voice
  uploads, returns. `/api/delivery-challans/*`. **DC number series** per FY
  (`/api/dc-series`). **Bill-To/Ship-To split** + dispatch snapshot.
- **Delivery routes & calendar** — `/api/delivery-routes`, `/api/dc-routes`,
  `/api/delivery-calendar/settings`, `/api/delivery/today`; month planner + agenda
  + reschedule-in-place (`app.10`).
- **Delivery Executive** personal dashboard (`app.08`) — own DCs, deliver decision.
- **Porter expenses** — `/api/porter-expenses`.
- **Returns** — `/api/returns`, `/api/delivery-returns`, DC `/return`.

### 3.4 Procurement & Vendors (`app.06`, `app.11`)
- **Purchase Orders** — `/api/purchase-orders`, from-demand sourcing
  (`/from-demand`, `/api/sourcing/preview`), per-PO receivable/invoice/debit-note,
  approval threshold (`/api/po-approval-threshold`), PO templates.
- **Vendors** — CRUD + paged list, documents, products, feedback
  (`/api/vendors/:id/feedback`).
- **Vendor Portal** (`app.11`) — vendor-facing POs, invoices, payments.
- **DC Manager / Consolidated POs** — ops surfaces for procurement rollups.

### 3.5 Clients, Sites & Access (`app.08`, admin)
- **Clients** — CRUD, locations, rename, budgets, catalog assignment, Zoho contact
  linkage (`/api/clients/*`, `/api/zoho-contacts`).
- **Multi-site** (flagged `multisite`) — sites overview, per-site user/approver
  assignment, site-access review, order site-audit + retag
  (`/api/clients/:id/sites-overview`, `/site-access-review`, `/access-config`,
  `/orders-site-audit`, `/retag-orders`; `/api/sites/:id/approver|users|prices|catalog|billing-entity`).
- **Site-aware pricing** — single resolver + per-site price overrides &
  include/exclude catalogue (flagged `site-catalog`).
- **Site Admin ↔ Client Admin promotion** (flagged) — `/api/users/:id/client-admin-role`,
  `role_promotions`.
- **Budgets & client POs** — per-location budgets with revise/approve/reject +
  history, client PO ledger & amendments (`/api/locations/:id/budget*`,
  `/api/locations/:id/pos`, `/api/client-pos/:id/amend`, `/api/budget-po/reports`).
- **Approval chains & rules** — `/api/approval-rules`, `/api/approval-chains`,
  `/api/approval-chain-instances/:id/act`.
- **Service Desk / Tickets** — `/api/tickets` + comments.
- **Client store inventory** (Feature 25) — `/api/client-inventory` sync/consume/
  consumption.
- **Client consolidation** (maker-checker) — preview/execute/undo + grouping wizard
  (`/api/admin/consolidate-client/*`, `/api/admin/grouping/*`), flagged `grouping`.

### 3.6 Billing & Invoice Tracker (`app.05`, `app.22`)
- **Billing** — overview, control tower, closures (+ reopen) & closure-config,
  client invoices, generate, unbilled/periods, per-client config, no-billing marks.
  `/api/billing/*`.
- **Invoice Tracker** (`app.22`) — record externally-issued invoices against
  unbilled DCs; categories (Pantry/Newspaper/Milk/HK/Stationary/Gifting/Other);
  record/verify/reverse/hold/unhold/cancel, documents, submission tracking,
  add-DCs, reassign. Finance/Ops only.
- **Billing entities** (flagged `billing-entities`) — central vs separate billing
  per client; `/api/clients/:id/billing-entities`, `/billing-mode`,
  `/api/sites/:id/billing-entity`.
- **GST/HSN** — fixed slabs (0/5/12/18/28/40%) driven by HSN code
  (`/api/hsn-gst`, `/api/hsn-gst-rates`, `/api/inventory/recalc-gst`, `/assign-hsn`).

### 3.7 Finance — AR/AP (`app.16`)
Read views over the Zoho Books mirror; money in integer paise.
- **Receivables (AR)** — invoices, summary, by-customer, per-client ledger/
  reconcile, email statement, hold. `/api/finance/ar/*`.
- **Payables (AP)** — bills, summary, by-vendor. `/api/finance/ap/*`.
- **Reconciliation** — run / exceptions / resolve. `/api/finance/reconcile/*`.
- **Finance dashboard, KPIs, status/settings**.
- **Payment reminders & dunning** — rules, runs, followups-due, preview,
  send-followup, run (`/api/finance/reminders/*`); dunning rules/events/run
  (`/api/dunning-*`). Client statement, My Invoices/My Statement surfaces.
- **Zoho Books ops** — resync, backfill-tax, counts, prune, find, use-secret, test
  (`/api/finance/books/*`, `/api/finance/zoho/*`).

### 3.8 Sales Analytics (`app.17`) — **super_admin only**
Built on the invoice mirror; every endpoint gated server-side.
`/api/analytics/sales/overview|details|details/breakdown|details/invoices|matrix|
waterfall|health|retention|by-rep|by-region`, gifting config, billing-exceptions,
per-client 360, sales reps & client assignments (`/api/analytics/reps`,
`/assignments`, `/client-assignment`).

### 3.9 Reports & BI (`app.09`)
~28 report endpoints: spend, fulfilment, order-vs-delivery, brand procurement/
shortfall, due items/ageing, dc-per-order, dc-reconciliation, over-delivery,
pending-supply, client fulfilment/summary/consumption/spend, procurement-forecast,
consolidated orders/due, order-consolidation (+drill), category-breakdown,
exec-summary, tower-radar, sku-challans, drill, plus generic `/api/reports/:key`.
CSV export throughout. Executive BI + Consolidated Report + SLA dashboard.

### 3.10 Quotations (`app.20`) — entitlement-gated
Nav tile + `quotations` page appear only when `/api/quotes/access` reports enabled.
Quote CRUD + immutable versions, calc, submit/approve/reject/send/accept/lost/
revise/convert, document, today/bell/pipeline, followups + reminder snooze.
Admin surface `quote_admin` (super/ops) configures entitlement & settings
(`/api/admin/quote-access`, `/quote-settings`).

### 3.11 Product Intelligence & Catalogue (`app.15`)
- Internal: verification queue, product enrichment, AI extract
  (`/api/catalog/products/:id/enrich|ai/extract`, `/api/verification/queue`,
  `/api/claims/:id/approve|reject|request-evidence|evidence`).
- Client: browse approved catalogue + product detail with badges.
- Brands & collections (`/api/brands`, `/api/collections`).

### 3.12 Gifting
Dedicated gifting-order pipeline: orders, per-item vendor/order/receive/costs/
branding/sample(s)/advance, dispatch + track-link; public `/gift-approve/:token`
and `/gift-track/:token` pages. Gifting sales tab in analytics (configurable
prefix/FY).

### 3.13 Admin, Settings & Platform
- **Users & Roles** (`app.10`) — `/api/users`, revoke-sessions, per-user sites, 2FA.
- **Settings / branding / templates / zones / staff / CSV import**
  (`/api/settings`, `/branding`, `/order-templates`, `/po-templates`, `/api/zones`,
  `/api/staff`, `/api/import/*`, `/api/import-jobs`).
- **Feature flags** (super-admin, `/api/admin/*-flag`): `multisite`, `mfa`,
  `grouping`, `delivered-dc`, `client-admin-promotion`, `site-catalog`,
  `billing-entities`, plus `site-visibility` policy.
- **Audit** — `/api/audit-logs`, `/api/admin/audit-verify`.
- **Search** — global `/api/search`.
- **Lead capture** — public `POST /api/contact` ("Book a demo"), admin GET.
- **Notifications / alerts / nav badges** — `/api/notifications`, `/api/alerts`,
  `/api/nav-badges`.

---

## 4. Integrations

| Integration | Direction | Routes |
|---|---|---|
| **Zoho Books** | Pull invoices → AR mirror; webhook | `/api/integrations/zoho/webhook`, `/api/integrations/zoho-books/sync`, `/api/finance/books/*` |
| **Zoho Inventory** | Items + delivery challans sync/merge/reconcile; webhook | `/api/integrations/zoho-inventory/*` (status/toggle/sync/connect/merge/name-match/duplicates/DC register) |
| **MailChannels** | Outbound email (reminders, statements, gifting) | flag `MAILCHANNELS_ENABLED`, `/api/admin/test-email` |
| **Workers AI** | Paste parsing, product enrichment, extraction | binding `AI` |

---

## 5. Security model

- **Auth:** JWT bearer (`verifyJWT`), `/api/auth/login`, `/me`, OTP send/verify,
  `logout-all`. Login throttle table.
- **RBAC helpers:** `requireUser`, `requireBilling`, `requireBillingManager`,
  `requireBillingWrite`, `requireQuoteAccess`, `requireQuoteAdmin`,
  `canAccessTicket`, plus per-handler role checks.
- **Step-up (MFA):** `requireStepUp` guards ~26 sensitive actions
  (`/api/auth/step-up`); data-mutating admin/finance operations require a fresh
  step-up.
- **Secrets:** Worker secrets (Zoho tokens, JWT secret, etc.) are set via
  `wrangler secret` / dashboard — **not** readable or writable from app code or by
  Claude. Production D1 writes happen only through the authenticated app.
- **Transport:** `withSecurityHeaders` wraps every response; CORS handled
  centrally; CSP is strict (no inline JS on the frontend — see SKILL.md).

---

## 6. Scheduled jobs (cron)

| Cron (UTC) | IST | Job |
|---|---|---|
| `30 2 * * *` | 08:00 | `SEND_CRON` — payment reminders / dunning send. |
| `0 4 * * *` | 09:30 | `RECURRING_CRON` — generate due recurring orders. |
| `30 17 * * *` | 22:30 | `BOOKS_SYNC_CRON` — Zoho Books nightly sync. |

Cron literals in `src/index.ts` must stay byte-identical to the `wrangler.jsonc`
triggers — `scheduled()` branches on the literal string.

---

## 7. Frontend module map

| Module | Domain |
|---|---|
| app.01-core | State, API client, router (`PAGE_MAP`/`navigate`), nav, modals, toasts, event delegation, boot. |
| app.02-dashboard | Role-aware dashboards. |
| app.03-ordering | Place Order / cart / My Sites / My Inventory. |
| app.04-orders-delivery | Orders Hub (Queue/Pipeline/Due tabs), order detail. *(largest file, 353 KB)* |
| app.05-billing-inventory | DC billing, inventory, HSN→GST. |
| app.06-vendors-procurement | Vendors, procurement, DC manager. |
| app.07-warehouse-delivery | Warehouse, deliveries. |
| app.08-clients-desk-approvals | Clients, service desk, approvals, delivery-exec dashboard. |
| app.09-reports | Reports & BI, exec BI, consolidated/consumption reports. |
| app.10-calendar-users-settings | Delivery calendar, users, settings, zones. |
| app.11-vendor-portal-features | Vendor POs/invoices/payments, routes, dunning, import, templates, SLA, approval chains. |
| app.12-fulfilment-staff | Fulfilment & reconciliation, staff, porter expenses, today's schedule, consolidated. *(has a boot-time listener)* |
| app.13-orders-inventory | Unified client Orders & Inventory hub. |
| app.14-pipeline | Pipeline board, next actions, over-delivery audit. |
| app.15-catalog | Product Intelligence & brand catalogue. |
| app.16-finance | AR/AP cockpits, statements, reminders, reconciliation, finance setup. |
| app.17-sales-analytics | Sales analytics (super-admin). |
| app.18-order-operator | Order Queue operator tab. |
| app.19-smart-paste | Smart Paste order flow. |
| app.20-quotes | Quotations (entitlement-gated) + quote admin. |
| app.21-recurring | Recurring orders. |
| app.22-billing-tracker | Billing & invoice tracker. |

---

## 8. Key data tables (selection of ~150)

Orders/fulfilment: `orders`-era tables, `order_allocations`, `order_amendments`,
`order_comments`, `order_templates`, `standing_orders`, `dc_*`, `delivery_routes`,
`returns`, `grn_lines`, `stock_movements`, `bin_locations`, `warehouses`.
Clients/sites: `client_locations`, `client_pos`, `client_po_ledger`,
`location_budgets`, `budget_revisions`, `site_approvers`, `user_sites`,
`site_price_history`, `site_catalog_excludes`, `client_groups`, `role_promotions`.
Billing/finance: `billing_invoices`, `billing_invoice_dcs`, `billing_closures`,
`billing_entities`, `ar_invoices`, `ar_clients`, `ap_bills`, `ap_vendors`,
`fin_payments`, `fin_allocations`, `reconciliations`, `reminder_*`, `dunning_*`.
Quotes: `quotes`, `quote_lines`, `quote_versions`, `quote_approvals`,
`quote_followups`, `quote_reminders`, `quote_counters`.
Analytics: `sales_reps`, `kpi_daily`, `tower_snapshots`.
Catalogue/PI: `brands`, `collections`, `product_*`, `claims`, `verification_tasks`.
Integrations: `zoho_contacts`, `zoho_delivery_challans`, `zoho_dc_items`,
`zoho_sync_log`. Platform: `app_config`, `app_settings`, `audit_logs`,
`otp_store`, `login_throttle`.

---

_Numbers (handler/table counts) are approximate snapshots — re-derive from
`src/index.ts` when precision matters._
