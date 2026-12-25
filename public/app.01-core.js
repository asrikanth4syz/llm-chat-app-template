/* ============================================================
   VistarOne — Full Production SPA
   ============================================================ */

// ── State ──────────────────────────────────────────────────
const APP = { user: null, page: 'dashboard', cart: [], charts: {}, token: null };

// Persist the cart across reloads (localStorage) AND across devices (server).
// Called after every cart change, plus a backstop on tab hide/close.
function persistCart() {
  try {
    localStorage.setItem('sp_cart', JSON.stringify(APP.cart || []));
    localStorage.setItem('sp_cart_ts', String(Date.now()));
  } catch (_) {}
  scheduleCartSync();
}
let _cartSyncTimer = null;
function scheduleCartSync() {
  if (!APP.token) return;
  clearTimeout(_cartSyncTimer);
  _cartSyncTimer = setTimeout(saveCartToServer, 700);
}
// Silent (toast-free) server save of the current cart.
async function saveCartToServer() {
  if (!APP.token) return;
  try {
    await fetch('/api/cart', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + APP.token },
      body: JSON.stringify({ items: APP.cart || [] }),
    });
  } catch (_) {}
}
// On load, reconcile the local cart with the server's saved draft cart. The most
// recently changed side wins (timestamp compare) so the cart follows the user to
// another device without clobbering a newer local cart.
async function loadServerCart() {
  if (!APP.token) return;
  try {
    const res = await fetch('/api/cart', { headers: { 'Authorization': 'Bearer ' + APP.token } });
    if (!res.ok) return;
    const data = await res.json();
    const serverItems = Array.isArray(data.items) ? data.items : [];
    const serverTs = data.updated_at ? Date.parse(data.updated_at + 'Z') : 0;
    const localTs = Number(localStorage.getItem('sp_cart_ts') || 0);
    if (serverItems.length && serverTs >= localTs) {
      APP.cart = serverItems;
      try { localStorage.setItem('sp_cart', JSON.stringify(APP.cart)); localStorage.setItem('sp_cart_ts', String(serverTs || Date.now())); } catch (_) {}
    } else if ((APP.cart || []).length && localTs > serverTs) {
      saveCartToServer(); // local is newer — push it up
    } else if (serverItems.length) {
      APP.cart = serverItems;
      try { localStorage.setItem('sp_cart', JSON.stringify(APP.cart)); } catch (_) {}
    }
    if (APP.page === 'place_order' && typeof refreshCartUI === 'function') refreshCartUI();
    if (APP.page === 'orders_inventory' && typeof oiRefreshRail === 'function') oiRefreshRail();
  } catch (_) {}
}
window.addEventListener('pagehide', persistCart);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') persistCart(); });

// ── Role Config ────────────────────────────────────────────
const ROLES = {
  super_admin:         { label:'Super Admin',          org:'VistarOne Platform',    initials:'SA', nav:'platform' },
  ops_admin:           { label:'Operations Admin',     org:'VistarOne Platform',    initials:'OA', nav:'ops' },
  procurement_manager: { label:'Procurement Manager',  org:'VistarOne Platform',    initials:'PM', nav:'procurement' },
  warehouse_exec:      { label:'Warehouse Executive',  org:'VistarOne Platform',    initials:'WE', nav:'warehouse' },
  delivery_manager:    { label:'Delivery Manager',     org:'VistarOne Platform',    initials:'DM', nav:'delivery' },
  delivery_exec:       { label:'Delivery Executive',   org:'VistarOne Platform',    initials:'DE', nav:'delivery_exec' },
  finance_admin:       { label:'Finance Admin',        org:'VistarOne Platform',    initials:'FA', nav:'finance' },
  client_admin:        { label:'Client Admin',         org:'Corporate Client', initials:'CA', nav:'client' },
  site_admin:          { label:'Site Admin',           org:'Corporate Client', initials:'SD', nav:'client' },
  client_approver:     { label:'Client Approver',      org:'Corporate Client', initials:'AP', nav:'approver' },
  client_user:         { label:'Client User',          org:'Corporate Client', initials:'CU', nav:'client_user' },
  vendor_admin:        { label:'Vendor Admin',         org:'Supplier/Vendor',  initials:'VA', nav:'vendor' },
  vendor_user:         { label:'Vendor User',          org:'Supplier/Vendor',  initials:'VU', nav:'vendor_user' },
};

// ── Icons (must be before NAV which references them) ───────
const svg = (d, s=16) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const iconDashboard = s => svg('<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>',s);
const iconOrders   = s => svg('<path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/>',s);
const iconInventory= s => svg('<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>',s);
const iconVendors  = s => svg('<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',s);
const iconProcure  = s => svg('<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/>',s);
const iconWarehouse= s => svg('<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',s);
const iconDelivery = s => svg('<rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/>',s);
const iconBilling  = s => svg('<line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',s);
const iconClients  = s => svg('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="3.2"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16.5 3.3a3.2 3.2 0 0 1 0 6.2"/>',s);
const iconDesk     = s => svg('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',s);
const iconReports  = s => svg('<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',s);
const iconUsers    = s => svg('<path d="M12 2.5l7.5 3v5c0 4.7-3.1 7.9-7.5 9.5-4.4-1.6-7.5-4.8-7.5-9.5v-5z"/><circle cx="12" cy="9.8" r="2.1"/><path d="M8.4 15.6a3.7 3.7 0 0 1 7.2 0"/>',s);
const iconSettings = s => svg('<circle cx="12" cy="12" r="3"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/>',s);
const iconCart     = s => svg('<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>',s);
const iconApprove  = s => svg('<polyline points="20 6 9 17 4 12"/>',s);
const iconPlus     = s => svg('<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',s);
const iconCheck    = s => svg('<polyline points="20 6 9 17 4 12"/>',s);
const iconX        = s => svg('<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',s);
const iconTruck    = s => svg('<rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/>',s);
const iconUpload   = s => svg('<polyline points="16 16 12 12 8 16"/><line x1="12" y1="12" x2="12" y2="21"/><path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/>',s);
const iconEye      = s => svg('<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',s);
const iconRefresh  = s => svg('<polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-3.36"/>',s);
const iconBell     = s => svg('<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',s);
// ── Extended FMCG-ERP icon set: one distinct, semantic glyph per function ──
const iconHome     = s => svg('<path d="m3 10.5 9-7 9 7"/><path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"/><path d="M9.5 21v-6h5v6"/>',s);
const iconClock    = s => svg('<circle cx="12" cy="12" r="9"/><polyline points="12 7.5 12 12 15 13.5"/>',s);
const iconFulfil   = s => svg('<path d="M21 10V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0"/><polyline points="3.3 7 12 12 20.7 7"/><line x1="12" y1="22" x2="12" y2="12"/><path d="m14.5 18.5 2 2 4-4"/>',s);
const iconCalendar = s => svg('<rect x="3" y="4.5" width="18" height="16" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="8" y1="2.5" x2="8" y2="6"/><line x1="16" y1="2.5" x2="16" y2="6"/>',s);
const iconCalCheck = s => svg('<rect x="3" y="4.5" width="18" height="16" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="8" y1="2.5" x2="8" y2="6"/><line x1="16" y1="2.5" x2="16" y2="6"/><polyline points="9 14.5 11 16.5 15 12.5"/>',s);
const iconMap      = s => svg('<polygon points="2.5 6.5 9 3.5 15 6.5 21.5 3.5 21.5 17.5 15 20.5 9 17.5 2.5 20.5"/><line x1="9" y1="3.5" x2="9" y2="17.5"/><line x1="15" y1="6.5" x2="15" y2="20.5"/>',s);
const iconLayers   = s => svg('<polygon points="12 2.5 2 7 12 11.5 22 7"/><polyline points="2 12 12 16.5 22 12"/><polyline points="2 17 12 21.5 22 17"/>',s);
const iconPie      = s => svg('<path d="M21.2 15.9A10 10 0 1 1 8 2.8"/><path d="M22 12A10 10 0 0 0 12 2v10z"/>',s);
const iconGauge    = s => svg('<path d="M3.5 18a10 10 0 1 1 17 0"/><line x1="12" y1="14" x2="15.5" y2="10.5"/><circle cx="12" cy="14" r="1.4" fill="currentColor" stroke="none"/>',s);
const iconReceipt  = s => svg('<path d="M4 2.5v19l2.2-1.3 2.3 1.3 2.3-1.3 2.4 1.3 2.3-1.3 2.2 1.3v-19l-2.2 1.3-2.3-1.3-2.4 1.3-2.3-1.3-2.3 1.3z"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="12" x2="16" y2="12"/>',s);
const iconMail     = s => svg('<rect x="2.5" y="4.5" width="19" height="15" rx="2"/><path d="m3 6 9 6.5L21 6"/>',s);
const iconBadge    = s => svg('<rect x="3" y="4.5" width="18" height="15" rx="2"/><circle cx="8.5" cy="10.5" r="2"/><path d="M5.6 16c.5-1.6 5.3-1.6 5.8 0"/><line x1="14.5" y1="9.5" x2="18.5" y2="9.5"/><line x1="14.5" y1="13" x2="18.5" y2="13"/>',s);
const iconLayout   = s => svg('<rect x="3" y="3.5" width="18" height="6" rx="1"/><rect x="3" y="12.5" width="7.5" height="8" rx="1"/><rect x="13.5" y="12.5" width="7.5" height="8" rx="1"/>',s);
const iconFlow     = s => svg('<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="7" r="2.5"/><path d="M6 8.5v7"/><path d="M18 9.5a6 6 0 0 1-6 6H8.5"/>',s);
const iconPin      = s => svg('<path d="M20 10.5c0 6-8 11.5-8 11.5s-8-5.5-8-11.5a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10.5" r="2.8"/>',s);
const iconWallet   = s => svg('<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H19a1 1 0 0 1 1 1v2"/><path d="M3 7.5V18a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1v-3"/><path d="M20 11h-4a2 2 0 0 0 0 4h4a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1Z"/>',s);
const iconSupplier = s => svg('<path d="M3 21h18"/><path d="M5 21V8l7-3.5V21"/><path d="M12 21V9l7 3.5V21"/><line x1="8.5" y1="11" x2="8.5" y2="11.01"/><line x1="8.5" y1="15" x2="8.5" y2="15.01"/>',s);
const iconHeadset  = s => svg('<path d="M4 13a8 8 0 0 1 16 0"/><path d="M4 13.5v3a2 2 0 0 0 2 2h1v-5H6a2 2 0 0 0-2 .5Z"/><path d="M20 13.5v3a2 2 0 0 1-2 2h-1v-5h1a2 2 0 0 1 2 .5Z"/><path d="M18 18.5a4 4 0 0 1-4 3h-2"/>',s);
const iconFile     = s => svg('<path d="M14 2.5H7a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7.5z"/><polyline points="14 2.5 14 8 19 8"/><line x1="9" y1="13" x2="15" y2="13"/><line x1="9" y1="16.5" x2="15" y2="16.5"/>',s);
const iconToday    = s => svg('<rect x="3" y="4.5" width="18" height="16" rx="2"/><line x1="3" y1="9.5" x2="21" y2="9.5"/><line x1="8" y1="2.5" x2="8" y2="6"/><line x1="16" y1="2.5" x2="16" y2="6"/><circle cx="12" cy="15" r="1.8" fill="currentColor" stroke="none"/>',s);

// Single source of truth for a page's sidebar icon — keyed by page id so every
// role that surfaces a page gets the same, semantically-correct glyph. buildNav
// resolves through this first, falling back to the item's own icon.
const PAGE_ICON = {
  dashboard: iconHome,
  // Orders & fulfilment
  orders: iconOrders, next_actions: iconToday, pipeline: iconGauge, consolidated_due: iconClock, fulfilment: iconFulfil,
  todays_schedule: iconCalCheck,
  // Deliveries
  delivery: iconTruck, delivery_calendar: iconCalendar, delivery_routes: iconMap,
  track_delivery: iconPin,
  // Clients & support
  clients: iconClients, service_desk: iconHeadset, approval_chains: iconFlow,
  approvals: iconApprove,
  // Procurement & supply
  procurement: iconProcure, consolidated_orders: iconLayers, vendors: iconSupplier,
  inventory: iconInventory, warehouse: iconWarehouse, my_inventory: iconInventory,
  // Billing & finance
  dc_billing: iconBilling, dunning: iconMail, porter_expenses: iconReceipt,
  client_budget: iconWallet, zoho_dc: iconTruck,
  // Reports & insight
  exec_bi: iconPie, consolidated_report: iconFile, reports: iconReports,
  sla_dashboard: iconGauge, client_reports: iconPie, client_consumption: iconReports,
  // Alerts
  alerts: iconBell,
  // Admin & settings
  users: iconUsers, staff: iconBadge, templates: iconLayout, import_data: iconUpload,
  zones: iconPin, settings: iconSettings,
  // Client / ordering
  place_order: iconCart, my_orders: iconOrders, orders_inventory: iconLayers,
  // Vendor portal
  vendor_pos: iconProcure, vendor_invoices: iconReceipt, vendor_payments: iconWallet,
};
const navIcon = (item, s = 18) => (PAGE_ICON[item.id] || item.icon || iconHome)(s);

