/* ============================================================
 * app.16-finance.js — Phase 3 Finance (003-finance-ar)
 * Receivables/Payables cockpits (finance/ops) + client statement,
 * reminders worklist, reconciliation, dashboard, and the go-live
 * Finance Setup panel. Read views over the Zoho-Books mirror; money
 * arrives as INTEGER paise and is formatted for display only.
 *
 * Non-technical usability layer (built as follow-ups):
 *   • human names (not Zoho ids) everywhere,
 *   • "Data synced …" freshness line on the cockpits,
 *   • in-cockpit search box (delegated data-input),
 *   • click-a-name to drill into that customer's / vendor's statement,
 *   • one-click CSV export of the aging list,
 *   • plain-language tooltips on DSO / DPO.
 * dataAct / data-input targets are top-level globals so the smoke test's
 * delegated-target check resolves them.
 * ========================================================== */

// Format integer paise → a currency string (display only; never re-stored).
function _fmtPaise(paise, currency) {
  const cur = currency || 'INR';
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: cur, maximumFractionDigits: 2 }).format((paise || 0) / 100);
  } catch (_) {
    return cur + ' ' + ((paise || 0) / 100).toFixed(2);
  }
}

const _AGING_LABEL = { current: 'Current', '1-30': '1–30', '31-60': '31–60', '61-90': '61–90', '91+': '91+' };

// In-memory cache of the last-loaded lists + active search text, so the search
// box and the CSV export both work off the same data without a re-fetch.
const _FIN = { ar: [], ap: [], followups: [], arQ: '', apQ: '', foQ: '', arSort: null, apSort: null, arPage: 1, apPage: 1,
  customers: [], custQ: '', custSort: { col: 'total_due_now', dir: 'desc' }, custPage: 1, asOf: '', kpiPeriod: 90, arAll: false, apAll: false,
  vendors: [], venQ: '', venSort: { col: 'outstanding', dir: 'desc' }, venPage: 1 };

// Print the given HTML as a PDF via the browser (Ctrl/Cmd+P → Save as PDF). CSP-safe:
// a print-only container + @media print stylesheet, then window.print().
function financePrint(title, innerHtml) {
  document.getElementById('fin-print')?.remove();
  document.getElementById('fin-print-style')?.remove();
  const style = document.createElement('style');
  style.id = 'fin-print-style';
  const wmCss = (typeof brandWatermarkCSS === 'function') ? brandWatermarkCSS('fin-print') : '';
  style.textContent = '@media print{body>*{display:none!important}#fin-print{display:block!important}}#fin-print{font-family:Arial,Helvetica,sans-serif;color:#111}#fin-print table{border-collapse:collapse;width:100%;font-size:12px}#fin-print th,#fin-print td{border:1px solid #ccc;padding:5px 8px;text-align:left}#fin-print td.n,#fin-print th.n{text-align:right}' + wmCss;
  const div = document.createElement('div');
  div.id = 'fin-print'; div.style.display = 'none';
  const letterhead = (typeof brandLetterheadHTML === 'function') ? brandLetterheadHTML() : '';
  const watermark = (typeof brandWatermarkHTML === 'function') ? brandWatermarkHTML() : '';
  div.innerHTML = `${watermark}${letterhead}<h2 style="margin:0 0 4px">${h(title)}</h2><div style="font-size:12px;color:#555;margin-bottom:10px">Generated ${h(new Date().toLocaleString())}</div>${innerHtml}`;
  document.body.appendChild(style); document.body.appendChild(div);
  window.print();
  setTimeout(() => { div.remove(); style.remove(); }, 800);
}