// ── Nav surfaces ───────────────────────────────────────────
const NAV = {
  platform: [
    // IA 2026 (phase 1): the sidebar is ordered along the order→delivery flow,
    // labels are verb-first plain language, and every menu has a distinct icon
    // so the list can be scanned by shape. Every page id is unchanged, so ACL,
    // quick actions and the smoke test are unaffected — only order/label/icon.
    { section:'Home' },
    { id:'dashboard',   label:'Home', icon:iconHome, badge:null },
    { section:'Today & Orders' },
    { id:'next_actions',        label:'Today',        icon:iconToday,   badge:null },
    // Phase 2: Pipeline and Due Items are now addressable tabs inside the Orders
    // hub (#orders/pipeline, #orders/due). They stay reachable off-nav via
    // ACTION_PAGES so existing deep links / shortcuts keep working.
    { id:'orders',              label:'Orders',       icon:iconOrders,  badge:'!' },
    { id:'smart_paste',         label:'Smart Paste',  icon:iconCart,    badge:null },
    { id:'recurring',           label:'Recurring Orders', icon:iconClock, badge:null },
    { section:'Fulfilment & Delivery' },
    { id:'fulfilment',          label:'Pick & Pack',      icon:iconFulfil,   badge:'!' },
    { id:'delivery',            label:'Deliveries',       icon:iconDelivery, badge:null },
    { section:'Procurement & Stock' },
    { id:'procurement',         label:'Purchase Orders', icon:iconProcure,   badge:null },
    { id:'consolidated_orders', label:'Consolidated POs',icon:iconLayers,    badge:null },
    { id:'dc_manager',          label:'DC Manager',      icon:iconTruck,     badge:null },
    { id:'vendors',             label:'Vendors',         icon:iconSupplier,  badge:null },
    { id:'inventory',           label:'Inventory',       icon:iconInventory, badge:null },
    { id:'warehouse',           label:'Warehouse',       icon:iconWarehouse, badge:null },
    { id:'catalog',             label:'Product Intelligence', icon:iconInventory, badge:null },
    { section:'Clients' },
    { id:'clients',         label:'Clients',          icon:iconClients,  badge:null },
    { id:'service_desk',    label:'Service Desk',     icon:iconHeadset,  badge:null },
    { id:'approval_chains', label:'Approval Chains',  icon:iconFlow,     badge:null },
    { section:'Billing & Finance' },
    { id:'dc_billing',      label:'Billing',          icon:iconBilling,  badge:'!' },
    { id:'receivables',     label:'Receivables',      icon:iconBilling,  badge:null },
    { id:'payables',        label:'Payables',         icon:iconWallet,   badge:null },
    { id:'reminders',       label:'Payment Reminders',icon:iconMail,     badge:null },
    { id:'reconciliation',  label:'Reconciliation',   icon:iconFlow,     badge:null },
    { id:'finance_dashboard',label:'Finance Dashboard',icon:iconPie,     badge:null },
    { id:'dunning',         label:'Dunning',          icon:iconMail,     badge:null },
    { id:'porter_expenses', label:'Porter Expenses',  icon:iconWallet,   badge:null },
    { id:'zoho_dc',         label:'Delivery Challans (Zoho)', icon:iconTruck, badge:null },
    { section:'Reports & Insights' },
    { id:'sales_analytics',      label:'Sales Analytics',     icon:iconPie,     badge:null },
    { id:'sales_details',        label:'Sales (Zoho)',        icon:iconPie,     badge:null, only:['super_admin'] },
    { id:'exec_bi',              label:'Executive BI',        icon:iconPie,     badge:null },
    { id:'consolidated_report',  label:'Consolidated Report', icon:iconFile,    badge:null },
    { id:'reports',              label:'Reports & BI',        icon:iconReports, badge:null },
    { id:'sla_dashboard',        label:'SLA Dashboard',       icon:iconClock,   badge:'!' },
    { section:'Alerts & Exceptions' },
    { id:'alerts',              label:'Alerts & Exceptions', icon:iconBell,   badge:'!' },
    { id:'over_delivery_audit', label:'Over-Delivery Audit', icon:iconEye,    badge:null },
    { section:'Admin & Settings' },
    { id:'quote_admin',   label:'Quote Access',  icon:iconSettings, badge:null },
    { id:'finance_setup', label:'Finance Setup', icon:iconSettings, badge:null },
    { id:'users',       label:'Users & Roles',  icon:iconUsers,  badge:null },
    { id:'staff',       label:'Staff',          icon:iconBadge,  badge:null },
    { id:'zones',       label:'Location Zones', icon:iconPin,    badge:null },
    { id:'templates',   label:'Templates',      icon:iconLayout, badge:null },
    { id:'import_data', label:'CSV Import',     icon:iconUpload, badge:null },
  ],
  ops: [
    { section:'Home' },
    { id:'dashboard',           label:'Home',             icon:iconHome,      badge:null },
    { section:'Today & Orders' },
    { id:'next_actions',        label:'Today',            icon:iconToday,     badge:null },
    // Phase 2: Pipeline + Due Items fold into the Orders hub (addressable tabs).
    { id:'orders',              label:'Orders',           icon:iconOrders,    badge:'!' },
    { id:'smart_paste',         label:'Smart Paste',      icon:iconCart,      badge:null },
    { id:'recurring',           label:'Recurring Orders', icon:iconClock,     badge:null },
    { section:'Fulfilment & Delivery' },
    { id:'fulfilment',          label:'Pick & Pack',      icon:iconFulfil,    badge:'!' },
    { id:'delivery',            label:'Deliveries',       icon:iconDelivery,  badge:null },
    { id:'dc_manager',          label:'DC Manager',       icon:iconTruck,     badge:null },
    { section:'Billing & Finance' },
    { id:'dc_billing',          label:'Billing',          icon:iconBilling,   badge:'!' },
    { id:'receivables',         label:'Receivables',      icon:iconBilling,   badge:null },
    { id:'payables',            label:'Payables',         icon:iconWallet,    badge:null },
    { id:'reminders',           label:'Payment Reminders',icon:iconBell,      badge:null },
    { id:'reconciliation',      label:'Reconciliation',   icon:iconFlow,      badge:null },
    { id:'finance_dashboard',   label:'Finance Dashboard',icon:iconPie,       badge:null },
    { id:'zoho_dc',             label:'Delivery Challans (Zoho)', icon:iconTruck, badge:null },
    { section:'Clients' },
    { id:'service_desk',        label:'Service Desk',     icon:iconHeadset,   badge:null },
    { section:'Alerts & Exceptions' },
    { id:'alerts',              label:'Alerts & Exceptions', icon:iconBell,   badge:'!' },
    { id:'over_delivery_audit', label:'Over-Delivery Audit', icon:iconEye,    badge:null },
    { section:'Admin' },
    { id:'quote_admin',         label:'Quote Access',        icon:iconSettings, badge:null },
  ],
  procurement: [
    { section:'Home' },
    { id:'dashboard',   label:'Home',           icon:iconDashboard, badge:null },
    { section:'Procurement' },
    { id:'procurement', label:'Purchase Orders',icon:iconProcure,  badge:null },
    { id:'vendors',     label:'Vendors',       icon:iconVendors,   badge:null },
    { section:'Inventory' },
    { id:'inventory',   label:'Inventory',     icon:iconInventory, badge:null },
    { section:'Reports & Insights' },
    { id:'consolidated_report', label:'Consolidated Report', icon:iconReports, badge:null },
  ],
  warehouse: [
    { section:'Home' },
    { id:'dashboard',        label:'Home',        icon:iconDashboard, badge:null },
    { section:'Fulfilment' },
    { id:'fulfilment',       label:'Pick & Pack', icon:iconFulfil,    badge:'!' },
    { id:'consolidated_due', label:'Due Items',   icon:iconClock,     badge:null },
    { section:'Inventory' },
    { id:'warehouse',        label:'Warehouse',   icon:iconWarehouse, badge:null },
    { id:'inventory',        label:'Inventory',   icon:iconInventory, badge:null },
  ],
  delivery: [
    { section:'Home' },
    { id:'dashboard',       label:'Home',               icon:iconDashboard, badge:null },
    { section:'Operations' },
    { id:'delivery',        label:'Deliveries',         icon:iconDelivery,  badge:null },
    { section:'Billing & Finance' },
    { id:'dc_billing',      label:'Billing',            icon:iconBilling,   badge:'!' },
  ],
  delivery_exec: [
    { section:'Home' },
    { id:'dashboard',   label:'Home',          icon:iconDashboard, badge:null },
    { section:'Operations' },
    { id:'delivery',    label:'My Deliveries', icon:iconDelivery,  badge:null },
  ],
  finance: [
    { section:'Home' },
    { id:'dashboard',   label:'Home',          icon:iconDashboard, badge:null },
    { section:'Billing & Finance' },
    { id:'dc_billing',  label:'DC Billing',    icon:iconBilling,   badge:'!' },
    { id:'receivables', label:'Receivables',   icon:iconBilling,   badge:null },
    { id:'payables',    label:'Payables',      icon:iconWallet,    badge:null },
    { id:'reminders',   label:'Payment Reminders', icon:iconMail,  badge:null },
    { id:'reconciliation', label:'Reconciliation', icon:iconFlow,  badge:null },
    { id:'zoho_dc',     label:'Delivery Challans (Zoho)', icon:iconTruck, badge:null },
    { section:'Reports & Insights' },
    { id:'finance_dashboard', label:'Finance Dashboard', icon:iconPie, badge:null },
    { id:'reports',     label:'Reports & BI',  icon:iconReports,   badge:null },
  ],
  client: [
    { section:'Home' },
    { id:'dashboard',        label:'Home',               icon:iconDashboard, badge:null },
    { id:'my_sites',         label:'My Sites',           icon:iconLayers,    badge:null },
    { section:'Ordering' },
    { id:'catalog',        label:'Catalogue',      icon:iconLayers,   badge:null },
    { id:'place_order',    label:'Place Order',    icon:iconCart,      badge:null },
    { id:'recurring',      label:'Recurring Orders', icon:iconClock,   badge:null },
    // Phase 2: "My Orders" is now a hub with a Track Delivery tab (#my_orders/tracking).
    { id:'my_orders',      label:'My Orders',      icon:iconOrders,    badge:null },
    { id:'approvals',      label:'Approvals',      icon:iconApprove,   badge:null },
    { section:'My Store' },
    { id:'my_inventory',   label:'My Inventory',   icon:iconInventory, badge:null },
    { section:'Reports & Insights' },
    { id:'client_consumption', label:'Consumption Report', icon:iconReports, badge:null },
    { id:'client_budget',  label:'Budget & Spend',    icon:iconReports, badge:null },
    { id:'client_reports', label:'Executive Reports', icon:iconReports, badge:null },
    { section:'Billing' },
    { id:'my_invoices',    label:'My Invoices',    icon:iconBilling,  badge:null },
    { id:'my_statement',   label:'My Statement',   icon:iconBilling,  badge:null },
    { section:'Support' },
    { id:'service_desk',   label:'Service Desk',   icon:iconDesk,      badge:null },
  ],
  approver: [
    { section:'Home' },
    { id:'dashboard',        label:'Home',               icon:iconDashboard, badge:null },
    { id:'approvals',   label:'Pending Approvals',icon:iconApprove,badge:'!' },
    { section:'Ordering' },
    { id:'catalog',       label:'Catalogue',      icon:iconLayers,   badge:null },
    { id:'place_order',   label:'Place Order',    icon:iconCart,     badge:null },
    { id:'recurring',     label:'Recurring Orders', icon:iconClock,  badge:null },
    { id:'my_orders',     label:'All Orders',     icon:iconOrders,   badge:null },
    { section:'Billing' },
    { id:'my_invoices',   label:'My Invoices',    icon:iconBilling,  badge:null },
    { id:'my_statement',  label:'My Statement',   icon:iconBilling,  badge:null },
  ],
  client_user: [
    { section:'Home' },
    { id:'dashboard',        label:'Home',               icon:iconDashboard, badge:null },
    { section:'Ordering' },
    { id:'catalog',     label:'Catalogue',     icon:iconLayers,   badge:null },
    { id:'place_order', label:'Place Order',   icon:iconCart,      badge:null },
    { id:'recurring',   label:'Recurring Orders', icon:iconClock,  badge:null },
    { id:'my_orders',   label:'My Orders',     icon:iconOrders,    badge:null },
    { section:'My Store' },
    { id:'my_inventory', label:'My Inventory', icon:iconInventory, badge:null },
    { section:'Billing' },
    { id:'my_invoices', label:'My Invoices', icon:iconBilling,   badge:null },
    { id:'my_statement', label:'My Statement', icon:iconBilling,   badge:null },
  ],
  vendor: [
    { section:'Home' },
    { id:'dashboard',   label:'Home',           icon:iconDashboard, badge:null },
    { section:'Vendor Portal' },
    { id:'vendor_pos',  label:'Purchase Orders',icon:iconProcure,  badge:'!' },
    { id:'vendor_invoices',label:'Invoices',   icon:iconBilling,   badge:null },
    { id:'vendor_payments',label:'Payments',   icon:iconReports,   badge:null },
  ],
  vendor_user: [
    { section:'Home' },
    { id:'dashboard',   label:'Home',           icon:iconDashboard, badge:null },
    { section:'Vendor Portal' },
    { id:'vendor_pos',  label:'Purchase Orders',icon:iconProcure,  badge:null },
  ],
};

// ── API wrapper ────────────────────────────────────────────
async function api(path, opts = {}) {
  // _suRetried is an internal flag (not a fetch option) that marks a call already retried
  // once after a step-up re-auth, so a persistent 403 can't loop forever.
  const { _suRetried, ...rest } = opts;
  const headers = { 'Content-Type': 'application/json' };
  if (APP.token) headers['Authorization'] = `Bearer ${APP.token}`;
  // Hard safety cap: a request must never hang the UI forever (which left pages stuck
  // on a spinner). Abort after 60s and surface a clear error instead.
  const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
  // Cover the WHOLE request — headers AND reading the body (res.json). A large/slow
  // body must not hang the UI; aborting cancels the body read too.
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 60000) : null;
  try {
    const res = await fetch('/api' + path, { ...rest, headers: { ...headers, ...(rest.headers || {}) }, ...(ctrl ? { signal: ctrl.signal } : {}) });
    if (res.status === 401) { doLogout(); return null; }
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      // H2 step-up: a sensitive action needs a recent re-auth. Prompt for the password
      // once and, on success, retry the original request transparently.
      if (res.status === 403 && err.code === 'STEP_UP_REQUIRED' && !_suRetried) {
        const ok = await promptStepUp(err.error);
        if (ok) return api(path, { ...rest, _suRetried: true });
        return null;
      }
      showToast('Error: ' + (err.error || res.statusText), 'error');
      return null;
    }
    return await res.json();
  } catch (e) {
    const to = e && e.name === 'AbortError';
    showToast('Error: ' + (to ? 'the server took too long to respond (timed out)' : 'could not reach the server'), 'error');
    return null;
  } finally { if (timer) clearTimeout(timer); }
}

// H2 step-up re-auth modal. Resolves true once the password is re-confirmed (the server
// stamps a short validity window), false if cancelled. Uses a direct fetch — api() would
// treat the step-up endpoint's own 401 as a session logout.
let _stepUpResolve = null;
function promptStepUp(reason) {
  return new Promise((resolve) => {
    _stepUpResolve = resolve;
    openModal('Confirm it’s you',
      `<p class="u-muted" style="margin:0 0 12px">${h(reason || 'This action needs you to re-enter your password.')}</p>
       <input type="password" id="stepup-pw" placeholder="Your password" autocomplete="current-password"
         style="width:100%;padding:9px 11px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box;font:inherit"
         onkeydown="if(event.key==='Enter'){event.preventDefault();submitStepUp();}">
       <div id="stepup-err" class="hidden" style="color:var(--danger);font-size:.82rem;margin-top:8px"></div>`,
      `<button class="btn btn-secondary" ${dataAct('cancelStepUp')}>Cancel</button>
       <button class="btn btn-primary" ${dataAct('submitStepUp')}>Confirm</button>`);
    setTimeout(() => { try { document.getElementById('stepup-pw')?.focus(); } catch (_) { /* ignore */ } }, 50);
  });
}
async function submitStepUp() {
  const pw = (document.getElementById('stepup-pw') || {}).value || '';
  const err = document.getElementById('stepup-err');
  if (!pw) { if (err) { err.textContent = 'Please enter your password.'; err.classList.remove('hidden'); } return; }
  let res = null;
  try {
    res = await fetch('/api/auth/step-up', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(APP.token ? { Authorization: `Bearer ${APP.token}` } : {}) },
      body: JSON.stringify({ password: pw }),
    });
  } catch (_) { /* network */ }
  if (res && res.ok) {
    closeModal();
    const r = _stepUpResolve; _stepUpResolve = null;
    showToast('Confirmed', 'success');
    if (r) r(true);
  } else if (err) {
    err.textContent = (res && res.status === 401) ? 'That password didn’t match. Try again.' : 'Could not confirm — try again.';
    err.classList.remove('hidden');
  }
}
function cancelStepUp() {
  closeModal();
  const r = _stepUpResolve; _stepUpResolve = null;
  if (r) r(false);
}

// ── Auth ───────────────────────────────────────────────────
// Inline error shown right on the credentials card (not a toast).
function showLoginError(msg) {
  const el = document.getElementById('login-error');
  if (!el) { showToast(msg, 'error'); return; }
  el.textContent = msg;
  el.classList.remove('hidden');
  el.style.animation = 'none'; void el.offsetWidth; el.style.animation = ''; // retrigger shake
}
function clearLoginError() {
  const el = document.getElementById('login-error');
  if (el) { el.textContent = ''; el.classList.add('hidden'); }
}

async function doLogin() {
  clearLoginError();
  const otpGroup = document.getElementById('otp-group');
  const otpVisible = !otpGroup.classList.contains('hidden');

  if (otpVisible) { doVerifyOTP(); return; }

  const email    = document.getElementById('login-email')?.value?.trim().toLowerCase();
  const password = document.getElementById('login-password')?.value;
  if (!email || !password) { showLoginError('Please enter your email and password.'); return; }

  const btn = document.getElementById('login-btn');
  btn.disabled = true;
  btn.querySelector('span').textContent = 'Signing in…';

  // Use a direct fetch — the shared api() helper treats every 401 as a session
  // logout and returns null silently, so wrong credentials would show no error.
  let res, data;
  try {
    res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    data = await res.json().catch(() => ({}));
  } catch {
    btn.disabled = false; btn.querySelector('span').textContent = 'Sign In';
    showLoginError('Network error — check your connection and try again.');
    return;
  }

  btn.disabled = false;
  btn.querySelector('span').textContent = 'Sign In';

  if (!res.ok) {
    showLoginError(data.error || (res.status === 401 ? 'Invalid email or password.' : 'Sign in failed — please try again.'));
    const pw = document.getElementById('login-password'); if (pw) { pw.value = ''; pw.focus(); }
    return;
  }

  if (data.otp_required) {
    APP._pendingEmail = email;
    otpGroup.classList.remove('hidden');
    btn.querySelector('span').textContent = 'Verify OTP';
    document.querySelectorAll('.otp-input')[0]?.focus();
    setupOTPInputs();
    showToast('OTP sent to your registered email');
    return;
  }

  APP.token = data.token;
  APP.user = { ...data.user, nav: ROLES[data.user.role]?.nav || 'platform' };
  localStorage.setItem('sp_token', data.token);
  initApp();
}

function setupOTPInputs() {
  const inputs = document.querySelectorAll('.otp-input');
  inputs.forEach((inp, i) => {
    inp.value = '';
    inp.addEventListener('input', () => {
      if (inp.value && i < inputs.length - 1) inputs[i+1].focus();
    });
    inp.addEventListener('keydown', e => {
      if (e.key === 'Backspace' && !inp.value && i > 0) inputs[i-1].focus();
    });
  });
}

async function doVerifyOTP() {
  clearLoginError();
  const code = [...document.querySelectorAll('.otp-input')].map(i => i.value).join('');
  if (code.length < 6) { showLoginError('Enter all 6 digits of the OTP.'); return; }
  const btn = document.getElementById('login-btn');
  btn.disabled = true;
  btn.querySelector('span').textContent = 'Verifying…';

  // Direct fetch (see doLogin) so a wrong OTP shows an error without api()'s
  // 401-triggered logout wiping the OTP form.
  let res, data;
  try {
    res = await fetch('/api/auth/otp/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: APP._pendingEmail, code }),
    });
    data = await res.json().catch(() => ({}));
  } catch {
    btn.disabled = false; btn.querySelector('span').textContent = 'Verify OTP';
    showLoginError('Network error — check your connection and try again.');
    return;
  }

  btn.disabled = false;
  btn.querySelector('span').textContent = 'Verify OTP';

  if (!res.ok || !data.token) { showLoginError(data.error || 'Invalid or expired OTP.'); return; }

  APP.token = data.token;
  APP.user = { ...data.user, nav: ROLES[data.user.role]?.nav || 'platform' };
  localStorage.setItem('sp_token', data.token);
  initApp();
}

function doLogout() {
  if (APP._notifInterval) clearInterval(APP._notifInterval);
  // Clear the server-side draft cart for this user (fire-and-forget, before the token is dropped).
  clearTimeout(_cartSyncTimer);
  if (APP.token) { try { fetch('/api/cart', { method: 'DELETE', headers: { 'Authorization': 'Bearer ' + APP.token } }); } catch (_) {} }
  APP.token = null;
  APP.user = null;
  APP.cart = [];
  localStorage.removeItem('sp_token');
  localStorage.removeItem('sp_cart');
  localStorage.removeItem('sp_cart_ts');
  localStorage.removeItem('sp_page');
  Object.values(APP.charts).forEach(c => { try { c.destroy(); } catch(_) {} });
  APP.charts = {};
  document.getElementById('otp-group').classList.add('hidden');
  document.getElementById('login-btn').querySelector('span').textContent = 'Sign In';
  document.getElementById('login-screen').classList.remove('hidden');
  document.getElementById('app').classList.add('hidden');
  // Drop any addressable-tab hash so a fresh login doesn't deep-link the last
  // page; replaceState avoids firing hashchange while logged out.
  try { if (location.hash) history.replaceState(null, '', location.pathname + location.search); } catch (_) {}
}

async function tryAutoLogin() {
  const token = localStorage.getItem('sp_token');
  if (!token) return;
  APP.token = token;
  const data = await api('/auth/me').catch(() => null);
  if (data?.user) {
    APP.user = { ...data.user, nav: ROLES[data.user.role]?.nav || 'platform' };
    initApp();
  } else {
    APP.token = null;
    localStorage.removeItem('sp_token');
  }
}

function togglePw() {
  const inp = document.getElementById('login-password');
  inp.type = inp.type === 'password' ? 'text' : 'password';
}

// ── Profile Modal ──────────────────────────────────────────
async function openProfileModal() {
  const profile = await api('/profile');
  if (!profile) return;

  const roleLabel = (ROLES[profile.role]?.label) || profile.role;

  openModal('My Profile', `
    <div style="text-align:center;margin-bottom:20px">
      <div style="width:64px;height:64px;border-radius:50%;background:var(--gold);color:#fff;font-size:1.4rem;font-weight:800;display:flex;align-items:center;justify-content:center;margin:0 auto 10px">${profile.initials}</div>
      <div style="font-weight:800;font-size:1rem;color:var(--navy)">${h(profile.name)}</div>
      <div style="font-size:.8rem;color:var(--text-muted);margin-top:2px">${h(profile.email)} · ${roleLabel}</div>
    </div>
    <hr style="border:none;border-top:1px solid var(--border);margin-bottom:16px">
    <div style="font-size:.78rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--text-muted);margin-bottom:10px">Edit Profile</div>
    <div class="form-group"><label>Display Name</label><input type="text" id="prof-name" value="${h(profile.name)}"></div>
    <div style="font-size:.78rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--text-muted);margin:16px 0 10px">Change Password</div>
    <div class="form-group"><label>Current Password</label><input type="password" id="prof-cur-pw" placeholder="Enter current password"></div>
    <div class="form-group"><label>New Password</label><input type="password" id="prof-new-pw" placeholder="Enter new password (min 6 chars)"></div>
    <div class="form-group"><label>Confirm New Password</label><input type="password" id="prof-conf-pw" placeholder="Confirm new password"></div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     <button class="btn btn-primary" ${dataAct('saveProfile')}>Save Changes</button>`);
}

async function saveProfile() {
  const name = document.getElementById('prof-name').value.trim();
  const curPw = document.getElementById('prof-cur-pw').value;
  const newPw = document.getElementById('prof-new-pw').value;
  const confPw = document.getElementById('prof-conf-pw').value;

  if (!name) { showToast('Name cannot be empty', 'error'); return; }
  if (newPw && newPw.length < 6) { showToast('New password must be at least 6 characters', 'error'); return; }
  if (newPw && newPw !== confPw) { showToast('Passwords do not match', 'error'); return; }

  const body = { name };
  if (newPw) { body.current_password = curPw; body.new_password = newPw; }

  const res = await api('/profile', { method:'PATCH', body: JSON.stringify(body) });
  if (!res) return;

  // Update local state and UI
  APP.user.name = res.name;
  APP.user.initials = res.initials;
  document.getElementById('user-name').textContent = res.name;
  document.getElementById('user-avatar').textContent = res.initials;
  document.getElementById('topbar-avatar').textContent = res.initials;

  closeModal();
  showToast('Profile updated');
}

// ── App init ───────────────────────────────────────────────
function initApp() {
  const u = APP.user;
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('app').classList.remove('hidden');
  // For a client user tied to a specific location, show the location display name
  // (e.g. "Chaayos - Indiranagar") so they can see where they're working; others
  // fall back to their org.
  const orgLine = u.location_name || u.org;
  document.getElementById('user-name').textContent = u.name;
  document.getElementById('user-role').textContent = orgLine;
  document.getElementById('user-avatar').textContent = u.initials;
  document.getElementById('topbar-avatar').textContent = u.initials;
  // header profile menu
  setText('topbar-profile-name', (u.name||'').split(' ')[0]);
  setText('topbar-profile-org', orgLine || '');
  setText('pm-avatar', u.initials); setText('pm-name', u.name); setText('pm-role', orgLine);
  // Settings lives under the profile menu; only roles with the page see it
  const settingsItem = document.getElementById('pm-settings');
  if (settingsItem) settingsItem.style.display = (PAGE_MAP.settings && ['super_admin','ops_admin'].includes(u.role)) ? '' : 'none';
  // Hide the quick-action (+) menu entirely for roles that have no quick actions
  // (e.g. delivery executives).
  const quickWrap = document.getElementById('tb-quick-wrap');
  if (quickWrap) quickWrap.style.display = quickActionItems().length ? '' : 'none';
  buildNav();
  updateNavBadges(true); // live sidebar counts (internal roles); async, non-blocking
  // Restore the cart so it survives a page reload.
  try { const c = JSON.parse(localStorage.getItem('sp_cart') || '[]'); if (Array.isArray(c)) APP.cart = c; } catch (_) {}
  // Return to the last page on reload (falls back to the role's default; the
  // navigate() ACL guard redirects if the saved page isn't allowed for this role).
  let startPage = getDefaultPage();
  let savedPage = null;
  try { savedPage = localStorage.getItem('sp_page'); } catch (_) {}
  if (savedPage && canAccessPage(savedPage)) startPage = savedPage;
  // A URL hash (deep link / refresh on an addressable tab) wins over the stored
  // page so the tab it names opens directly.
  const { page: hashPage, tab: hashTab } = parseHash();
  // Entitlement-gated pages (Quotations) aren't reachable yet — /api/quotes/access
  // loads async (loadQuoteAccess). Remember the page the reload was on so we can
  // restore it once access resolves, instead of clobbering it to the default.
  const desired = (hashPage && canAccessPage(hashPage)) ? null : (hashPage || savedPage);
  if (desired === 'quotations') APP._pendingQuotePage = 'quotations';
  if (hashPage && canAccessPage(hashPage)) navigate(hashPage, { tab: hashTab, fromHash: true });
  else navigate(startPage);
  // First page is painting from its own (eager or just-loaded) module; now pull the
  // rest of the feature modules in the background so later navigations and any
  // cross-module handlers are instant. EAGER_MODULES=true loads them all at once.
  __preloadModulesSoon();
  // Back/forward and manual hash edits re-route (idempotent: same listener ref).
  window.addEventListener('hashchange', onHashChange);
  loadServerCart();        // reconcile with the server-saved draft cart (cross-device)
  loadBranding();          // document letterhead details; async, non-blocking
  loadNotifications();
  startNotificationPolling();
  startUpdateWatcher();    // offer a reload when a newer build is deployed
  loadQuoteAccess();       // Quotations (006) entitlement → inject nav tile if enabled

  document.addEventListener('click', e => {
    if (!e.target.closest('.search-bar')) hideSearchResults();
    if (!e.target.closest('.tb-pop-wrap')) closeTbMenus();
  });
  document.addEventListener('keydown', e => {
    if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test((e.target.tagName||'')) && !e.metaKey && !e.ctrlKey) {
      e.preventDefault(); document.getElementById('global-search')?.focus();
    }
    if (e.key === 'Escape') closeTbMenus();
  });
}
function setText(id, v) { const el = document.getElementById(id); if (el) el.textContent = v; }

/* ── Update watcher ──────────────────────────────────────────────────────
   VistarOne is a single-page app: once a tab is open it keeps running the
   JS it first downloaded and never picks up a new deploy until a full reload.
   People leave ERP tabs open for hours, so we periodically re-fetch the
   (no-cache) shell, read the asset version stamped on its scripts, and if it
   changed, offer a one-click reload instead of letting them run stale code. */