// Cap how many rows get built into the DOM at once — a few thousand <tr> via
// innerHTML is what makes the cockpit janky. Sort/filter/export still operate on
// the full cached list; only the render is capped, with a footer note.
const _FIN_RENDER_CAP = 250;
function _finCapNote(total) {
  if (total <= _FIN_RENDER_CAP) return '';
  return `<div style="padding:8px 12px;font-size:12px;color:var(--muted);border-top:1px solid var(--border)">Showing the first ${_FIN_RENDER_CAP} of ${total} rows. Use search or a column sort to narrow, or Export CSV for the full list.</div>`;
}
// Prev/Next pager footer for a paginated cockpit table.
function _finPager(kind, page, total) {
  const pages = Math.max(1, Math.ceil(total / _FIN_RENDER_CAP));
  if (pages <= 1) return `<div style="padding:8px 12px;font-size:12px;color:var(--muted);border-top:1px solid var(--border)">${total} row${total === 1 ? '' : 's'}</div>`;
  const start = (page - 1) * _FIN_RENDER_CAP;
  const end = Math.min(total, start + _FIN_RENDER_CAP);
  const btn = (delta, label, disabled) => `<button class="btn btn-secondary btn-sm" ${disabled ? 'disabled' : dataAct('financePage', kind, delta)} style="${disabled ? 'opacity:.5;cursor:default' : ''}">${label}</button>`;
  return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 12px;border-top:1px solid var(--border);font-size:12px;color:var(--muted)">
    <span>Showing ${start + 1}–${end} of ${total}</span>
    <span style="display:flex;align-items:center;gap:8px">${btn(-1, '◀ Prev', page <= 1)}<span>Page ${page} of ${pages}</span>${btn(1, 'Next ▶', page >= pages)}</span></div>`;
}
function financePage(kind, delta) {
  if (kind === 'ar') { _FIN.arPage = Math.max(1, (_FIN.arPage || 1) + delta); _renderArTable(); }
  else if (kind === 'ap') { _FIN.apPage = Math.max(1, (_FIN.apPage || 1) + delta); _renderApTable(); }
  else if (kind === 'cust') { _FIN.custPage = Math.max(1, (_FIN.custPage || 1) + delta); _renderCustTable(); }
  else if (kind === 'ven') { _FIN.venPage = Math.max(1, (_FIN.venPage || 1) + delta); _renderVenTable(); }
}
// Colored, theme-safe status pill (bordered, text-colored). open = fully due → red.
function _finStatusPill(status) {
  const s = String(status || '').toLowerCase();
  const c = s === 'paid' ? 'var(--success,#2e6e12)' : s === 'partial' ? 'var(--warning,#8a5a00)'
    : s === 'void' ? 'var(--muted,#777)' : 'var(--danger,#b3261e)';
  return `<span style="display:inline-block;padding:1px 9px;border:1px solid ${c};border-radius:10px;font-size:11px;font-weight:600;color:${c};text-transform:capitalize">${h(status || '—')}</span>`;
}

// Where the effective due date came from (PRD §15 precedence). Small chip next to the
// due date so an operator can see whether it's the Zoho date, a credit-period derivation,
// the workspace default, or a manual override.
const _DUE_SRC = {
  zoho:    { t: 'Zoho',    c: 'var(--blue,#1d6fa4)' },
  client:  { t: 'Client',  c: 'var(--purple,#6b4fa1)' },
  default: { t: 'Default', c: 'var(--muted,#777)' },
  manual:  { t: 'Manual',  c: 'var(--warning,#8a5a00)' },
};
function _finDueBadge(src) {
  const m = _DUE_SRC[String(src || '').toLowerCase()];
  if (!m) return '';
  return ` <span title="Due date source: ${m.t}" style="display:inline-block;padding:0 6px;border:1px solid ${m.c};border-radius:8px;font-size:10px;font-weight:600;color:${m.c};vertical-align:middle">${m.t}</span>`;
}

// ── Sortable-column helpers (client-side, over the cached list) ─────────
const _AGING_ORDER = { current: 0, '1-30': 1, '31-60': 2, '61-90': 3, '91+': 4 };
const _FIN_NUMERIC = new Set(['total', 'balance', 'worst_overdue_days', 'billed', 'paid', 'outstanding', 'overdue', 'invoices', 'open_invoices']);
function _finSortVal(row, col) {
  if (col === 'age_bucket') return _AGING_ORDER[row[col]] ?? 99;
  if (_FIN_NUMERIC.has(col)) return Number(row[col] || 0);
  return String(row[col] == null ? '' : row[col]).toLowerCase();
}
function _finSortRows(rows, sort) {
  if (!sort || !sort.col) return rows;
  const dir = sort.dir === 'desc' ? -1 : 1;
  return rows.slice().sort((a, b) => {
    const va = _finSortVal(a, sort.col), vb = _finSortVal(b, sort.col);
    if (va < vb) return -1 * dir; if (va > vb) return 1 * dir; return 0;
  });
}
function _finToggleSort(cur, col) {
  if (cur && cur.col === col) return { col, dir: cur.dir === 'asc' ? 'desc' : 'asc' };
  return { col, dir: 'asc' };
}
// A clickable, sort-aware header cell. `sortKind` null → a plain header.
function _sortableTh(sortKind, col, label, alignRight) {
  const style = `padding:8px 12px;${alignRight ? 'text-align:right' : 'text-align:left'}`;
  if (!sortKind) return `<th style="${style}">${h(label)}</th>`;
  const cur = sortKind === 'ar' ? _FIN.arSort : _FIN.apSort;
  const arrow = cur && cur.col === col ? (cur.dir === 'asc' ? ' ▲' : ' ▼') : '';
  return `<th style="${style}"><button ${dataAct('financeSort', sortKind, col)} title="Sort by ${h(label)}"
    style="background:none;border:none;padding:0;font:inherit;font-weight:600;cursor:pointer;color:inherit;${alignRight ? '' : ''}">${h(label)}<span style="color:var(--blue,#1d6fa4)">${arrow}</span></button></th>`;
}
function financeSort(kind, col) {
  if (kind === 'ar') { _FIN.arSort = _finToggleSort(_FIN.arSort, col); _FIN.arPage = 1; _renderArTable(); }
  else if (kind === 'ap') { _FIN.apSort = _finToggleSort(_FIN.apSort, col); _FIN.apPage = 1; _renderApTable(); }
  else if (kind === 'cust') { _FIN.custSort = _finToggleSort(_FIN.custSort, col); _FIN.custPage = 1; _renderCustTable(); }
  else if (kind === 'ven') { _FIN.venSort = _finToggleSort(_FIN.venSort, col); _FIN.venPage = 1; _renderVenTable(); }
}
function _renderArTable() {
  const host = document.getElementById('ar-table-host'); if (!host) return;
  const rows = _finSortRows(_FIN.ar.filter(i => _finRowMatch(i, _FIN.arQ)), _FIN.arSort);
  const pages = Math.max(1, Math.ceil(rows.length / _FIN_RENDER_CAP));
  _FIN.arPage = Math.min(Math.max(1, _FIN.arPage || 1), pages);
  host.innerHTML = _financeInvoiceTable(rows, true, 'ar', _FIN.arPage);
}
function _renderApTable() {
  const host = document.getElementById('ap-table-host'); if (!host) return;
  const rows = _finSortRows(_FIN.ap.filter(b => _finRowMatch(b, _FIN.apQ)), _FIN.apSort);
  const pages = Math.max(1, Math.ceil(rows.length / _FIN_RENDER_CAP));
  _FIN.apPage = Math.min(Math.max(1, _FIN.apPage || 1), pages);
  host.innerHTML = _apBillTable(rows, _FIN.apPage);
}

// Human-friendly "how long ago" for the last-synced line (falls back to the date).
function _finAgo(iso) {
  if (!iso) return 'never';
  const t = Date.parse(iso);
  if (isNaN(t)) return String(iso);
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) { const m = Math.floor(s / 60); return m + ' minute' + (m === 1 ? '' : 's') + ' ago'; }
  if (s < 86400) { const hh = Math.floor(s / 3600); return hh + ' hour' + (hh === 1 ? '' : 's') + ' ago'; }
  const d = Math.floor(s / 86400);
  if (d < 30) return d + ' day' + (d === 1 ? '' : 's') + ' ago';
  try { return new Date(t).toLocaleDateString(); } catch (_) { return iso.slice(0, 10); }
}
// Absolute local timestamp (date + HH:MM) for an ISO instant — shown alongside the
// relative "… ago" so an operator can tell exactly when a message was generated.
function _finWhen(iso) {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (isNaN(t)) return '';
  try { return new Date(t).toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  catch (_) { return String(iso).replace('T', ' ').slice(0, 16); }
}
// A muted "Data synced …" line for a cockpit header.
function _finSyncedLine(iso) {
  return `<div style="font-size:12px;color:var(--muted);margin:-8px 0 14px">Data synced ${h(_finAgo(iso))}${iso ? ' · from Zoho Books' : ' — an admin can turn on the sync under Finance Setup'}</div>`;
}

// A search + export toolbar. `kind` drives which filter/export target fires.
function _finToolbar(kind, placeholder, withExport) {
  const q = kind === 'ar' ? _FIN.arQ : kind === 'ap' ? _FIN.apQ : kind === 'cust' ? _FIN.custQ : _FIN.foQ;
  const filterFn = kind === 'ar' ? 'financeFilterAr' : kind === 'ap' ? 'financeFilterAp' : kind === 'cust' ? 'financeFilterCust' : kind === 'ven' ? 'financeFilterVen' : 'financeFilterFollowups';
  const exportBtn = withExport
    ? `<button class="btn btn-secondary" ${dataAct('financeExportCsv', kind)} title="Download this list as a CSV spreadsheet">Export CSV</button>`
    : '';
  return `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
    <div style="flex:1;min-width:220px;position:relative;display:flex;align-items:center">
      <span aria-hidden="true" style="position:absolute;left:12px;font-size:15px;color:var(--muted);pointer-events:none">🔍</span>
      <input type="search" data-input="${filterFn}" data-val value="${h(q || '')}" placeholder="${h(placeholder)}"
        aria-label="${h(placeholder)}"
        style="width:100%;padding:10px 12px 10px 36px;border:2px solid var(--border);border-radius:8px;font:inherit;background:var(--bg,#fff);color:inherit;box-shadow:0 1px 2px rgba(0,0,0,0.04)">
    </div>
    ${exportBtn}</div>`;
}

// Case-insensitive match across a row's display-relevant fields.
function _finRowMatch(obj, q) {
  if (!q) return true;
  const s = q.toLowerCase();
  return Object.values(obj).some(v => v != null && typeof v !== 'object' && String(v).toLowerCase().includes(s));
}

// ── CSV export helpers (client-side Blob download; CSP-safe) ────────────
function _csvCell(v) {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function _downloadCsv(filename, rows) {
  const branded = (typeof brandCsvRows === 'function') ? [...brandCsvRows(), ...rows] : rows;
  const csv = branded.map(r => r.map(_csvCell).join(',')).join('\r\n');
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  setTimeout(() => { try { URL.revokeObjectURL(url); a.remove(); } catch (_) {} }, 0);
}
function financeExportCsv(kind) {
  const today = new Date().toISOString().slice(0, 10);
  if (kind === 'ap') {
    const rows = (_FIN.ap || []).filter(b => _finRowMatch(b, _FIN.apQ));
    const out = [['Bill', 'Vendor', 'Vendor ID', 'Date', 'Due', 'Total', 'Balance', 'Currency', 'Status', 'Aging']];
    for (const b of rows) out.push([b.number || b.id, b.vendor_name || '', b.vendor_id || '', b.date || '', b.due_date || '',
      ((b.total || 0) / 100).toFixed(2), ((b.balance || 0) / 100).toFixed(2), b.currency_code || 'INR', b.status || '', _AGING_LABEL[b.age_bucket] || b.age_bucket || '']);
    _downloadCsv('payables-' + today + '.csv', out);
    showToast('Exported ' + rows.length + ' bill' + (rows.length === 1 ? '' : 's') + ' to CSV', 'success');
  } else {
    const rows = (_FIN.ar || []).filter(i => _finRowMatch(i, _FIN.arQ));
    const out = [['Invoice', 'Client', 'Client ID', 'Date', 'Due', 'Total', 'Balance', 'Currency', 'Status', 'Aging']];
    for (const i of rows) out.push([i.number || i.id, i.client_name || '', i.client_id || '', i.date || '', i.due_date || '',
      ((i.total || 0) / 100).toFixed(2), ((i.balance || 0) / 100).toFixed(2), i.currency_code || 'INR', i.status || '', _AGING_LABEL[i.age_bucket] || i.age_bucket || '']);
    _downloadCsv('receivables-' + today + '.csv', out);
    showToast('Exported ' + rows.length + ' invoice' + (rows.length === 1 ? '' : 's') + ' to CSV', 'success');
  }
}

// Re-render whichever finance page is active (delegated 'financeRefresh' target).
function financeRefresh() {
  const main = document.getElementById('main-content');
  if (!main) return;
  const fn = { my_statement: renderMyStatement, payables: renderPayables, reminders: renderReminders,
    reconciliation: renderReconciliation, finance_dashboard: renderFinanceDashboard, finance_setup: renderFinanceSetup }[APP.page] || renderReceivables;
  fn(main);
}

// One per-currency KPI + aging block. DSO carries a plain-language tooltip.
function _financeCurrencyBlock(c) {
  const kpi = (label, val, hint) => `
    <div class="card" style="flex:1;min-width:150px;padding:14px 16px"${hint ? ` title="${h(hint)}"` : ''}>
      <div style="font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)">${h(label)}${hint ? ' <span style="cursor:help">ⓘ</span>' : ''}</div>
      <div style="font-size:1.4rem;font-weight:600;margin-top:4px">${h(val)}</div>
    </div>`;
  const buckets = ['current', '1-30', '31-60', '61-90', '91+'];
  const agingCells = buckets.map(b => `
    <td style="padding:8px 12px;text-align:right">${h(_fmtPaise(c.buckets[b] || 0, c.currency))}</td>`).join('');
  return `
    <section style="margin-bottom:24px">
      <h3 style="margin:0 0 10px">${h(c.currency)}</h3>
      <div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:14px">
        ${kpi('Total Outstanding', _fmtPaise(c.outstanding, c.currency))}
        ${kpi('Overdue', _fmtPaise(c.overdue, c.currency))}
        ${kpi('Due This Week', _fmtPaise(c.due_this_week, c.currency))}
        ${kpi('DSO (days)', String(c.dso), 'Days Sales Outstanding — the average number of days it takes to collect payment after a sale. Lower is better.')}
      </div>
      <div class="card" style="padding:0;overflow-x:auto">
        <table style="width:100%;border-collapse:collapse;font-size:13px">
          <thead><tr style="background:var(--bg-subtle,#f5f5f5)">
            ${buckets.map(b => `<th style="padding:8px 12px;text-align:right;font-weight:600">${h(_AGING_LABEL[b])}</th>`).join('')}
          </tr></thead>
          <tbody><tr>${agingCells}</tr></tbody>
        </table>
      </div>
    </section>`;
}

// Invoice rows table (shared by cockpit + statement). `showClient` adds a client
// column whose name is a click-to-drill button (finance/ops cockpit only).
function _financeInvoiceTable(invoices, showClient, sortKind, page) {
  if (!invoices.length) return `<div class="card" style="padding:20px;color:var(--muted)">No matching invoices.</div>`;
  const head = `
    <tr style="background:var(--bg-subtle,#f5f5f5);text-align:left">
      ${_sortableTh(sortKind, 'number', 'Invoice')}
      ${showClient ? _sortableTh(sortKind, 'client_name', 'Client') : ''}
      ${_sortableTh(sortKind, 'date', 'Date')}
      ${_sortableTh(sortKind, 'due_date', 'Due')}
      ${_sortableTh(sortKind, 'total', 'Total', true)}
      ${_sortableTh(sortKind, 'balance', 'Balance', true)}
      ${_sortableTh(sortKind, 'status', 'Status')}
      ${_sortableTh(sortKind, 'age_bucket', 'Aging')}
    </tr>`;
  const clientCell = inv => {
    const label = inv.client_name || inv.client_id || '';
    if (!inv.client_id) return `<td style="padding:8px 12px">${h(label)}</td>`;
    return `<td style="padding:8px 12px"><button ${dataAct('financeViewClient', inv.client_id)} title="View this customer's statement"
      style="background:none;border:none;padding:0;font:inherit;color:var(--blue,#1d6fa4);cursor:pointer;text-decoration:underline">${h(label)}</button></td>`;
  };
  // page>0 → paginated cockpit; else → statement (cap-with-note).
  const start = page ? (page - 1) * _FIN_RENDER_CAP : 0;
  const shown = page ? invoices.slice(start, start + _FIN_RENDER_CAP)
    : (invoices.length > _FIN_RENDER_CAP ? invoices.slice(0, _FIN_RENDER_CAP) : invoices);
  const rows = shown.map(inv => `
    <tr style="border-top:1px solid var(--border)">
      <td style="padding:8px 12px">${h(inv.number || inv.id)}</td>
      ${showClient ? clientCell(inv) : ''}
      <td style="padding:8px 12px">${h(inv.date || '')}</td>
      <td style="padding:8px 12px;white-space:nowrap">${h(inv.effective_due_date || inv.due_date || '')}${_finDueBadge(inv.due_source)}</td>
      <td style="padding:8px 12px;text-align:right;font-variant-numeric:tabular-nums">${h(_fmtPaise(inv.total, inv.currency_code))}</td>
      <td style="padding:8px 12px;text-align:right;font-weight:600;font-variant-numeric:tabular-nums">${h(_fmtPaise(inv.balance, inv.currency_code))}</td>
      <td style="padding:8px 12px">${_finStatusPill(inv.status)}</td>
      <td style="padding:8px 12px">${h(_AGING_LABEL[inv.age_bucket] || inv.age_bucket || '')}</td>
    </tr>`).join('');
  const footer = page ? _finPager('ar', page, invoices.length) : _finCapNote(invoices.length);
  return `<div class="card" style="padding:0;overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px"><thead>${head}</thead><tbody>${rows}</tbody></table>${footer}</div>`;
}

// Finance/ops cockpit: per-currency KPIs + aging + the searchable, exportable,
// drillable open-invoice list.
async function renderReceivables(main) {
  main.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading receivables…</p></div>`;
  const period = _FIN.kpiPeriod || 90;
  // Paint the table as soon as the summary + list are in; KPIs are heavier to
  // compute, so they load asynchronously into their own slot (the page no longer
  // blocks on them).
  const [summary, list] = await Promise.all([api('/finance/ar/summary'), api('/finance/ar/invoices' + (_FIN.arAll ? '?all=1' : ''))]);
  if (!summary || !list) { main.innerHTML = `<div class="card" style="padding:20px">Unable to load receivables.</div>`; return; }
  const byCur = summary.by_currency || [];
  _FIN.ar = list.invoices || []; _FIN.arPage = 1;
  main.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
      <h2 style="margin:0">Receivables</h2>
      <div style="display:flex;gap:8px">
        <button class="btn btn-primary" ${dataAct('renderArCustomers')}>By customer ▸</button>
        <button class="btn btn-secondary" ${dataAct('financeToggleArAll')}>${_FIN.arAll ? 'Outstanding only' : 'Include paid'}</button>
        <button class="btn btn-secondary" ${dataAct('financeRefresh')}>${svg('<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>')} Refresh</button>
      </div>
    </div>
    ${_finSyncedLine(summary.last_sync_at)}
    <div id="ar-stale-host"></div>
    ${byCur.length ? byCur.map(_financeCurrencyBlock).join('') : `<div class="card" style="padding:20px;color:var(--muted)">No receivables data yet. If that's unexpected, an admin can turn on the Zoho Books sync under <strong>Finance Setup</strong>.</div>`}
    <div id="ar-kpi-host"><div class="card" style="padding:12px 16px;color:var(--muted);font-size:12px">Loading performance metrics…</div></div>
    <h3 style="margin:18px 0 10px">${_FIN.arAll ? 'All Invoices' : 'Open Invoices'}</h3>
    ${_finToolbar('ar', 'Search invoices by number, customer, status…', true)}
    <div id="ar-table-host">${_financeInvoiceTable(_finSortRows(_FIN.ar.filter(i => _finRowMatch(i, _FIN.arQ)), _FIN.arSort), true, 'ar', (_FIN.arPage || 1))}</div>`;
  // KPIs load after the table is visible.
  api('/finance/kpis?period=' + period).then(kpis => {
    const kh = document.getElementById('ar-kpi-host');
    if (kh) kh.innerHTML = kpis ? _finKpiSection(kpis) : '';
    const sh = document.getElementById('ar-stale-host');
    if (sh && kpis && kpis.stale) sh.innerHTML = _finStaleBanner(kpis.stale);
  }).catch(() => { const kh = document.getElementById('ar-kpi-host'); if (kh) kh.innerHTML = ''; });
}
// Live filter for the receivables table (delegated data-input target).
function financeFilterAr(q) {
  _FIN.arQ = q || ''; _FIN.arPage = 1;
  _renderArTable();
}

// ── Customer-wise Receivables summary ──────────────────────────────────
function _custSortVal(r, col) {
  if (col === 'name') return String(r.name || r.client_id || '').toLowerCase();
  if (col === 'oldest_due') return String(r.oldest_due || '9999');
  return Number(r[col] || 0);
}
function _custView() {
  let rows = (_FIN.customers || []).filter(c => _finRowMatch(c, _FIN.custQ));
  const s = _FIN.custSort;
  if (s && s.col) {
    const dir = s.dir === 'desc' ? -1 : 1;
    rows = rows.slice().sort((a, b) => { const va = _custSortVal(a, s.col), vb = _custSortVal(b, s.col); return va < vb ? -dir : va > vb ? dir : 0; });
  }
  return rows;
}
function _custTable(rows, page) {
  if (!rows.length) return `<div class="card" style="padding:20px;color:var(--muted)">No customers with receivables.</div>`;
  const th = (col, label, r) => _sortableThKind('cust', col, label, r);
  const start = (page - 1) * _FIN_RENDER_CAP;
  const shown = rows.slice(start, start + _FIN_RENDER_CAP);
  const body = shown.map(c => {
    const nameBtn = c.client_id
      ? `<button ${dataAct('financeViewClient', c.client_id)} style="background:none;border:none;padding:0;font:inherit;color:var(--blue,#1d6fa4);cursor:pointer;text-decoration:underline">${h(c.name || c.client_id)}</button>`
      : h(c.name || '');
    const num = (v, bold, danger) => `<td style="padding:8px 12px;text-align:right;font-variant-numeric:tabular-nums;${bold ? 'font-weight:700;' : ''}${danger && (v || 0) > 0 ? 'color:var(--danger,#b3261e)' : ''}">${h(_fmtPaise(v, c.currency_code))}</td>`;
    const credit = (c.credit_days && c.credit_days > 0) ? `${c.credit_days}d` : '30 (default)';
    return `<tr style="border-top:1px solid var(--border)">
      <td style="padding:8px 12px">${nameBtn}</td>
      <td style="padding:8px 12px;color:var(--muted);font-size:12px">${h(credit)}</td>
      ${num(c.due_today)}
      ${num(c.overdue, false, true)}
      ${num(c.total_due_now, true, true)}
      ${num(c.upcoming)}
      <td style="padding:8px 12px;text-align:right;font-variant-numeric:tabular-nums">${h(_fmtPaise(c.outstanding, c.currency_code))}</td>
      <td style="padding:8px 12px;text-align:right">${(c.oldest_dpd || 0) > 0 ? `<span style="color:var(--danger,#b3261e);font-weight:600">${h(String(c.oldest_dpd))}d</span>` : '—'}</td>
      <td style="padding:8px 12px"><button class="btn btn-secondary btn-sm" ${dataAct('financeViewClient', c.client_id)}>Open ▸</button></td></tr>`;
  }).join('');
  return `<div class="card" style="padding:0;overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
    <thead><tr style="background:var(--bg-subtle,#f5f5f5);text-align:left">
      ${th('name', 'Customer')}<th style="padding:8px 12px">Credit</th>${th('due_today', 'Due today', true)}${th('overdue', 'Overdue', true)}
      ${th('total_due_now', 'Total due now', true)}${th('upcoming', 'Upcoming', true)}${th('outstanding', 'Outstanding', true)}${th('oldest_dpd', 'Oldest DPD', true)}<th></th></tr></thead>
    <tbody>${body}</tbody></table>${_finPager('cust', page, rows.length)}</div>`;
}
// A sort header that dispatches financeSort(kind,col) with a kind-specific arrow.
function _sortableThKind(kind, col, label, alignRight) {
  const cur = kind === 'cust' ? _FIN.custSort : kind === 'ven' ? _FIN.venSort : null;
  const arrow = cur && cur.col === col ? (cur.dir === 'asc' ? ' ▲' : ' ▼') : '';
  const style = `padding:8px 12px;${alignRight ? 'text-align:right' : 'text-align:left'}`;
  return `<th style="${style}"><button ${dataAct('financeSort', kind, col)} title="Sort by ${h(label)}" style="background:none;border:none;padding:0;font:inherit;font-weight:600;cursor:pointer;color:inherit">${h(label)}<span style="color:var(--blue,#1d6fa4)">${arrow}</span></button></th>`;
}
function _renderCustTable() {
  const host = document.getElementById('cust-table-host'); if (!host) return;
  const rows = _custView();
  const pages = Math.max(1, Math.ceil(rows.length / _FIN_RENDER_CAP));
  _FIN.custPage = Math.min(Math.max(1, _FIN.custPage || 1), pages);
  host.innerHTML = _custTable(rows, _FIN.custPage);
}
function financeFilterCust(q) { _FIN.custQ = q || ''; _FIN.custPage = 1; _renderCustTable(); }
// Stale-data banner: a snapshot older than the threshold blocks automated sends and
// means today's DPD/aging are computed off an old book. Shown across the dues cockpits.
function _finStaleBanner(stale) {
  if (!stale || !stale.stale) return '';
  const age = stale.age_days == null ? 'never synced' : `${stale.age_days} day${stale.age_days === 1 ? '' : 's'} old`;
  return `<div class="card" style="padding:12px 16px;margin-bottom:14px;border-left:4px solid var(--warning,#8a5a00);background:var(--warning-bg,#fff8e6)">
    ⚠ <strong>Data is ${h(age)}</strong> (threshold ${h(String(stale.threshold_days))}d). Figures may be out of date, and automated reminders are paused until a fresh Zoho sync. Run <strong>Sync now</strong> under Finance Setup.</div>`;
}
function financeSetAsOf(v) { _FIN.asOf = v || ''; renderArCustomers(); }
function financeSetKpiPeriod(n) { _FIN.kpiPeriod = (n === 'all') ? 'all' : (parseInt(n, 10) || 90); const m = document.getElementById('main-content'); if (m) renderReceivables(m); }
function financeToggleArAll() { _FIN.arAll = !_FIN.arAll; const m = document.getElementById('main-content'); if (m) renderReceivables(m); }
// One KPI tile: value vs target, coloured by on/off-track (grey when n/a).
function _finKpiCard(label, value, suffix, ok, targetText) {
  const col = ok === null ? 'var(--muted)' : ok ? 'var(--success,#2e6e12)' : 'var(--danger,#b3261e)';
  const val = (value === null || value === undefined) ? 'n/a' : (value + (suffix || ''));
  return `<div class="card" style="flex:1;min-width:150px;padding:14px 16px">
    <div style="font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)">${h(label)}</div>
    <div style="font-size:1.5rem;font-weight:700;margin-top:4px;color:${col}">${h(val)}</div>
    <div style="font-size:11px;color:var(--muted);margin-top:2px">${ok === null ? '—' : (ok ? '✓ On track' : '✗ Off track')} · ${h(targetText)}</div></div>`;
}
function _finKpiSection(kpis) {
  const rows = kpis.by_currency || [];
  if (!rows.length) return '';
  const t = kpis.targets || {};
  const cur = kpis.period_days || 90;
  const isLifetime = !!kpis.lifetime;
  const periodOpts = [{ v: 30, l: '30d' }, { v: 60, l: '60d' }, { v: 90, l: '90d' }, { v: 365, l: '365d' }, { v: 'all', l: 'Lifetime' }];
  const periodBtns = periodOpts.map(o => {
    const active = o.v === 'all' ? isLifetime : (!isLifetime && o.v === cur);
    return `<button ${dataAct('financeSetKpiPeriod', o.v)} style="padding:3px 10px;border:1px solid var(--border);border-radius:6px;font:inherit;cursor:pointer;background:${active ? 'var(--blue,#1d6fa4)' : 'transparent'};color:${active ? '#fff' : 'inherit'}">${o.l}</button>`;
  }).join(' ');
  const blocks = rows.map(k => {
    const dsoOk = k.dso == null ? null : (k.dso <= t.dso);
    const ceiOk = k.cei == null ? null : (k.cei >= t.cei);
    const acpOk = k.acp == null ? null : (k.acp <= t.acp);
    const ovOk = (k.overdue_pct == null) ? null : (k.overdue_pct <= t.overdue_pct);
    return `<div style="margin-top:8px">
      <div style="font-size:12px;color:var(--muted);margin-bottom:6px">${h(k.currency)} · AR ${h(_fmtPaise(k.ar, k.currency))} · credit sales (${isLifetime ? 'lifetime' : 'period'}) ${h(_fmtPaise(k.credit_sales, k.currency))}</div>
      <div style="display:flex;gap:12px;flex-wrap:wrap">
        ${_finKpiCard('DSO', k.dso, 'd', dsoOk, 'target ≤ ' + t.dso + 'd')}
        ${_finKpiCard('CEI', k.cei, '%', ceiOk, 'target ≥ ' + t.cei + '%')}
        ${_finKpiCard('Avg collection', k.acp, 'd', acpOk, 'target ≤ ' + t.acp + 'd')}
        ${_finKpiCard('Overdue', k.overdue_pct, '%', ovOk, (k.overdue_count || 0) + ' inv · ≤ ' + t.overdue_pct + '%')}
      </div></div>`;
  }).join('');
  return `<div style="display:flex;justify-content:space-between;align-items:center;margin:18px 0 4px;flex-wrap:wrap;gap:8px">
      <h3 style="margin:0">Collection KPIs</h3>
      <div style="display:flex;gap:4px;align-items:center"><span style="font-size:12px;color:var(--muted);margin-right:4px">Period</span>${periodBtns}</div>
    </div>${blocks}`;
}
async function renderArCustomers() {
  const main = document.getElementById('main-content'); if (!main) return;
  main.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading customer summary…</p></div>`;
  const qs = _FIN.asOf ? ('?as_of=' + encodeURIComponent(_FIN.asOf)) : '';
  const data = await api('/finance/ar/by-customer' + qs);
  if (!data) { main.innerHTML = `<div class="card" style="padding:20px">Unable to load customer summary.</div>`; return; }
  _FIN.customers = data.customers || []; _FIN.custPage = 1;
  const asOf = data.as_of || '';
  const withDue = _FIN.customers.filter(c => (c.total_due_now || 0) > 0).length;
  const dueToday = _FIN.customers.reduce((s, c) => s + (c.due_today || 0), 0);
  const totalDueNow = _FIN.customers.reduce((s, c) => s + (c.total_due_now || 0), 0);
  const upcoming = _FIN.customers.reduce((s, c) => s + (c.upcoming || 0), 0);
  const totalOut = _FIN.customers.reduce((s, c) => s + (c.outstanding || 0), 0);
  const kpi = (label, val, danger) => `<div class="card" style="flex:1;min-width:140px;padding:14px 16px">
    <div style="font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)">${h(label)}</div>
    <div style="font-size:1.4rem;font-weight:600;margin-top:4px;${danger ? 'color:var(--danger,#b3261e)' : ''}">${h(val)}</div></div>`;
  main.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:8px">
      <h2 style="margin:0">Client Dues</h2>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <label style="font-size:12px;color:var(--muted)">As of
          <input type="date" value="${h(asOf)}" ${dataInputVal('financeSetAsOf')} style="margin-left:6px;padding:4px 8px;border:1px solid var(--border);border-radius:6px;font:inherit"></label>
        <button class="btn btn-secondary" ${dataAct('financeExportCustomersCsv')}>Export CSV</button>
        <button class="btn btn-secondary" ${dataAct('financePrintCustomers')}>Print / PDF</button>
        <button class="btn btn-secondary" ${dataAct('financeRefresh')}>← Back to invoices</button>
      </div>
    </div>
    ${_finStaleBanner(data.stale)}
    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:14px">
      ${kpi('Clients with dues', String(withDue))}
      ${kpi('Due today', _fmtPaise(dueToday))}
      ${kpi('Total due now', _fmtPaise(totalDueNow), true)}
      ${kpi('Upcoming 7 days', _fmtPaise(upcoming))}
      ${kpi('Total outstanding', _fmtPaise(totalOut))}
    </div>
    ${_finToolbar('cust', 'Search customers…', false)}
    <div id="cust-table-host">${_custTable(_custView(), _FIN.custPage)}</div>`;
}
function financeExportCustomersCsv() {
  const rows = _custView();
  const out = [['Customer', 'Client ID', 'Currency', 'Credit days', 'Due today', 'Overdue', 'Total due now', 'Upcoming 7d', 'Outstanding', 'Oldest DPD', 'Open invoices']];
  for (const c of rows) out.push([c.name || '', c.client_id || '', c.currency_code || 'INR', String(c.credit_days || ''),
    ((c.due_today || 0) / 100).toFixed(2), ((c.overdue || 0) / 100).toFixed(2), ((c.total_due_now || 0) / 100).toFixed(2),
    ((c.upcoming || 0) / 100).toFixed(2), ((c.outstanding || 0) / 100).toFixed(2), String(c.oldest_dpd || 0), String(c.open_invoices || 0)]);
  _downloadCsv('client-dues-' + (_FIN.asOf || new Date().toISOString().slice(0, 10)) + '.csv', out);
  showToast('Exported ' + rows.length + ' customer' + (rows.length === 1 ? '' : 's') + ' to CSV', 'success');
}
function financePrintCustomers() {
  const rows = _custView();
  const cell = v => `<td class="n">${h(_fmtPaise(v))}</td>`;
  const body = rows.map(c => `<tr><td>${h(c.name || c.client_id || '')}</td>${cell(c.due_today)}${cell(c.overdue)}${cell(c.total_due_now)}${cell(c.upcoming)}${cell(c.outstanding)}<td class="n">${h(String(c.oldest_dpd || 0))}d</td></tr>`).join('');
  financePrint('Client Dues' + (_FIN.asOf ? ' — as of ' + _FIN.asOf : ''), `<table><thead><tr><th>Customer</th><th class="n">Due today</th><th class="n">Overdue</th><th class="n">Total due now</th><th class="n">Upcoming</th><th class="n">Outstanding</th><th class="n">Oldest DPD</th></tr></thead><tbody>${body}</tbody></table>`);
}

// Drill-in: a finance/ops user views any one customer's full statement.
async function financeViewClient(clientId) {
  const main = document.getElementById('main-content');
  if (!main) return;
  main.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading statement…</p></div>`;
  const data = await api('/finance/ar/client/' + encodeURIComponent(clientId));
  if (!data) { main.innerHTML = `<div class="card" style="padding:20px">Unable to load statement.</div>`; return; }
  const name = (_FIN.customers.find(c => c.client_id === clientId) || {}).name
    || (_FIN.ar.find(i => i.client_id === clientId) || {}).client_name || clientId;
  const byCur = data.by_currency || [];
  const invoices = data.invoices || [];
  const open = invoices.filter(i => (i.balance || 0) > 0);
  const paid = invoices.filter(i => (i.balance || 0) <= 0);
  APP._finStmt = { clientId, name };
  main.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:8px">
      <button class="btn btn-secondary" ${dataAct('financeRefresh')}>← Back to Receivables</button>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-primary" ${dataAct('financeEmailStatement', clientId)}>✉ Email statement</button>
        <button class="btn btn-secondary" ${dataAct('financeViewLedger', clientId, 'fy')}>Full statement (ledger)</button>
        <button class="btn btn-secondary" ${dataAct('financeReconcileClient', clientId)} title="Pull this customer's invoices live from Zoho and compare to the app, to the paisa">⚖ Reconcile with Zoho</button>
        <button class="btn btn-secondary" ${dataAct('financePrintStatement')}>Print / PDF</button>
        <button class="btn btn-secondary" ${dataAct('financeViewClient', clientId)}>Refresh</button>
      </div>
    </div>
    <h2 style="margin:0 0 12px">${h(name)} — Statement</h2>
    <div id="fin-reconcile" style="margin-bottom:12px"></div>
    ${byCur.length ? byCur.map(_financeCurrencyBlock).join('') : `<div class="card" style="padding:20px;color:var(--muted)">Nothing outstanding for this customer.</div>`}
    ${data.include_opening_balance && data.opening_balance > 0 ? `<div style="font-size:12px;color:var(--muted);margin:-4px 0 12px;padding:6px 10px;background:var(--bg-subtle,#f5f5f5);border-radius:6px">Includes an opening balance of <b>${h(_fmtPaise(data.opening_balance))}</b> (carried forward from before Zoho — not an invoice).</div>` : ''}
    <h3 style="margin:18px 0 10px">Open invoices (${open.length})</h3>
    ${_financeInvoiceTable(open, false)}
    <h3 style="margin:22px 0 10px;color:var(--muted)">Paid / settled (${paid.length})</h3>
    ${paid.length ? _financeInvoiceTable(paid, false) : `<div class="card" style="padding:16px;color:var(--muted)">No settled invoices on record.</div>`}`;
}
// The last reconcile result, kept so "Export review" can rebuild the CSV without a refetch.
let _FIN_RECON = null;
// Reconcile a customer's outstanding against Zoho, live, to the paisa — the trust check.
async function financeReconcileClient(clientId) {
  const box = document.getElementById('fin-reconcile');
  if (box) box.innerHTML = `<div class="card" style="padding:12px 14px"><span style="font-size:13px;color:var(--muted)">Pulling this customer's invoices from Zoho…</span></div>`;
  const r = await api('/finance/ar/client/' + encodeURIComponent(clientId) + '/reconcile');
  if (!r) { if (box) box.innerHTML = ''; return; }
  if (r.error) { if (box) box.innerHTML = `<div class="card" style="padding:12px 14px;color:var(--danger,#b3261e)">${h(r.error)}</div>`; return; }
  _FIN_RECON = r;
  const money = v => (v === null || v === undefined) ? '—' : h(_fmtPaise(v));
  const invMatch = r.diff === 0;                               // app sum vs Zoho's open-invoice sum
  const defGap = r.definitional_gap;                           // Zoho customer figure − sum of its open invoices
  const hasContact = r.zoho_contact_receivable !== null && r.zoho_contact_receivable !== undefined;
  // Three-way ladder: Zoho customer figure → sum of Zoho open invoices → app.
  const ladderRow = (label, val, note) => `<tr style="border-top:1px solid var(--border)">
    <td style="padding:6px 12px">${h(label)}${note ? ` <span style="color:var(--muted);font-weight:400">${h(note)}</span>` : ''}</td>
    <td style="padding:6px 12px;text-align:right;font-weight:700;font-variant-numeric:tabular-nums">${money(val)}</td></tr>`;
  const stateBadge = s => s === 'ok' ? '<span style="color:var(--success,#2e6e12)">✓</span>'
    : s === 'mismatch' ? '<span style="color:var(--danger,#b3261e)">≠ differs</span>'
    : s === 'missing_in_app' ? '<span style="color:var(--danger,#b3261e)">missing in app</span>'
    : s === 'extra_in_app' ? '<span style="color:var(--warning,#8a5a00)">extra in app</span>' : h(s || '');
  const lines = r.lines || [];
  const notOk = lines.filter(l => l.state !== 'ok');
  const fullTable = lines.length ? `
    <div style="margin-top:12px;overflow-x:auto">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:4px">
        <div style="font-size:12px;font-weight:700">Invoice-by-invoice (${notOk.length ? h(String(notOk.length)) + ' need attention of ' : ''}${h(String(lines.length))})</div>
        <button class="btn btn-secondary btn-sm" ${dataAct('financeExportReconcile')} title="Download this comparison as a CSV for review">Export review (CSV)</button>
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:12px">
        <thead><tr style="background:var(--bg-subtle,#f5f5f5);text-align:left">
          <th style="padding:5px 10px">Invoice</th><th style="padding:5px 10px">Date</th><th style="padding:5px 10px">Status</th>
          <th style="padding:5px 10px;text-align:right">Zoho</th><th style="padding:5px 10px;text-align:right">App</th>
          <th style="padding:5px 10px;text-align:right">Diff</th><th style="padding:5px 10px"></th></tr></thead>
        <tbody>${lines.slice(0, 200).map(l => `<tr style="border-top:1px solid var(--border);${l.state !== 'ok' ? 'background:var(--danger-bg,#fff2f0)' : ''}">
          <td style="padding:5px 10px;white-space:nowrap">${h(l.invoice || '')}</td>
          <td style="padding:5px 10px;white-space:nowrap;color:var(--muted)">${h(l.date || '')}</td>
          <td style="padding:5px 10px;color:var(--muted)">${h(l.status || '')}</td>
          <td style="padding:5px 10px;text-align:right;font-variant-numeric:tabular-nums">${money(l.zoho_balance)}</td>
          <td style="padding:5px 10px;text-align:right;font-variant-numeric:tabular-nums">${money(l.app_balance)}</td>
          <td style="padding:5px 10px;text-align:right;font-variant-numeric:tabular-nums;${l.diff ? 'color:var(--danger,#b3261e);font-weight:600' : ''}">${l.diff ? money(l.diff) : '—'}</td>
          <td style="padding:5px 10px;white-space:nowrap">${stateBadge(l.state)}</td></tr>`).join('')}
        </tbody></table>
      ${lines.length > 200 ? `<div style="font-size:11px;color:var(--muted);margin-top:4px">Showing the 200 largest by difference — export the CSV for the full list.</div>` : ''}
    </div>` : '';
  if (box) box.innerHTML = `
    <div class="card" style="padding:14px 16px;border-left:4px solid ${invMatch && !defGap ? 'var(--success,#2e6e12)' : 'var(--danger,#b3261e)'}">
      <div style="font-weight:800;color:${invMatch && !defGap ? 'var(--success,#2e6e12)' : 'var(--danger,#b3261e)'};margin-bottom:8px">
        ${invMatch && !defGap ? '✓ Reconciles with Zoho to the paisa' : invMatch && defGap ? 'ⓘ App matches Zoho’s invoices — the rest is credits/advances' : '⚠ App differs from Zoho by ' + money(Math.abs(r.diff || 0))}</div>
      <table style="width:100%;border-collapse:collapse;font-size:13px;max-width:480px">
        <tbody>
        ${hasContact ? ladderRow('Zoho customer receivable', r.zoho_contact_receivable, '(as shown in Zoho)') : ''}
        ${r.zoho_opening_balance ? ladderRow('— of which opening balance', r.zoho_opening_balance, '(pre-Zoho, not an invoice)') : ''}
        ${ladderRow('Sum of Zoho open invoices', r.zoho_total, `${r.zoho_invoice_count} invoices`)}
        ${ladderRow('App — Total Outstanding', r.app_total, `${r.app_invoice_count} invoices`)}
        </tbody></table>
      ${hasContact && defGap ? `<div style="font-size:12px;color:var(--muted);margin-top:8px;padding:8px 10px;background:var(--bg-subtle,#f5f5f5);border-radius:6px">
        Zoho’s customer figure is <b>${money(defGap)}</b> higher than the sum of its own open invoices.
        ${r.zoho_opening_balance ? `This is the <b>opening balance</b> (${money(r.zoho_opening_balance)}) carried forward from before Zoho — it is not an invoice, so the app’s invoice-based total does not include it.` : r.zoho_unused_credits ? `<b>${money(r.zoho_unused_credits)}</b> of it is unused credits/advances.` : `It is an amount Zoho counts that is not an open invoice (typically an <b>opening balance</b> carried forward from before Zoho, or unapplied credits).`}
        That part is <b>not</b> a sync gap, so the app’s per-invoice outstanding is still correct for collections.</div>` : ''}
      ${!r.backfill_complete ? `<div style="font-size:12px;color:var(--warning,#8a5a00);margin-top:8px">⚠ Backfill is still running — figures may be incomplete until it finishes.</div>` : ''}
      ${!invMatch ? `<div style="font-size:12px;color:var(--muted);margin-top:8px">The highlighted rows below are the exact invoices behind the difference. Most clear after <b>Sync now</b>; if they persist, use <b>Rebuild from Books</b>.</div>` : ''}
      ${fullTable}
    </div>`;
}
// Download the current reconcile result as a CSV for offline review.
function financeExportReconcile() {
  const r = _FIN_RECON; if (!r) { showToast('Run Reconcile first', 'error'); return; }
  const p = v => (v === null || v === undefined) ? '' : (v / 100).toFixed(2);
  const out = [['Invoice', 'Date', 'Due', 'Status', 'Zoho balance', 'App balance', 'Diff', 'State']];
  for (const l of (r.lines || [])) out.push([l.invoice || '', l.date || '', l.due_date || '', l.status || '', p(l.zoho_balance), p(l.app_balance), p(l.diff), l.state || '']);
  out.push([]);
  if (r.zoho_contact_receivable != null) out.push(['Zoho customer receivable', '', '', '', p(r.zoho_contact_receivable)]);
  if (r.zoho_opening_balance != null) out.push(['  of which opening balance (pre-Zoho)', '', '', '', p(r.zoho_opening_balance)]);
  out.push(['Sum of Zoho open invoices', '', '', '', p(r.zoho_total)]);
  out.push(['App Total Outstanding', '', '', '', p(r.app_total)]);
  out.push(['App vs Zoho invoices diff', '', '', '', p(r.diff)]);
  const name = (r.customer_name || r.client_id || 'customer').replace(/[^\w.-]+/g, '_');
  _downloadCsv('reconcile-' + name + '-' + new Date().toISOString().slice(0, 10) + '.csv', out);
  showToast('Exported reconcile review to CSV', 'success');
}
// Full statement (ledger): opening → every invoice/payment/credit note → closing.
function _finLedgerTable(data) {
  const cur = data.currency || 'INR';
  const money = v => h(_fmtPaise(v, cur));
  const rows = (data.lines || []).map(l => `<tr style="border-top:1px solid var(--border)">
      <td style="padding:7px 12px;white-space:nowrap">${h(l.date || '')}</td>
      <td style="padding:7px 12px">${h(l.type || '')}</td>
      <td style="padding:7px 12px">${h(l.ref || '')}</td>
      <td style="padding:7px 12px;text-align:right;font-variant-numeric:tabular-nums">${l.debit ? money(l.debit) : ''}</td>
      <td style="padding:7px 12px;text-align:right;font-variant-numeric:tabular-nums">${l.credit ? money(l.credit) : ''}</td>
      <td style="padding:7px 12px;text-align:right;font-weight:600;font-variant-numeric:tabular-nums">${money(l.balance)}</td></tr>`).join('');
  return `<div class="card" style="padding:0;overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
    <thead><tr style="background:var(--bg-subtle,#f5f5f5);text-align:left">
      <th style="padding:8px 12px">Date</th><th style="padding:8px 12px">Type</th><th style="padding:8px 12px">Reference</th>
      <th style="padding:8px 12px;text-align:right">Debit</th><th style="padding:8px 12px;text-align:right">Credit</th><th style="padding:8px 12px;text-align:right">Balance</th></tr></thead>
    <tbody>
      <tr style="background:var(--bg-subtle,#fafafa)"><td style="padding:7px 12px" colspan="5"><b>Opening balance</b> (as of ${h(data.from || '')})</td><td style="padding:7px 12px;text-align:right;font-weight:700;font-variant-numeric:tabular-nums">${money(data.opening)}</td></tr>
      ${rows || `<tr><td colspan="6" style="padding:14px;color:var(--muted)">No transactions in this period.</td></tr>`}
      <tr style="background:var(--bg-subtle,#fafafa);border-top:2px solid var(--border)"><td style="padding:8px 12px" colspan="3"><b>Closing balance</b> (as of ${h(data.to || '')})</td>
        <td style="padding:8px 12px;text-align:right;font-variant-numeric:tabular-nums">${money(data.total_debit)}</td>
        <td style="padding:8px 12px;text-align:right;font-variant-numeric:tabular-nums">${money(data.total_credit)}</td>
        <td style="padding:8px 12px;text-align:right;font-weight:800;font-variant-numeric:tabular-nums">${money(data.closing)}</td></tr>
    </tbody></table></div>`;
}
async function financeViewLedger(clientId, period) {
  const main = document.getElementById('main-content'); if (!main) return;
  const p = period || 'fy';
  main.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading full statement…</p></div>`;
  const data = await api('/finance/ar/client/' + encodeURIComponent(clientId) + '/ledger?period=' + encodeURIComponent(p));
  if (!data) { main.innerHTML = `<div class="card" style="padding:20px">Unable to load the ledger.</div>`; return; }
  APP._finLedger = { ...data, period: p };
  const name = data.client_name || clientId;
  const opts = [['fy', 'This FY'], ['3m', '3 months'], ['6m', '6 months'], ['12m', '12 months']];
  const pbtns = opts.map(([v, l]) =>
    `<button ${dataAct('financeViewLedger', clientId, v)} style="padding:3px 10px;border:1px solid var(--border);border-radius:6px;font:inherit;cursor:pointer;background:${v === p ? 'var(--blue,#1d6fa4)' : 'transparent'};color:${v === p ? '#fff' : 'inherit'}">${l}</button>`).join(' ');
  main.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:8px">
      <button class="btn btn-secondary" ${dataAct('financeViewClient', clientId)}>← Back to statement</button>
      <div style="display:flex;gap:8px"><button class="btn btn-secondary" ${dataAct('financePrintLedger')}>Print / PDF</button></div>
    </div>
    <h2 style="margin:0 0 4px">${h(name)} — Full statement</h2>
    <div style="font-size:13px;color:var(--muted);margin-bottom:10px">${h(data.from || '')} → ${h(data.to || '')}</div>
    <div style="display:flex;gap:4px;align-items:center;margin-bottom:12px"><span style="font-size:12px;color:var(--muted);margin-right:4px">Period</span>${pbtns}</div>
    ${_finLedgerTable(data)}`;
}
function financePrintLedger() {
  const d = APP._finLedger; if (!d) return;
  const cur = d.currency || 'INR';
  const cell = v => `<td class="n">${h(_fmtPaise(v, cur))}</td>`;
  const body = (d.lines || []).map(l => `<tr><td>${h(l.date || '')}</td><td>${h(l.type || '')}</td><td>${h(l.ref || '')}</td>${l.debit ? cell(l.debit) : '<td class="n"></td>'}${l.credit ? cell(l.credit) : '<td class="n"></td>'}${cell(l.balance)}</tr>`).join('');
  const head = `<tr><td colspan="5"><b>Opening balance</b> (${h(d.from || '')})</td>${cell(d.opening)}</tr>`;
  const foot = `<tr><td colspan="3"><b>Closing balance</b> (${h(d.to || '')})</td>${cell(d.total_debit)}${cell(d.total_credit)}${cell(d.closing)}</tr>`;
  financePrint((d.client_name || d.client_id || '') + ' — Full statement (' + h(d.from || '') + ' → ' + h(d.to || '') + ')',
    `<table><thead><tr><th>Date</th><th>Type</th><th>Reference</th><th class="n">Debit</th><th class="n">Credit</th><th class="n">Balance</th></tr></thead><tbody>${head}${body}${foot}</tbody></table>`);
}
// Email the currently-open customer's statement (explicit collector action).
async function financeEmailStatement(clientId) {
  if (!confirm('Email this customer their statement of outstanding invoices now?')) return;
  const r = await api('/finance/ar/client/' + encodeURIComponent(clientId) + '/email-statement', { method: 'POST', body: JSON.stringify({}) });
  if (r && r.ok) showToast('Statement emailed to ' + r.to, 'success');
  else if (r) showToast('Could not email: ' + (r.error || 'unknown error'), 'error');
}
// Print the on-screen statement (the open-invoice table) as PDF.
function financePrintStatement() {
  const st = APP._finStmt || {};
  const host = document.getElementById('main-content');
  const table = host ? host.querySelector('table') : null;
  const name = st.name || 'Customer';
  const fmtMoney = v => (typeof _fmtPaise === 'function') ? _fmtPaise(v, st.currency) : v;
  // Prominent, bold client block (matches the statement mock).
  const meta = [st.gstin ? 'GSTIN ' + st.gstin : '', st.email || '', st.phone || ''].filter(Boolean).join(' · ');
  const header = `
    <div style="margin:0 0 14px">
      <div style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#99a0ad;font-weight:700">Statement for</div>
      <div style="font-size:24px;font-weight:800;color:#075B57;line-height:1.1">${h(name)}</div>
      <div style="width:46px;height:3px;background:#c79a4b;margin:8px 0 6px;border-radius:2px;-webkit-print-color-adjust:exact;print-color-adjust:exact"></div>
      ${meta ? `<div style="font-size:12px;color:#6b7488">${h(meta)}</div>` : ''}
      ${st.outstanding != null ? `<div style="margin-top:8px;font-size:13px;color:#6b7488"><b style="color:#b3261e;font-size:17px">${h(fmtMoney(st.outstanding))}</b> total outstanding${st.overdue != null ? ` · <b style="color:#9a6a12">${h(fmtMoney(st.overdue))}</b> overdue` : ''}</div>` : ''}
    </div>`;
  financePrint(name + ' — Statement', header + (table ? `<table>${table.innerHTML}</table>` : '<p>No invoices to print.</p>'));
}