function _currentBuildVer() {
  try {
    const s = document.querySelector('script[src*="app.01-core.js"]');
    const m = s && /[?&]v=([^"&]+)/.exec(s.getAttribute('src') || '');
    return m ? m[1] : null;
  } catch (_) { return null; }
}
let _updateDone = false;         // true once we've shown the banner (don't nag)
async function checkForUpdate() {
  if (_updateDone || !APP.user || document.hidden) return;
  const mine = _currentBuildVer();
  if (!mine) return;             // dev/unversioned build — nothing to compare
  try {
    const res = await fetch('index.html', { cache: 'no-store' });
    if (!res.ok) return;
    const html = await res.text();
    const m = /app\.01-core\.js\?v=([^"&]+)/.exec(html);
    const live = m ? m[1] : null;
    if (live && live !== mine) showUpdateBanner();
  } catch (_) { /* offline / transient — try again next tick */ }
}
function showUpdateBanner() {
  if (_updateDone || document.getElementById('sp-update-bar')) return;
  _updateDone = true;
  if (!document.getElementById('sp-update-css')) {
    const st = document.createElement('style'); st.id = 'sp-update-css';
    st.textContent = `#sp-update-bar{position:fixed;left:50%;transform:translateX(-50%);bottom:18px;z-index:4000;display:flex;align-items:center;gap:14px;max-width:min(560px,calc(100vw - 28px));background:var(--navy);color:#fff;border-radius:12px;padding:11px 16px;box-shadow:0 8px 28px rgba(0,0,0,.28);font-size:.88rem;animation:spUbIn .25s ease}
    @keyframes spUbIn{from{opacity:0;transform:translateX(-50%) translateY(8px)}to{opacity:1;transform:translateX(-50%) translateY(0)}}
    #sp-update-bar .sp-ub-actions{display:flex;align-items:center;gap:8px;margin-left:auto}
    #sp-update-bar #sp-update-reload{background:#fff;color:var(--navy);border:0;border-radius:8px;padding:6px 14px;font-weight:700;cursor:pointer;font-size:.84rem}
    #sp-update-bar #sp-update-dismiss{background:transparent;color:#fff;border:0;cursor:pointer;font-size:1rem;opacity:.85;padding:2px 4px;line-height:1}
    @media (max-width:520px){#sp-update-bar{left:14px;right:14px;transform:none;bottom:14px;animation:none}}`;
    document.head.appendChild(st);
  }
  const bar = document.createElement('div');
  bar.id = 'sp-update-bar';
  bar.setAttribute('role', 'status');
  bar.innerHTML = `<span>✨ A new version of VistarOne is available.</span>
    <span class="sp-ub-actions">
      <button type="button" id="sp-update-reload">Reload</button>
      <button type="button" id="sp-update-dismiss" aria-label="Dismiss">✕</button>
    </span>`;
  document.body.appendChild(bar);
  document.getElementById('sp-update-reload').onclick = () => { try { location.reload(); } catch (_) { location.href = location.pathname; } };
  document.getElementById('sp-update-dismiss').onclick = () => { bar.remove(); };
}
function startUpdateWatcher() {
  setTimeout(checkForUpdate, 20000);                 // shortly after load
  setInterval(checkForUpdate, 5 * 60 * 1000);        // then every 5 min
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkForUpdate(); });
}

/* ── Header: Quick actions + Profile menu ── */
function closeTbMenus() {
  document.getElementById('quick-menu')?.classList.add('hidden');
  document.getElementById('profile-menu')?.classList.add('hidden');
}
function toggleProfileMenu(e) {
  if (e) e.stopPropagation();
  const m = document.getElementById('profile-menu'); if (!m) return;
  const open = m.classList.contains('hidden');
  closeTbMenus();
  if (open) m.classList.remove('hidden');
}
// Light ⇄ dark theme. Flips the effective theme (accounting for the OS default
// when the user hasn't chosen yet) and persists the choice. The sun/moon icon
// swap is pure CSS keyed off data-theme, so nothing else to update here.
function toggleTheme() {
  const el = document.documentElement;
  const cur = el.getAttribute('data-theme');
  const sysDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = cur === 'dark' || (!cur && sysDark);
  const next = isDark ? 'light' : 'dark';
  el.setAttribute('data-theme', next);
  try { localStorage.setItem('sp-theme', next); } catch (e) { /* private mode */ }
}
function toggleQuickActions(e) {
  if (e) e.stopPropagation();
  const m = document.getElementById('quick-menu'); if (!m) return;
  const open = m.classList.contains('hidden');
  closeTbMenus();
  if (!open) return;
  m.innerHTML = quickActionItems().map(a =>
    `<button class="tb-menu-item" ${a.arg !== undefined ? dataAct(a.act, a.arg) : dataAct(a.act)}>
      <span class="tb-qa-ic">${a.icon}</span><span><span class="tb-qa-t">${a.label}</span><span class="tb-qa-s">${a.sub}</span></span></button>`).join('')
    || '<div class="tb-menu-empty">No quick actions for your role.</div>';
  m.classList.remove('hidden');
}
function quickActionItems() {
  const nav = APP.user?.nav;
  let items;
  if (['client','client_user','approver'].includes(nav)) items = [
    { icon:'🛒', label:'Place order', sub:'browse the catalogue', act:'quickNav', arg:'place_order' },
    { icon:'📋', label:'Upload order sheet', sub:'export &amp; import quantities', act:'quickNavCSV', need:'place_order' },
    { icon:'📉', label:'Log use', sub:'record consumption', act:'quickNav', arg:'my_inventory' },
  ];
  else if (nav === 'vendor' || nav === 'vendor_user') items = [
    { icon:'📦', label:'View purchase orders', sub:'respond to POs', act:'quickNav', arg:'vendor_pos' },
    { icon:'🧾', label:'Invoices', sub:'raise &amp; track', act:'quickNav', arg:'vendor_invoices' },
  ];
  else items = [
    { icon:'📅', label:'Delivery calendar', sub:'plan &amp; reschedule', act:'quickNav', arg:'delivery_calendar' },
    { icon:'📦', label:'Add product', sub:'to the catalogue', act:'quickNav', arg:'inventory' },
    { icon:'🏢', label:'Onboard client', sub:'new organisation', act:'quickNav', arg:'clients' },
    { icon:'🎫', label:'New ticket', sub:'service desk', act:'quickNav', arg:'service_desk' },
  ];
  // Every quick action must point at a page in the user's own navigation — so a
  // Client Approver (Approvals + My Orders only) never gets "Log use" or "Place
  // order", and a Vendor User never gets "Invoices". `need` covers actions whose
  // page target isn't a plain arg (e.g. the CSV upload shortcut → place_order).
  const navIds = new Set((NAV[nav] || []).filter(i => i.id).map(i => i.id));
  return items.filter(a => { const pg = a.arg ?? a.need; return pg === undefined || navIds.has(pg); });
}

// ── Global Search (Gap 10) ─────────────────────────────────
let _searchTimer;
function debounceSearch(q) {
  clearTimeout(_searchTimer);
  if (q.length < 2) { hideSearchResults(); return; }
  _searchTimer = setTimeout(() => runSearch(q), 280);
}

async function runSearch(q) {
  const data = await api('/search?q=' + encodeURIComponent(q));
  if (!data) return;
  const el = document.getElementById('search-results');
  if (!el) return;
  const all = [...(data.orders||[]).map(r=>({...r,_type:'order'})),
               ...(data.inventory||[]).map(r=>({...r,_type:'item'})),
               ...(data.vendors||[]).map(r=>({...r,_type:'vendor'})),
               ...(data.clients||[]).map(r=>({...r,_type:'client'})),
               ...(data.tickets||[]).map(r=>({...r,_type:'ticket'}))];
  if (!all.length) {
    el.style.display = '';
    el.innerHTML = '<div style="padding:16px;color:var(--text-muted);text-align:center">No results for "'+q+'"</div>';
    return;
  }
  const typeIcon = { order:'📋', item:'📦', vendor:'🤝', client:'🏢', ticket:'🎫' };
  const typeNav = { order:'orders', vendor:'vendors', client:'clients', ticket:'service_desk' };
  el.style.display = '';
  el.innerHTML = all.slice(0,10).map(r => `
    <div ${dataAct('handleSearchResult', r._type, r.id||r.sku||'')} style="display:flex;align-items:center;gap:10px;padding:10px 14px;cursor:pointer;border-bottom:1px solid var(--border);transition:background .1s" data-hover>
      <span style="font-size:1.2rem">${typeIcon[r._type]||'🔍'}</span>
      <div style="min-width:0">
        <div style="font-weight:600;font-size:.875rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${h(r.title||r.name||r.subject||r.id||r.sku||'')}</div>
        <div style="font-size:.75rem;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${r._type.toUpperCase()}${(r.id||r.sku)?' · '+h(String(r.id||r.sku)):''}${r.subtitle?' · '+h(String(r.subtitle)):''}</div>
      </div>
    </div>`).join('');
}

function handleSearchResult(type, id) {
  hideSearchResults();
  document.getElementById('global-search').value = '';
  const navPage = { order:'orders', vendor:'vendors', client:'clients', ticket:'service_desk', item:'inventory' };
  navigate(navPage[type] || 'dashboard');
  if (type === 'order') setTimeout(() => viewOrder(id), 400);
}

document.addEventListener('click', e => {
  if (!e.target.closest('.search-bar')) hideSearchResults();
});

function hideSearchResults() {
  const el = document.getElementById('search-results');
  if (el) el.style.display = 'none';
}

// ── Notification polling (Gap 2) ───────────────────────────
function startNotificationPolling() {
  if (APP._notifInterval) clearInterval(APP._notifInterval);
  let firstPoll = true;
  APP._notifInterval = setInterval(async () => {
    if (!APP.token) { clearInterval(APP._notifInterval); return; }
    const data = await api('/notifications').catch(() => null);
    if (!data) return;
    const unread = data.filter(n => !n.read_flag);
    const unreadCount = unread.length;
    const newestId = unread[0]?.id ?? null;

    document.querySelector('.notif-badge').textContent = unreadCount || '';
    document.querySelector('.notif-badge').style.display = unreadCount ? '' : 'none';

    // On the very first poll just baseline — never toast old notifications
    if (!firstPoll && newestId && newestId !== APP._lastToastedNotifId) {
      const prevCount = APP._prevUnread ?? 0;
      if (unreadCount > prevCount) {
        showToast(unread[0].message, 'info');
        APP._lastToastedNotifId = newestId;
      }
    }
    if (firstPoll) { APP._lastToastedNotifId = newestId; firstPoll = false; }
    APP._prevUnread = unreadCount;
  }, 30000);
}

// Single source of truth for page-level access: a role may open a page only if it
// is in that role's navigation (dashboard is always allowed). Used to guard
// navigate() and to hide shortcuts that would lead somewhere off-menu.
// A quote-entitled user who is NOT a platform admin gets a FOCUSED experience:
// their sidebar and reachable pages are Quotations (+ Home) only, hiding the rest
// of the ERP. Admins (super_admin/ops_admin) keep the full app plus Quotations.
function quoteOnlyUser() {
  return !!(APP.user && APP.quoteAccess && APP.quoteAccess.enabled
    && !['super_admin', 'ops_admin'].includes(APP.user.role));
}
function canAccessPage(page) {
  if (!APP.user) return true;
  if (page === 'dashboard') return true;
  // Focused quote user: only Quotations (and Home) are reachable — deep links to
  // other ERP pages are denied.
  if (quoteOnlyUser()) return page === 'quotations';
  // Quotations (006) is entitlement-gated, not role-gated: visible only once the
  // server's /api/quotes/access says this user is enabled. The flag is loaded at
  // boot (loadQuoteAccess); absent → denied (fail-closed, and keeps the offline
  // smoke's nav-guard happy since the tile is never in the static NAV).
  if (page === 'quotations') return !!(APP.quoteAccess && APP.quoteAccess.enabled);
  // Allowed if the page is in the role's own sidebar nav … (honouring a per-item
  // `only` role allow-list, so e.g. Sales (Zoho) stays super-admin only).
  const navItem = (NAV[APP.user.nav] || []).find(i => i.id === page);
  if (navItem) return !navItem.only || navItem.only.includes(APP.user.role);
  // … or it's an off-nav action page this role may reach via a button/menu —
  // e.g. the profile-menu Settings link, or ops/procurement placing an order on
  // a client's behalf from the order queue.
  return (ACTION_PAGES[page] || []).includes(APP.user.role);
}
// Pages not in any sidebar nav that specific roles may still reach via buttons/menus.
const ACTION_PAGES = {
  // Product Intelligence: internal for ops; client-facing catalogue for client roles.
  catalog:     ['super_admin', 'ops_admin', 'client_admin', 'client_approver', 'client_user'],
  settings:    ['super_admin', 'ops_admin'],
  place_order: ['super_admin', 'ops_admin', 'procurement_manager'],
  recurring:   ['super_admin', 'ops_admin', 'ops_manager', 'procurement_manager', 'client_admin', 'client_approver', 'client_user'],
  // Phase 2: Pipeline & Due Items are now tabs inside the "Orders" hub (page id
  // `orders`). They stay reachable off-nav so dashboard/report shortcuts and
  // #orders/pipeline · #orders/due deep links keep working for these roles.
  pipeline:         ['super_admin', 'ops_admin'],
  consolidated_due: ['super_admin', 'ops_admin'],
  // Admin full-page order view (#order_view/<id>) — reached from the Order Queue.
  order_view:       ['super_admin', 'ops_admin'],
  // Client order detail (#client_order/<id>) — reached from the client My Orders list.
  client_order:     ['client_admin', 'client_approver', 'client_user', 'site_admin'],
  // Phase 2: Track Delivery is now a tab inside the client "My Orders" hub.
  track_delivery:   ['client_admin', 'client_approver', 'client_user', 'site_admin'],
  // Phase 3: the delivery sub-pages are now tabs inside the "Deliveries" hub
  // (page id `delivery`). They stay reachable off-nav so existing deep links
  // (dashboard shortcuts, post-action redirects) keep working for these roles.
  todays_schedule:   ['super_admin', 'ops_admin', 'delivery_manager'],
  delivery_calendar: ['super_admin', 'ops_admin', 'delivery_manager'],
  delivery_routes:   ['super_admin'],
  // Smart Paste Order (004): ops/admin place a draft for a chosen client; a
  // client_admin for their own. Matches the parse-paste/from-paste role gate.
  smart_paste:       ['super_admin', 'ops_admin', 'client_admin'],
  // Quotations access/config (006) — role-gated admin surface (entitlement list,
  // per-user quote-role, pricing/approval settings). Reachable off-nav for ops_admin
  // (whose sidebar has no Admin section) and via the sidebar item for super_admin.
  quote_admin:       ['super_admin', 'ops_admin'],
};

function getDefaultPage() {
  if (quoteOnlyUser()) return 'quotations';   // focused quote user lands on their workspace
  const nav = APP.user.nav;
  if (nav === 'vendor' || nav === 'vendor_user') return 'dashboard';
  if (nav === 'client_user') return 'place_order';
  return 'dashboard';
}

// ── Sidebar nav ────────────────────────────────────────────
// Accordion state: at most one collapsible section is open at a time. We persist
// the single open section's label (empty = all collapsed) rather than a set.
function navPrefLoad() {
  if (APP._navOpen === undefined) { try { APP._navOpen = localStorage.getItem('sp_nav_open') || null; } catch { APP._navOpen = null; } }
}
function navPrefSave() { try { APP._navOpen ? localStorage.setItem('sp_nav_open', APP._navOpen) : localStorage.removeItem('sp_nav_open'); } catch {} }

// Apply accordion state to the DOM: open the one section whose label matches
// `openLabel`, collapse every other collapsible section, and persist the choice.
function applyAccordion(openLabel) {
  const wrap = document.getElementById('sidebar-nav'); if (!wrap) return;
  wrap.querySelectorAll('.nav-section-toggle').forEach(tog => {
    const lbl = (tog.querySelector('.nav-section-label')?.textContent || '').trim();
    const body = document.getElementById('nav-sec-' + lbl.replace(/\s+/g,'_'));
    const collapsed = lbl !== openLabel;
    tog.classList.toggle('collapsed', collapsed);
    if (body) {
      body.classList.toggle('collapsed', collapsed);
      body.style.maxHeight = collapsed ? '0' : (body.children.length * 44 + 'px');
    }
  });
  APP._navOpen = openLabel || null;
  navPrefSave();
}

function buildNav() {
  const nav = APP.user.nav;
  const base = NAV[nav] || NAV.platform;
  const quoteTile = { section:'Quotations' };
  const quoteItem = { id:'quotations', label:'Quotations', icon:iconFile, badge:null };
  // Focused quote user → sidebar is Home + Quotations only (the rest of the ERP is
  // hidden). Admins keep their full sidebar with the Quotations tile appended.
  // The tile stays out of the static NAV so the offline smoke never sees it and so
  // grant/revoke takes effect with no deploy.
  let items;
  if (quoteOnlyUser()) {
    items = [{ section:'Home' }, { id:'dashboard', label:'Home', icon:iconHome, badge:null }, quoteTile, quoteItem];
  } else if (APP.quoteAccess && APP.quoteAccess.enabled) {
    items = [...base, quoteTile, quoteItem];
  } else {
    items = base;
  }
  // Per-item role gate: an item with `only` shows only to those roles (sections and
  // items without `only` are unaffected).
  items = items.filter(it => !it.only || (APP.user && it.only.includes(APP.user.role)));
  navPrefLoad();

  // Group items into sections
  const sections = [];
  let current = null;
  items.forEach(item => {
    if (item.section) {
      current = { label: item.section, items: [] };
      sections.push(current);
    } else if (current) {
      current.items.push(item);
    }
  });

  // Resolve the single section that should be open (accordion). Prefer the
  // persisted choice; otherwise open the section holding the current page, and
  // fall back to the first collapsible section so exactly one group is open.
  const collapsibleLabels = sections.slice(1).map(s => s.label);
  let openLabel = collapsibleLabels.includes(APP._navOpen) ? APP._navOpen : null;
  if (!openLabel) {
    const secOfCur = APP.page ? sections.find((s, i) => i > 0 && s.items.some(it => it.id === APP.page))?.label : null;
    openLabel = secOfCur || collapsibleLabels[0] || null;
  }
  APP._navOpen = openLabel; navPrefSave();

  const html = sections.map((sec, idx) => {
    const isFirst = idx === 0;
    const collapsed = !isFirst && sec.label !== openLabel;
    const bodyMaxH = sec.items.length * 44 + 'px';

    const headerHtml = isFirst
      ? `<div class="nav-section"><span class="nav-section-label">${sec.label}</span></div>`
      : `<div class="nav-section-toggle${collapsed ? ' collapsed' : ''}" ${dataAct('toggleNavSection', sec.label)}>
           <span class="nav-section-label">${sec.label}</span>
           <span class="nav-toggle-arrow">▶</span>
         </div>`;

    const itemsHtml = sec.items.map(item => `
      <div class="nav-item${item.id === 'dashboard' ? ' nav-item--home' : ''}" id="nav-${item.id}"
        role="button" tabindex="0" aria-label="${item.label}" ${dataAct('navigate', item.id)} title="${item.label}">
        <span class="nav-item-icon">${navIcon(item)}</span>
        <span class="nav-item-label">${item.label}</span>
        ${item.badge ? `<span class="nav-item-badge" aria-hidden="true">${item.badge}</span>` : ''}
      </div>`).join('');

    return headerHtml + (isFirst
      ? itemsHtml
      : `<div class="nav-section-body${collapsed ? ' collapsed' : ''}" id="nav-sec-${sec.label.replace(/\s+/g,'_')}" style="max-height:${collapsed ? '0' : bodyMaxH}">${itemsHtml}</div>`);
  }).join('');

  const collapseBtn = `<button class="nav-collapse-btn" ${dataAct('collapseSidebar')} title="Collapse menu">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/><path d="M21 18l-6-6 6-6" opacity=".5"/></svg>
    <span class="nav-collapse-lbl">Collapse</span></button>`;

  // Menu search — super admin only (their sidebar is the largest)
  const searchHtml = nav === 'platform' ? `
    <div class="nav-search-wrap">
      <svg class="nav-search-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
      <input id="nav-search" class="nav-search" type="search" placeholder="Search menu…" autocomplete="off" spellcheck="false"
        ${dataInputVal('filterNav')} data-keydown="navSearchKey">
    </div>
    <div id="nav-no-results" class="nav-no-results" style="display:none">No menu matches.</div>` : '';

  document.getElementById('sidebar-nav').innerHTML = searchHtml + html + collapseBtn;
  applyNavBadges(); // re-apply any cached live counts over the static "!" badges

  // restore persisted icon-rail state (desktop only)
  const sb = document.getElementById('sidebar');
  if (sb && window.innerWidth > 768) {
    let rail = false; try { rail = localStorage.getItem('sp_nav_rail') === '1'; } catch {}
    sb.classList.toggle('collapsed', rail);
  }
}

// Live-filter the sidebar menu by label (super-admin search box). Matching items
// stay, their sections force-open; empty query restores the persisted state.
function filterNav(q) {
  const wrap = document.getElementById('sidebar-nav'); if (!wrap) return;
  q = (q || '').trim().toLowerCase();
  const items = [...wrap.querySelectorAll('.nav-item')];
  const nores = document.getElementById('nav-no-results');

  if (!q) {
    items.forEach(el => { el.style.display = ''; });
    // headers may have been hidden while searching — reveal them, then restore
    // the single-open accordion state.
    wrap.querySelectorAll('.nav-section-toggle, .nav-section').forEach(h => { h.style.display = ''; });
    navPrefLoad();
    applyAccordion(APP._navOpen);
    if (nores) nores.style.display = 'none';
    return;
  }

  let any = false;
  items.forEach(el => {
    const label = (el.querySelector('.nav-item-label')?.textContent || '').toLowerCase();
    const match = label.includes(q);
    el.style.display = match ? '' : 'none';
    if (match) any = true;
  });
  // Collapsible sections: open + show only those with a visible item
  wrap.querySelectorAll('.nav-section-body').forEach(body => {
    const hasVisible = [...body.querySelectorAll('.nav-item')].some(it => it.style.display !== 'none');
    body.classList.remove('collapsed');
    body.style.maxHeight = hasVisible ? 'none' : '0';
    const hdr = body.previousElementSibling;
    if (hdr) { hdr.classList.remove('collapsed'); hdr.style.display = hasVisible ? '' : 'none'; }
  });
  // First (non-collapsible) section header: its items are direct siblings
  const firstHdr = wrap.querySelector('.nav-section');
  if (firstHdr) {
    let anyFirst = false, n = firstHdr.nextElementSibling;
    while (n && n.classList.contains('nav-item')) { if (n.style.display !== 'none') anyFirst = true; n = n.nextElementSibling; }
    firstHdr.style.display = anyFirst ? '' : 'none';
  }
  if (nores) nores.style.display = any ? 'none' : '';
}

function navSearchKey(e) {
  if (e.key === 'Escape') { e.target.value = ''; filterNav(''); e.target.blur(); }
  else if (e.key === 'Enter') {
    const first = [...document.querySelectorAll('#sidebar-nav .nav-item')].find(el => el.style.display !== 'none');
    if (first) { e.target.value = ''; filterNav(''); navigate(first.id.replace('nav-', '')); }
  }
}

// Live sidebar badge counts (#6). Replaces the static "!" with real numbers
// from /api/nav-badges for internal-ops roles; a zero count clears the badge.
async function updateNavBadges(force) {
  if (!APP.user) return;
  const internalNavs = ['platform','ops','procurement','warehouse','delivery','delivery_exec','finance'];
  if (!internalNavs.includes(APP.user.nav)) return;
  const now = Date.now();
  if (!force && APP._navBadgesAt && now - APP._navBadgesAt < 25000) { applyNavBadges(); return; }
  APP._navBadgesAt = now;
  const counts = await api('/nav-badges').catch(() => null);
  if (!counts) return;
  APP._navBadges = counts;
  applyNavBadges();
}
function applyNavBadges() {
  const counts = APP._navBadges; if (!counts) return;
  Object.keys(counts).forEach(id => {
    const item = document.getElementById('nav-' + id);
    if (!item) return;
    const num = Number(counts[id]) || 0;
    let badge = item.querySelector('.nav-item-badge');
    if (num > 0) {
      if (!badge) { badge = document.createElement('span'); badge.className = 'nav-item-badge'; badge.setAttribute('aria-hidden', 'true'); item.appendChild(badge); }
      badge.textContent = num > 99 ? '99+' : String(num);
    } else if (badge) {
      badge.remove();
    }
  });
}

function toggleNavSection(label) {
  navPrefLoad();
  // Clicking the open section closes it; clicking any other opens it and
  // collapses the rest (accordion — one group open at a time).
  applyAccordion(APP._navOpen === label ? null : label);
}

// Ensure the section holding the active page is the open one, and reveal it
function revealActiveNavItem(page) {
  const navEl = document.getElementById('nav-' + page);
  if (!navEl) return;
  const body = navEl.closest('.nav-section-body');
  if (body) {
    const label = (body.previousElementSibling?.querySelector('.nav-section-label')?.textContent || '').trim();
    if (label && label !== APP._navOpen) applyAccordion(label);
  }
  if (!document.getElementById('sidebar')?.classList.contains('collapsed'))
    navEl.scrollIntoView({ block: 'nearest' });
}

function toggleSidebar() {
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('sidebar-overlay');
  if (window.innerWidth <= 768) {
    sidebar.classList.toggle('mobile-open');
    overlay?.classList.toggle('show');
  } else {
    collapseSidebar();
  }
}

// Desktop icon-rail toggle, persisted
function collapseSidebar() {
  const sidebar = document.getElementById('sidebar');
  if (!sidebar) return;
  const rail = sidebar.classList.toggle('collapsed');
  try { localStorage.setItem('sp_nav_rail', rail ? '1' : '0'); } catch {}
}

function closeMobileSidebar() {
  document.getElementById('sidebar')?.classList.remove('mobile-open');
  document.getElementById('sidebar-overlay')?.classList.remove('show');
}

// ── Navigate ───────────────────────────────────────────────
const PAGE_MAP = {
  dashboard: 'renderDashboard',
  place_order: 'renderPlaceOrder',
  recurring: 'renderRecurring',
  my_orders: 'renderMyOrdersHub',
  track_delivery: 'renderTrackDelivery',
  orders: 'renderOrdersHub',
  order_view: 'renderOrderFull',
  client_order: 'renderClientOrder',
  dc_billing: 'renderDCBilling',
  inventory: 'renderInventory',
  vendors: 'renderVendors',
  procurement: 'renderProcurement',
  dc_manager: 'renderDCManager',
  warehouse: 'renderWarehouse',
  delivery: 'renderDeliveriesHub',
  clients: 'renderClients',
  service_desk: 'renderServiceDesk',
  reports: 'renderReports',
  exec_bi: 'renderExecBI',
  client_reports: 'renderClientReports',
  approvals: 'renderApprovals',
  users: 'renderUsers',
  settings: 'renderSettings',
  vendor_pos: 'renderVendorPOs',
  vendor_invoices: 'renderVendorInvoices',
  vendor_payments: 'renderVendorPayments',
  delivery_routes: 'renderDeliveryRoutes',
  dunning: 'renderDunning',
  import_data: 'renderImportData',
  templates: 'renderTemplates',
  sla_dashboard: 'renderSLADashboard',
  approval_chains: 'renderApprovalChains',
  fulfilment: 'renderFulfilment',
  staff: 'renderStaff',
  porter_expenses: 'renderPorterExpenses',
  todays_schedule: 'renderTodaysSchedule',
  delivery_calendar: 'renderDeliveryCalendar',
  consolidated_orders: 'renderConsolidatedOrders',
  consolidated_report: 'renderConsolidatedReport',
  consolidated_due: 'renderConsolidatedDue',
  client_budget: 'renderClientBudget',
  client_consumption: 'renderClientConsumption',
  my_inventory: 'renderMyInventory',
  orders_inventory: 'renderOrdersInventory',
  alerts: 'renderAlerts',
  pipeline: 'renderPipeline',
  next_actions: 'renderNextActions',
  over_delivery_audit: 'renderOverDeliveryAudit',
  zones: 'renderZonesPage',
  catalog: 'renderCatalog',
  // Phase 3 Finance (003-finance-ar): Receivables cockpit (finance/ops/super) and
  // the client-facing statement (client_*).
  receivables: 'renderReceivables',
  payables: 'renderPayables',
  reminders: 'renderReminders',
  reconciliation: 'renderReconciliation',
  finance_dashboard: 'renderFinanceDashboard',
  finance_setup: 'renderFinanceSetup',
  my_statement: 'renderMyStatement',
  my_invoices: 'renderMyInvoices',
  // Sales Analytics (app.17) — super-admin only (platform nav).
  sales_analytics: 'renderSalesAnalytics',
  // Sales (Zoho) details — super-admin only; Zoho Books invoice mirror.
  sales_details: 'renderSalesDetails',
  // Zoho Delivery Challans — read-only finance register (Billing & Finance).
  zoho_dc: 'renderZohoDC',
  // Smart Paste Order (app.19) — off-nav page reached via the ordering surface;
  // ACL lives in ACTION_PAGES (matches the endpoint role gate).
  smart_paste: 'renderSmartPaste',
  // Quotations (006): the entitlement-gated workspace + the role-gated admin surface.
  quotations: 'renderQuotations',
  quote_admin: 'renderQuoteAdmin',
  // R3: a Client Admin / Site Admin read-only all-sites overview (self-serve).
  my_sites: 'renderMySites',
};

// ── Lazy module loading (Phase 1) ───────────────────────────────────────────
// Each page's render fn lives in a feature module (app.NN-*.js). Only core + the
// eager modules (app.02 dashboard, app.12 fulfilment — its boot listener) load up
// front; the rest load on first navigation. window.__MODULES (defined in index.html
// so CI stamps the ?v=) maps a module key → its versioned URL. PAGE_MODULE maps a
// page → the module key that defines its render fn (generated from PAGE_MAP).
// Rollback: set window.EAGER_MODULES = true in index.html to load everything at boot.
const PAGE_MODULE = {
  dashboard:'app.02-dashboard', place_order:'app.03-ordering', recurring:'app.21-recurring',
  my_orders:'app.04-orders-delivery', track_delivery:'app.04-orders-delivery', orders:'app.04-orders-delivery',
  order_view:'app.04-orders-delivery', client_order:'app.04-orders-delivery', dc_billing:'app.05-billing-inventory',
  inventory:'app.05-billing-inventory', vendors:'app.06-vendors-procurement', procurement:'app.06-vendors-procurement',
  dc_manager:'app.06-vendors-procurement', warehouse:'app.07-warehouse-delivery', delivery:'app.07-warehouse-delivery',
  clients:'app.08-clients-desk-approvals', service_desk:'app.08-clients-desk-approvals', reports:'app.09-reports',
  exec_bi:'app.09-reports', client_reports:'app.09-reports', approvals:'app.08-clients-desk-approvals',
  users:'app.10-calendar-users-settings', settings:'app.10-calendar-users-settings', vendor_pos:'app.11-vendor-portal-features',
  vendor_invoices:'app.11-vendor-portal-features', vendor_payments:'app.11-vendor-portal-features', delivery_routes:'app.11-vendor-portal-features',
  dunning:'app.11-vendor-portal-features', import_data:'app.11-vendor-portal-features', templates:'app.11-vendor-portal-features',
  sla_dashboard:'app.11-vendor-portal-features', approval_chains:'app.11-vendor-portal-features', fulfilment:'app.12-fulfilment-staff',
  staff:'app.12-fulfilment-staff', porter_expenses:'app.12-fulfilment-staff', todays_schedule:'app.12-fulfilment-staff',
  delivery_calendar:'app.10-calendar-users-settings', consolidated_orders:'app.12-fulfilment-staff', consolidated_report:'app.09-reports',
  consolidated_due:'app.12-fulfilment-staff', client_budget:'app.02-dashboard', client_consumption:'app.09-reports',
  my_inventory:'app.03-ordering', orders_inventory:'app.13-orders-inventory', alerts:'app.02-dashboard',
  pipeline:'app.14-pipeline', next_actions:'app.14-pipeline', over_delivery_audit:'app.14-pipeline',
  zones:'app.10-calendar-users-settings', catalog:'app.15-catalog', receivables:'app.16-finance',
  payables:'app.16-finance', reminders:'app.16-finance', reconciliation:'app.16-finance',
  finance_dashboard:'app.16-finance', finance_setup:'app.16-finance', my_statement:'app.16-finance',
  my_invoices:'app.16-finance', sales_analytics:'app.17-sales-analytics', sales_details:'app.17-sales-analytics',
  zoho_dc:'app.16-finance', smart_paste:'app.19-smart-paste', quotations:'app.20-quotes',
  quote_admin:'app.20-quotes', my_sites:'app.03-ordering',
};
const __modPromise = {};
function __loadMod(key) {
  if (!key) return Promise.resolve();
  if (__modPromise[key]) return __modPromise[key];
  // Already on the page (an eager static <script data-mod>)?
  if (document.querySelector('script[data-mod="' + key + '"]')) return (__modPromise[key] = Promise.resolve());
  const url = (window.__MODULES || {})[key];
  if (!url) return (__modPromise[key] = Promise.resolve());
  __modPromise[key] = new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = url; s.async = false; s.setAttribute('data-mod', key);
    s.onload = () => resolve();
    s.onerror = () => { console.error('[lazy] failed to load module', key, url); resolve(); };
    document.head.appendChild(s);
  });
  return __modPromise[key];
}
function __loadAllRemaining() {
  return Promise.all(Object.keys(window.__MODULES || {}).map(__loadMod)).then(() => { window.__allModulesLoaded = true; });
}
function __ensureModuleFor(page) { return __loadMod(PAGE_MODULE[page]); }
// Once the app is interactive, quietly load the rest so later navigations and any
// cross-module handlers are instant (and the load-on-miss fallbacks rarely fire).
function __preloadModulesSoon() {
  if (window.EAGER_MODULES) { __loadAllRemaining(); return; }
  const go = () => __loadAllRemaining();
  if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 3000 });
  else setTimeout(go, 1200);
}