// ── Payables (finance/ops): per-vendor aging + DPO + bills due ─────────
function _apCurrencyBlock(c) {
  const kpi = (label, val, hint) => `<div class="card" style="flex:1;min-width:150px;padding:14px 16px"${hint ? ` title="${h(hint)}"` : ''}>
    <div style="font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)">${h(label)}${hint ? ' <span style="cursor:help">ⓘ</span>' : ''}</div>
    <div style="font-size:1.4rem;font-weight:600;margin-top:4px">${h(val)}</div></div>`;
  const buckets = ['current', '1-30', '31-60', '61-90', '91+'];
  return `<section style="margin-bottom:24px">
    <h3 style="margin:0 0 10px">${h(c.currency)}</h3>
    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:14px">
      ${kpi('Total Payable', _fmtPaise(c.outstanding, c.currency))}
      ${kpi('Overdue', _fmtPaise(c.overdue, c.currency))}
      ${kpi('Due This Week', _fmtPaise(c.due_this_week, c.currency))}
      ${kpi('DPO (days)', String(c.dpo), 'Days Payable Outstanding — the average number of days you take to pay suppliers after a bill is raised. Higher preserves cash, but paying past the due date risks the relationship.')}</div>
    <div class="card" style="padding:0;overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
      <thead><tr style="background:var(--bg-subtle,#f5f5f5)">${buckets.map(b => `<th style="padding:8px 12px;text-align:right;font-weight:600">${h(_AGING_LABEL[b])}</th>`).join('')}</tr></thead>
      <tbody><tr>${buckets.map(b => `<td style="padding:8px 12px;text-align:right">${h(_fmtPaise(c.buckets[b] || 0, c.currency))}</td>`).join('')}</tr></tbody>
    </table></div></section>`;
}
// Open-bills table (shared by cockpit filter re-render). Vendor name drills in.
function _apBillTable(bills, page) {
  if (!bills.length) return `<div class="card" style="padding:20px;color:var(--muted)">No matching bills.</div>`;
  const vendorCell = b => {
    const label = b.vendor_name || b.vendor_id || '';
    if (!b.vendor_id) return `<td style="padding:8px 12px">${h(label)}</td>`;
    return `<td style="padding:8px 12px"><button ${dataAct('financeViewVendor', b.vendor_id)} title="View this vendor's statement"
      style="background:none;border:none;padding:0;font:inherit;color:var(--blue,#1d6fa4);cursor:pointer;text-decoration:underline">${h(label)}</button></td>`;
  };
  const start = page ? (page - 1) * _FIN_RENDER_CAP : 0;
  const shown = page ? bills.slice(start, start + _FIN_RENDER_CAP)
    : (bills.length > _FIN_RENDER_CAP ? bills.slice(0, _FIN_RENDER_CAP) : bills);
  const rows = shown.map(b => {
    const overdue = b.age_bucket && b.age_bucket !== 'current' && (b.balance || 0) > 0;
    return `<tr style="border-top:1px solid var(--border)">
      <td style="padding:8px 12px">${h(b.number || b.id)}</td>
      ${vendorCell(b)}
      <td style="padding:8px 12px">${h(b.date || '')}</td>
      <td style="padding:8px 12px;white-space:nowrap">${h(b.effective_due_date || b.due_date || '')}${_finDueBadge(b.due_source)}${overdue ? ' <span style="color:var(--danger,#b3261e)">⚠ pay before due</span>' : ''}</td>
      <td style="padding:8px 12px;text-align:right;font-variant-numeric:tabular-nums">${h(_fmtPaise(b.total, b.currency_code))}</td>
      <td style="padding:8px 12px;text-align:right;font-weight:600;font-variant-numeric:tabular-nums">${h(_fmtPaise(b.balance, b.currency_code))}</td>
      <td style="padding:8px 12px">${_finStatusPill(b.status)}</td>
      <td style="padding:8px 12px">${h(_AGING_LABEL[b.age_bucket] || b.age_bucket || '')}</td></tr>`;
  }).join('');
  const footer = page ? _finPager('ap', page, bills.length) : _finCapNote(bills.length);
  return `<div class="card" style="padding:0;overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
    <thead><tr style="background:var(--bg-subtle,#f5f5f5);text-align:left">
      ${_sortableTh('ap', 'number', 'Bill')}${_sortableTh('ap', 'vendor_name', 'Vendor')}${_sortableTh('ap', 'date', 'Date')}${_sortableTh('ap', 'due_date', 'Due')}
      ${_sortableTh('ap', 'total', 'Total', true)}${_sortableTh('ap', 'balance', 'Balance', true)}
      ${_sortableTh('ap', 'status', 'Status')}${_sortableTh('ap', 'age_bucket', 'Aging')}</tr></thead>
    <tbody>${rows}</tbody></table>${footer}</div>`;
}
function financeToggleApAll() { _FIN.apAll = !_FIN.apAll; const m = document.getElementById('main-content'); if (m) renderPayables(m); }
async function renderPayables(main) {
  main.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading payables…</p></div>`;
  const [summary, list] = await Promise.all([api('/finance/ap/summary'), api('/finance/ap/bills' + (_FIN.apAll ? '?all=1' : ''))]);
  if (!summary || !list) { main.innerHTML = `<div class="card" style="padding:20px">Unable to load payables.</div>`; return; }
  const byCur = summary.by_currency || [];
  _FIN.ap = list.bills || []; _FIN.apPage = 1;
  main.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
      <h2 style="margin:0">Payables</h2>
      <div style="display:flex;gap:8px">
        <button class="btn btn-primary" ${dataAct('renderApVendors')}>By vendor ▸</button>
        <button class="btn btn-secondary" ${dataAct('financeToggleApAll')}>${_FIN.apAll ? 'Outstanding only' : 'Include paid'}</button>
        <button class="btn btn-secondary" ${dataAct('financeRefresh')}>Refresh</button></div></div>
    ${_finSyncedLine(summary.last_sync_at)}
    ${byCur.length ? byCur.map(_apCurrencyBlock).join('') : `<div class="card" style="padding:20px;color:var(--muted)">No payables data yet. If that's unexpected, an admin can turn on the Zoho Books sync under <strong>Finance Setup</strong>.</div>`}
    <h3 style="margin:18px 0 10px">${_FIN.apAll ? 'All Bills' : 'Open Bills'}</h3>
    ${_finToolbar('ap', 'Search bills by number, vendor, status…', true)}
    <div id="ap-table-host">${_apBillTable(_finSortRows(_FIN.ap.filter(b => _finRowMatch(b, _FIN.apQ)), _FIN.apSort), (_FIN.apPage || 1))}</div>`;
}
function financeFilterAp(q) {
  _FIN.apQ = q || ''; _FIN.apPage = 1;
  _renderApTable();
}

// ── Vendor-wise Payables ───────────────────────────────────────────────
// A vendor list (not a bill list), so a vendor with NO bills / ₹0 payable still shows.
function _venView() {
  let rows = (_FIN.vendors || []).filter(v => _finRowMatch(v, _FIN.venQ));
  const s = _FIN.venSort;
  if (s && s.col) {
    const dir = s.dir === 'desc' ? -1 : 1;
    const val = (r, c) => c === 'name' ? String(r.name || r.vendor_id || '').toLowerCase() : Number(r[c] || 0);
    rows = rows.slice().sort((a, b) => { const va = val(a, s.col), vb = val(b, s.col); return va < vb ? -dir : va > vb ? dir : 0; });
  }
  return rows;
}
function _venTable(rows, page) {
  if (!rows.length) return `<div class="card" style="padding:20px;color:var(--muted)">No vendors.</div>`;
  const th = (col, label, r) => _sortableThKind('ven', col, label, r);
  const start = (page - 1) * _FIN_RENDER_CAP;
  const shown = rows.slice(start, start + _FIN_RENDER_CAP);
  const body = shown.map(v => {
    const nameBtn = v.vendor_id
      ? `<button ${dataAct('financeViewVendor', v.vendor_id)} style="background:none;border:none;padding:0;font:inherit;color:var(--blue,#1d6fa4);cursor:pointer;text-decoration:underline">${h(v.name || v.vendor_id)}</button>`
      : h(v.name || '');
    const num = (val, danger) => `<td style="padding:8px 12px;text-align:right;font-variant-numeric:tabular-nums;${danger && (val || 0) > 0 ? 'color:var(--danger,#b3261e)' : ''}">${h(_fmtPaise(val, v.currency_code))}</td>`;
    return `<tr style="border-top:1px solid var(--border)">
      <td style="padding:8px 12px">${nameBtn}${(v.bills || 0) === 0 ? ' <span style="font-size:10px;color:var(--muted);border:1px solid var(--border);border-radius:8px;padding:0 6px">no bills</span>' : ''}</td>
      ${num(v.billed)}${num(v.paid)}
      <td style="padding:8px 12px;text-align:right;font-weight:700;font-variant-numeric:tabular-nums">${h(_fmtPaise(v.outstanding, v.currency_code))}</td>
      ${num(v.overdue, true)}
      <td style="padding:8px 12px;text-align:right">${h(String(v.open_bills || 0))}</td>
      <td style="padding:8px 12px"><button class="btn btn-secondary btn-sm" ${dataAct('financeViewVendor', v.vendor_id)}>Open ▸</button></td></tr>`;
  }).join('');
  return `<div class="card" style="padding:0;overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
    <thead><tr style="background:var(--bg-subtle,#f5f5f5);text-align:left">
      ${th('name', 'Vendor')}${th('billed', 'Billed', true)}${th('paid', 'Paid', true)}${th('outstanding', 'Outstanding', true)}
      ${th('overdue', 'Overdue', true)}${th('open_bills', 'Open', true)}<th></th></tr></thead>
    <tbody>${body}</tbody></table>${_finPager('ven', page, rows.length)}</div>`;
}
function _renderVenTable() {
  const host = document.getElementById('ven-table-host'); if (!host) return;
  const rows = _venView();
  const pages = Math.max(1, Math.ceil(rows.length / _FIN_RENDER_CAP));
  _FIN.venPage = Math.min(Math.max(1, _FIN.venPage || 1), pages);
  host.innerHTML = _venTable(rows, _FIN.venPage);
}
function financeFilterVen(q) { _FIN.venQ = q || ''; _FIN.venPage = 1; _renderVenTable(); }
async function renderApVendors() {
  const main = document.getElementById('main-content'); if (!main) return;
  main.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading vendors…</p></div>`;
  const data = await api('/finance/ap/by-vendor');
  if (!data) { main.innerHTML = `<div class="card" style="padding:20px">Unable to load vendors.</div>`; return; }
  _FIN.vendors = data.vendors || []; _FIN.venPage = 1;
  const total = _FIN.vendors.length;
  const withDues = _FIN.vendors.filter(v => (v.outstanding || 0) > 0).length;
  const totalOut = _FIN.vendors.reduce((s, v) => s + (v.outstanding || 0), 0);
  const kpi = (label, val, danger) => `<div class="card" style="flex:1;min-width:150px;padding:14px 16px">
    <div style="font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)">${h(label)}</div>
    <div style="font-size:1.4rem;font-weight:600;margin-top:4px;${danger ? 'color:var(--danger,#b3261e)' : ''}">${h(val)}</div></div>`;
  main.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:8px">
      <h2 style="margin:0">Payables by Vendor</h2>
      <button class="btn btn-secondary" ${dataAct('financeRefresh')}>← Back to bills</button>
    </div>
    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:14px">
      ${kpi('Vendors', String(total))}
      ${kpi('Vendors with dues', String(withDues))}
      ${kpi('Total outstanding', _fmtPaise(totalOut), true)}
    </div>
    ${_finToolbar('ven', 'Search vendors…', false)}
    <div id="ven-table-host">${_venTable(_venView(), _FIN.venPage)}</div>`;
}
// Drill-in: any one vendor's full statement (finance/ops only).
async function financeViewVendor(vendorId) {
  const main = document.getElementById('main-content');
  if (!main) return;
  main.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading vendor statement…</p></div>`;
  const data = await api('/finance/ap/vendor/' + encodeURIComponent(vendorId));
  if (!data) { main.innerHTML = `<div class="card" style="padding:20px">Unable to load vendor statement.</div>`; return; }
  const name = (_FIN.ap.find(b => b.vendor_id === vendorId) || {}).vendor_name || vendorId;
  const byCur = data.by_currency || [];
  const bills = data.bills || [];
  main.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
      <div><button class="btn btn-secondary" ${dataAct('financeRefresh')}>← Back to Payables</button></div>
      <button class="btn btn-secondary" ${dataAct('financeViewVendor', vendorId)}>Refresh</button>
    </div>
    <h2 style="margin:0 0 12px">${h(name)} — Statement</h2>
    ${byCur.length ? byCur.map(_apCurrencyBlock).join('') : `<div class="card" style="padding:20px;color:var(--muted)">Nothing outstanding for this vendor.</div>`}
    <h3 style="margin:18px 0 10px">Open Bills</h3>
    ${_apBillTable(bills)}`;
}

// ── Reconciliation (finance/ops): exception worklist ───────────────────
async function renderReconciliation(main) {
  main.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading exceptions…</p></div>`;
  const data = await api('/finance/reconcile/exceptions');
  if (!data) { main.innerHTML = `<div class="card" style="padding:20px">Unable to load reconciliation.</div>`; return; }
  const ex = data.exceptions || [];
  const rows = ex.map(e => `<tr style="border-top:1px solid var(--border)">
    <td style="padding:8px 12px">${h(e.kind === 'ar_3way' ? 'AR' : 'AP')}</td>
    <td style="padding:8px 12px">${h(e.left_type)} ${h(e.left_id)}</td>
    <td style="padding:8px 12px">${h(e.variance_reason || '')}</td>
    <td style="padding:8px 12px;text-align:right">${e.variance_amount ? _fmtPaise(e.variance_amount) : '—'}</td>
    <td style="padding:8px 12px"><button class="btn btn-secondary" ${dataAct('financeResolveException', e.id)}>Resolve</button></td></tr>`).join('');
  main.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
      <h2 style="margin:0">Reconciliation</h2>
      <div style="display:flex;gap:8px">
        <button class="btn btn-secondary" ${dataAct('financeRunReconcile')}>Run reconciliation</button>
        <button class="btn btn-secondary" ${dataAct('financeRefresh')}>Refresh</button></div></div>
    <h3 style="margin:0 0 10px">Exceptions (${ex.length})</h3>
    ${ex.length ? `<div class="card" style="padding:0;overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
      <thead><tr style="background:var(--bg-subtle,#f5f5f5);text-align:left">
        <th style="padding:8px 12px">Ledger</th><th style="padding:8px 12px">Document</th><th style="padding:8px 12px">Reason</th>
        <th style="padding:8px 12px;text-align:right">Variance</th><th style="padding:8px 12px"></th></tr></thead>
      <tbody>${rows}</tbody></table></div>`
      : `<div class="card" style="padding:20px;color:var(--muted)">No open exceptions. Run reconciliation to refresh.</div>`}`;
}
async function financeRunReconcile() {
  const r = await api('/finance/reconcile/run', { method: 'POST', body: JSON.stringify({}) });
  if (r) { showToast(`Reconciliation: ${r.total} exception(s) (AR ${r.ar_exceptions}, AP ${r.ap_exceptions})`, 'info'); renderReconciliation(document.getElementById('main-content')); }
}
async function financeResolveException(id) {
  const note = prompt('Resolution note (optional):') ?? '';
  const r = await api(`/finance/reconcile/${encodeURIComponent(id)}/resolve`, { method: 'POST', body: JSON.stringify({ note }) });
  if (r) { showToast('Exception resolved', 'success'); renderReconciliation(document.getElementById('main-content')); }
}

// ── Finance Setup (super admin): guided go-live control panel ──────────
// Designed for non-technical staff: status chips, plain-language mode choices,
// and buttons disabled with a reason until each safety step is done.
function _chip(ok, label) {
  const c = ok ? 'var(--success,#2e6e12)' : 'var(--danger,#b3261e)';
  return `<span style="display:inline-flex;align-items:center;gap:6px;font-size:13px;color:${c}"><span style="width:9px;height:9px;border-radius:50%;background:${c};display:inline-block"></span>${h(label)}</span>`;
}
async function renderFinanceSetup(main) {
  main.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading finance setup…</p></div>`;
  const s = await api('/finance/status');
  if (!s) { main.innerHTML = `<div class="card" style="padding:20px">Unable to load finance setup.</div>`; return; }
  const modeBtn = (val, title, desc) => {
    const active = s.reminders_mode === val;
    const liveLocked = val === 'live' && (!s.backfill_complete || !s.had_dry_run);
    const why = liveLocked ? (!s.backfill_complete ? 'Run a full Books sync first' : 'Do a Dry run first') : '';
    return `<button class="btn ${active ? 'btn-primary' : 'btn-secondary'}" style="flex:1;min-width:150px;flex-direction:column;align-items:flex-start;padding:12px 14px;text-align:left;${liveLocked ? 'opacity:.5;cursor:not-allowed' : ''}"
      ${liveLocked ? `disabled title="${h(why)}"` : dataAct('financeSetReminderMode', val)}>
      <span style="font-weight:600">${h(title)}${active ? ' ✓' : ''}</span>
      <span style="font-size:12px;color:var(--muted);font-weight:400;margin-top:2px">${h(desc)}${liveLocked ? ' — ' + h(why) : ''}</span></button>`;
  };
  main.innerHTML = `
    <h2 style="margin:0 0 4px">Finance Setup</h2>
    <p style="color:var(--muted);margin:0 0 18px">Turn on the Zoho Books sync and payment-reminder emails. Follow the steps top to bottom.</p>

    <div class="card" style="padding:16px;margin-bottom:16px">
      <div style="font-weight:600;margin-bottom:10px">Connections</div>
      <div style="display:flex;flex-direction:column;gap:8px">
        <div>${_chip(s.zoho.configured, s.zoho.configured ? 'Zoho Books connected' : 'Zoho Books not connected')}${s.zoho.configured ? '' : `<div style="font-size:12px;color:var(--muted);margin-top:2px">Ask IT to add: ${h((s.zoho.missing || []).join(', '))}</div>`}</div>
        <div>${_chip(s.gmail.configured, s.gmail.configured ? 'Email sending connected (Gmail)' : 'Email sending not connected')}${s.gmail.configured ? '' : `<div style="font-size:12px;color:var(--muted);margin-top:2px">Ask IT to add: ${h((s.gmail.missing || []).join(', '))}</div>`}</div>
      </div>
    </div>

    <div class="card" style="padding:16px;margin-bottom:16px">
      <div style="font-weight:600;margin-bottom:6px">Step 1 · Sync invoices &amp; bills from Zoho Books</div>
      <p style="font-size:13px;color:var(--muted);margin:0 0 12px">Pulls invoices, bills, payments and credit notes from Zoho Books into VistarOne. Safe to run repeatedly — it only reads from Books.</p>
      <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
        <button class="btn ${s.books_sync_enabled ? 'btn-primary' : 'btn-secondary'}" ${dataAct('financeToggleBooksSync', !s.books_sync_enabled)}>${s.books_sync_enabled ? 'Sync is ON — turn off' : 'Turn sync ON'}</button>
        <button class="btn btn-secondary" ${s.books_sync_enabled && s.zoho.configured ? dataAct('financeRunBooksSync') : 'disabled'} title="${s.books_sync_enabled && s.zoho.configured ? 'Runs a full sync now (may take a few minutes)' : 'Turn sync on and connect Zoho first'}">Run full sync now</button>
        <button class="btn btn-secondary" ${s.books_sync_enabled && s.zoho.configured ? dataAct('financeResyncAll') : 'disabled'} title="Rebuild everything from Books — re-pulls every invoice/bill and refreshes paid/due status. Use if paid documents still show as due.">Rebuild from Books</button>
        <button class="btn btn-secondary" ${s.zoho.configured ? dataAct('financeCheckCounts') : 'disabled'} title="Compare the totals Zoho reports against what the app has mirrored — confirms every vendor, customer, invoice and bill came across.">Check sync vs Zoho</button>
        <button class="btn btn-secondary" ${s.backfill_complete ? dataAct('financePruneOrphans') : 'disabled'} title="Remove invoices/bills deleted in Zoho that still linger in the app. Shows a count first; you confirm before anything is deleted.">Reconcile deletions</button>
        <span style="font-size:13px;color:var(--muted)">Synced: <strong>${h(String(s.counts.invoices))}</strong> invoices · <strong>${h(String(s.counts.bills))}</strong> bills · <strong>${h(String(s.counts.customers))}</strong> customers · <strong>${h(String(s.counts.vendors ?? 0))}</strong> vendors · Backfill ${s.backfill_complete ? '<strong style="color:var(--success,#2e6e12)">complete</strong>' : 'pending'}</span>
      </div>
      <div id="fin-counts" style="margin-top:10px"></div>
      <div id="fin-prune" style="margin-top:10px"></div>
      ${s.zoho.configured ? `<div style="margin-top:10px;display:flex;gap:6px;align-items:center;flex-wrap:wrap">
        <input type="text" id="fin-find-q" placeholder="Find a contact in Zoho by name…" style="padding:5px 10px;border:1px solid var(--border);border-radius:6px;font:inherit;min-width:240px">
        <button class="btn btn-secondary btn-sm" ${dataAct('financeFindContact')} title="Search Zoho directly for a name and see its contact type + whether it synced">Find in Zoho</button>
      </div><div id="fin-find" style="margin-top:8px"></div>` : ''}
      <div id="fin-sync-progress" style="font-size:12px;color:var(--blue,#1d6fa4);margin-top:8px"></div>
      <div style="font-size:12px;color:var(--muted);margin-top:8px">Last synced: <strong>${h(_finAgo(s.last_sync_at))}</strong></div>
      <div style="font-size:12px;color:var(--muted);margin-top:4px">Zoho login: <strong>${s.zoho_token_source === 'connect' ? 'in-app Connect token' : s.zoho_token_source === 'secret' ? 'Worker secret (ZOHO_REFRESH_TOKEN)' : 'not set'}</strong>
        · <button class="btn btn-secondary btn-sm" ${dataAct('financeConnectZoho')} title="Paste a Zoho authorization code to mint a fresh token with this app's own credentials">Connect Zoho…</button>
        · <button class="btn btn-secondary btn-sm" ${dataAct('financeTestZoho')} title="Check the Zoho connection step by step (token refresh, then a Books read)">Test connection</button>${s.zoho_token_source === 'connect' ? ` · <button class="btn btn-secondary btn-sm" ${dataAct('financeZohoUseSecret')} title="Clear the stored Connect token so the ZOHO_REFRESH_TOKEN secret is used instead">Use Worker secret instead</button>` : ''}</div>
      <div id="fin-zoho-test" style="margin-top:8px"></div>
      ${s.last_sync_error ? `<div style="margin-top:12px;padding:12px 14px;border:1px solid var(--danger,#b3261e);background:var(--danger-bg,#fdecea);border-radius:8px">
        <div style="font-weight:700;color:var(--danger,#b3261e);font-size:13px;margin-bottom:4px">⚠ Last sync failed</div>
        ${s.last_sync_error_at ? `<div style="font-size:11px;color:var(--muted);margin-bottom:6px">Reported <strong>${h(_finAgo(s.last_sync_error_at))}</strong>${_finWhen(s.last_sync_error_at) ? ' · ' + h(_finWhen(s.last_sync_error_at)) : ''}</div>` : ''}
        ${s.last_sync_hint ? `<div style="font-size:13px;margin-bottom:6px">${h(s.last_sync_hint)}</div>` : ''}
        <div style="font-size:11px;color:var(--muted);font-family:monospace;word-break:break-word">${h(s.last_sync_error)}</div>
      </div>` : ''}
    </div>

    <div class="card" style="padding:16px">
      <div style="font-weight:600;margin-bottom:6px">Step 2 · Payment-reminder emails</div>
      <p style="font-size:13px;color:var(--muted);margin:0 0 12px">Choose how reminders behave. Always try <strong>Dry run</strong> first and review the results before going Live.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        ${modeBtn('off', 'Off', 'No emails are sent at all.')}
        ${modeBtn('dry_run', 'Dry run', 'Prepares statements and logs them — sends nothing.')}
        ${modeBtn('live', 'Live', 'Really emails customers (pre-due & on-due automatically).')}
      </div>
      <p style="font-size:12px;color:var(--muted);margin:12px 0 0">Overdue follow-ups are never automatic — a person sends them from the <a href="#reminders" style="color:var(--blue,#1d6fa4)">Payment Reminders</a> worklist.</p>
    </div>

    <div class="card" style="padding:16px">
      <div style="font-weight:600;margin-bottom:6px">Step 3 · Opening balances</div>
      <p style="font-size:13px;color:var(--muted);margin:0 0 12px">An <strong>opening balance</strong> is what a customer owed before you moved to Zoho — it sits on the customer in Zoho, not on any invoice. Turn this on to <strong>include it in each customer's Total Outstanding</strong> so the app ties out to the figure on Zoho's customer page. Left off, the app shows only invoice balances (what you dun on). Either way, opening balances never trigger automatic reminders.</p>
      <label style="display:flex;align-items:center;gap:10px;font-size:14px;cursor:pointer">
        <input type="checkbox" ${(s.dues_settings && s.dues_settings.include_opening_balance) ? 'checked' : ''} ${dataActEl('financeToggleOpeningBalance')} style="width:18px;height:18px">
        <span>Include opening balances in Total Outstanding</span>
      </label>
      <p style="font-size:12px;color:var(--muted);margin:10px 0 0">A customer's opening balance is captured whenever you run <strong>⚖ Reconcile with Zoho</strong> on their statement (and on sync when Zoho sends it).</p>
    </div>`;
}
async function financeToggleOpeningBalance(el) {
  const on = !!(el && el.checked);
  const r = await api('/finance/settings', { method: 'POST', body: JSON.stringify({ include_opening_balance: on }) });
  if (r) { showToast('Opening balances ' + (on ? 'included in' : 'excluded from') + ' outstanding', 'info'); renderFinanceSetup(document.getElementById('main-content')); }
}
async function financeToggleBooksSync(on) {
  const r = await api('/finance/settings', { method: 'POST', body: JSON.stringify({ books_sync_enabled: !!on }) });
  if (r) { showToast('Books sync ' + (on ? 'enabled' : 'disabled'), 'info'); renderFinanceSetup(document.getElementById('main-content')); }
}
// Full rebuild: reset the backfill server-side, then run it. Corrects rows synced
// before the balance-mirror fix (paid documents that still show as due).
async function financeResyncAll() {
  if (!confirm('Rebuild all finance data from Zoho Books?\n\nThis re-pulls every invoice and bill and refreshes their paid/due status. It only reads from Books, and runs in the background — leave the page open until it finishes.')) return;
  const r = await api('/finance/books/resync', { method: 'POST', body: JSON.stringify({}) });
  if (!r) return;
  showToast('Rebuild started — pulling everything from Books…', 'info');
  await financeRunBooksSync();
}
// Cross-check completeness: show Zoho's total vs the app's mirrored count per entity.
async function financeCheckCounts() {
  const box = document.getElementById('fin-counts');
  if (box) box.innerHTML = '<span style="font-size:12px;color:var(--muted)">Checking against Zoho…</span>';
  const r = await api('/finance/books/counts');
  if (!r) { if (box) box.innerHTML = ''; return; }
  if (r.error) { if (box) box.innerHTML = `<div style="font-size:12px;color:var(--danger,#b3261e)">${h(r.error)}</div>`; return; }
  const rows = (r.rows || []).map(x => {
    const zoho = x.zoho == null ? '—' : String(x.zoho);
    const diff = (x.zoho == null) ? null : (x.app - x.zoho);
    const mark = x.ok == null ? '<span style="color:var(--muted)">?</span>'
      : x.ok ? '<span style="color:var(--success,#2e6e12)">✓</span>'
      : `<span style="color:var(--danger,#b3261e)">⚠ missing ${Math.max(0, -diff)}</span>`;
    return `<tr>
      <td style="padding:5px 12px">${h(x.entity)}</td>
      <td style="padding:5px 12px;text-align:right;font-variant-numeric:tabular-nums">${h(zoho)}</td>
      <td style="padding:5px 12px;text-align:right;font-variant-numeric:tabular-nums">${h(String(x.app))}</td>
      <td style="padding:5px 12px">${mark}</td></tr>`;
  }).join('');
  const anyMissing = (r.rows || []).some(x => x.ok === false);
  if (box) box.innerHTML = `
    <div style="border:1px solid var(--border);border-radius:8px;overflow:hidden;max-width:460px">
      <table style="width:100%;border-collapse:collapse;font-size:12px">
        <thead><tr style="background:var(--bg-subtle,#f5f5f5);text-align:left">
          <th style="padding:6px 12px">Entity</th><th style="padding:6px 12px;text-align:right">In Zoho</th><th style="padding:6px 12px;text-align:right">In app</th><th style="padding:6px 12px">Status</th></tr></thead>
        <tbody>${rows}</tbody></table></div>
    <div style="font-size:11px;color:var(--muted);margin-top:4px">Checked ${h(_finWhen(r.checked_at))}${!r.backfill_complete ? ' · backfill still in progress' : ''}${anyMissing ? ' · run <strong>Rebuild from Books</strong> if a shortfall persists' : ''}</div>`;
}
// Reconcile deletions: remove app documents that the last full rebuild didn't re-see
// (deleted in Zoho). Dry-run first → shows the count → explicit confirm → deletes.
async function financePruneOrphans() {
  const box = document.getElementById('fin-prune');
  if (box) box.innerHTML = '<span style="font-size:12px;color:var(--muted)">Checking for orphaned (deleted-in-Zoho) records…</span>';
  const dry = await api('/finance/books/prune', { method: 'POST', body: JSON.stringify({ dry_run: true }) });
  if (!dry) { if (box) box.innerHTML = ''; return; }
  if (dry.error) { if (box) box.innerHTML = `<div style="font-size:12px;color:var(--danger,#b3261e)">${h(dry.error)}</div>`; return; }
  const c = dry.counts || {};
  const breakdown = Object.keys(c).filter(k => c[k] > 0).map(k => `${c[k]} ${k.replace('ar_', '').replace('ap_', '').replace('fin_', '')}`).join(', ');
  if (!dry.total) { if (box) box.innerHTML = `<div style="font-size:12px;color:var(--success,#2e6e12)">✓ No orphans — every app document still exists in Zoho.</div>`; return; }
  if (!confirm(`Reconcile deletions?\n\nThis will permanently remove ${dry.total} record(s) that were deleted in Zoho but still linger in the app:\n${breakdown}\n\nThis cannot be undone (a later sync will not bring them back, because they no longer exist in Zoho).`)) {
    if (box) box.innerHTML = `<div style="font-size:12px;color:var(--muted)">Cancelled — nothing was deleted. ${h(String(dry.total))} orphan(s) found: ${h(breakdown)}.</div>`;
    return;
  }
  if (box) box.innerHTML = '<span style="font-size:12px;color:var(--muted)">Removing orphans…</span>';
  const done = await api('/finance/books/prune', { method: 'POST', body: JSON.stringify({ dry_run: false }) });
  if (!done || done.error) { if (box) box.innerHTML = `<div style="font-size:12px;color:var(--danger,#b3261e)">${h((done && done.error) || 'Prune failed.')}</div>`; return; }
  showToast(`Removed ${done.total} orphaned record(s)`, 'success');
  if (box) box.innerHTML = `<div style="font-size:12px;color:var(--success,#2e6e12)">✓ Removed ${h(String(done.total))} orphaned record(s). App counts now match Zoho.</div>`;
  renderFinanceSetup(document.getElementById('main-content'));
}
// Diagnostic: search Zoho directly for a name → shows its contact_type, status and where
// (if anywhere) it synced in the app. Answers "why isn't this vendor/customer showing?".
async function financeFindContact() {
  const q = (document.getElementById('fin-find-q') || {}).value || '';
  const box = document.getElementById('fin-find');
  if (!q.trim()) { if (box) box.innerHTML = '<span style="font-size:12px;color:var(--muted)">Type a name first.</span>'; return; }
  if (box) box.innerHTML = '<span style="font-size:12px;color:var(--muted)">Searching Zoho…</span>';
  const r = await api('/finance/books/find?q=' + encodeURIComponent(q.trim()));
  if (!r) { if (box) box.innerHTML = ''; return; }
  if (r.error) { if (box) box.innerHTML = `<div style="font-size:12px;color:var(--danger,#b3261e)">${h(r.error)}</div>`; return; }
  if (!r.results.length) { if (box) box.innerHTML = `<div style="font-size:12px;color:var(--muted)">No contact in Zoho matches “${h(q)}”.</div>`; return; }
  const synced = v => v === 'NOT SYNCED'
    ? '<span style="color:var(--danger,#b3261e);font-weight:600">NOT SYNCED</span>'
    : `<span style="color:var(--success,#2e6e12)">${h(v)}</span>`;
  const rows = r.results.map(x => `<tr>
      <td style="padding:5px 12px">${h(x.name)}</td>
      <td style="padding:5px 12px">${h(String(x.contact_type))}</td>
      <td style="padding:5px 12px">${h(String(x.status || ''))}</td>
      <td style="padding:5px 12px">${synced(x.in_app)}</td></tr>`).join('');
  if (box) box.innerHTML = `
    <div style="border:1px solid var(--border);border-radius:8px;overflow:hidden;max-width:560px">
      <table style="width:100%;border-collapse:collapse;font-size:12px">
        <thead><tr style="background:var(--bg-subtle,#f5f5f5);text-align:left">
          <th style="padding:6px 12px">Name (in Zoho)</th><th style="padding:6px 12px">Type</th><th style="padding:6px 12px">Status</th><th style="padding:6px 12px">In app</th></tr></thead>
        <tbody>${rows}</tbody></table></div>`;
}
async function financeRunBooksSync() {
  showToast('Syncing from Zoho Books…', 'info');
  const prog = document.getElementById('fin-sync-progress');
  const totals = {};
  // The initial backfill is chunked server-side; keep calling until it reports
  // complete (or a normal delta returns 'ok'). Each call is one bounded run.
  for (let i = 0; i < 200; i++) {
    const r = await api('/integrations/zoho-books/sync', { method: 'POST', body: JSON.stringify({ full: true }) });
    if (!r) { break; }
    if (r.status === 'disabled') { showToast('Turn the sync ON first.', 'error'); break; }
    if (r.status === 'not_configured') { showToast('Zoho Books is not connected yet — ask IT to finish the connection.', 'error'); break; }
    if (r.status === 'error') { showToast('Sync failed: ' + (r.hint || (r.errors && r.errors[0]) || 'error') + ' — see the details below.', 'error'); break; }
    for (const [k, v] of Object.entries(r.entity_counts || {})) totals[k] = (totals[k] || 0) + v;
    if (r.backfill_complete || (r.status === 'ok' && !('entity_counts' in r))) {
      showToast('Sync complete.', 'success'); break;
    }
    // in_progress → show running totals and continue
    if (prog) prog.textContent = 'Backfilling… ' + Object.entries(totals).map(([k, v]) => `${k}: ${v}`).join(' · ');
  }
  renderFinanceSetup(document.getElementById('main-content'));
}
// Paste a Zoho authorization code → exchanged server-side with THIS app's own
// client id/secret + region, so the resulting refresh token can never mismatch
// (the invalid_code trap). Use a code scoped for BOTH Books and Inventory.
async function financeTestZoho() {
  const box = document.getElementById('fin-zoho-test');
  if (box) box.innerHTML = '<span style="font-size:12px;color:var(--muted)">Testing…</span>';
  const r = await api('/finance/zoho/test');
  if (!r) { if (box) box.innerHTML = ''; return; }
  const row = (ok, label, detail) => `<div style="display:flex;align-items:center;gap:8px;font-size:12px;margin-top:3px">
    <span style="color:${ok ? 'var(--success,#2e6e12)' : 'var(--danger,#b3261e)'}">${ok ? '✓' : '✗'}</span>
    <span>${h(label)}${detail ? ' — <span style="color:var(--muted)">' + h(detail) + '</span>' : ''}</span></div>`;
  const parts = [];
  parts.push(row(true, `Using ${r.token_source === 'connect' ? 'in-app Connect token' : r.token_source === 'secret' ? 'Worker secret' : 'no token'} · region ${r.dc} · Books org id ${r.books_org_id_present ? 'set' : 'MISSING'}`, ''));
  parts.push(row(!!r.token_ok, 'Token refresh', r.token_ok ? 'ok' : ('failed: ' + (r.token_error || '?'))));
  if (r.token_ok) parts.push(row(!!r.books_ok, 'Books read', r.books_ok ? 'ok' : ('HTTP ' + (r.books_status || '?') + ' ' + (r.books_error || ''))));
  const allOk = r.token_ok && r.books_ok;
  if (box) box.innerHTML = `<div style="padding:10px 12px;border:1px solid ${allOk ? 'var(--success,#2e6e12)' : 'var(--danger,#b3261e)'};border-radius:8px;background:var(--surface-2,#f8fafc)">
    <div style="font-weight:700;font-size:12px;margin-bottom:2px;color:${allOk ? 'var(--success,#2e6e12)' : 'var(--danger,#b3261e)'}">${allOk ? 'Connection OK — you can run the sync' : 'Connection problem'}</div>${parts.join('')}</div>`;
}
function financeConnectZoho() {
  openModal('Connect Zoho (for Books + Inventory)',
    `<div style="font-size:.85rem;line-height:1.5;color:var(--text-muted);margin-bottom:12px">
       <ol style="margin:0 0 0 18px;padding:0">
         <li>Open your Zoho API console: <code>api-console.zoho.&lt;your region&gt;</code> (e.g. <code>.in</code> or <code>.com</code>) → your <b>Self Client</b>.</li>
         <li><b>Generate Code</b> with scope:<br><code style="user-select:all">ZohoBooks.fullaccess.all,ZohoInventory.fullaccess.all</code></li>
         <li>Pick a short duration, copy the code, and paste it below <b>immediately</b> (it expires in ~10 minutes).</li>
       </ol>
       <div style="margin-top:8px">The code is exchanged using this app's own ZOHO_CLIENT_ID/SECRET and ZOHO_DC, so it always matches.</div>
     </div>
     <input id="fin-zoho-code" type="text" placeholder="Paste authorization code (1000.xxxx…)" style="width:100%;padding:9px 12px;border:1px solid var(--border);border-radius:8px;font:inherit">`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     <button class="btn btn-primary" ${dataAct('financeConnectZohoSubmit')}>Connect</button>`);
}
async function financeConnectZohoSubmit() {
  const code = (document.getElementById('fin-zoho-code').value || '').trim();
  if (!code) { showToast('Paste the authorization code first', 'error'); return; }
  const r = await api('/integrations/zoho-inventory/connect', { method: 'POST', body: JSON.stringify({ code }) });
  if (r && r.ok) { closeModal(); showToast('Zoho connected — now click Run full sync now.', 'success'); renderFinanceSetup(document.getElementById('main-content')); }
  else showToast('Connect failed: ' + ((r && r.error) || 'unknown error') + (r && r.dc ? ' (region ' + r.dc + ')' : ''), 'error');
}
async function financeZohoUseSecret() {
  if (!confirm('Switch Zoho to the Worker ZOHO_REFRESH_TOKEN secret?\n\nUse this if you re-minted the token with Books scope. The stored in-app Connect token will be cleared and the Worker secret used instead.')) return;
  const r = await api('/finance/zoho/use-secret', { method: 'POST', body: JSON.stringify({}) });
  if (r) { showToast('Now using the Worker ZOHO_REFRESH_TOKEN — run the full sync again.', 'success'); renderFinanceSetup(document.getElementById('main-content')); }
}
async function financeSetReminderMode(mode) {
  if (mode === 'live' && !confirm('Go LIVE? Real reminder emails will start going to customers.')) return;
  const r = await api('/finance/settings', { method: 'POST', body: JSON.stringify({ reminders_mode: mode }) });
  if (r) { showToast('Reminder mode: ' + mode, mode === 'live' ? 'success' : 'info'); renderFinanceSetup(document.getElementById('main-content')); }
}

// ── Finance dashboard (finance/ops): AR vs AP + cash position ──────────
async function renderFinanceDashboard(main) {
  main.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading finance dashboard…</p></div>`;
  const d = await api('/finance/dashboard');
  if (!d) { main.innerHTML = `<div class="card" style="padding:20px">Unable to load dashboard.</div>`; return; }
  const cashCards = (d.cash || []).map(c => `
    <div class="card" style="flex:1;min-width:200px;padding:16px">
      <div style="font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)">Net position (${h(c.currency)})</div>
      <div style="font-size:1.5rem;font-weight:600;margin-top:4px;color:${c.net >= 0 ? 'var(--success,#2e6e12)' : 'var(--danger,#b3261e)'}">${h(_fmtPaise(c.net, c.currency))}</div>
      <div style="font-size:12px;color:var(--muted);margin-top:6px">AR ${h(_fmtPaise(c.ar, c.currency))} · AP ${h(_fmtPaise(c.ap, c.currency))}</div>
    </div>`).join('');
  // Top lists: click a name to drill into that party's statement.
  const drill = (idKey, id) => idKey === 'client_id' ? dataAct('financeViewClient', id) : dataAct('financeViewVendor', id);
  const list = (title, rows, idKey) => `<div class="card" style="flex:1;min-width:260px;padding:0;overflow-x:auto">
    <div style="padding:10px 14px;font-weight:600;border-bottom:1px solid var(--border)">${h(title)}</div>
    ${(rows || []).length ? `<table style="width:100%;border-collapse:collapse;font-size:13px"><tbody>${rows.map(r => {
      const id = r[idKey]; const label = r.name || id || '';
      const nameCell = id
        ? `<button ${drill(idKey, id)} title="View statement" style="background:none;border:none;padding:0;font:inherit;color:var(--blue,#1d6fa4);cursor:pointer;text-decoration:underline">${h(label)}</button>`
        : h(label);
      return `<tr style="border-top:1px solid var(--border)"><td style="padding:8px 12px">${nameCell}</td><td style="padding:8px 12px;text-align:right">${h(_fmtPaise(r.bal, r.currency_code))}</td></tr>`;
    }).join('')}</tbody></table>` : `<div style="padding:16px;color:var(--muted)">None</div>`}
  </div>`;
  main.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
      <h2 style="margin:0">Finance Dashboard</h2>
      <button class="btn btn-secondary" ${dataAct('financeRefresh')}>Refresh</button></div>
    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:8px">${cashCards || '<div class="card" style="padding:16px;color:var(--muted)">No balances yet.</div>'}</div>
    <div class="card" style="padding:12px 16px;margin:8px 0 16px">Open reconciliation exceptions: <strong>${h(String(d.open_exceptions || 0))}</strong></div>
    <div style="display:flex;gap:12px;flex-wrap:wrap">
      ${list('Top Debtors (AR)', d.top_debtors, 'client_id')}
      ${list('Top Creditors (AP)', d.top_creditors, 'vendor_id')}
    </div>`;
}

// ── Reminders (finance/ops): follow-up-due worklist + run log ──────────
// Collector-initiated overdue follow-ups (Send button, gated by min-gap on the
// server) plus the recent reminder_runs audit. Auto tiers are sent by the cron.
function _followupTable(followups) {
  if (!followups.length) return `<div class="card" style="padding:20px;color:var(--muted)">No matching customers awaiting a follow-up.</div>`;
  const rows = followups.map(f => {
    const amt = Object.entries(f.total_outstanding || {}).map(([c, v]) => _fmtPaise(v, c)).join(', ');
    const status = f.opt_out ? 'Opted out' : f.hold ? ('Hold: ' + f.hold) : !f.email ? 'No email'
      : f.eligible ? 'Eligible' : ('Eligible in ' + f.eligible_in_days + 'd');
    const btn = f.eligible
      ? `<button class="btn btn-primary" ${dataAct('financeSendFollowup', f.client_id)}>Send follow-up</button>`
      : `<button class="btn btn-secondary" disabled title="${h(status)}">Send follow-up</button>`;
    const nameCell = f.client_id
      ? `<button ${dataAct('financeViewClient', f.client_id)} title="View this customer's statement" style="background:none;border:none;padding:0;font:inherit;color:var(--blue,#1d6fa4);cursor:pointer;text-decoration:underline">${h(f.name || f.client_id)}</button>`
      : h(f.name || f.client_id);
    return `<tr style="border-top:1px solid var(--border)">
      <td style="padding:8px 12px">${nameCell}</td>
      <td style="padding:8px 12px">${h(f.tier)}</td>
      <td style="padding:8px 12px;text-align:right">${h(String(f.worst_overdue_days))}</td>
      <td style="padding:8px 12px;text-align:right">${h(amt)}</td>
      <td style="padding:8px 12px">${h(status)}</td>
      <td style="padding:8px 12px">${btn}</td></tr>`;
  }).join('');
  return `<div class="card" style="padding:0;overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
    <thead><tr style="background:var(--bg-subtle,#f5f5f5);text-align:left">
      <th style="padding:8px 12px">Client</th><th style="padding:8px 12px">Tier</th>
      <th style="padding:8px 12px;text-align:right">Overdue (d)</th><th style="padding:8px 12px;text-align:right">Outstanding</th>
      <th style="padding:8px 12px">Status</th><th style="padding:8px 12px"></th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}
async function renderReminders(main) {
  main.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading reminders…</p></div>`;
  const [rules, due, runs] = await Promise.all([
    api('/finance/reminders/rules'), api('/finance/reminders/followups-due'), api('/finance/reminders/runs')]);
  if (!rules || !due || !runs) { main.innerHTML = `<div class="card" style="padding:20px">Unable to load reminders.</div>`; return; }
  const mode = rules.mode || 'off';
  _FIN.followups = due.followups || [];
  const runRows = (runs.runs || []).slice(0, 50).map(r => `
    <tr style="border-top:1px solid var(--border)">
      <td style="padding:6px 12px">${h((r.run_at || '').replace('T', ' ').slice(0, 16))}</td>
      <td style="padding:6px 12px">${h(r.client_id)}</td>
      <td style="padding:6px 12px">${h(r.tier)}</td>
      <td style="padding:6px 12px">${h(r.status)}${r.suppressed_reason ? ' — ' + h(r.suppressed_reason) : ''}</td>
      <td style="padding:6px 12px">${h(r.actor || '')}${r.forced ? ' (forced)' : ''}</td></tr>`).join('');
  main.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
      <h2 style="margin:0">Payment Reminders</h2>
      <div style="display:flex;gap:8px">
        <button class="btn btn-secondary" ${dataAct('financeRunReminders')}>Run auto pass</button>
        <button class="btn btn-secondary" ${dataAct('financeRefresh')}>Refresh</button>
      </div>
    </div>
    <div class="card" style="padding:12px 16px;margin-bottom:16px">
      Mode: <strong>${h(mode)}</strong> ${mode === 'off' ? '— reminders are disabled (no mail is sent).' : mode === 'dry_run' ? '— dry run: statements are logged, nothing is sent.' : '— live sending.'}
    </div>
    <h3 style="margin:0 0 10px">Follow-ups Due (${_FIN.followups.length})</h3>
    ${_FIN.followups.length ? _finToolbar('followups', 'Search customers by name, tier, status…', false) : ''}
    <div id="followup-table-host">${_FIN.followups.length ? _followupTable(_FIN.followups.filter(f => _finRowMatch(f, _FIN.foQ))) : `<div class="card" style="padding:20px;color:var(--muted)">No overdue customers awaiting a follow-up.</div>`}</div>
    <h3 style="margin:18px 0 10px">Recent Runs</h3>
    ${runRows ? `<div class="card" style="padding:0;overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:12px">
      <thead><tr style="background:var(--bg-subtle,#f5f5f5);text-align:left">
        <th style="padding:6px 12px">When</th><th style="padding:6px 12px">Client</th><th style="padding:6px 12px">Tier</th>
        <th style="padding:6px 12px">Status</th><th style="padding:6px 12px">By</th></tr></thead>
      <tbody>${runRows}</tbody></table></div>`
      : `<div class="card" style="padding:20px;color:var(--muted)">No reminder runs yet.</div>`}`;
}
function financeFilterFollowups(q) {
  _FIN.foQ = q || '';
  const host = document.getElementById('followup-table-host');
  if (host) host.innerHTML = _followupTable(_FIN.followups.filter(f => _finRowMatch(f, _FIN.foQ)));
}

// Collector action: send an overdue follow-up (server enforces gap + holds).
async function financeSendFollowup(clientId) {
  // Show the clerk what will go out (tier + amount in the subject, invoice count) before sending.
  const p = await api('/finance/reminders/preview?client_id=' + encodeURIComponent(clientId));
  if (!p) return;
  if (p.nothing_due) { showToast('Nothing is currently due for this customer.', 'info'); renderReminders(document.getElementById('main-content')); return; }
  const n = (p.invoice_ids || []).length;
  if (!confirm(`Send this reminder now?\n\n${p.subject || ''}\n\nCovers ${n} open invoice${n === 1 ? '' : 's'}.`)) return;
  const r = await api('/finance/reminders/send-followup', { method: 'POST', body: JSON.stringify({ client_id: clientId }) });
  if (r) { showToast('Follow-up: ' + (r.status || 'done') + (r.reason ? ' (' + r.reason + ')' : ''), r.status === 'sent' ? 'success' : 'info'); renderReminders(document.getElementById('main-content')); }
}
async function financeRunReminders() {
  if (!confirm('Run the automatic reminder pass now?')) return;
  const r = await api('/finance/reminders/run', { method: 'POST', body: JSON.stringify({}) });
  if (r) { showToast('Auto pass: ' + r.status + ' · sent ' + (r.sent || 0) + ' · suppressed ' + (r.suppressed || 0), 'info'); renderReminders(document.getElementById('main-content')); }
}

// Client statement: the caller's own outstanding invoices (server forces scope).
async function renderMyStatement(main) {
  main.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading statement…</p></div>`;
  const cid = APP.user && APP.user.client_id;
  if (!cid) { main.innerHTML = `<div class="card" style="padding:20px">No client account is linked to your login.</div>`; return; }
  const data = await api('/finance/ar/client/' + encodeURIComponent(cid));
  if (!data) { main.innerHTML = `<div class="card" style="padding:20px">Unable to load your statement.</div>`; return; }
  const byCur = data.by_currency || [];
  const invoices = data.invoices || [];
  main.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
      <h2 style="margin:0">My Statement</h2>
      <button class="btn btn-secondary" ${dataAct('financeRefresh')}>Refresh</button>
    </div>
    ${byCur.map(_financeCurrencyBlock).join('')}
    <h3 style="margin:18px 0 10px">Open Invoices</h3>
    ${_financeInvoiceTable(invoices, false)}`;
}

// Client-facing "My Invoices" — the client's own SUBMITTED invoices only
// (PRD v1.2 role landing). Read-only; scoped server-side to the caller's client.
async function renderMyInvoices(main) {
  main.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading invoices…</p></div>`;
  const r = await api('/billing/client-invoices');
  if (!r) { main.innerHTML = `<div class="card" style="padding:20px">Unable to load your invoices.</div>`; return; }
  const inv = r.invoices || [];
  const total = inv.reduce((s, x) => s + (Number(x.total_amount) || 0), 0);
  const rows = inv.map(x => `<tr>
    <td style="font-weight:600">${h(x.invoice_no || '—')}</td>
    <td>${x.invoice_date ? fmtDate(x.invoice_date) : '—'}</td>
    <td>${x.category ? h(x.category) : '—'}</td>
    <td>${h(x.po_number || '—')}</td>
    <td style="text-align:right">${x.taxable_amount != null ? fmt(x.taxable_amount) : '—'}</td>
    <td style="text-align:right">${x.gst_amount != null ? fmt(x.gst_amount) : '—'}</td>
    <td style="text-align:right;font-weight:600">${fmt(x.total_amount || 0)}</td>
    <td>${x.submitted_date ? fmtDate(x.submitted_date) : '—'}</td>
  </tr>`).join('');
  main.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
      <h2 style="margin:0">My Invoices</h2>
      <button class="btn btn-secondary" onclick="renderMyInvoices(document.getElementById('main-content'))">Refresh</button>
    </div>
    <p class="u-muted" style="margin:0 0 14px;font-size:.88rem">Invoices issued and submitted to your organisation.</p>
    <div class="card" style="padding:0;overflow-x:auto"><table class="table">
      <thead><tr><th>Invoice no.</th><th>Date</th><th>Category</th><th>PO</th><th style="text-align:right">Taxable</th><th style="text-align:right">GST</th><th style="text-align:right">Amount with tax</th><th>Submitted</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="8" style="text-align:center;padding:26px;color:var(--muted)">No submitted invoices yet.</td></tr>`}</tbody>
      ${inv.length ? `<tfoot><tr><td colspan="6" style="text-align:right;font-weight:700">Total (${inv.length})</td><td style="text-align:right;font-weight:700">${fmt(total)}</td><td></td></tr></tfoot>` : ''}
    </table></div>`;
}

/* ============================================================
 * Zoho Delivery Challans — read-only finance register (Billing & Finance).
 * Mirrors Zoho Inventory's delivery challans so Finance can see, per customer
 * and per month, each DC's number / date / billed-to / line count / qty count /
 * invoiced state and the linked invoice number(s). Read-only: "Sync now" pulls
 * fresh from Zoho; nothing on this screen writes back to Zoho or the ERP.
 * All dataAct / data-change / data-input targets are top-level globals so the
 * smoke test's delegated-target check resolves them.
 * ========================================================== */
const _ZDC = { data: null, cust: 'all', months: [], monthOpen: false, inv: 'all', q: '', help: false, sort: { col: 'dc_date', dir: 'desc' } };
// Column metadata for the register — label, cell class, and whether a header click
// defaults to descending (numbers / dates) or ascending (text).
const _ZDC_COLS = [
  { k: 'dc_number', label: 'DC number', cls: '', desc: false },
  { k: 'dc_date', label: 'DC date', cls: '', desc: true },
  { k: 'customer_name', label: 'Billed to (legal)', cls: '', desc: false },
  { k: 'client_display_name', label: 'Display name', cls: '', desc: false },
  { k: 'category', label: 'Category', cls: '', desc: false },
  { k: 'line_count', label: 'Lines', cls: 'zdc-c', desc: true },
  { k: 'qty_count', label: 'Qty', cls: 'zdc-r', desc: true },
  { k: 'invoiced_status', label: 'Invoiced?', cls: '', desc: true },
  { k: 'invoice_numbers', label: 'Invoice #', cls: '', desc: false },
  { k: 'total', label: 'Total', cls: 'zdc-r', desc: true },
];
const _ZDC_MON = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function _zdcMonthLabel(ym) {
  const m = String(ym || '').match(/^(\d{4})-(\d{2})$/);
  return m ? _ZDC_MON[+m[2]] + '-' + m[1] : ym;
}
function _zdcINR(n) {
  const v = Number(n || 0);
  try { return '₹' + v.toLocaleString('en-IN', { maximumFractionDigits: 2 }); }
  catch { return '₹' + v.toFixed(2); }
}
const _ZDC_INV = {
  invoiced:           ['Invoiced', 'zdc-inv'],
  partially_invoiced: ['Partially invoiced', 'zdc-part'],
  not_invoiced:       ['Not invoiced', 'zdc-not'],
};
function _zdcInvMeta(s) { return _ZDC_INV[String(s || '').toLowerCase()] || ['—', 'zdc-not']; }
function _zdcInvKey(s) {
  const k = String(s || '').toLowerCase();
  if (k === 'invoiced') return 'inv';
  if (k === 'partially_invoiced') return 'part';
  return 'not';
}
// Comparable value per column: numbers for Lines/Qty/Total, a rank for the
// invoiced state, the first invoice number (blanks last), else lower-cased text.
function _zdcSortVal(r, col) {
  switch (col) {
    case 'line_count': return Number(r.line_count || 0);
    case 'qty_count': return Number(r.qty_count || 0);
    case 'total': return Number(r.total || 0);
    case 'invoiced_status': { const k = _zdcInvKey(r.invoiced_status); return k === 'not' ? 0 : k === 'part' ? 1 : 2; }
    case 'invoice_numbers': { const a = r.invoice_numbers || []; return a.length ? String(a[0]).toLowerCase() : '￿'; }
    default: return String(r[col] || '').toLowerCase();
  }
}
function _zdcSorted(list) {
  const { col, dir } = _ZDC.sort; const mul = dir === 'desc' ? -1 : 1;
  return list.slice().sort((a, b) => {
    const va = _zdcSortVal(a, col), vb = _zdcSortVal(b, col);
    if (va < vb) return -1 * mul;
    if (va > vb) return 1 * mul;
    return String(b.dc_date || '').localeCompare(String(a.dc_date || '')); // tie-break: newest first
  });
}

async function renderZohoDC(main) {
  main.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading delivery challans…</p></div>`;
  // Fast first paint: default to the current month so the opening query returns a
  // small, complete, *current* set instead of "newest 300 across all history". The
  // user can widen to All months (or any range) from the Month control at any time.
  // Applied once per session; their later filter choices stick.
  if (!_ZDC._initialized) {
    _ZDC._initialized = true;
    _ZDC.months = [_zdcYmNow(new Date())];
    _ZDC._autoMonth = true;
  }
  let data = await api('/integrations/zoho-inventory/delivery-challans' + _zdcQuery());
  if (!data) { main.innerHTML = `<div class="card" style="padding:20px">Unable to load delivery challans.</div>`; return; }
  // If the current month has nothing yet (early in the month, or data still syncing),
  // fall back once to the most recent month that does have challans, so the register
  // never opens on an empty table.
  if (_ZDC._autoMonth && !(data.rows && data.rows.length) && Array.isArray(data.months) && data.months.length) {
    _ZDC.months = [data.months[0]];
    const d2 = await api('/integrations/zoho-inventory/delivery-challans' + _zdcQuery());
    if (d2) data = d2;
  }
  _ZDC.data = data;
  _zdcPaint(main);
}