// Phase 2: pages folded into a hub redirect to the hub on their tab, so every
// existing shortcut / deep link (dashboard tiles, "Open Pipeline →", post-action
// redirects) lands inside the merged surface instead of a bare standalone page.
const HUB_REDIRECT = {
  pipeline:          { page: 'orders',   tab: 'pipeline' },
  consolidated_due:  { page: 'orders',    tab: 'due' },
  track_delivery:    { page: 'my_orders', tab: 'tracking' },
  todays_schedule:   { page: 'delivery',  tab: 'today' },
  delivery_calendar: { page: 'delivery', tab: 'calendar' },
  delivery_routes:   { page: 'delivery', tab: 'routes' },
};
function navigate(page, opts = {}) {
  // Fold a folded page into its hub only when this role may reach both the hub
  // and the sub-page (so the hub never widens access beyond the old menus).
  const rd = HUB_REDIRECT[page];
  if (rd && canAccessPage(rd.page) && canAccessPage(page)) { page = rd.page; opts = { ...opts, tab: rd.tab }; }
  // ACL guard: never render a page outside the current role's navigation.
  if (!canAccessPage(page)) { showToast('That section is not available for your role', 'info'); page = getDefaultPage(); opts = {}; }
  Object.values(APP.charts).forEach(c => { try { c.destroy(); } catch(_) {} });
  APP.charts = {};
  APP.page = page;
  // Guards a lazy render against a faster navigation: a slow module load must not
  // paint a stale page over a newer one. Each navigate bumps the token; the async
  // render only writes if its token is still current.
  const navToken = (APP._navSeq = (APP._navSeq || 0) + 1);
  // Desired initial tab for a tabbed-hub page (Orders / Deliveries). The hub
  // renderer reads this (or the URL hash) to pick which tab to open with.
  APP._navTab = opts.tab || null;
  // Keep the URL hash in sync so tabs are addressable and links are shareable —
  // unless we arrived here *because* the hash changed (avoids a feedback loop).
  if (!opts.fromHash) writeHash(page, opts.tab || null);
  // Remember the current page so a browser reload returns here, not the dashboard.
  try { localStorage.setItem('sp_page', page); } catch (_) {}

  document.querySelectorAll('.nav-item').forEach(el => { el.classList.remove('active'); el.removeAttribute('aria-current'); });
  const navEl = document.getElementById('nav-' + page);
  if (navEl) { navEl.classList.add('active'); navEl.setAttribute('aria-current', 'page'); revealActiveNavItem(page); }

  document.getElementById('breadcrumb').textContent =
    (NAV[APP.user.nav] || []).find(i => i.id === page)?.label || page.replace(/_/g,' ');

  const main = document.getElementById('main-content');
  main.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading…</p></div>`;

  // PAGE_MAP holds render-function names (not references) so the map can be built
  // in core before those functions load from later split files; resolve at nav time.
  // The render fn lives in a feature module that may still be loading, so ensure
  // the page's module first, then resolve + call. A fresher navigation wins.
  const fnName = PAGE_MAP[page];
  const render = () => {
    if (APP._navSeq !== navToken) return true; // superseded — let the newer nav paint
    const fn = window[fnName];
    if (typeof fn === 'function') { fn(main); return true; }
    return false;
  };
  __ensureModuleFor(page).then(() => {
    if (APP._navSeq !== navToken) return;
    try { if (render()) return; }
    catch (err) {
      console.error('[lazy] render threw; loading all modules then retrying', page, err);
    }
    // Render fn still missing (or threw) — the page may draw from several modules.
    // Load everything, then try once more; only then fall back to notImplemented.
    __loadAllRemaining().then(() => {
      if (APP._navSeq !== navToken) return;
      try { if (render()) return; } catch (e2) { console.error('[lazy] render failed after full load', page, e2); }
      main.innerHTML = notImplemented(page);
    });
  });

  ensureClientFAB();
  closeMobileSidebar();
  updateNavBadges(); // keep counts fresh as staff work (throttled to ~25s)
}

/* ── Addressable tabs (hash routing) ────────────────────────
   The URL hash is the source of truth for the current page and, for tabbed
   hubs, the active tab: "#orders" or "#orders/pipeline". A hub registers an
   in-place tab switcher with registerHub(page, fn) so back/forward and hash
   edits flip the tab without a full re-render; navigate() writes the hash so
   deep links stay shareable. Our own hash writes are remembered per page
   (_hubTabWritten) so the hashchange they fire is ignored — only genuine
   back/forward or manual edits flip a tab. */
const APP_HUBS = {};            // page id -> (tabKey) => void  (in-place switch)
const _hubTabWritten = {};      // page id -> last tab we wrote to the hash ourselves
function registerHub(page, switchFn) { APP_HUBS[page] = switchFn; }

// Reflect the active hub tab in the topbar breadcrumb ("Hub › Tab"). navigate()
// sets the breadcrumb to the page label; hubs call this so switching a tab (which
// does not re-run navigate) keeps the breadcrumb in step with what's on screen.
function setHubBreadcrumb(page, tabLabel) {
  const el = document.getElementById('breadcrumb'); if (!el) return;
  const pageLabel = (NAV[APP.user?.nav] || []).find(i => i.id === page)?.label || page.replace(/_/g, ' ');
  el.textContent = tabLabel ? `${pageLabel} › ${tabLabel}` : pageLabel;
}

function parseHash() {
  const raw = (location.hash || '').replace(/^#\/?/, '');
  if (!raw) return { page: null, tab: null };
  const [page, tab] = raw.split('/');
  return { page: page || null, tab: tab || null };
}
// Write the hash and remember the tab we set, so the hashchange event our own
// write fires is recognised as self-generated (no timing races): onHashChange
// only reacts when the hash names a tab that differs from what we last wrote.
function writeHash(page, tab) {
  _hubTabWritten[page] = tab || null;
  const want = '#' + page + (tab ? '/' + tab : '');
  if (location.hash !== want) location.hash = want;
}
// The tab a hub should open with: the hash's tab if this hub knows it, else the
// pending nav tab, else the fallback. Hubs call this at render time.
function routeTab(page, allowed, fallback) {
  const { page: hp, tab } = parseHash();
  if (hp === page && tab && allowed.includes(tab)) return tab;
  if (APP._navTab && allowed.includes(APP._navTab)) return APP._navTab;
  return fallback;
}
function onHashChange() {
  if (!APP.user) return;
  const { page, tab } = parseHash();
  if (!page || !canAccessPage(page)) return;
  if (page !== APP.page) { navigate(page, { tab, fromHash: true }); return; }
  // Same page: flip the hub tab in place — but ignore the echo of our own write
  // (tab already equals what we last set), so only real back/forward acts.
  const sw = APP_HUBS[page];
  if (sw && tab && _hubTabWritten[page] !== tab) sw(tab);
}

/* Shared tab-bar styling for addressable hubs (Orders, etc.). */
let _hubCssDone = false;
function injectHubCss() {
  if (_hubCssDone) return; _hubCssDone = true;
  const css = `
  .hub-tabs{display:flex;gap:4px;flex-wrap:wrap;border-bottom:1px solid var(--border);margin-bottom:16px}
  .hub-tab{appearance:none;background:none;border:none;border-bottom:2px solid transparent;cursor:pointer;
    font-size:.9rem;font-weight:700;color:var(--text-muted);padding:9px 14px;border-radius:8px 8px 0 0;white-space:nowrap}
  .hub-tab:hover{color:var(--text,#15303d);background:var(--bg,#f4f7f9)}
  .hub-tab.on{color:var(--primary);border-bottom-color:var(--primary)}
  .hub-tab:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
  .hub-badge{display:inline-block;margin-left:6px;min-width:18px;padding:0 6px;border-radius:20px;
    font-size:.68rem;font-weight:800;line-height:18px;text-align:center;vertical-align:middle;
    background:var(--danger,#ef4444);color:#fff}`;
  const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s);
}

/* ── Order lifecycle phases (phase-based status stepper) ─────
   The order FSM has ~14 statuses; operators think in five phases. This is the
   single source of truth mapping each status to a phase — used by the shared
   stepper component and the Orders-queue phase filter. */
const ORDER_PHASES = [
  { key:'placed',     label:'Placed',     icon:'📝', statuses:['DRAFT','PENDING_PRICING','SUBMITTED'] },
  { key:'approved',   label:'Approved',   icon:'✅', statuses:['PENDING_APPROVAL','APPROVED','ACKNOWLEDGED'] },
  { key:'fulfilment', label:'Fulfilment', icon:'📦', statuses:['INVENTORY_CHECK','VENDOR_PO_RAISED','READY_TO_PICK','PICKED','QUALITY_CHECK'] },
  { key:'shipment',   label:'Shipment',   icon:'🚚', statuses:['IN_SHIPMENT','PARTIALLY_CLOSED'] },
  { key:'delivered',  label:'Delivered',  icon:'🏁', statuses:['CLOSED','DELIVERED','RECEIVED'] },
];
function orderPhaseIndex(status) {
  if (status === 'CANCELLED' || status === 'REJECTED') return -1;
  return ORDER_PHASES.findIndex(p => p.statuses.includes(status));
}
function orderPhaseKey(status) { const i = orderPhaseIndex(status); return i < 0 ? null : ORDER_PHASES[i].key; }

let _stepperCssDone = false;
function injectStepperCss() {
  if (_stepperCssDone) return; _stepperCssDone = true;
  const css = `
  .ophase{display:flex;align-items:center;gap:0;flex-wrap:nowrap;overflow-x:auto;padding:4px 0}
  .ostep-node{display:flex;flex-direction:column;align-items:center;gap:5px;flex:0 0 auto;min-width:64px;text-align:center}
  .ostep-dot{width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;
    font-size:.85rem;border:2px solid var(--border);background:var(--surface,#fff);color:var(--text-muted);line-height:1}
  .ostep-lbl{font-size:.68rem;font-weight:700;color:var(--text-muted);white-space:nowrap}
  .ostep-node.done .ostep-dot{background:var(--success,#10b981);border-color:var(--success,#10b981);color:#fff}
  .ostep-node.done .ostep-lbl{color:var(--success,#10b981)}
  .ostep-node.current .ostep-dot{background:var(--primary);border-color:var(--primary);color:#fff;box-shadow:0 0 0 4px color-mix(in srgb,var(--primary) 22%,transparent)}
  .ostep-node.current .ostep-lbl{color:var(--primary)}
  .ostep-bar{flex:1 1 18px;height:3px;min-width:16px;background:var(--border);border-radius:2px;margin:0 -2px 18px}
  .ostep-bar.done{background:var(--success,#10b981)}
  .ophase--compact .ostep-node{min-width:52px}
  .ophase--compact .ostep-dot{width:24px;height:24px;font-size:.72rem}
  .ophase--cancelled .ostep-node.cancelled .ostep-dot{background:var(--danger,#ef4444);border-color:var(--danger,#ef4444);color:#fff}
  .ophase--cancelled .ostep-node.cancelled .ostep-lbl{color:var(--danger,#ef4444)}`;
  const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s);
}
// Reusable horizontal stepper for an order's lifecycle phase. `status` is any
// FSM status; CANCELLED/REJECTED render a red terminal marker.
function phaseStepper(status, opts = {}) {
  injectStepperCss();
  const cancelled = (status === 'CANCELLED' || status === 'REJECTED');
  const cur = orderPhaseIndex(status);
  return `<div class="ophase${opts.compact ? ' ophase--compact' : ''}${cancelled ? ' ophase--cancelled' : ''}" role="list" aria-label="Order progress">
    ${ORDER_PHASES.map((p, i) => {
      const state = cancelled ? (i === 0 ? 'cancelled' : 'todo')
                  : i < cur ? 'done' : i === cur ? 'current' : 'todo';
      const dot = cancelled && i === 0 ? '✕' : state === 'done' ? '✓' : p.icon;
      const node = `<div class="ostep-node ${state}" role="listitem"${state === 'current' ? ' aria-current="step"' : ''}>
        <span class="ostep-dot">${dot}</span>
        <span class="ostep-lbl">${cancelled && i === 0 ? 'Cancelled' : p.label}</span>
      </div>`;
      const bar = i < ORDER_PHASES.length - 1
        ? `<span class="ostep-bar ${(!cancelled && i < cur) ? 'done' : ''}"></span>` : '';
      return node + bar;
    }).join('')}
  </div>`;
}

/* ── Persistent quick-action FAB (client roles) ───────────── */
function ensureClientFAB() {
  const isClient = ['client','client_user','approver'].includes(APP.user?.nav);
  let fab = document.getElementById('client-fab');
  // The order page has its own cart bar + action buttons; the floating FAB would
  // overlap them, so hide it there.
  if (!isClient || APP.page === 'place_order') { if (fab) fab.remove(); return; }
  if (fab) { fab.querySelector('#fab-menu').style.display='none'; fab.querySelector('#fab-main').textContent='+'; return; }

  fab = document.createElement('div');
  fab.id = 'client-fab';
  fab.style.cssText = 'position:fixed;bottom:22px;right:22px;z-index:500;display:flex;flex-direction:column;align-items:flex-end;gap:10px';
  fab.innerHTML = `
    <div id="fab-menu" style="display:none;flex-direction:column;gap:8px;align-items:flex-end">
      <button ${dataAct('fabNav', 'place_order')} style="display:flex;align-items:center;gap:8px;background:var(--surface);border:1px solid var(--border);border-radius:24px;padding:9px 16px;cursor:pointer;font-size:.82rem;font-weight:700;color:var(--navy);box-shadow:0 4px 14px rgba(0,0,0,.15)">🛒 New Order</button>
      <button ${dataAct('fabNavCSV')} style="display:flex;align-items:center;gap:8px;background:var(--surface);border:1px solid var(--border);border-radius:24px;padding:9px 16px;cursor:pointer;font-size:.82rem;font-weight:700;color:var(--navy);box-shadow:0 4px 14px rgba(0,0,0,.15)">📋 Upload Order Sheet</button>
      <button ${dataAct('fabNav', 'my_inventory')} style="display:flex;align-items:center;gap:8px;background:var(--surface);border:1px solid var(--border);border-radius:24px;padding:9px 16px;cursor:pointer;font-size:.82rem;font-weight:700;color:var(--navy);box-shadow:0 4px 14px rgba(0,0,0,.15)">📉 Log Use</button>
    </div>
    <button id="fab-main" ${dataAct('toggleFAB')} title="Quick actions"
      style="width:54px;height:54px;border-radius:50%;background:var(--primary);color:#fff;border:none;font-size:1.7rem;font-weight:400;cursor:pointer;box-shadow:0 6px 18px rgba(13,148,136,.45);display:flex;align-items:center;justify-content:center;line-height:1;transition:transform .2s">+</button>`;
  document.body.appendChild(fab);
}

function toggleFAB() {
  const menu = document.getElementById('fab-menu');
  const main = document.getElementById('fab-main');
  if (!menu || !main) return;
  const open = menu.style.display !== 'none';
  menu.style.display = open ? 'none' : 'flex';
  main.textContent = open ? '+' : '×';
  main.style.transform = open ? '' : 'rotate(90deg)';
}

// ── Notifications ──────────────────────────────────────────
async function loadNotifications() {
  const data = await api('/notifications');
  if (!data) return;
  const unread = data.filter(n => !n.read_flag).length;
  document.querySelector('.notif-badge').textContent = unread || '';
  document.querySelector('.notif-badge').style.display = unread ? '' : 'none';
  const list = document.getElementById('notif-list');
  list.innerHTML = data.map(n => `
    <div class="notif-item${n.read_flag ? '' : ' unread'}">
      <div class="notif-text">${h(n.message)}</div>
      <div class="notif-time">${timeAgo(n.created_at)}</div>
    </div>`).join('') || '<div style="padding:16px;text-align:center;color:var(--text-muted)">No notifications</div>';
}

function toggleNotifications() {
  document.getElementById('notif-panel').classList.toggle('hidden');
}
function closeNotifications() {
  document.getElementById('notif-panel').classList.add('hidden');
  api('/notifications/read-all', { method: 'POST' });
  document.querySelector('.notif-badge').style.display = 'none';
}

// ── Helpers ────────────────────────────────────────────────
// Item search normalisation + matcher. A naive `name.includes(query)` fails the
// moment the typed text carries extra words a stored name doesn't — a pasted
// label with "(MRP 20)", a different pack-size spacing ("250ml" vs "250 ML"), or
// reordered words. searchNorm() drops "(MRP 20)"-style price noise and punctuation;
// itemSearchMatch() requires EVERY query token to appear in the combined fields,
// as a plain substring OR against the space-removed haystack (so "250ml" matches a
// stored "250 ML"). Order-independent and noise-tolerant; an empty query matches all.
function searchNorm(s) {
  return String(s == null ? '' : s).toLowerCase()
    .replace(/\(?\s*mrp\s*[-:]?\s*\d+(?:\.\d+)?\s*\)?/gi, ' ') // drop "(MRP 20)" / "mrp 20"
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function itemSearchMatch(query, ...fields) {
  const tokens = searchNorm(query).split(' ').filter(Boolean);
  if (!tokens.length) return true;
  const hay = searchNorm(fields.join(' '));
  const compact = hay.replace(/ /g, '');
  return tokens.every(t => hay.includes(t) || compact.includes(t));
}
function fmt(n) { return '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 }); }
function fmtNum(n) { return Number(n || 0).toLocaleString('en-IN'); }
function pct(n) { return (+(n || 0)).toFixed(1) + '%'; }

// Line icons for Control Tower KPI tiles (stroke paths, 24×24 viewBox)
const CT_ICON = {
  box:    '<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
  clock:  '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert:  '<path d="M12 3l9 16H3l9-16z"/><path d="M12 10v4"/><path d="M12 17h.01"/>',
  receipt:'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3z"/><path d="M9 8h6"/><path d="M9 12h6"/>',
  bars:   '<path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-7"/><path d="M20 20H3"/>',
  life:   '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.4"/><path d="M5 5l4.2 4.2M14.8 14.8L19 19M19 5l-4.2 4.2M9.2 14.8L5 19"/>',
  truck:  '<path d="M3 7h11v8H3z"/><path d="M14 10h4l3 3v2h-7"/><circle cx="7" cy="17" r="1.6"/><circle cx="17.5" cy="17" r="1.6"/>',
  pick:   '<path d="M4 8h16"/><path d="M6 8l1 11h10l1-11"/><path d="M9 8V5h6v3"/>',
  ticket: '<path d="M4 7h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4z"/><path d="M12 7v12"/>',
};

// Trend delta for a KPI tile. Colour follows whether the move is good/bad for
// THAT metric (goodDir), not the raw direction. Small bases show an absolute
// change instead of a noisy percentage. Renders nothing until history exists.
function ctDelta(trends, key, goodDir) {
  const t = trends && trends[key];
  if (!t || typeof t.delta !== 'number') return '';
  const UP = '<path d="M6 15l6-6 6 6"/>', DOWN = '<path d="M6 9l6 6 6-6"/>', FLAT = '<path d="M5 12h14"/>';
  if (t.delta === 0)
    return `<div class="ct-delta flat"><svg viewBox="0 0 24 24">${FLAT}</svg>0 <span class="ct-win">vs yesterday</span></div>`;
  const dir = t.delta > 0 ? 'up' : 'down';
  const sense = dir === goodDir ? 'good' : 'bad';
  const small = Math.abs(t.prev) < 10;
  const mag = small
    ? (t.delta > 0 ? '+' : '−') + Math.abs(t.delta)
    : Math.round(Math.abs(t.delta) / t.prev * 100) + '%';
  return `<div class="ct-delta ${sense}"><svg viewBox="0 0 24 24">${dir === 'up' ? UP : DOWN}</svg>${mag} <span class="ct-win">vs yesterday</span></div>`;
}
function timeAgo(iso) {
  if (!iso) return '';
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return m + ' min ago';
  if (m < 1440) return Math.floor(m/60) + ' hr ago';
  return Math.floor(m/1440) + ' days ago';
}
function fmtDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-IN', { day:'2-digit', month:'short', year:'numeric' });
}
// Date + time — for logs/audit trails where the clock time matters (e.g. sync history).
function fmtDateTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit', hour12:true });
}

function statusBadge(s) {
  const map = {
    CLOSED:'success', DELIVERED:'success', RESOLVED:'success', INVOICED:'success', RECEIVED:'success',
    IN_SHIPMENT:'info', IN_TRANSIT:'info', IN_PROGRESS:'info', DISPATCHED:'info', ACCEPTED:'info', QUALITY_CHECK:'info',
    PENDING_APPROVAL:'warning', PENDING_PRICING:'warning', SENT:'warning', SCHEDULED:'warning', OPEN:'warning', READY_TO_PICK:'warning', PICKED:'warning',
    CANCELLED:'danger', REJECTED:'danger',
    SUBMITTED:'primary', APPROVED:'primary', ACKNOWLEDGED:'primary',
    VENDOR_PO_RAISED:'purple', INVENTORY_CHECK:'purple',
    DRAFT:'gold', PARTIALLY_CLOSED:'gold',
    HIGH:'danger', MEDIUM:'warning', LOW:'success',
  };
  const cls = map[s] || 'primary';
  // Display-label overrides (internal status codes are unchanged — workflow untouched).
  // PARTIALLY_CLOSED is an OPEN order with deliveries still due, so label it clearly.
  const LABELS = { PARTIALLY_CLOSED: 'Open – Partially Delivered' };
  return `<span class="badge badge-${cls}">${LABELS[s] || s.replace(/_/g,' ')}</span>`;
}

function orderTypeBadge(t) {
  const cfg = { Regular:{cls:'info',label:'Regular'}, Urgent:{cls:'danger',label:'Urgent'}, 'Ad-Hoc':{cls:'gold',label:'Ad-Hoc'} };
  const c = cfg[t] || cfg.Regular;
  return `<span class="badge badge-${c.cls}" style="font-size:.68rem">${c.label}</span>`;
}

function showToast(msg, type = 'success') {
  const t = document.createElement('div');
  t.className = 'toast toast-' + type;
  t.textContent = msg;
  Object.assign(t.style, { position:'fixed', bottom:'24px', right:'24px', zIndex:9999,
    background: type==='error' ? '#dc2626' : type==='info' ? '#3b82f6' : type==='warning' ? '#d97706' : 'var(--navy)', color:'#fff',
    padding:'12px 20px', borderRadius:'8px', fontSize:'.875rem', boxShadow:'0 4px 16px rgba(0,0,0,.2)',
    animation:'slideUp .2s ease' });
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3200);
}

// ---- Modal manager: focus trap, ESC/backdrop close, focus restore, ARIA ----
let _modalPrevFocus = null;
function _modalFocusables() {
  const m = document.getElementById('modal');
  if (!m) return [];
  return [...m.querySelectorAll('a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])')]
    .filter(el => el.offsetParent !== null);
}
function _modalKeydown(e) {
  const overlay = document.getElementById('modal-overlay');
  if (!overlay || overlay.classList.contains('hidden')) return;
  if (e.key === 'Escape') { e.preventDefault(); requestCloseModal(); return; }
  // Keyboard scrolling for the modal body: Arrow/Page/Home/End scroll the
  // content even when focus is on a button. Skipped while typing in a field so
  // the caret/selection keys keep working.
  const SCROLL_KEYS = { ArrowDown:1, ArrowUp:1, PageDown:1, PageUp:1, Home:1, End:1 };
  if (SCROLL_KEYS[e.key]) {
    const ae = document.activeElement;
    const typing = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable);
    const body = document.getElementById('modal-body');
    if (!typing && body && body.scrollHeight > body.clientHeight + 1) {
      const line = 64, page = Math.max(64, body.clientHeight - 48);
      if (e.key === 'Home')      body.scrollTo({ top: 0, behavior: 'smooth' });
      else if (e.key === 'End')  body.scrollTo({ top: body.scrollHeight, behavior: 'smooth' });
      else body.scrollBy({ top: e.key === 'ArrowDown' ? line : e.key === 'ArrowUp' ? -line : e.key === 'PageDown' ? page : -page, behavior: 'smooth' });
      e.preventDefault();
      return;
    }
  }
  if (e.key === 'Tab') {
    const f = _modalFocusables();
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
}
// ESC / backdrop go through here so an in-progress wizard isn't dismissed by
// accident (which would discard unsaved input). Explicit Cancel/Close buttons
// still call closeModal() directly.
function requestCloseModal() {
  if (typeof APP !== 'undefined' && APP && APP._vw) return;
  closeModal();
}
function openModal(title, body, footer = '') {
  const overlay = document.getElementById('modal-overlay');
  const modal = document.getElementById('modal');
  if (overlay.classList.contains('hidden')) _modalPrevFocus = document.activeElement;
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = body;
  document.getElementById('modal-footer').innerHTML = footer;
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'modal-title');
  modal.tabIndex = -1;
  overlay.classList.remove('hidden');
  // Outside-click no longer dismisses the modal — it closes only via the ✕
  // button (or Esc), so a half-filled form isn't lost by an accidental click.
  overlay.onclick = null;
  document.removeEventListener('keydown', _modalKeydown, true);
  document.addEventListener('keydown', _modalKeydown, true);
  setTimeout(() => {
    const bodyEl = document.getElementById('modal-body');
    const f = _modalFocusables();
    const firstIsField = f[0] && /^(INPUT|TEXTAREA|SELECT)$/.test(f[0].tagName);
    // Long, read-only content (e.g. Pick & Pack details) → focus the scroll
    // region so arrows/wheel work immediately. Forms → focus their first field.
    if (bodyEl && bodyEl.scrollHeight > bodyEl.clientHeight + 1 && !firstIsField) bodyEl.focus();
    else (f[0] || modal).focus();
  }, 0);
}
function closeModal() {
  const overlay = document.getElementById('modal-overlay');
  overlay.classList.add('hidden');
  overlay.onclick = null;
  document.removeEventListener('keydown', _modalKeydown, true);
  if (_modalPrevFocus && typeof _modalPrevFocus.focus === 'function') {
    try { _modalPrevFocus.focus(); } catch { /* element gone */ }
  }
  _modalPrevFocus = null;
}

// Record registry + id resolvers. Buttons carry a system-generated id (quote-free)
// instead of a whole record serialized into the onclick attribute — smaller DOM
// and no attribute-escaping fragility. Records are registered inline at render time.
function _regVendor(v) { (APP._vendorById || (APP._vendorById = {}))[v.id] = v; return v.id; }
function _regClient(c) { (APP._clientById || (APP._clientById = {}))[c.id] = c; return c.id; }
function viewVendorById(id) { const v = APP._vendorById && APP._vendorById[id]; if (v) viewVendorModal(v); }
function editVendorById(id) { const v = APP._vendorById && APP._vendorById[id]; if (v) editVendorModal(v); }
function viewClientById(id) { const c = APP._clientById && APP._clientById[id]; if (c) viewClientModal(c); }
function editClientById(id) { const c = APP._clientById && APP._clientById[id]; if (c) editClientModal(c); }

// ---- Event delegation (replaces inline onclick, step toward a strict CSP) ----
// Markup carries data-act="fnName" and data-args="<json array>"; a single document
// listener resolves the global function and calls it with the decoded args. The
// dataAct() helper JSON-encodes args and HTML-escapes them (so names with quotes/
// apostrophes are safe), returning the attribute pair to drop into a tag.
function dataAct(fn, ...args) {
  return `data-act="${fn}"${args.length ? ` data-args="${h(JSON.stringify(args))}"` : ''}`;
}
// Shared client-name label: show the legal name AND the display name together so
// two entities with the same legal name are told apart. Use everywhere a client's
// legal name is shown. Returns escaped HTML; pass the raw legal + display strings.
function clientLabel(legal, display) {
  const L = (legal == null ? '' : String(legal)).trim();
  const D = (display == null ? '' : String(display)).trim();
  if (D && D !== L) return `${h(L)} <span class="u-muted" style="font-weight:600">· ${h(D)}</span>`;
  return h(L || D || '—');
}
// Plain-text variant (for titles/attributes where HTML isn't rendered).
function clientLabelText(legal, display) {
  const L = (legal == null ? '' : String(legal)).trim();
  const D = (display == null ? '' : String(display)).trim();
  return (D && D !== L) ? `${L} · ${D}` : (L || D || '—');
}
// DC identity (two-line): primary = client display name · site; secondary (muted) =
// legal name. Reads client_name / client_display_name / site_name off a DC row.
// Feature flag with instant fallback: set DC_IDENTITY_V2 = false to restore the
// legacy legal-name-only display everywhere at once.
const DC_IDENTITY_V2 = true;
function _dcParts(dc) {
  dc = dc || {};
  return {
    legal: String(dc.client_name == null ? '' : dc.client_name).trim(),
    disp: String(dc.client_display_name == null ? '' : dc.client_display_name).trim(),
    site: String(dc.site_name == null ? '' : dc.site_name).trim(),
    code: String(dc.site_code == null ? '' : dc.site_code).trim(),
  };
}
// The site label with its code in parentheses, e.g. "Hyderabad (HYD)".
function _dcSiteLabel(site, code) {
  if (!site) return '';
  return code ? `${site} (${code})` : site;
}
function dcIdentityText(dc) {
  const { legal, disp, site, code } = _dcParts(dc);
  if (!DC_IDENTITY_V2) return legal || 'Unknown client';
  const name = disp || legal || 'Unknown client';
  const siteLabel = _dcSiteLabel(site, code);
  return siteLabel ? `${name} · ${siteLabel}` : name;
}
function dcIdentityHtml(dc) {
  const { legal, disp, site, code } = _dcParts(dc);
  if (!DC_IDENTITY_V2) return `<span>${h(legal || 'Unknown client')}</span>`;
  const name = disp || legal || 'Unknown client';
  const siteLabel = _dcSiteLabel(site, code);
  const primary = siteLabel ? `${name} · ${siteLabel}` : name;
  const admin = ['super_admin', 'ops_admin', 'ops_manager', 'warehouse_exec'].includes(APP.user?.role || '');
  let sec = '';
  if (disp && legal && legal.toLowerCase() !== disp.toLowerCase()) sec = h(legal);
  else if (!disp && admin) sec = '<span style="font-style:italic">No display name set</span>';
  const trunc = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%';
  return `<div style="min-width:0"><div title="${h(primary)}" style="${trunc};font-weight:600;color:var(--text)">${h(primary)}</div>` +
    (sec ? `<div title="${h(legal)}" style="${trunc};font-size:.74rem;color:var(--text-muted);font-weight:400">${sec}</div>` : '') + `</div>`;
}
// Multi-Site DC Bill-To / Ship-To block (instant fallback = don't show the split panel;
// the compact identity line above is unaffected). Backed by the challan's dispatch snapshot.
const DC_BILLTO_SHIPTO_V2 = true;
function dcAddressBlock(dc) {
  if (!DC_BILLTO_SHIPTO_V2 || !dc) return '';
  const billName = String(dc.bill_to_name || '').trim();
  const shipName = String(dc.ship_to_name || '').trim();
  if (!billName && !shipName) return ''; // no snapshot yet (e.g. a pre-dispatch or legacy challan)
  const panel = (label, name, addr, gstin, code) => `
    <div style="flex:1;min-width:200px;border:1px solid var(--border);border-radius:8px;padding:10px 12px;background:var(--surface-2,rgba(128,128,128,.04))">
      <div style="font-size:.62rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--text-muted);margin-bottom:4px">${label}</div>
      <div style="font-weight:700;font-size:.86rem;color:var(--navy,inherit)">${h(name || '—')}${code ? ` <span style="color:var(--text-muted);font-weight:600;font-size:.76rem">(${h(code)})</span>` : ''}</div>
      ${addr ? `<div style="font-size:.78rem;color:var(--text-muted);margin-top:3px;white-space:pre-wrap">${h(addr)}</div>` : ''}
      ${gstin ? `<div style="font-size:.72rem;color:var(--text-muted);margin-top:3px">GSTIN: ${h(gstin)}</div>` : ''}
    </div>`;
  return `<div style="display:flex;gap:10px;flex-wrap:wrap;margin:8px 0">
    ${panel('Bill to', billName, dc.bill_to_address, dc.bill_to_gstin, '')}
    ${panel('Ship to', shipName, dc.ship_to_address, dc.ship_to_gstin, dc.ship_to_code)}
  </div>`;
}
// Item 3 feature flag (instant fallback = don't show the client short name · site line).
const CLIENT_SHORTNAME_V2 = true;
// "<short name> · <site>" for a client-facing order row/detail, e.g. "ServiceNow · FW".
// Short name = client display name, falling back to the legal name. Site = its code, else
// its name. Reads client_display_name / client_name / site_code / site_name off the order.
function clientOrderSiteLabel(o) {
  if (!CLIENT_SHORTNAME_V2 || !o) return '';
  const short = String(o.client_display_name == null ? '' : o.client_display_name).trim()
    || String(o.client_name == null ? '' : o.client_name).trim();
  const site = String(o.site_code == null ? '' : o.site_code).trim()
    || String(o.site_name == null ? '' : o.site_name).trim();
  return [short, site].filter(Boolean).join(' · ');
}