function _zdcPaint(main) {
  main = main || document.getElementById('main-content'); if (!main) return;
  const d = _ZDC.data || { rows: [], customers: [], months: [] };
  const custOpts = ['<option value="all">All customers</option>']
    .concat((d.customers || []).map(c => `<option value="${h(String(c.id))}"${_ZDC.cust === c.id ? ' selected' : ''}>${h(String(c.name))}</option>`)).join('');
  const chip = (k, l) => `<button class="zdc-chip${_ZDC.inv === k ? ' active' : ''}" ${dataAct('zdcSetInv', k)}>${l}</button>`;
  main.innerHTML = `
    ${_zdcCss()}
    <div class="zdc-head">
      <div>
        <h2 style="margin:0">Delivery Challans <span class="zdc-sub">· from Zoho</span></h2>
      </div>
      <div class="zdc-hbtns">
        <button class="btn btn-secondary btn-sm" ${dataAct('zdcToggleHelp')}>${_ZDC.help ? 'Hide help' : 'Help'}</button>
        <button class="btn btn-secondary btn-sm" ${dataAct('zdcWebhookSetup')} title="Set up Zoho to push each challan to the app as it's created or edited">Live updates</button>
        <button class="btn btn-secondary btn-sm" ${dataAct('zdcCsv')}>Export CSV</button>
        <button class="btn btn-secondary btn-sm" ${dataAct('zdcRefresh')}>Refresh</button>
        <button class="btn btn-secondary btn-sm" ${dataAct('zdcDuplicates')} title="Find DC numbers that map to more than one Zoho challan (duplicates / recreations / stale ghosts of deleted challans)">Duplicates</button>
        <button class="btn btn-secondary btn-sm" ${dataAct('zdcReconcile')} title="Background check: flag challans that were deleted in Zoho (never auto-deletes — a super admin reviews and removes them)">Reconcile</button>
        ${(APP.user && APP.user.role === 'super_admin') ? `<button class="btn btn-secondary btn-sm" ${dataAct('zdcRedetail')} title="Re-pull every DC's detail from Zoho (recaptures category, ship-to and line detail), then sync">Re-pull details</button>` : ''}
        ${_zdcShownMissing().length ? `<button class="btn btn-secondary btn-sm" ${dataAct('zdcLoadShown')} title="Fetch line/qty/invoice detail now for the challans shown below that aren’t loaded yet">Load detail (${_zdcShownMissing().length})</button>` : ''}
        <button class="btn btn-primary btn-sm" ${dataAct('zdcSync')}>↻ Sync now</button>
      </div>
    </div>
    ${_ZDC.help ? _zdcHelp() : ''}
    ${_zdcStatus(d)}
    <div class="zdc-tools">
      <label class="zdc-fld"><span>DC for (customer)</span><select ${dataChangeVal('zdcPickCust')}>${custOpts}</select></label>
      <div class="zdc-fld"><span>Month</span><div id="zdc-ms" class="zdc-ms">${_zdcMonthControlInner()}</div></div>
      <label class="zdc-fld zdc-grow"><span>Search</span><input class="zdc-search" placeholder="DC number, customer or invoice…" value="${h(_ZDC.q)}" ${dataInputVal('zdcSearch')}></label>
      <div class="zdc-fld"><span>Invoiced</span><div class="zdc-chips">${chip('all', 'All')}${chip('inv', 'Invoiced')}${chip('part', 'Partial')}${chip('not', 'Not')}${chip('open', 'Not + Partial')}${chip('openx', 'Not + Partial · excl. deleted')}</div></div>
    </div>
    ${(_ZDC._autoMonth && _ZDC.months.length) ? `<div class="zdc-fastnote">Showing <b>${h(_zdcMonthLabel(_ZDC.months[0]))}</b> for a fast load. <button class="zdc-linkbtn" ${dataAct('zdcShowAllMonths')}>Show all months</button> — or pick a range from the Month filter.</div>` : ''}
    <div id="zdc-summary" class="zdc-summary"></div>
    <div class="card" style="padding:0;overflow:hidden"><div id="zdc-table" style="overflow-x:auto"></div></div>`;
  _zdcRenderTable();
  if (!_ZDC._outsideBound) { _ZDC._outsideBound = true; document.addEventListener('click', _zdcOutside, true); }
}