// Variant for handlers whose original inline form passed `this` (the clicked
// element) as the last argument, e.g. a tab switcher called with (key, this).
function dataActEl(fn, ...args) {
  return `${dataAct(fn, ...args)} data-el`;
}
// Variant for the common "close the modal, then run fn" pattern.
function dataActClose(fn, ...args) {
  return `${dataAct(fn, ...args)} data-close`;
}

// Canonical KPI / stat tile — the one tile look across the whole app (see the
// `.tile` block in app.css). A coloured accent dot + label, a large value, and
// an optional sub-line. Pass `act` (a dataAct(...)/dataActEl(...) string) to make
// it a clickable button; pass `active:true` for the pressed/selected state used
// by filter tiles. Values/labels are inserted as-is, so callers escape (h()) any
// user-supplied text, exactly as before.
function tileHtml({ label, value, sub = '', accent = 'var(--navy)', active = false, act = '' } = {}) {
  const tag = act ? 'button' : 'div';
  const pressed = act ? ` aria-pressed="${active ? 'true' : 'false'}"` : '';
  return `<${tag} class="tile"${act ? ' ' + act : ''}${pressed}>
    <div class="tile-label"><span class="tile-dot" style="background:${accent}"></span>${label}</div>
    <div class="tile-value">${value}</div>
    ${sub ? `<div class="tile-sub">${sub}</div>` : ''}
  </${tag}>`;
}
// Actions currently running. A write action (one whose handler returns a Promise)
// is keyed by name+args and stays here until it settles, so a second click on the
// same action while it's in flight is a no-op. This is the app-wide guarantee that
// a double-click / double-tap / impatient retry can never place two orders, cut two
// picklists, or fire two dispatches — regardless of which button triggered it.
const _actInFlight = new Set();
function _dispatchAct(e) {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = window[el.dataset.act];
  if (typeof fn !== 'function') {
    // Handler not resolved yet — its module may still be lazy. Load everything
    // once, then replay this event so the click isn't silently dropped.
    if (window.__MODULES && !window.__allModulesLoaded && !el.__lzr) { el.__lzr = 1; __loadAllRemaining().then(() => _dispatchAct(e)); }
    return;
  }
  if (el.hasAttribute('data-prevent')) e.preventDefault();
  if (el.hasAttribute('data-stop')) e.stopPropagation();
  let args = [];
  if (el.dataset.args) { try { args = JSON.parse(el.dataset.args); } catch { /* ignore */ } }
  const key = el.dataset.act + ':' + (el.dataset.args || '');
  if (_actInFlight.has(key)) return; // same action already running — ignore the repeat click
  if (el.hasAttribute('data-close')) closeModal(); // matches inline "closeModal();fn()"
  if (el.hasAttribute('data-tbclose')) closeTbMenus(); // matches "closeTbMenus();fn()"
  const ret = el.hasAttribute('data-el') ? fn(...args, el) : fn(...args);
  // Only async handlers (the write flows) get locked; sync UI actions run freely.
  if (ret && typeof ret.then === 'function') {
    _actInFlight.add(key);
    // App-wide busy feedback for every async action button: disable, gray out, and (when
    // the element carries data-busy="…") swap its label to that text while the request is in
    // flight. One structured pattern so every button — dispatch, confirm delivery, every
    // write flow — looks and behaves the same; restored on settle (no-op if detached).
    const wasDisabled = el.disabled;
    const busyLabel = el.getAttribute && el.getAttribute('data-busy');
    const prevText = (busyLabel != null) ? el.textContent : null;
    const prevOpacity = el.style ? el.style.opacity : '';
    const prevCursor = el.style ? el.style.cursor : '';
    try {
      el.disabled = true; el.setAttribute('aria-busy', 'true');
      if (el.style) { el.style.opacity = '0.6'; el.style.cursor = 'not-allowed'; }
      if (busyLabel != null) el.textContent = busyLabel;
    } catch { /* non-button */ }
    Promise.resolve(ret).finally(() => {
      _actInFlight.delete(key);
      try {
        el.disabled = wasDisabled; el.removeAttribute('aria-busy');
        if (el.style) { el.style.opacity = prevOpacity; el.style.cursor = prevCursor; }
        if (prevText != null) el.textContent = prevText;
      } catch { /* detached */ }
    });
  }
}
document.addEventListener('click', _dispatchAct);
// Keyboard activation for the sidebar rows (role="button" divs): Enter/Space
// trigger the same navigation as a click, so the menu is keyboard-operable.
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const el = e.target;
  // Enter/Space activates any non-native control we've marked role="button"
  // with a data-act (sidebar rows, procurement tiles, …).
  if (el && el.matches && el.matches('[role="button"][data-act]:not(button):not(a)')) {
    e.preventDefault();
    _dispatchAct(e);
  }
});

// change / input / keydown delegation — same data-args convention as click, with
// optional data-val (pass the element's value) and data-el (pass the element).
function _runData(el, attr) {
  const fn = window[el.getAttribute(attr)];
  if (typeof fn !== 'function') {
    // Handler not resolved yet — load all modules once, then replay.
    if (window.__MODULES && !window.__allModulesLoaded && !el.__lzr) { el.__lzr = 1; __loadAllRemaining().then(() => _runData(el, attr)); }
    return;
  }
  let args = [];
  if (el.dataset.args) { try { args = JSON.parse(el.dataset.args); } catch { /* ignore */ } }
  if (el.hasAttribute('data-val')) args.push(el.value);
  if (el.hasAttribute('data-el')) args.push(el);
  fn(...args);
}
document.addEventListener('change', e => { const el = e.target.closest('[data-change]'); if (el) _runData(el, 'data-change'); });
document.addEventListener('input',  e => { const el = e.target.closest('[data-input]');  if (el) _runData(el, 'data-input'); });
document.addEventListener('keydown', e => {
  const kEl = e.target.closest('[data-keydown]');
  if (kEl) { const fn = window[kEl.getAttribute('data-keydown')]; if (typeof fn === 'function') fn(e); }
  if (e.key === 'Enter') { const el = e.target.closest('[data-enter]'); if (el) _runData(el, 'data-enter'); }
});
function dataChange(fn, ...args) { return `data-change="${fn}"${args.length ? ` data-args="${h(JSON.stringify(args))}"` : ''}`; }
function dataInput(fn, ...args)  { return `data-input="${fn}"${args.length ? ` data-args="${h(JSON.stringify(args))}"` : ''}`; }
function dataChangeVal(fn, ...args) { return `${dataChange(fn, ...args)} data-val`; }
function dataInputVal(fn, ...args)  { return `${dataInput(fn, ...args)} data-val`; }
function dataInputEl(fn, ...args)   { return `${dataInput(fn, ...args)} data-el`; }
function dataEnter(fn, ...args)  { return `data-enter="${fn}"${args.length ? ` data-args="${h(JSON.stringify(args))}"` : ''}`; }
function dataBlur(fn, ...args)   { return `data-blur="${fn}"${args.length ? ` data-args="${h(JSON.stringify(args))}"` : ''}`; }
// focusin/focusout bubble (focus/blur don't), so they can be delegated.
document.addEventListener('focusin', e => {
  const el = e.target;
  if (el.matches && el.matches('[data-selectall]')) el.select();
  const f = el.closest && el.closest('[data-focusact]'); if (f) _runData(f, 'data-focusact');
});
document.addEventListener('focusout', e => { const el = e.target.closest && e.target.closest('[data-blur]'); if (el) _runData(el, 'data-blur'); });
function dataChangeEl(fn, ...args) { return `${dataChange(fn, ...args)} data-el`; }
function dataEnterEl(fn, ...args)  { return `${dataEnter(fn, ...args)} data-el`; }
// data-el appends the element as the LAST argument, so these take (…args, el).
function _blurEl(el) { el.blur(); }
function maskUpper(max, el) { el.value = el.value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, max); }
function maskDigits(max, el) { el.value = el.value.replace(/[^0-9]/g, '').slice(0, max || 9999); }
function toggle2FAEl(id, el) { toggle2FA(id, el.checked); }
function previewCSVEl(tab, el) { previewCSV(el, tab); }
function onScanCapturedEl(dcId, el) { onScanCaptured(el, dcId); }
function toggleDisabledByValue(id, el) { const b = document.getElementById(id); if (b) b.disabled = !el.value; }
function vendorToggleInactive(el) { APP._vendorShowInactive = el.checked; APP._vendorPage = 1; renderVendors(document.getElementById('main-content')); }
function vendorSetCat(el) { APP._vendorCat = el.value; APP._vendorPage = 1; renderVendors(document.getElementById('main-content')); }
// Server-side vendor directory: search / location filter re-query the server
// (debounced) and reset to page 1. The re-render restores focus + caret to the
// field the user is typing in (APP._vendorFocus), so typing is uninterrupted.
function _vendorReload() { renderVendors(document.getElementById('main-content')); }
function vendorSearchInput(el) { APP._vendorSearch = el.value; APP._vendorPage = 1; APP._vendorFocus = 'q'; clearTimeout(APP._vendorTimer); APP._vendorTimer = setTimeout(_vendorReload, 300); }
function vendorLocInput(el) { APP._vendorLoc = el.value; APP._vendorPage = 1; APP._vendorFocus = 'loc'; clearTimeout(APP._vendorTimer); APP._vendorTimer = setTimeout(_vendorReload, 300); }
function vendorGoPage(n) { APP._vendorPage = Math.max(1, n); renderVendors(document.getElementById('main-content')); }
function sdSetClientFilter(el) { APP._sdClientFilter = el.value; navigate('service_desk'); }
function moSearch(el) { APP._moSearch = el.value; moRender(); }
function invSearch(el) { APP._invSearch = el.value.toLowerCase(); APP._invShowAll = false; refreshInvTable(); }
function colorByOrdered(el) { el.style.color = +el.value < +el.dataset.ordered ? 'var(--warning)' : 'inherit'; }
function clampDeliver(max, el) { if (+el.value > max) el.value = max; el.style.color = +el.value < max ? 'var(--warning)' : 'inherit'; }
function clampMax(max, el) { if (+el.value > max) el.value = max; }