// ── Duplicate DC numbers (audit + super-admin delete) ──
// A DC number mapping to more than one Zoho challan id. These are real Zoho-side
// records (duplicates, recreations, or stale ghosts of DCs deleted in Zoho) that the
// mirror faithfully keeps — our sync never deletes rows that drop out of Zoho's list.
async function zdcDuplicates() {
  openModal('Duplicate DC numbers', `<div class="loading-state"><div class="spinner"></div><p>Scanning the mirror…</p></div>`);
  const r = await api('/integrations/zoho-inventory/delivery-challans/duplicates');
  if (!r) { const b = document.getElementById('modal-body'); if (b) b.innerHTML = `<p>Unable to load.</p>`; return; }
  _ZDC.dups = r.groups || []; _ZDC.dupPending = null;
  _zdcDupRerender();
}
async function zdcReconcile() {
  const r = await api('/integrations/zoho-inventory/delivery-challans/reconcile', { method: 'POST', body: JSON.stringify({}) });
  if (!r) return;
  if (r.status === 'not_configured') { showToast('Zoho is not configured', 'error'); return; }
  showToast('Reconcile started — challans deleted in Zoho will be flagged (not removed). Re-open Duplicates or Refresh shortly to see flags.');
}
function _zdcDupRerender() {
  const b = document.getElementById('modal-body'); if (b) b.innerHTML = _zdcDupHtml();
}
function _zdcDupHtml() {
  const groups = _ZDC.dups || [];
  const isSuper = !!(APP.user && APP.user.role === 'super_admin');
  if (!groups.length) return `<p style="color:var(--text-muted)">No duplicate DC numbers found — every number maps to a single Zoho challan.</p>`;
  const intro = `<p style="font-size:.85rem;color:var(--text-muted);margin:0 0 12px">
    Each group is one DC number mapped to more than one Zoho challan id. This happens when a challan is
    duplicated, recreated, or <b>deleted in Zoho</b> (the sync never removes rows that drop out of Zoho's list,
    so a deleted challan lingers here). Use <b>Check in Zoho</b> to confirm whether an id still exists, then
    ${isSuper ? 'delete the stale one.' : '(deletion is restricted to super admins).'}</p>`;
  const rows = (g) => (g.records || []).map(rec => {
    const invNos = (rec.invoice_numbers || []).join(', ');
    const invBadge = (String(rec.invoiced_status || '').toLowerCase() === 'invoiced' || (rec.invoice_numbers || []).length)
      ? `<span class="badge" style="background:#E7F6EC;border:1px solid #Bfe6CB;color:#1C7A3E">Invoiced</span>`
      : `<span class="badge" style="background:#FDEEDB;border:1px solid #F3CE95;color:#9A5B14">Not invoiced</span>`;
    const flagged = rec.missing_in_zoho
      ? `<span class="badge" title="Flagged by reconcile on ${h(String(rec.missing_checked_at || '').slice(0, 10))} — not found in Zoho" style="background:#FDE8E8;border:1px solid #F3B4B4;color:#B42318">deleted in Zoho</span>` : '';
    const chk = rec._zoho === 'loading' ? '<span style="color:var(--text-muted)">checking…</span>'
      : rec._zoho === true ? '<span style="color:var(--success);font-weight:600">● exists in Zoho</span>'
      : rec._zoho === false ? '<span style="color:var(--danger);font-weight:600">✗ deleted in Zoho</span>'
      : rec._zoho === null ? '<span style="color:var(--text-muted)">could not confirm</span>' : '';
    let actions = `<button class="btn btn-secondary btn-sm" ${dataAct('zdcVerifyDup', rec.zoho_dc_id)}>Check in Zoho</button>`;
    if (isSuper) {
      if (rec.reserved) actions += ` <span class="badge" title="Attached to a billing invoice — remove it there first" style="background:var(--bg);border:1px solid var(--border)">reserved · can't delete</span>`;
      else if (_ZDC.dupPending === rec.zoho_dc_id) actions += ` <button class="btn btn-sm" style="background:var(--danger);color:#fff" ${dataAct('zdcDeleteDup', rec.zoho_dc_id)}>Confirm delete</button> <button class="btn btn-secondary btn-sm" ${dataAct('zdcDeleteDupCancel')}>Cancel</button>`;
      else actions += ` <button class="btn btn-secondary btn-sm" ${dataAct('zdcAskDeleteDup', rec.zoho_dc_id)}>Delete…</button>`;
    }
    return `<tr>
      <td style="font-family:monospace;font-size:.76rem">${h(String(rec.zoho_dc_id))}${flagged ? `<div style="margin-top:3px">${flagged}</div>` : ''}</td>
      <td>${h(String(rec.dc_date || '—'))}</td>
      <td>${invBadge}${invNos ? ` <span style="font-size:.72rem;color:var(--text-muted)">${h(invNos)}</span>` : ''}</td>
      <td class="u-right">${rec.line_count ?? 0}</td>
      <td class="u-right">${rec.qty_count ?? 0}</td>
      <td class="u-right" style="font-variant-numeric:tabular-nums">${fmt(rec.total)}</td>
      <td style="font-size:.72rem;color:var(--text-muted)">${h(String(rec.synced_at || '').slice(0, 10))}</td>
      <td style="white-space:nowrap">${actions}<div style="margin-top:3px;font-size:.72rem">${chk}</div></td>
    </tr>`;
  }).join('');
  const blocks = groups.map(g => `
    <div class="card" style="margin-bottom:12px;padding:0;overflow:hidden">
      <div class="card-header"><span><b>${h(String(g.dc_number || '—'))}</b> · ${h(String(g.customer_name || '—'))}</span>
        <span style="font-size:.8rem;color:var(--text-muted)">${(g.records || []).length} records · ${g.invoiced_count || 0} invoiced · total ${fmt(g.total_value)}</span></div>
      <div class="table-wrap"><table class="table" style="margin:0">
        <thead><tr><th>Zoho id</th><th>Date</th><th>Invoice state</th><th class="u-right">Lines</th><th class="u-right">Qty</th><th class="u-right">Total</th><th>Synced</th><th>Actions</th></tr></thead>
        <tbody>${rows(g)}</tbody></table></div>
    </div>`).join('');
  return intro + blocks;
}
async function zdcVerifyDup(id) {
  const rec = _zdcFindDup(id); if (rec) { rec._zoho = 'loading'; }
  const r = await api(`/integrations/zoho-inventory/delivery-challans/verify?id=${encodeURIComponent(id)}`);
  if (rec) {
    if (!r) rec._zoho = null;
    else if (r.status === 'not_configured') { rec._zoho = null; showToast('Zoho is not configured', 'error'); }
    else rec._zoho = (r.exists_in_zoho === true) ? true : (r.exists_in_zoho === false ? false : null);
  }
  _zdcDupRerender();
}
function zdcAskDeleteDup(id) { _ZDC.dupPending = id; _zdcDupRerender(); }
function zdcDeleteDupCancel() { _ZDC.dupPending = null; _zdcDupRerender(); }
async function zdcDeleteDup(id) {
  const r = await api(`/integrations/zoho-inventory/delivery-challans/row?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!r) { _ZDC.dupPending = null; _zdcDupRerender(); return; } // api() already toasted the error
  // Remove the deleted record; drop groups that no longer have a duplicate.
  for (const g of (_ZDC.dups || [])) g.records = (g.records || []).filter(x => x.zoho_dc_id !== id);
  _ZDC.dups = (_ZDC.dups || []).filter(g => (g.records || []).length > 1);
  _ZDC.dupPending = null;
  showToast('Deleted from the mirror.');
  _zdcDupRerender();
  _ZDC.data = await api('/integrations/zoho-inventory/delivery-challans'); // refresh the register behind the modal
  _zdcRenderTable();
}
function _zdcFindDup(id) { for (const g of (_ZDC.dups || [])) { const r = (g.records || []).find(x => x.zoho_dc_id === id); if (r) return r; } return null; }

// ── Month multi-select (checkbox dropdown + presets) ──
function _zdcAvailMonths() { return (_ZDC.data && _ZDC.data.months) || []; }
function _zdcMonthBtnLabel() {
  if (!_ZDC.months.length) return 'All months';
  if (_ZDC.months.length === 1) return _zdcMonthLabel(_ZDC.months[0]);
  return `${_ZDC.months.length} months`;
}
function _zdcMonthControlInner() {
  const avail = _zdcAvailMonths();
  const sel = new Set(_ZDC.months);
  const groups = {};
  avail.forEach(ym => { const y = String(ym).slice(0, 4); (groups[y] = groups[y] || []).push(ym); });
  const years = Object.keys(groups).sort().reverse();
  const listHtml = years.map(y =>
    `<div class="zdc-ms-year">${h(y)}</div>` +
    groups[y].map(ym => `<button type="button" class="zdc-ms-opt${sel.has(ym) ? ' on' : ''}" ${dataAct('zdcMonthCheck', ym)}><span class="zdc-ms-box">${sel.has(ym) ? '✓' : ''}</span>${h(_zdcMonthLabel(ym))}</button>`).join('')
  ).join('');
  const preset = (k, l) => `<button type="button" class="zdc-ms-preset" ${dataAct('zdcMonthPreset', k)}>${l}</button>`;
  return `<button type="button" class="zdc-ms-btn${_ZDC.months.length ? ' has' : ''}${_ZDC.monthOpen ? ' open' : ''}" ${dataAct('zdcMonthToggle')}>
      <span class="zdc-ms-lbl">${h(_zdcMonthBtnLabel())}</span><span class="zdc-ms-caret">▾</span></button>
    ${_ZDC.monthOpen ? `<div class="zdc-ms-pop">
      <div class="zdc-ms-presets">${preset('this', 'This month')}${preset('l3', 'Last 3')}${preset('fy', 'This FY')}${preset('all', 'All')}</div>
      <div class="zdc-ms-list">${listHtml || '<div class="zdc-ms-empty">No months yet — run a sync.</div>'}</div>
    </div>` : ''}`;
}
function _zdcRefreshMonth() {
  const wrap = document.getElementById('zdc-ms'); if (!wrap) return;
  const list = wrap.querySelector('.zdc-ms-list'); const st = list ? list.scrollTop : 0;
  wrap.innerHTML = _zdcMonthControlInner();
  const list2 = wrap.querySelector('.zdc-ms-list'); if (list2) list2.scrollTop = st;
}
function _zdcOutside(e) {
  if (!_ZDC.monthOpen) return;
  const wrap = document.getElementById('zdc-ms');
  if (wrap && !wrap.contains(e.target)) { _ZDC.monthOpen = false; _zdcRefreshMonth(); }
}
function _zdcYmNow(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
function _zdcRecentYms(n) { const out = []; const d = new Date(); d.setDate(1); for (let i = 0; i < n; i++) { out.push(_zdcYmNow(d)); d.setMonth(d.getMonth() - 1); } return out; }
function _zdcFyYms() { const d = new Date(); const y = d.getFullYear(); const startY = (d.getMonth() + 1) >= 4 ? y : y - 1; const out = []; for (let i = 0; i < 12; i++) { const mm = 4 + i; out.push((startY + Math.floor((mm - 1) / 12)) + '-' + String(((mm - 1) % 12) + 1).padStart(2, '0')); } return out; }
function zdcMonthToggle() { _ZDC.monthOpen = !_ZDC.monthOpen; _zdcRefreshMonth(); }
function zdcMonthCheck(ym) {
  _ZDC._autoMonth = false;
  const i = _ZDC.months.indexOf(ym);
  if (i >= 0) _ZDC.months.splice(i, 1); else _ZDC.months.push(ym);
  _zdcRefreshMonth(); _zdcLoad();
}
function zdcMonthPreset(kind) {
  _ZDC._autoMonth = false;
  const avail = new Set(_zdcAvailMonths());
  let sel = [];
  if (kind === 'this') sel = _zdcRecentYms(1);
  else if (kind === 'l3') sel = _zdcRecentYms(3);
  else if (kind === 'fy') sel = _zdcFyYms();
  _ZDC.months = sel.filter(y => avail.has(y));
  _zdcRefreshMonth(); _zdcLoad();
}
// "Show all" from the fast-load hint: clear the month filter and load the whole register.
function zdcShowAllMonths() {
  _ZDC._autoMonth = false;
  _ZDC.months = [];
  _zdcRefreshMonth(); _zdcLoad();
}

function _zdcVisible() {
  const rows = (_ZDC.data && _ZDC.data.rows) || [];
  const q = _ZDC.q.trim().toLowerCase();
  return rows.filter(r =>
    (_ZDC.cust === 'all' || r.customer_id === _ZDC.cust) &&
    (!_ZDC.months.length || _ZDC.months.includes(r.ym)) &&
    (_ZDC.inv === 'all'
      || ((_ZDC.inv === 'open' || _ZDC.inv === 'openx')
        ? ((_zdcInvKey(r.invoiced_status) === 'not' || _zdcInvKey(r.invoiced_status) === 'part')
           && (_ZDC.inv === 'openx' ? !r.missing_in_zoho : true))
        : _zdcInvKey(r.invoiced_status) === _ZDC.inv)) &&
    (!q || String(r.dc_number || '').toLowerCase().includes(q)
         || String(r.customer_name || '').toLowerCase().includes(q)
         || (r.invoice_numbers || []).some(n => String(n).toLowerCase().includes(q))));
}

// Visible (filtered) rows whose line/qty/invoice detail hasn't been loaded yet.
function _zdcShownMissing() {
  try { return _zdcVisible().filter(r => !r.detail_ok); } catch { return []; }
}

function _zdcInvCell(r) {
  const nos = r.invoice_numbers || [];
  if (!nos.length) return '<span class="zdc-dash">—</span>';
  const first = `<span class="zdc-invno">${h(String(nos[0]))}</span>`;
  const more = nos.length > 1 ? `<span class="zdc-more" title="${h(nos.join(', '))}">+${nos.length - 1}</span>` : '';
  const ptag = _zdcInvKey(r.invoiced_status) === 'part' ? '<span class="zdc-ptag">partial</span>' : '';
  return first + more + ptag;
}

function _zdcRenderTable() {
  const host = document.getElementById('zdc-table'); if (!host) return;
  const list = _zdcSorted(_zdcVisible());
  const body = list.length ? list.map(r => {
    const im = _zdcInvMeta(r.invoiced_status);
    const loaded = !!r.detail_ok;
    // Not-yet-loaded rows (older than the eager window) show a "·" placeholder with
    // a hint, instead of a misleading 0, until detail is fetched on demand.
    const na = '<span class="zdc-dash" title="Detail not loaded yet — use “Load detail”">·</span>';
    return `<tr>
      <td data-label="DC number" class="zdc-dcno">${h(String(r.dc_number || ''))}${r.missing_in_zoho ? ` <span class="badge" title="Flagged by reconcile — not found in Zoho (deleted there). A super admin can remove it from Duplicates." style="background:#FDE8E8;border:1px solid #F3B4B4;color:#B42318;font-size:.6rem">deleted in Zoho</span>` : ''}</td>
      <td data-label="DC date" class="zdc-muted">${h(String(r.dc_date || ''))}</td>
      <td data-label="Billed to (legal)" style="font-weight:600">${h(String(r.customer_name || ''))}</td>
      <td data-label="Display name">${_zdcNameCell(r)}</td>
      <td data-label="Category">${_zdcCatSelect(r)}</td>
      <td data-label="Lines" class="zdc-c">${loaded ? Number(r.line_count || 0) : na}</td>
      <td data-label="Qty" class="zdc-r">${loaded ? Number(r.qty_count || 0).toLocaleString('en-IN') : na}</td>
      <td data-label="Invoiced?"><span class="zdc-pill ${im[1]}">${im[0]}</span></td>
      <td data-label="Invoice #">${loaded ? _zdcInvCell(r) : na}</td>
      <td data-label="Total" class="zdc-r zdc-total">${_zdcINR(r.total)}</td>
    </tr>`;
  }).join('') : `<tr><td colspan="10" style="padding:28px;text-align:center;color:var(--muted,#64748b)">No delivery challans match these filters.</td></tr>`;
  const arrow = k => _ZDC.sort.col === k ? `<span class="zdc-arrow">${_ZDC.sort.dir === 'asc' ? '▲' : '▼'}</span>` : '';
  const thh = c => `<th class="zdc-sortable ${c.cls}${_ZDC.sort.col === c.k ? ' zdc-sorted' : ''}" ${dataAct('zdcSort', c.k)} title="Sort by ${c.label}">${c.label}${arrow(c.k)}</th>`;
  host.innerHTML = `<table class="zdc-tbl">
    <thead><tr>${_ZDC_COLS.map(thh).join('')}</tr></thead><tbody>${body}</tbody></table>`;
  const sumEl = document.getElementById('zdc-summary');
  if (sumEl) {
    const lns = list.reduce((s, r) => s + Number(r.line_count || 0), 0);
    const qty = list.reduce((s, r) => s + Number(r.qty_count || 0), 0);
    const val = list.reduce((s, r) => s + Number(r.total || 0), 0);
    const invN = list.filter(r => _zdcInvKey(r.invoiced_status) === 'inv').length;
    const d = _ZDC.data || {};
    const capNote = d.limited
      ? ` · <span style="color:var(--warning,#b45309)">showing newest ${Number(d.row_limit || list.length).toLocaleString('en-IN')} of ${Number(d.total_matched || 0).toLocaleString('en-IN')} matches — filter by customer, month or search to reach the rest</span>`
      : '';
    sumEl.innerHTML = `<b>${list.length}</b> challans · <b>${lns.toLocaleString('en-IN')}</b> lines · <b>${qty.toLocaleString('en-IN')}</b> qty · <b>${_zdcINR(val)}</b> · <b>${invN}</b> invoiced${capNote}`;
  }
}

// ── delegated handlers (top-level globals) ──
// Filtering is server-side: the register mirrors thousands of challans but ships at
// most ZOHO_DC_LIST_LIMIT rows, so customer / month / search must go to the backend
// (not just filter the page) or an older challan would be unreachable. Build the query
// from the current filter state and reload, then render.
function _zdcQuery() {
  const p = new URLSearchParams();
  if (_ZDC.cust && _ZDC.cust !== 'all') p.set('customer', _ZDC.cust);
  if (_ZDC.months.length) p.set('month', _ZDC.months.join(','));
  const q = (_ZDC.q || '').trim(); if (q) p.set('q', q);
  // Invoiced-status is filtered server-side too, so "pending" (Not + Partial) is complete
  // across all history, not just within the newest-N row window the server returns.
  if (_ZDC.inv && _ZDC.inv !== 'all') p.set('invoiced', _ZDC.inv);
  const s = p.toString(); return s ? ('?' + s) : '';
}
async function _zdcLoad() {
  const data = await api('/integrations/zoho-inventory/delivery-challans' + _zdcQuery());
  if (!data) return;
  _ZDC.data = data;
  _zdcRenderTable();
  _zdcMaybeAutoLoad();
}
function zdcPickCust(v) { _ZDC.cust = v || 'all'; _zdcLoad(); }
// When the user has narrowed the view (customer, month, or a search) and the shown set
// is small, fetch the missing detail for exactly those rows automatically.
function _zdcMaybeAutoLoad() {
  const narrowed = _ZDC.cust !== 'all' || _ZDC.months.length > 0 || !!(_ZDC.q || '').trim();
  const missing = _zdcShownMissing();
  if (narrowed && missing.length && missing.length <= 40) zdcLoadShown(true);
}
async function zdcLoadShown(auto) {
  const missing = _zdcShownMissing();
  if (!missing.length) { if (!auto) showToast('All shown challans already have detail.', 'info'); return; }
  const ids = missing.slice(0, 200).map(r => r.zoho_dc_id).filter(Boolean);
  if (!auto) showToast(`Loading detail for ${ids.length} challan${ids.length === 1 ? '' : 's'}…`, 'info');
  for (let i = 0; i < ids.length; i += 25) {
    const r = await api('/integrations/zoho-inventory/delivery-challans/detail-now', { method: 'POST', body: JSON.stringify({ ids: ids.slice(i, i + 25) }) });
    if (!r) return;
    if (r.status === 'not_configured') { showToast('Zoho is not configured yet — connect it in Finance Setup first.', 'error'); return; }
    (r.rows || []).forEach(u => { const row = (_ZDC.data.rows || []).find(x => x.zoho_dc_id === u.zoho_dc_id); if (row) Object.assign(row, u); });
    _zdcRenderTable();
  }
  await zdcRefresh(); // re-pull health + header counts so the status panel is accurate
  if (!auto) showToast('Detail loaded.', 'success');
}
let _zdcQT = null;
function zdcSearch(v) { _ZDC.q = v || ''; if (_zdcQT) clearTimeout(_zdcQT); _zdcQT = setTimeout(_zdcLoad, 320); }
// Changing the invoiced filter reloads from the server (so the chip reaches every
// matching challan, not just those in the already-loaded window), then repaints the
// whole surface so the chip's active state and the table both update.
async function zdcSetInv(k) {
  _ZDC.inv = k;
  const data = await api('/integrations/zoho-inventory/delivery-challans' + _zdcQuery());
  if (data) _ZDC.data = data;
  _zdcPaint();
}
const _ZDC_CATEGORIES = ['Pantry', 'Stationary', 'Water', 'Fruit', 'Detox'];
function _zdcCatSelect(r) {
  const cur = r.category || '';
  // Category is synced from Zoho. If Zoho's value isn't one of the manual options,
  // show it as the selected value too, so the synced category always displays.
  const list = _ZDC_CATEGORIES.slice();
  if (cur && !list.includes(cur)) list.unshift(cur);
  const opts = ['<option value="">—</option>'].concat(list.map(c => `<option${cur === c ? ' selected' : ''}>${h(c)}</option>`)).join('');
  return `<select class="zdc-cat" title="Synced from Zoho; change to override manually" onchange="zdcSetCat('${h(String(r.zoho_dc_id))}',this.value)" style="padding:4px 6px;border:1px solid var(--border,#d7dede);border-radius:6px;font-size:12px;background:var(--surface,#fff);color:inherit">${opts}</select>`;
}
async function zdcSetCat(id, val) {
  const r = await api('/integrations/zoho-inventory/delivery-challans/category', { method: 'POST', body: JSON.stringify({ zoho_dc_id: id, category: val }) });
  if (!r) return;
  const row = (_ZDC.data.rows || []).find(x => x.zoho_dc_id === id); if (row) row.category = r.category || '';
  showToast(val ? `Category set to ${val}.` : 'Category cleared.', 'success');
}
// ── Display name cell: value + status chip + a fix affordance ──
function _zdcNameCell(r) {
  const dn = r.client_display_name ? h(String(r.client_display_name)) : '<span class="zdc-muted">—</span>';
  const chipS = 'font-size:10px;font-weight:700;padding:1px 6px;border-radius:999px;margin-left:5px;vertical-align:1px';
  const ov = r.display_name_override ? `<span style="${chipS};background:#eaf3ff;border:1px solid #bcd8ff;color:#1f5bb5" title="Per-DC override">override</span>` : '';
  const unlinked = !r.client_linked_id ? `<span style="${chipS};background:#fdeedb;border:1px solid #f3ce95;color:#9a5b14" title="This Zoho customer isn't linked to a client — the display name is guessed from the legal name${Number(r.name_match_count) > 1 ? ', and ' + r.name_match_count + ' clients share this legal name' : ''}">unlinked</span>` : '';
  return `<span>${dn}</span>${ov}${unlinked} <button title="Fix display name" onclick="zdcNameEdit('${h(String(r.zoho_dc_id))}')" style="border:0;background:transparent;cursor:pointer;color:var(--muted);font-size:12px;padding:0 2px">✎</button>`;
}
function zdcNameEdit(id) {
  const r = (_ZDC.data.rows || []).find(x => x.zoho_dc_id === id); if (!r) return;
  const isSuper = !!(APP.user && APP.user.role === 'super_admin');
  const clients = (_ZDC.data && _ZDC.data.clients) || [];
  const linkedId = r.client_linked_id || '';
  const clientOpts = ['<option value="">— not linked —</option>'].concat(
    clients.map(c => `<option value="${h(String(c.id))}"${linkedId === c.id ? ' selected' : ''}>${h(c.display_name ? c.display_name + ' · ' + c.name : c.name)}</option>`)
  ).join('');
  const linkSection = isSuper ? `
    <div style="margin:0 0 14px">
      <div style="font-weight:600;font-size:.9rem;margin-bottom:4px">Link this customer to a client <span class="badge" style="background:var(--bg-subtle,#eef);color:var(--accent)">recommended</span></div>
      <p style="font-size:12px;color:var(--muted);margin:0 0 8px">Sets the client for <b>${h(String(r.customer_name || ''))}</b> once — fixes the display name on every DC, order and invoice for this customer.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <select id="zdc-link-sel" style="flex:1;min-width:220px;padding:7px 9px;border:1px solid var(--border);border-radius:7px;font-size:13px;background:var(--surface,#fff);color:inherit">${clientOpts}</select>
        <button class="btn btn-primary btn-sm" onclick="zdcLinkSubmit('${h(String(r.customer_id || ''))}')">Link</button>
      </div>
    </div>` : '';
  openModal('Fix display name',
    `${linkSection}
     <div>
       <div style="font-weight:600;font-size:.9rem;margin-bottom:4px">Override for this DC only</div>
       <p style="font-size:12px;color:var(--muted);margin:0 0 8px">A one-off label for <b>${h(String(r.dc_number || id))}</b>. Leave blank to clear and use the client's display name.</p>
       <div style="display:flex;gap:8px;flex-wrap:wrap">
         <input id="zdc-ov-in" value="${h(String(r.display_name_override || ''))}" placeholder="e.g. ServiceNow · Hyderabad" style="flex:1;min-width:220px;padding:7px 9px;border:1px solid var(--border);border-radius:7px;font-size:13px;background:var(--surface,#fff);color:inherit">
         <button class="btn btn-secondary btn-sm" onclick="zdcOverrideSubmit('${h(String(r.zoho_dc_id))}')">Save override</button>
       </div>
     </div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`);
}
async function zdcLinkSubmit(customerId) {
  const sel = document.getElementById('zdc-link-sel'); const clientId = sel ? sel.value : '';
  const r = await api('/integrations/zoho-inventory/delivery-challans/link-client', { method: 'POST', body: JSON.stringify({ customer_id: customerId, client_id: clientId }) });
  if (!r) return;
  closeModal();
  showToast(clientId ? `Linked to ${r.client_name || 'client'} — refreshing.` : 'Customer unlinked — refreshing.', 'success');
  _ZDC.data = await api('/integrations/zoho-inventory/delivery-challans');
  _zdcPaint();
}
async function zdcOverrideSubmit(id) {
  const inp = document.getElementById('zdc-ov-in'); const dn = inp ? inp.value.trim() : '';
  const r = await api('/integrations/zoho-inventory/delivery-challans/display-name', { method: 'POST', body: JSON.stringify({ zoho_dc_id: id, display_name: dn }) });
  if (!r) return;
  const row = (_ZDC.data.rows || []).find(x => x.zoho_dc_id === id);
  if (row) { row.display_name_override = r.display_name_override || ''; if (r.display_name_override) row.client_display_name = r.display_name_override; }
  closeModal(); showToast(dn ? 'Display name overridden for this DC.' : 'Override cleared.', 'success');
  _zdcRenderTable();
}
function zdcSort(col) {
  const s = _ZDC.sort;
  if (s.col === col) { s.dir = s.dir === 'asc' ? 'desc' : 'asc'; }
  else { s.col = col; s.dir = (_ZDC_COLS.find(c => c.k === col) || {}).desc ? 'desc' : 'asc'; }
  _zdcRenderTable();
}
function zdcToggleHelp() { _ZDC.help = !_ZDC.help; _zdcPaint(); }
async function zdcRefresh() {
  const data = await api('/integrations/zoho-inventory/delivery-challans' + _zdcQuery());
  if (data) { _ZDC.data = data; _zdcPaint(); }
}
// Auto-refresh the panel a few times after a sync starts, so headers appear and
// the pending count visibly drops without the user clicking Refresh.
function _zdcAutoRefresh() {
  [4000, 12000, 25000].forEach(ms => setTimeout(() => { if (APP.page === 'zoho_dc') zdcRefresh(); }, ms));
}
async function zdcSync() {
  const r = await api('/integrations/zoho-inventory/delivery-challans/sync', { method: 'POST', body: JSON.stringify({}) });
  if (!r) return; // api() already showed the error toast
  if (r.status === 'not_configured') { showToast('Zoho is not configured — set the Zoho secrets in Finance Setup first.', 'error'); return; }
  showToast('Sync started — refreshing headers and fetching a batch of details in the background.', 'success');
  _zdcAutoRefresh();
}
// Super-admin: reset detail_ok so every DC re-pulls its detail (recaptures category,
// ship-to, line detail) on the following sync. Then kick a full sync.
async function zdcRedetail() {
  const r = await api('/integrations/zoho-inventory/delivery-challans/redetail', { method: 'POST', body: JSON.stringify({}) });
  if (!r) return;
  showToast(`Flagged ${r.reset != null ? r.reset : 'all'} DCs to re-pull detail — starting a full sync. This runs in the background and may take several passes.`, 'success');
  const s = await api('/integrations/zoho-inventory/delivery-challans/sync', { method: 'POST', body: JSON.stringify({ full: true }) });
  if (s && s.status === 'not_configured') { showToast('Zoho is not configured.', 'error'); return; }
  _zdcAutoRefresh();
}
// Live updates: show the Zoho webhook URL + setup steps so each challan is
// detailed the moment it's created/edited in Zoho (no waiting for a sync).
async function zdcWebhookSetup() {
  const info = await api('/integrations/zoho-inventory/delivery-challans/webhook-info');
  if (!info) return;
  openModal('Live updates — Zoho webhook',
    `<p style="margin:0 0 10px">Point Zoho at this URL and every delivery challan is detailed the moment it's <strong>created or edited</strong> — no waiting for the nightly or manual sync.</p>
     <div class="form-group"><label>Webhook URL <span style="color:var(--danger,#b3261e)">(keep secret)</span></label>
       <input id="zdc-wh-url" readonly value="${h(info.url)}" onclick="this.select()" style="width:100%;font-family:monospace;font-size:.78rem;padding:8px;border:1px solid var(--border);border-radius:6px"></div>
     <ol style="line-height:1.7;font-size:.88rem;margin:6px 0 0;padding-left:18px">
       <li>In Zoho Inventory: <strong>Settings → Automations → Workflow Rules</strong>.</li>
       <li>New rule on the <strong>Delivery Challan</strong> module; trigger on <strong>Created</strong> and <strong>Edited</strong>.</li>
       <li>Add an <strong>action → Webhook</strong>: method <strong>POST</strong>, the URL above, and send the <strong>Delivery Challan</strong> record (module JSON).</li>
       <li>Save &amp; associate the rule, then activate it.</li>
     </ol>
     ${info.configured ? '' : '<p style="margin:10px 0 0;font-size:.82rem;color:var(--amber,#a86513)">⚠ Connect Zoho in Finance Setup first — otherwise incremental updates can’t fetch the challan detail.</p>'}`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>
     <button class="btn btn-secondary" ${dataAct('zdcWebhookCopy')}>Copy URL</button>
     <button class="btn btn-secondary" ${dataAct('zdcWebhookRotate')}>Regenerate</button>`);
}
function zdcWebhookCopy() {
  const el = document.getElementById('zdc-wh-url'); if (!el) return;
  el.select();
  try { navigator.clipboard.writeText(el.value); showToast('Webhook URL copied', 'success'); }
  catch { try { document.execCommand('copy'); showToast('Webhook URL copied', 'success'); } catch { showToast('Select the URL and copy it', 'info'); } }
}
async function zdcWebhookRotate() {
  if (!confirm('Regenerate the webhook URL?\n\nThe current URL will stop working immediately — you must paste the new one into Zoho.')) return;
  const info = await api('/integrations/zoho-inventory/delivery-challans/webhook-rotate', { method: 'POST', body: JSON.stringify({}) });
  if (!info) return;
  closeModal();
  showToast('New webhook URL generated — update it in Zoho.', 'success');
  zdcWebhookSetup();
}
function zdcCsv() {
  const list = _zdcVisible();
  if (!list.length) { showToast('Nothing to export for these filters.', 'info'); return; }
  const head = ['DC number', 'DC date', 'Billed to', 'Lines', 'Qty', 'Invoiced', 'Invoice numbers', 'Total'];
  const esc = s => `"${String(s == null ? '' : s).replace(/"/g, '""')}"`;
  const lines = [head.join(',')].concat(list.map(r => [
    r.dc_number, r.dc_date, r.customer_name, r.line_count, r.qty_count,
    _zdcInvMeta(r.invoiced_status)[0], (r.invoice_numbers || []).join(' '), r.total,
  ].map(esc).join(',')));
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = 'zoho-delivery-challans.csv'; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
}

function _zdcHelp() {
  return `<div class="card zdc-help">
    <h3 style="margin:0 0 8px">About this screen</h3>
    <p>A read-only mirror of your <strong>Zoho Inventory</strong> delivery challans, for the finance team. Nothing here changes Zoho or the ERP — press <strong>Sync now</strong> to pull the latest challans.</p>
    <ul style="margin:8px 0 0;padding-left:18px;line-height:1.7">
      <li><strong>DC number / date / Billed to</strong> — the challan header, straight from Zoho.</li>
      <li><strong>Lines / Qty</strong> — the number of line items and the total quantity on the challan.</li>
      <li><strong>Invoiced?</strong> — whether Zoho has invoiced the challan (<em>Invoiced</em>, <em>Partially</em> or <em>Not</em>).</li>
      <li><strong>Invoice #</strong> — the linked invoice number(s). A challan can map to more than one invoice; extras show as <span class="zdc-more">+N</span> (hover to see them all). A <span class="zdc-ptag">partial</span> tag means only part of the challan is invoiced. A dash means it is not invoiced yet.</li>
    </ul>
    <p style="margin:10px 0 0;color:var(--muted,#64748b)">Filter by customer (<strong>DC for</strong>), by <strong>one or more months</strong> (Ctrl/Cmd-click; none = all), or by the invoiced state — <strong>Not + Partial</strong> shows everything not yet fully invoiced, and <strong>Not + Partial · excl. deleted</strong> is the same but hides challans flagged as deleted in Zoho. Search matches DC number, customer or invoice number; click any column header to sort. <strong>Export CSV</strong> downloads exactly what you are viewing.</p>
    <p style="margin:8px 0 0;color:var(--muted,#64748b)"><strong>Line/qty & invoice detail</strong> is pulled per challan from Zoho, which rate-limits the API — so the last few months are detailed automatically (headers + nightly sync), and older challans load <strong>on demand</strong>: filter to a customer/month and they fill in, or press <strong>“Load detail”</strong>. Rows not yet loaded show a “·” in Lines/Qty/Invoice. The status strip shows recent-window progress and how many older challans are still on demand.</p>
  </div>`;
}