// Named handlers extracted from former multi-statement inline onclick bodies, so
// they can be invoked through the delegation dispatcher like any other action.
function _noop() {}
function oqGoto(status) { switchOQMainTab('orders'); switchOQTab(status); }
function moGoTab(t) { APP._moTab = t; moRender(); }
function fabNav(page) { toggleFAB(); navigate(page); }
function fabNavCSV() { toggleFAB(); navigate('place_order'); setTimeout(() => showCSVUploadModal(), 400); }
function invFilterStatus(v, tab) {
  const el = document.getElementById('inv-filter-status');
  if (el) el.value = v;
  filterMyInventoryTable();
  if (tab) switchMyInvTab(tab);
}
function reviewPlaceOrder() { APP._postNavStep = 'review'; navigate('place_order'); }
function sdClearClientFilter() { APP._sdClientFilter = ''; navigate('service_desk'); }
function clearCartToCatalogue() { APP.cart = []; persistCart(); switchOrderStep('catalogue'); showToast('Cart cleared'); }
function stopVoiceAndClose() { stopVoiceIfRecording(); closeModal(); }
function goCriticalStockReport() { navigate('reports'); setTimeout(() => viewReport('critical-stock'), 300); }
function hideEl(id) { const e = document.getElementById(id); if (e) e.style.display = 'none'; }
function clickEl(id) { const e = document.getElementById(id); if (e) e.click(); }
function scrollToEl(id) { const e = document.getElementById(id); if (e) e.scrollIntoView({ behavior: 'smooth' }); }
function toggleParentOpen(el) { el.parentElement.classList.toggle('open'); }
function removeClosestRow(el) { const tr = el.closest('tr'); if (tr) tr.remove(); }
// ── 4SYZ document branding (letterhead on prints / PDFs / CSVs) ─────────
// Editable in Settings → Branding (super-admin), stored server-side. The defaults
// keep documents branded even before the config loads or before anything is set.
// 4SYZ company profile defaults — mirrors the server seed (COMPANY_SEED). Statutory IDs
// (CIN/GSTIN/PAN/registered address/state code) stay blank until a super-admin enters the
// real registered values in Settings → Company Profile.
const BRAND_DEFAULTS = {
  company_name: '4SYZ', legal_name: '4SYZ Workplace Solutions',
  tagline: 'Corporate pantry & workplace supplies',
  cin: '', gstin: '', pan: '', state_code: '',
  address: '', contact: 'accounts@4syz.com', website: 'www.4syz.com',
  logo_url: '/vistarone-logo-primary.svg', accent: '#075B57',  // default document logo (letterhead/PDF); 4SYZ stays the legal name text
};
function brandInfo() {
  const b = { ...BRAND_DEFAULTS, ...(APP.branding || {}) };
  if (!b.company_name) b.company_name = BRAND_DEFAULTS.company_name;   // never blank
  if (!b.accent) b.accent = BRAND_DEFAULTS.accent;
  return b;
}
async function loadBranding() {
  const b = await api('/branding').catch(() => null);
  if (b && !b.error) APP.branding = b;
}
// Quotations (006): ask the server whether this user is entitled. /api/quotes/access
// is exempt from the entitlement gate, so it always answers for an authed user.
// When enabled, rebuild the sidebar so the Quotations tile appears (no deploy needed)
// and refresh its bell badge.
async function loadQuoteAccess() {
  const r = await api('/quotes/access').catch(() => null);
  APP.quoteAccess = (r && !r.error) ? r : { enabled: false };
  const pending = APP._pendingQuotePage; APP._pendingQuotePage = null;
  if (APP.quoteAccess.enabled) {
    buildNav();
    // Focused quote user: if boot landed them on a now-hidden ERP page, send them
    // to their Quotations workspace.
    if (quoteOnlyUser() && APP.page !== 'quotations') { navigate('quotations'); return; }
    // Restore a Quotations page the reload was on (initApp couldn't reach it before
    // access resolved) — keeps reload on the same page.
    if (pending === 'quotations' && APP.page !== 'quotations') { navigate('quotations'); return; }
    const navEl = document.getElementById('nav-' + APP.page);
    if (navEl) { navEl.classList.add('active'); navEl.setAttribute('aria-current', 'page'); }
    if (typeof window.quoteRefreshBell === 'function') window.quoteRefreshBell();
  }
}
function _hexToRgb(hex) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(String(hex || '').trim());
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [30, 41, 59];
}
// Title-block rows (arrays) to prepend to any CSV export.
function brandCsvRows() {
  const b = brandInfo();
  const rows = [[b.legal_name || b.company_name]];
  if (b.address) rows.push([b.address]);
  const ids = [b.gstin ? 'GSTIN: ' + b.gstin : '', b.cin ? 'CIN: ' + b.cin : '', b.pan ? 'PAN: ' + b.pan : ''].filter(Boolean).join('   ');
  if (ids) rows.push([ids]);
  const l3 = [b.contact || '', b.website || ''].filter(Boolean).join('   ');
  if (l3) rows.push([l3]);
  rows.push(['Generated', new Date().toLocaleString()]);
  rows.push([]);                                  // blank separator before the data
  return rows;
}
function _csvEscCell(v) { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }
// Same title block rendered as raw CSV text lines (for helpers that take a string).
function brandCsvPrefix() { return brandCsvRows().map(r => r.map(_csvEscCell).join(',')).join('\n') + '\n'; }
// Letterhead HTML block for print-to-PDF documents (logo or wordmark + details + accent rule).
function brandLetterheadHTML() {
  const b = brandInfo();
  // Navy letterhead band + gold rule (matches the document mocks). Inline styles plus an
  // explicit print-color-adjust so the band actually prints. The logo is forced white for
  // the navy band; with no logo a gold wordmark is used.
  const logo = b.logo_url
    ? `<img src="${h(b.logo_url)}" alt="${h(b.company_name)}" style="height:40px;max-width:180px;object-fit:contain;filter:brightness(0) invert(1)">`
    : `<div style="font-size:23px;font-weight:800;letter-spacing:.2em;color:#c79a4b;text-transform:uppercase">${h(b.company_name)}</div>`;
  const ids = [b.gstin ? 'GSTIN ' + b.gstin : '', b.cin ? 'CIN ' + b.cin : '', b.pan ? 'PAN ' + b.pan : ''].filter(Boolean).join(' · ');
  const details = [b.address, ids, [b.contact, b.website].filter(Boolean).join(' · ')]
    .filter(Boolean).map(s => `<div>${h(s)}</div>`).join('');
  return `<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:20px;background:linear-gradient(155deg,#075B57,#053f3c);color:#fff;padding:18px 22px;border-radius:6px 6px 0 0;-webkit-print-color-adjust:exact;print-color-adjust:exact">
    <div>${logo}<div style="margin-top:6px;font-size:13.5px;font-weight:700">${h(b.legal_name || b.company_name)}</div>${b.tagline ? `<div style="font-size:11px;color:#aeb8cc;margin-top:1px">${h(b.tagline)}</div>` : ''}</div>
    <div style="text-align:right;font-size:10.5px;line-height:1.6;color:#c6cfde;max-width:300px">${details}</div>
  </div>
  <div style="height:3px;background:linear-gradient(90deg,#c79a4b 0 62%,transparent 62%);-webkit-print-color-adjust:exact;print-color-adjust:exact;margin-bottom:12px"></div>`;
}
// Draw a branded header on a jsPDF doc; returns the Y to start content at.
function brandPdfHeader(pdf, title, subtitleLines) {
  const b = brandInfo(), a = _hexToRgb(b.accent);
  const right = pdf.internal.pageSize.getWidth() - 14;
  pdf.setFont(undefined, 'bold'); pdf.setFontSize(18); pdf.setTextColor(a[0], a[1], a[2]);
  pdf.text(b.company_name, 14, 16);
  pdf.setFont(undefined, 'normal'); pdf.setFontSize(8); pdf.setTextColor(90);
  let ry = 12;
  [b.legal_name, b.address,
   [b.gstin ? 'GSTIN ' + b.gstin : '', b.cin ? 'CIN ' + b.cin : ''].filter(Boolean).join('  '),
   [b.contact, b.website].filter(Boolean).join('  ')]
    .filter(Boolean).forEach(l => { pdf.text(String(l), right, ry, { align: 'right' }); ry += 4; });
  pdf.setDrawColor(a[0], a[1], a[2]); pdf.setLineWidth(0.8); pdf.line(14, 22, right, 22);
  pdf.setTextColor(0); pdf.setFont(undefined, 'bold'); pdf.setFontSize(13); pdf.text(String(title || ''), 14, 30);
  pdf.setFont(undefined, 'normal'); pdf.setFontSize(9); pdf.setTextColor(90);
  let y = 35;
  (subtitleLines || []).forEach(l => { pdf.text(String(l), 14, y); y += 5; });
  pdf.setTextColor(0);
  return y + 2;
}
// Stamp every page of a jsPDF doc with a branded footer (call just before save).
function brandPdfFooter(pdf) {
  const b = brandInfo();
  const pages = pdf.internal.getNumberOfPages();
  const w = pdf.internal.pageSize.getWidth(), hgt = pdf.internal.pageSize.getHeight();
  for (let i = 1; i <= pages; i++) {
    pdf.setPage(i); pdf.setFontSize(7); pdf.setTextColor(140);
    pdf.text(`Generated by ${b.company_name}${b.tagline ? ' · ' + b.tagline : ''} · ${new Date().toLocaleDateString()}`, 14, hgt - 6);
    pdf.text(`Page ${i} of ${pages}`, w - 14, hgt - 6, { align: 'right' });
  }
  pdf.setTextColor(0);
}
// Faint company watermark on every page of a jsPDF doc (call after the content, before
// save). A rotated wordmark at ~5% opacity — present on each page, never impedes the data.
function brandPdfWatermark(pdf) {
  const b = brandInfo();
  const text = String(b.company_name || '4SYZ').toUpperCase();
  const w = pdf.internal.pageSize.getWidth(), hgt = pdf.internal.pageSize.getHeight();
  const pages = pdf.internal.getNumberOfPages();
  const G = pdf.GState ? (o) => { try { pdf.setGState(new pdf.GState(o)); } catch (_) {} } : () => {};
  for (let i = 1; i <= pages; i++) {
    pdf.setPage(i);
    G({ opacity: 0.05 });
    pdf.setTextColor(90); pdf.setFont(undefined, 'bold'); pdf.setFontSize(w > 200 ? 90 : 70);
    try { pdf.text(text, w / 2, hgt / 2, { align: 'center', angle: 28 }); } catch (_) { pdf.text(text, w / 2, hgt / 2, { align: 'center' }); }
    G({ opacity: 1 });
  }
  pdf.setTextColor(0); pdf.setFont(undefined, 'normal'); pdf.setFontSize(9);
}
// Faint per-page logo watermark for print-to-PDF (HTML) documents. position:fixed repeats
// it on every printed page; grayscale + ~5% opacity keeps every figure readable. Renders
// nothing when no logo is configured.
function brandWatermarkHTML() {
  const b = brandInfo();
  if (!b.logo_url) return '';
  return `<div class="brand-wm" aria-hidden="true"><img src="${h(b.logo_url)}" alt=""></div>`;
}
function brandWatermarkCSS(containerId) {
  const c = '#' + (containerId || 'fin-print');
  return `${c}{position:relative}${c}>*{position:relative;z-index:1}`
    + `${c} .brand-wm{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;z-index:0}`
    + `${c} .brand-wm img{width:55%;max-width:420px;filter:grayscale(1);opacity:.05}`;
}

function printPage() { window.print(); }
function invShowAll() { APP._invShowAll = true; refreshInvTable(); }
function goImportVendors() { APP._importDefaultTab = 'vendors'; navigate('import_data'); }
function copyText(text) { navigator.clipboard.writeText(text).then(() => showToast('Copied')); }
function moGoTabPill(s, el) { APP._moTab = s; document.querySelectorAll('.mo-pill').forEach(b => b.classList.remove('active')); if (el) el.classList.add('active'); moRender(); }
function moGoTabByStatus(s) { APP._moTab = s; document.querySelectorAll('.mo-pill').forEach(b => b.classList.remove('active')); const pill = document.querySelector('.mo-pill[data-s="' + s + '"]'); if (pill) pill.classList.add('active'); moRender(); }
function whGoTab(tab) { const btns = document.querySelectorAll('#wh-tabs .tab-btn'); const idx = ['overview', 'grn', 'bins', 'picklist', 'transfers'].indexOf(tab); switchWHTab(tab, btns[idx]); }
function quickNav(page) { closeTbMenus(); navigate(page); }
function quickNavCSV() { closeTbMenus(); navigate('place_order'); setTimeout(() => showCSVUploadModal(), 400); }
function clearVendorSearch() {
  APP._vendorSearch = ''; APP._vendorCat = ''; APP._vendorLoc = ''; APP._vendorPage = 1;
  renderVendors(document.getElementById('main-content'));
}
function viewReportModalRange(key) { viewReport(key, document.getElementById('rpt-modal-from').value, document.getElementById('rpt-modal-to').value); }
function hideCSVThenReview() { hideEl('csv-upload-modal'); switchOrderStep('review'); }
function pddEditShow(el) { const p = document.getElementById('pdd-edit'); if (p) p.style.display = 'flex'; if (el) el.style.display = 'none'; }
function pddEditHide() { hideEl('pdd-edit'); const t = document.querySelector('[data-act="pddEditShow"]'); if (t) t.style.display = ''; }

function notImplemented(page) {
  return `<div class="empty-state">
    <div class="empty-icon">🚧</div>
    <div class="empty-title">${page.replace(/_/g,' ')} — Coming Soon</div>
    <div class="empty-desc">This module is under active development</div>
  </div>`;
}

function pageHeader(title, sub, actions = '') {
  return `<div class="page-header">
    <div class="page-header-left">
      <div class="page-title">${title}</div>
      ${sub ? `<div class="page-subtitle">${sub}</div>` : ''}
    </div>
    ${actions ? `<div class="page-actions">${actions}</div>` : ''}
  </div>`;
}

/* ============================================================
   UNIFIED PERIOD CONTROL (item 4) — one consistent date control
   across the client-facing consumption surfaces: a month stepper
   ‹ Nov 2026 › plus presets This month / Last month / Last 3 months /
   Custom. Reused by My Store → Consumption Log and Reports →
   Consumption so both read the same way.

   Display/context only: it decides which rows are FETCHED for a view;
   it never changes how stock or consumption is stored or calculated
   (Rule 1). There is no per-site stock, so there is no site to scope
   by — the control is the only period scoping on these views.

   Feature flag: flip UNIFIED_PERIOD_V2 to false + redeploy and every
   caller falls back to its prior raw from/to date inputs (Rule 5).
   ============================================================ */
const UNIFIED_PERIOD_V2 = true;
APP._period = APP._period || {};
const _PC_MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function _pcYmd(d) { return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }

// Register a control instance (id) and its onChange handler name. Default = this month.
function _pcInit(id, onChange) {
  if (!APP._period[id]) {
    const n = new Date();
    APP._period[id] = { mode:'this', y:n.getFullYear(), m:n.getMonth(), from:'', to:'', onChange: onChange || '' };
  } else if (onChange) { APP._period[id].onChange = onChange; }
  return APP._period[id];
}

// The {from, to} (YYYY-MM-DD, inclusive) the control currently represents.
function periodRange(id) {
  const st = APP._period[id]; if (!st) return { from:'', to:'' };
  const now = new Date();
  if (st.mode === 'custom') {
    return { from: st.from || _pcYmd(new Date(now.getFullYear(), now.getMonth(), 1)), to: st.to || _pcYmd(now) };
  }
  if (st.mode === 'last3') {
    return { from: _pcYmd(new Date(now.getFullYear(), now.getMonth()-2, 1)), to: _pcYmd(new Date(now.getFullYear(), now.getMonth()+1, 0)) };
  }
  // this / last / month → one whole calendar month at st.y/st.m
  return { from: _pcYmd(new Date(st.y, st.m, 1)), to: _pcYmd(new Date(st.y, st.m+1, 0)) };
}

function _pcLabel(st) {
  if (st.mode === 'custom') return 'Custom range';
  if (st.mode === 'last3') {
    const now = new Date();
    const s = new Date(now.getFullYear(), now.getMonth()-2, 1);
    const e = new Date(now.getFullYear(), now.getMonth(), 1);
    const yr = s.getFullYear() === e.getFullYear() ? e.getFullYear() : `${s.getFullYear()}/${String(e.getFullYear()).slice(2)}`;
    return `${_PC_MONTHS[s.getMonth()]}–${_PC_MONTHS[e.getMonth()]} ${yr}`;
  }
  return `${_PC_MONTHS[st.m]} ${st.y}`;
}

// Which preset chip to light up for the current state (stepping re-selects This/Last).
function _pcActiveChip(st) {
  if (st.mode === 'last3') return 'last3';
  if (st.mode === 'custom') return 'custom';
  const now = new Date();
  if (st.y === now.getFullYear() && st.m === now.getMonth()) return 'this';
  const lm = new Date(now.getFullYear(), now.getMonth()-1, 1);
  if (st.y === lm.getFullYear() && st.m === lm.getMonth()) return 'last';
  return null;
}

function periodControl(id) {
  const st = APP._period[id] || _pcInit(id);
  const rng = periodRange(id);
  const active = _pcActiveChip(st);
  const single = (st.mode === 'this' || st.mode === 'last' || st.mode === 'month');
  const now = new Date();
  const atCurrent = single && st.y === now.getFullYear() && st.m === now.getMonth();
  const canPrev = single, canNext = single && !atCurrent;
  const arrowStyle = (on) => `min-width:36px;min-height:36px;display:inline-flex;align-items:center;justify-content:center;border:none;background:none;cursor:${on?'pointer':'default'};font-size:1.1rem;line-height:1;color:${on?'var(--navy)':'var(--border)'};font-weight:700`;
  const chip = (m, txt) => `<button type="button" ${dataAct('pcPreset', id, m)} aria-pressed="${active===m}" style="padding:7px 13px;font-size:.78rem;font-weight:600;border:1px solid ${active===m?'var(--primary)':'var(--border)'};background:${active===m?'var(--primary)':'var(--surface)'};color:${active===m?'#fff':'var(--text-muted)'};border-radius:100px;cursor:pointer;min-height:36px">${txt}</button>`;
  return `<div class="period-control" data-pc="${id}" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
    <div role="group" aria-label="Month" style="display:inline-flex;align-items:center;border:1px solid var(--border);border-radius:8px;overflow:hidden;background:var(--surface)">
      <button type="button" aria-label="Previous month" ${canPrev?dataAct('pcStep', id, '-1'):''} ${canPrev?'':'disabled'} style="${arrowStyle(canPrev)}">‹</button>
      <span class="pc-label" aria-live="polite" style="min-width:132px;text-align:center;font-weight:700;font-size:.84rem;color:var(--navy);padding:0 4px">${h(_pcLabel(st))}</span>
      <button type="button" aria-label="Next month" ${canNext?dataAct('pcStep', id, '1'):''} ${canNext?'':'disabled'} style="${arrowStyle(canNext)}">›</button>
    </div>
    ${chip('this','This month')}${chip('last','Last month')}${chip('last3','Last 3 months')}${chip('custom','Custom')}
    <span data-pc-custom="${id}" style="display:${st.mode==='custom'?'inline-flex':'none'};gap:6px;align-items:center">
      <input type="date" aria-label="From date" data-pc-from="${id}" class="form-control" style="max-width:150px;font-size:.8rem;min-height:36px" value="${h(rng.from)}" ${dataChange('pcCustom', id)}>
      <span style="color:var(--text-muted);font-size:.8rem">to</span>
      <input type="date" aria-label="To date" data-pc-to="${id}" class="form-control" style="max-width:150px;font-size:.8rem;min-height:36px" value="${h(rng.to)}" ${dataChange('pcCustom', id)}>
    </span>
  </div>`;
}

function _pcRerender(id) {
  const host = document.querySelector(`[data-pc="${id}"]`);
  if (host) host.outerHTML = periodControl(id);
}
function _pcFire(id) {
  const cb = APP._period[id] && APP._period[id].onChange;
  if (cb && typeof window[cb] === 'function') window[cb](id);
}
function pcPreset(id, mode) {
  const st = APP._period[id]; if (!st) return;
  const now = new Date();
  if (mode === 'this') { st.mode = 'this'; st.y = now.getFullYear(); st.m = now.getMonth(); }
  else if (mode === 'last') { const lm = new Date(now.getFullYear(), now.getMonth()-1, 1); st.mode = 'last'; st.y = lm.getFullYear(); st.m = lm.getMonth(); }
  else if (mode === 'last3') { st.mode = 'last3'; }
  else if (mode === 'custom') { st.mode = 'custom'; const r = periodRange(id); if (!st.from) st.from = r.from; if (!st.to) st.to = r.to; }
  else return;
  _pcRerender(id); _pcFire(id);
}
function pcStep(id, delta) {
  const st = APP._period[id]; if (!st) return;
  if (!(st.mode === 'this' || st.mode === 'last' || st.mode === 'month')) return;
  const d = new Date(st.y, st.m + Number(delta), 1);
  const now = new Date(), cur = new Date(now.getFullYear(), now.getMonth(), 1);
  if (d > cur) return; // never step past the current month
  st.y = d.getFullYear(); st.m = d.getMonth(); st.mode = 'month';
  _pcRerender(id); _pcFire(id);
}
function pcCustom(id) {
  const st = APP._period[id]; if (!st) return;
  const f = document.querySelector(`[data-pc-from="${id}"]`);
  const t = document.querySelector(`[data-pc-to="${id}"]`);
  if (f && f.value) st.from = f.value;
  if (t && t.value) st.to = t.value;
  if (st.from && st.to && st.from > st.to) { const tmp = st.from; st.from = st.to; st.to = tmp; }
  st.mode = 'custom';
  const lbl = document.querySelector(`[data-pc="${id}"] .pc-label`);
  if (lbl) lbl.textContent = _pcLabel(st);
  _pcFire(id);
}

/* Icon-chip stat card (Stitch reference style) */
function statCard(icon, color, bg, value, label, act = '') {
  return `<div class="card" style="padding:14px 16px;margin-bottom:0;display:flex;align-items:center;gap:12px${act?';cursor:pointer':''}" ${act||''}>
    <div style="width:42px;height:42px;border-radius:10px;background:${bg};color:${color};display:flex;align-items:center;justify-content:center;font-size:1.25rem;font-weight:800;flex-shrink:0">${icon}</div>
    <div style="min-width:0">
      <div style="font-size:1.35rem;font-weight:800;color:var(--navy);line-height:1.1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${value}</div>
      <div style="font-size:.72rem;color:var(--text-muted);margin-top:2px;white-space:nowrap">${label}</div>
    </div>
  </div>`;
}

function emptyState(icon, title, desc, action = '') {
  return `<div class="empty-state"><div class="empty-icon">${icon}</div>
    <div class="empty-title">${title}</div>
    <div class="empty-desc">${desc}</div>${action}</div>`;
}