// Sync completeness strip: answers "is the sync done in full?" — how many
// challans are mirrored vs. what Zoho reported, how many still await line/qty
// detail, and any detailed-but-empty anomalies.
// Always-visible sync status: a pill (Up to date / In progress / Failed / Never
// synced / Not connected), the last-sync date & time, and the counts — how many
// challans are mirrored vs. Zoho's total, and how many have line/qty detail vs.
// are still pending. This is the "is the sync done, and how far?" panel.
function _zdcStatus(d) {
  const hl = d.health || {};
  const lr = d.last_result || {};
  const n = v => Number(v || 0).toLocaleString('en-IN');
  const syncedAt = d.last_synced ? new Date(d.last_synced).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : null;

  let sev, pill, headline;
  if (!d.configured) {
    sev = 'warn'; pill = 'Not connected';
    headline = 'Zoho isn’t connected yet — connect it in Finance Setup, then press “Sync now”.';
  } else if (!syncedAt && !hl.mirrored) {
    sev = 'warn'; pill = 'Never synced';
    headline = 'Not synced yet — press “Sync now” to pull your delivery challans from Zoho.';
  } else if (lr.status === 'error') {
    sev = 'err'; pill = 'Last sync failed';
    headline = 'Last sync failed: ' + (lr.error || 'unknown error') + ' — press “Sync now” to retry.';
  } else if (hl.headers_complete === false) {
    sev = 'prog'; pill = 'Catching up';
    headline = `Mirroring the full history from Zoho — ${n(hl.mirrored)} of ${n(hl.reported_total)} challans so far${hl.headers_missing ? ` (${n(hl.headers_missing)} still to pull)` : ''}. Each sync fetches the next batch and the nightly sync keeps advancing it; press “Sync now” a few times to finish sooner.`;
  } else if ((hl.pending_recent || 0) > 0) {
    sev = 'prog'; pill = 'Sync in progress';
    headline = `${n(hl.detailed)} of ${n(hl.mirrored)} challans detailed · ${n(hl.pending_recent)} recent still loading${hl.pending_old ? ` · ${n(hl.pending_old)} older load on demand` : ''}.`;
  } else if ((hl.pending_old || 0) > 0) {
    sev = 'ok'; pill = 'Up to date';
    headline = `Recent ${n(hl.recent_months || 6)} months fully synced · ${n(hl.pending_old)} older challans load on demand when you open them (filter to a customer/month, or use “Load detail”).`;
  } else {
    sev = 'ok'; pill = 'Up to date';
    headline = `All ${n(hl.mirrored)} challans synced in full.`;
  }

  const metric = (label, value, ok) => `<div class="zdc-metric"><span>${label}</span><b>${value}${ok === true ? ' <span class="zdc-tick">✓</span>' : ok === false ? ' <span class="zdc-cross">⚠</span>' : ''}</b></div>`;
  const rows = [metric('Last sync', syncedAt ? h(syncedAt) : '—')];
  if (d.configured && (syncedAt || hl.mirrored)) {
    rows.push(metric('Challans mirrored', hl.reported_total ? `${n(hl.mirrored)} of ${n(hl.reported_total)}` : n(hl.mirrored), hl.reported_total ? hl.headers_complete : undefined));
    rows.push(metric(`Recent detail (${n(hl.recent_months || 6)}mo)`, `${n(hl.pending_recent)} pending`, (hl.pending_recent || 0) === 0));
    if (hl.pending_old > 0) rows.push(metric('Older (on demand)', `${n(hl.pending_old)} not loaded`));
    if (hl.suspicious > 0) rows.push(metric('Check in Zoho', `${n(hl.suspicious)} show 0 lines`, false));
    if (lr.detailed_now !== undefined) rows.push(metric('Last run added', `${n(lr.detailed_now)} detailed${lr.failed ? ` · ${n(lr.failed)} failed` : ''}`));
  }
  return `<div class="zdc-status zdc-${sev}">
    <div class="zdc-status-head"><span class="zdc-stpill zdc-st-${sev}">${pill}</span><span class="zdc-status-headline">${h(headline)}</span></div>
    <div class="zdc-metrics">${rows.join('')}</div>
  </div>`;
}

function _zdcCss() {
  return `<style>
  .zdc-status{border:1px solid var(--border,#dde3ea);border-left-width:4px;border-radius:12px;padding:12px 14px;margin-bottom:14px;background:var(--card,#fff)}
  .zdc-status.zdc-ok{border-left-color:var(--success,#0a7a5c)}
  .zdc-status.zdc-prog{border-left-color:var(--blue,#2563eb)}
  .zdc-status.zdc-warn{border-left-color:var(--amber,#a86513)}
  .zdc-status.zdc-err{border-left-color:var(--danger,#c23b3b)}
  .zdc-status-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
  .zdc-status-headline{font-size:.9rem;font-weight:600}
  .zdc-stpill{font-size:.64rem;font-weight:700;text-transform:uppercase;letter-spacing:.04em;border-radius:20px;padding:3px 10px;white-space:nowrap}
  .zdc-st-ok{background:#e6f5ef;color:#0a7a5c}
  .zdc-st-prog{background:#e7efff;color:#2159c9}
  .zdc-st-warn{background:#fdf1dd;color:#a86513}
  .zdc-st-err{background:#f6e0e0;color:#b3261e}
  .zdc-metrics{display:flex;flex-wrap:wrap;gap:10px 24px;margin-top:10px}
  .zdc-metric{display:flex;flex-direction:column;font-size:.86rem}
  .zdc-metric>span{font-size:.62rem;text-transform:uppercase;letter-spacing:.04em;color:var(--muted,#94a3b8);font-weight:700;margin-bottom:1px}
  .zdc-metric b{font-variant-numeric:tabular-nums}
  .zdc-tick{color:var(--success,#0a7a5c)}.zdc-cross{color:var(--amber,#a86513)}
  .zdc-fastnote{background:var(--blue-bg,#eef4ff);border:1px solid var(--blue-border,#cfe0ff);color:var(--navy,#1e3a5f);border-radius:10px;padding:8px 12px;margin-bottom:10px;font-size:.84rem}
  .zdc-linkbtn{background:none;border:0;padding:0;margin:0;color:var(--blue,#2563eb);font:inherit;font-weight:700;cursor:pointer;text-decoration:underline}
  .zdc-head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;flex-wrap:wrap;margin-bottom:14px}
  .zdc-sub{font-size:.8rem;font-weight:600;color:var(--muted,#64748b)}
  .zdc-synced{color:var(--muted,#64748b);font-size:.84rem;margin-top:4px;display:flex;align-items:center;gap:7px;flex-wrap:wrap}
  .zdc-dot{width:7px;height:7px;border-radius:50%;background:var(--success,#0C8E6D);display:inline-block}
  .zdc-hbtns{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
  .zdc-help{padding:16px 18px;margin-bottom:14px;font-size:.9rem}
  .zdc-help p{margin:0 0 6px}
  .zdc-tools{display:flex;gap:14px;align-items:flex-end;flex-wrap:wrap;margin-bottom:12px}
  .zdc-fld{display:flex;flex-direction:column;gap:5px}
  .zdc-fld>span{font-size:.66rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:var(--muted,#94a3b8)}
  .zdc-fld select,.zdc-search{font:inherit;font-size:.86rem;padding:8px 11px;border:1px solid var(--border,#dde3ea);border-radius:9px;background:var(--card,#fff);color:inherit;min-width:180px}
  .zdc-ms{position:relative;min-width:190px}
  .zdc-ms-btn{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;font:inherit;font-size:.86rem;padding:8px 11px;border:1px solid var(--border,#dde3ea);border-radius:9px;background:var(--card,#fff);color:inherit;cursor:pointer;text-align:left}
  .zdc-ms-btn.has{border-color:var(--primary,#0d7a68);font-weight:600}
  .zdc-ms-btn.open{border-color:var(--primary,#0d7a68);box-shadow:0 0 0 3px color-mix(in srgb,var(--primary,#0d7a68) 20%,transparent)}
  .zdc-ms-caret{color:var(--muted,#94a3b8);font-size:.7rem}
  .zdc-ms-pop{position:absolute;z-index:50;top:calc(100% + 4px);left:0;min-width:230px;background:var(--card,#fff);border:1px solid var(--border,#dde3ea);border-radius:10px;box-shadow:0 10px 28px rgba(16,28,45,.16);overflow:hidden}
  .zdc-ms-presets{display:flex;flex-wrap:wrap;gap:6px;padding:10px;border-bottom:1px solid var(--border,#eceff3)}
  .zdc-ms-preset{font:inherit;font-size:.76rem;font-weight:600;color:var(--primary-ink,#0a5f52);background:var(--surface-2,rgba(13,122,104,.08));border:1px solid transparent;border-radius:7px;padding:5px 10px;cursor:pointer}
  .zdc-ms-preset:hover{border-color:var(--primary,#0d7a68)}
  .zdc-ms-list{max-height:260px;overflow:auto;padding:6px}
  .zdc-ms-year{font-size:.64rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:var(--muted,#94a3b8);padding:8px 8px 3px}
  .zdc-ms-opt{display:flex;align-items:center;gap:9px;width:100%;font:inherit;font-size:.85rem;padding:7px 8px;border:0;border-radius:7px;background:none;color:inherit;cursor:pointer;text-align:left}
  .zdc-ms-opt:hover{background:var(--surface-2,rgba(128,128,128,.08))}
  .zdc-ms-opt.on{font-weight:600}
  .zdc-ms-box{display:inline-flex;align-items:center;justify-content:center;width:17px;height:17px;flex:0 0 17px;border:1.5px solid var(--border-strong,#cbd4de);border-radius:5px;font-size:.7rem;color:#fff}
  .zdc-ms-opt.on .zdc-ms-box{background:var(--primary,#0d7a68);border-color:var(--primary,#0d7a68)}
  .zdc-ms-empty{padding:14px;color:var(--muted,#94a3b8);font-size:.82rem;text-align:center}
  .zdc-grow{flex:1;min-width:200px}.zdc-grow .zdc-search{width:100%}
  .zdc-fld select:focus,.zdc-search:focus{outline:none;border-color:var(--primary,#0d7a68);box-shadow:0 0 0 3px color-mix(in srgb,var(--primary,#0d7a68) 20%,transparent)}
  .zdc-chips{display:inline-flex;background:var(--surface-2,rgba(128,128,128,.08));border:1px solid var(--border,#dde3ea);border-radius:10px;padding:3px;gap:2px}
  .zdc-chip{font:inherit;font-size:.8rem;font-weight:600;color:var(--muted,#64748b);background:none;border:0;border-radius:7px;padding:6px 12px;cursor:pointer}
  .zdc-chip.active{background:var(--card,#fff);color:inherit;box-shadow:0 1px 2px rgba(16,28,45,.14)}
  .zdc-summary{font-size:.85rem;color:var(--muted,#64748b);margin-bottom:10px}
  .zdc-summary b{color:inherit;font-variant-numeric:tabular-nums}
  .zdc-tbl{border-collapse:collapse;width:100%;min-width:820px;font-size:.86rem}
  .zdc-tbl thead th{position:sticky;top:0;background:var(--surface-2,#f2f5f8);text-align:left;font-size:.67rem;text-transform:uppercase;letter-spacing:.05em;color:var(--muted,#64748b);font-weight:700;padding:11px 14px;border-bottom:1px solid var(--border,#dde3ea);white-space:nowrap}
  .zdc-sortable{cursor:pointer;user-select:none}
  .zdc-sortable:hover{color:var(--primary,#0d7a68)}
  .zdc-sorted{color:var(--primary,#0d7a68)}
  .zdc-arrow{margin-left:4px;font-size:.85em}
  .zdc-tbl tbody td{padding:12px 14px;border-bottom:1px solid var(--border,#eceff3);vertical-align:middle}
  .zdc-tbl tbody tr:last-child td{border-bottom:0}
  .zdc-c{text-align:center}.zdc-r{text-align:right;font-variant-numeric:tabular-nums}
  .zdc-muted{color:var(--muted,#64748b);white-space:nowrap}
  .zdc-dcno{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:600;color:var(--primary,#0d7a68)}
  .zdc-total{font-weight:700;white-space:nowrap}
  .zdc-pill{display:inline-block;font-size:.66rem;font-weight:700;border-radius:20px;padding:2px 10px;white-space:nowrap}
  .zdc-inv{background:#e6f5ef;color:#0a7a5c}.zdc-part{background:#fdf1dd;color:#a86513}.zdc-not{background:rgba(128,128,128,.14);color:var(--muted,#64748b)}
  .zdc-invno{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:600;font-size:.82rem}
  .zdc-dash{color:var(--muted,#94a3b8)}
  .zdc-more{display:inline-block;margin-left:5px;font-size:.62rem;font-weight:700;background:var(--surface-2,rgba(128,128,128,.14));color:var(--muted,#64748b);border-radius:10px;padding:1px 6px;vertical-align:middle}
  .zdc-ptag{display:inline-block;margin-left:5px;font-size:.58rem;font-weight:700;color:#a86513;text-transform:uppercase;letter-spacing:.03em}
  @media (max-width:820px){
    .zdc-tbl{min-width:0}.zdc-tbl thead{display:none}
    .zdc-tbl tbody tr{display:grid;grid-template-columns:1fr 1fr;gap:8px 14px;border:1px solid var(--border,#dde3ea);border-radius:12px;margin:0 0 10px;padding:14px}
    .zdc-tbl tbody td{display:block;padding:0;border:0!important;text-align:left!important}
    .zdc-tbl td::before{content:attr(data-label);display:block;font-size:.6rem;text-transform:uppercase;letter-spacing:.04em;color:var(--muted,#94a3b8);font-weight:700;margin-bottom:2px}
    .zdc-dcno{grid-column:1/-1}.zdc-dcno::before{display:none}
  }
  </style>`;
}
