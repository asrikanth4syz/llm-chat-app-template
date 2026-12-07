// ════════════════════════════════════════════════════════════════════════
// Sales Analytics (app.17) — SUPER-ADMIN ONLY. Sales data is not shown to any
// other role: the page lives only in the platform (super-admin) sidebar and
// every endpoint is gated to super_admin server-side. Built on the invoice
// mirror; no product-line data (Phase 2). Money arrives as INTEGER paise.
// ════════════════════════════════════════════════════════════════════════
const _SA = { period: 90, tab: 'dashboard', c360Id: '', c360Q: '', _clients: null,
  excGrain: 'month', excYoy: false, excFrom: '', excTo: '',
  kpiFrom: '', kpiTo: '',
  matMode: 'rev', matMonths: 12, matView: 'grid', matFilter: null, matQ: '', wfMonth: '' };

// ── Hub shell: one nav entry, tabbed sections ──────────────────────────
async function renderSalesAnalytics(main) {
  if (!main) return;
  const tab = _SA.tab || 'dashboard';
  const tabBtn = (id, label) => `<button class="btn ${tab === id ? 'btn-primary' : 'btn-secondary'} btn-sm" ${dataAct('salesSetTab', id)}>${h(label)}</button>`;
  main.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;flex-wrap:wrap;gap:8px">
      <h2 style="margin:0">Sales Analytics</h2>
      <div style="display:flex;gap:6px;flex-wrap:wrap">${tabBtn('summary', 'Summary')}${tabBtn('dashboard', 'Dashboard')}${tabBtn('matrix', 'Matrix')}${tabBtn('movement', 'Movement')}${tabBtn('risk', 'Risk')}${tabBtn('retention', 'Retention')}${tabBtn('exceptions', 'Billing Exceptions')}${tabBtn('client360', 'Client 360')}${tabBtn('reps', 'Salespeople')}${tabBtn('setup', 'Setup')}</div>
    </div>
    <p style="font-size:12px;color:var(--muted);margin:0 0 14px">Super-admin only. Figures are billed invoice value from Zoho Books.</p>
    <div id="sa-body"><div class="loading-state"><div class="spinner"></div><p>Loading…</p></div></div>`;
  const body = document.getElementById('sa-body');
  if (tab === 'summary') return _saSummary(body);
  if (tab === 'matrix') return _saMatrix(body);
  if (tab === 'movement') return _saWaterfall(body);
  if (tab === 'risk') return _saRisk(body);
  if (tab === 'retention') return _saRetention(body);
  if (tab === 'exceptions') return _saExceptions(body);
  if (tab === 'client360') return _saClient360(body);
  if (tab === 'reps') return _saReps(body);
  if (tab === 'setup') return _saSetup(body);
  return _saDashboard(body);
}
function salesSetTab(id) { _SA.tab = id; const m = document.getElementById('main-content'); if (m) renderSalesAnalytics(m); }
function renderSalesAnalyticsRefresh() { const m = document.getElementById('main-content'); if (m) renderSalesAnalytics(m); }

// ── Tab 1: Executive dashboard ─────────────────────────────────────────
function _saStatusChip(status, pct) {
  const map = {
    new:  ['🟢 New',        'var(--success,#2e6e12)'],
    up:   [`↑ +${pct}%`,    'var(--success,#2e6e12)'],
    down: [`↓ ${pct}%`,     'var(--danger,#b3261e)'],
    lost: ['🔴 No billing', 'var(--danger,#b3261e)'],
    none: ['—',             'var(--muted)'],
  };
  const [label, col] = map[status] || map.none;
  return `<span style="font-weight:600;color:${col};white-space:nowrap">${h(label)}</span>`;
}
function _saTrendChart(trend) {
  const max = Math.max(1, ...trend.map(t => t.net_sales));
  const bars = trend.map(t => {
    const pct = Math.round((t.net_sales / max) * 100);
    return `<div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;min-width:0" title="${h(t.month)} · ${h(_fmtPaise(t.net_sales))} · ${h(String(t.invoices))} invoices">
      <div style="width:100%;display:flex;align-items:flex-end;height:120px">
        <div style="width:100%;background:var(--blue,#1d6fa4);border-radius:4px 4px 0 0;height:${Math.max(2, pct)}%;min-height:2px"></div>
      </div>
      <div style="font-size:10px;color:var(--muted)">${h(t.month.slice(5))}</div>
    </div>`;
  }).join('');
  return `<div class="card" style="padding:16px">
    <div style="font-size:13px;font-weight:600;margin-bottom:12px">Monthly sales — last 12 months</div>
    <div style="display:flex;gap:4px;align-items:flex-end">${bars}</div></div>`;
}
function _saKpi(label, value, sub) {
  return `<div class="card" style="flex:1;min-width:150px;padding:14px 16px">
    <div style="font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)">${h(label)}</div>
    <div style="font-size:1.5rem;font-weight:700;margin-top:4px">${h(value)}</div>
    ${sub ? `<div style="font-size:11px;color:var(--muted);margin-top:2px">${h(sub)}</div>` : ''}</div>`;
}
async function _saDashboard(body) {
  const period = _SA.period || 90;
  const custom = _SA.kpiFrom && _SA.kpiTo;
  const data = await api('/analytics/sales/overview?period=' + period + (custom ? '&from=' + encodeURIComponent(_SA.kpiFrom) + '&to=' + encodeURIComponent(_SA.kpiTo) : ''));
  if (!data || data.error) { body.innerHTML = `<div class="card" style="padding:20px;color:var(--danger,#b3261e)">${h((data && data.error) || 'Unable to load.')}</div>`; return; }
  const k = data.kpis || {};
  const perf = data.client_performance || [];
  const periodBtn = (n, label) => `<button class="btn ${!custom && period === n ? 'btn-primary' : 'btn-secondary'} btn-sm" ${dataAct('salesSetPeriod', n)}>${h(label)}</button>`;
  const kpiRangeLabel = custom ? _SA.kpiFrom + ' → ' + _SA.kpiTo : period + 'd';
  const perfRows = perf.slice(0, 100).map(c => `<tr style="border-top:1px solid var(--border)">
    <td style="padding:7px 12px"><button ${dataAct('salesDrill', c.client_id)} style="background:none;border:none;padding:0;font:inherit;color:var(--blue,#1d6fa4);cursor:pointer;text-decoration:underline">${h(c.name || c.client_id)}</button></td>
    <td style="padding:7px 12px;text-align:right;font-variant-numeric:tabular-nums">${h(_fmtPaise(c.prev))}</td>
    <td style="padding:7px 12px;text-align:right;font-variant-numeric:tabular-nums;font-weight:600">${h(_fmtPaise(c.curr))}</td>
    <td style="padding:7px 12px;text-align:right">${_saStatusChip(c.status, c.growth_pct)}</td></tr>`).join('');
  body.innerHTML = `
    <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:12px">
      ${periodBtn(30, '30d')}${periodBtn(90, '90d')}${periodBtn(180, '180d')}${periodBtn(365, '1y')}
      <span style="width:1px;height:20px;background:var(--border);margin:0 2px"></span>
      <input type="date" value="${h(_SA.kpiFrom || '')}" ${dataChangeVal('salesSetKpiFrom')} style="padding:6px 8px;border:1px solid var(--border);border-radius:6px;font:inherit;background:var(--bg,#fff);color:inherit">
      <span style="font-size:12px;color:var(--muted)">→</span>
      <input type="date" value="${h(_SA.kpiTo || '')}" ${dataChangeVal('salesSetKpiTo')} style="padding:6px 8px;border:1px solid var(--border);border-radius:6px;font:inherit;background:var(--bg,#fff);color:inherit">
      <button class="btn ${custom ? 'btn-primary' : 'btn-secondary'} btn-sm" ${dataAct('salesApplyKpiRange')}>Custom</button>
      ${custom ? `<button class="btn btn-secondary btn-sm" ${dataAct('salesClearKpiRange')}>✕ clear</button>` : ''}
      <button class="btn btn-secondary btn-sm" ${dataAct('renderSalesAnalyticsRefresh')}>${svg('<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>')} Refresh</button>
    </div>
    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:14px">
      ${_saKpi('Sales (' + kpiRangeLabel + ')', _fmtPaise(k.net_sales), 'billed invoice value')}
      ${_saKpi('Invoices', String(k.invoices || 0), 'in period')}
      ${_saKpi('Active clients', String(k.active_clients || 0), 'billed in period')}
      ${_saKpi('Outstanding', _fmtPaise(k.outstanding), 'open balance now')}
    </div>
    ${_saTrendChart(data.trend || [])}
    <div class="card" style="padding:0;margin-top:14px;overflow-x:auto">
      <div style="padding:14px 16px 0;font-size:13px;font-weight:600">Client performance — last two complete months</div>
      <div style="padding:2px 16px 0;font-size:11px;color:var(--muted)">The current month is excluded until it ends, so an early-month partial never looks like a crash.</div>
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:10px">
        <thead><tr style="background:var(--bg-subtle,#f5f5f5);text-align:left">
          <th style="padding:8px 12px">Client</th><th style="padding:8px 12px;text-align:right">${h(data.previous_month || 'Earlier')}</th>
          <th style="padding:8px 12px;text-align:right">${h(data.current_month || 'Latest')}</th><th style="padding:8px 12px;text-align:right">Movement</th></tr></thead>
        <tbody>${perfRows || `<tr><td colspan="4" style="padding:16px;color:var(--muted)">No billing in the last two complete months.</td></tr>`}</tbody>
      </table></div>`;
}
function salesSetPeriod(n) { _SA.period = parseInt(n, 10) || 90; _SA.kpiFrom = ''; _SA.kpiTo = ''; const m = document.getElementById('main-content'); if (m) renderSalesAnalytics(m); }
function salesSetKpiFrom(v) { _SA.kpiFrom = v || ''; }
function salesSetKpiTo(v) { _SA.kpiTo = v || ''; }
function salesApplyKpiRange() { if (!_SA.kpiFrom || !_SA.kpiTo) { showToast('Pick both from and to dates', 'error'); return; } const m = document.getElementById('main-content'); if (m) renderSalesAnalytics(m); }
function salesClearKpiRange() { _SA.kpiFrom = ''; _SA.kpiTo = ''; const m = document.getElementById('main-content'); if (m) renderSalesAnalytics(m); }

// ── Tab 2: Billing Exceptions — "who didn't get billed?" ───────────────
function _saSevChip(sev) {
  const map = { critical: ['🔴 Critical', 'var(--danger,#b3261e)'], attention: ['🟠 Attention', 'var(--warning,#8a5a00)'], monitor: ['🟡 Monitor', 'var(--muted)'] };
  const [label, col] = map[sev] || ['—', 'var(--muted)'];
  return `<span style="font-weight:600;color:${col};white-space:nowrap">${h(label)}</span>`;
}
const _SA_REASON = { not_billed: 'No billing in period', below_average: 'Below normal average' };
// Period-filter controls for Billing Exceptions: grain (month/quarter/year), a YoY toggle,
// and a custom from/to range.
function salesExcSetGrain(g) { _SA.excGrain = g; if (g !== 'custom') _SA.excYoy = _SA.excYoy && g !== 'custom'; const m = document.getElementById('main-content'); if (m) renderSalesAnalytics(m); }
function salesExcToggleYoy() { _SA.excYoy = !_SA.excYoy; const m = document.getElementById('main-content'); if (m) renderSalesAnalytics(m); }
function salesExcSetFrom(v) { _SA.excFrom = v || ''; }
function salesExcSetTo(v) { _SA.excTo = v || ''; }
function salesExcApplyCustom() {
  if (!_SA.excFrom || !_SA.excTo) { showToast('Pick both from and to dates', 'error'); return; }
  _SA.excGrain = 'custom'; const m = document.getElementById('main-content'); if (m) renderSalesAnalytics(m);
}
function _saExcControls() {
  const g = _SA.excGrain || 'month';
  const yoy = !!_SA.excYoy;
  const gb = (id, label) => `<button class="btn ${g === id ? 'btn-primary' : 'btn-secondary'} btn-sm" ${dataAct('salesExcSetGrain', id)}>${h(label)}</button>`;
  return `<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
      <span style="font-size:12px;color:var(--muted);font-weight:600">Period:</span>
      ${gb('month', 'Month')}${gb('quarter', 'Quarter')}${gb('year', 'Year')}
      ${g !== 'custom' ? `<button class="btn ${yoy ? 'btn-primary' : 'btn-secondary'} btn-sm" ${dataAct('salesExcToggleYoy')} title="Compare this period to the same period one year earlier">YoY</button>` : ''}
      <span style="width:1px;height:20px;background:var(--border);margin:0 2px"></span>
      <input type="date" value="${h(_SA.excFrom || '')}" ${dataChangeVal('salesExcSetFrom')} style="padding:6px 8px;border:1px solid var(--border);border-radius:6px;font:inherit;background:var(--bg,#fff);color:inherit">
      <span style="font-size:12px;color:var(--muted)">→</span>
      <input type="date" value="${h(_SA.excTo || '')}" ${dataChangeVal('salesExcSetTo')} style="padding:6px 8px;border:1px solid var(--border);border-radius:6px;font:inherit;background:var(--bg,#fff);color:inherit">
      <button class="btn ${g === 'custom' ? 'btn-primary' : 'btn-secondary'} btn-sm" ${dataAct('salesExcApplyCustom')}>Custom range</button>
    </div>`;
}
async function _saExceptions(body) {
  const g = _SA.excGrain || 'month';
  let qs;
  if (g === 'custom') qs = '?grain=custom&from=' + encodeURIComponent(_SA.excFrom || '') + '&to=' + encodeURIComponent(_SA.excTo || '');
  else qs = '?grain=' + g + (_SA.excYoy ? '&yoy=1' : '');
  const data = await api('/analytics/billing-exceptions' + qs);
  if (!data) { body.innerHTML = _saExcControls() + `<div class="card" style="padding:20px;color:var(--muted)">Unable to load.</div>`; return; }
  if (data.error) { body.innerHTML = _saExcControls() + `<div class="card" style="padding:20px;color:var(--danger,#b3261e)">${h(data.error)}</div>`; return; }
  const c = data.counts || {};
  const baseDesc = data.yoy ? 'the same period last year' : `the prior ${data.lookback} ${g === 'year' ? 'years' : g === 'quarter' ? 'quarters' : g === 'custom' ? 'periods' : 'months'}`;
  const rows = (data.exceptions || []).map(e => `<tr style="border-top:1px solid var(--border)">
    <td style="padding:7px 12px"><button ${dataAct('salesDrill', e.client_id)} style="background:none;border:none;padding:0;font:inherit;color:var(--blue,#1d6fa4);cursor:pointer;text-decoration:underline">${h(e.name || e.client_id)}</button></td>
    <td style="padding:7px 12px;text-align:right;font-variant-numeric:tabular-nums">${h(_fmtPaise(e.expected))}</td>
    <td style="padding:7px 12px;text-align:right;font-variant-numeric:tabular-nums">${h(_fmtPaise(e.actual))}</td>
    <td style="padding:7px 12px;text-align:right;font-variant-numeric:tabular-nums;color:var(--danger,#b3261e);font-weight:600">${h(_fmtPaise(e.gap))}</td>
    <td style="padding:7px 12px;font-size:12px;color:var(--muted)">${h(_SA_REASON[e.reason] || e.reason)}</td>
    <td style="padding:7px 12px">${_saSevChip(e.severity)}</td>
    <td style="padding:7px 12px"><button class="btn btn-secondary btn-sm" ${dataAct('salesViewException', e.client_id)}>View ▸</button></td></tr>`).join('');
  body.innerHTML = `
    ${_saExcControls()}
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px">
      <span style="font-size:13px;color:var(--muted)">Comparing <b>${h(data.month)}</b> against ${h(baseDesc)}.</span>
      <button class="btn btn-secondary btn-sm" ${dataAct('renderSalesAnalyticsRefresh')}>Refresh</button>
    </div>
    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:14px">
      ${_saKpi('Potential gap', _fmtPaise(data.potential_gap), 'expected − actual')}
      ${_saKpi('🔴 Critical', String(c.critical || 0), 'high value, not billed')}
      ${_saKpi('🟠 Attention', String(c.attention || 0), 'not billed / big drop')}
      ${_saKpi('🟡 Monitor', String(c.monitor || 0), 'below average')}
    </div>
    <div id="sa-exc-detail"></div>
    <div class="card" style="padding:0;overflow-x:auto">
      <table style="width:100%;border-collapse:collapse;font-size:13px">
        <thead><tr style="background:var(--bg-subtle,#f5f5f5);text-align:left">
          <th style="padding:8px 12px">Client</th><th style="padding:8px 12px;text-align:right">Expected</th>
          <th style="padding:8px 12px;text-align:right">Actual</th><th style="padding:8px 12px;text-align:right">Gap</th>
          <th style="padding:8px 12px">Reason</th><th style="padding:8px 12px">Severity</th><th style="padding:8px 12px"></th></tr></thead>
        <tbody>${rows || `<tr><td colspan="7" style="padding:16px;color:var(--muted)">No billing exceptions — every regular buyer billed as expected. 🎉</td></tr>`}</tbody>
      </table></div>`;
}
// Drill-down: why was this client flagged + their 12-month history.
async function salesViewException(clientId) {
  const box = document.getElementById('sa-exc-detail');
  if (box) box.innerHTML = `<div class="card" style="padding:12px 14px"><span style="font-size:13px;color:var(--muted)">Loading…</span></div>`;
  const month = _SA.excMonth || '';
  const d = await api('/analytics/billing-exceptions/' + encodeURIComponent(clientId) + (month ? '?month=' + encodeURIComponent(month) : ''));
  if (!box) return;
  if (!d || d.error) { box.innerHTML = `<div class="card" style="padding:12px 14px;color:var(--danger,#b3261e)">${h((d && d.error) || 'Unable to load.')}</div>`; return; }
  const e = d.exception || {};
  const hist = d.history || [];
  const max = Math.max(1, ...hist.map(x => x.net_sales));
  const bars = hist.map(x => `<div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:3px;min-width:0" title="${h(x.month)} · ${h(_fmtPaise(x.net_sales))}">
    <div style="width:100%;display:flex;align-items:flex-end;height:70px"><div style="width:100%;background:${x.net_sales ? 'var(--blue,#1d6fa4)' : 'var(--border)'};border-radius:3px 3px 0 0;height:${Math.max(2, Math.round((x.net_sales / max) * 100))}%"></div></div>
    <div style="font-size:9px;color:var(--muted)">${h(x.month.slice(5))}</div></div>`).join('');
  const recent = (d.recent_invoices || []).map(i => `<tr style="border-top:1px solid var(--border)">
    <td style="padding:4px 10px">${h(i.number || '')}</td><td style="padding:4px 10px;color:var(--muted)">${h(i.date || '')}</td>
    <td style="padding:4px 10px;text-align:right;font-variant-numeric:tabular-nums">${h(_fmtPaise(i.total))}</td>
    <td style="padding:4px 10px;color:var(--muted)">${h(i.status || '')}</td></tr>`).join('');
  box.innerHTML = `
    <div class="card" style="padding:14px 16px;margin-bottom:14px;border-left:4px solid var(--danger,#b3261e)">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
        <div style="font-weight:800">${h(d.name || clientId)} — billing exception</div>
        <button class="btn btn-secondary btn-sm" ${dataAct('salesCloseException')}>✕ Close</button>
      </div>
      <div style="display:flex;gap:18px;flex-wrap:wrap;margin:10px 0">
        <div><div style="font-size:11px;color:var(--muted)">Expected</div><div style="font-size:1.2rem;font-weight:700">${h(_fmtPaise(e.expected || 0))}</div></div>
        <div><div style="font-size:11px;color:var(--muted)">Actual (${h(d.month)})</div><div style="font-size:1.2rem;font-weight:700">${h(_fmtPaise(e.actual || 0))}</div></div>
        <div><div style="font-size:11px;color:var(--muted)">Gap</div><div style="font-size:1.2rem;font-weight:700;color:var(--danger,#b3261e)">${h(_fmtPaise(e.gap || 0))}</div></div>
        <div><div style="font-size:11px;color:var(--muted)">Months active (of lookback)</div><div style="font-size:1.2rem;font-weight:700">${h(String(e.months_active || 0))}</div></div>
      </div>
      <div style="font-size:12px;color:var(--muted);margin-bottom:6px">Last billing: <b>${h(e.last_billing || '—')}</b> · Reason: <b>${h(_SA_REASON[e.reason] || e.reason || '—')}</b></div>
      <div style="font-size:12px;font-weight:600;margin:12px 0 6px">12-month billing history</div>
      <div style="display:flex;gap:3px;align-items:flex-end">${bars}</div>
      ${recent ? `<div style="font-size:12px;font-weight:600;margin:14px 0 4px">Recent invoices</div>
        <table style="width:100%;border-collapse:collapse;font-size:12px"><tbody>${recent}</tbody></table>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
        <button class="btn btn-secondary btn-sm" ${dataAct('financeViewClient', clientId)}>Open statement ▸</button>
      </div>
    </div>`;
}
function salesCloseException() { const b = document.getElementById('sa-exc-detail'); if (b) b.innerHTML = ''; }

// ── Tab 3: Client 360 — a sales-lens profile of one client ─────────────
function salesOpenClient360(id) { _SA.c360Id = id; _SA.tab = 'client360'; const m = document.getElementById('main-content'); if (m) renderSalesAnalytics(m); }
function salesClearClient360() { _SA.c360Id = ''; const m = document.getElementById('main-content'); if (m) renderSalesAnalytics(m); }
function salesClient360Search(q) {
  _SA.c360Q = q || '';
  const host = document.getElementById('sa-c360-list'); if (!host) return;
  host.innerHTML = _saClient360ListHtml();
}
function _saHealthChip(status) {
  const map = { stable: ['🟢 Stable', 'var(--success,#2e6e12)'], attention: ['🟡 Attention', 'var(--warning,#8a5a00)'], at_risk: ['🔴 At risk', 'var(--danger,#b3261e)'] };
  const [label, col] = map[status] || map.stable;
  return `<span style="font-weight:700;color:${col}">${h(label)}</span>`;
}
function _saClient360ListHtml() {
  const q = (_SA.c360Q || '').toLowerCase();
  const list = (_SA._clients || []).filter(c => !q || String(c.name || c.client_id).toLowerCase().includes(q)).slice(0, 60);
  if (!list.length) return `<div style="padding:16px;color:var(--muted)">No matching clients.</div>`;
  return list.map(c => `<button ${dataAct('salesOpenClient360', c.client_id)} style="display:flex;justify-content:space-between;width:100%;text-align:left;background:none;border:none;border-top:1px solid var(--border);padding:9px 12px;font:inherit;cursor:pointer;color:inherit">
    <span>${h(c.name || c.client_id)}</span>
    <span style="color:var(--muted);font-variant-numeric:tabular-nums">${h(_fmtPaise(c.outstanding || 0))} open</span></button>`).join('');
}
async function _saClient360(body) {
  // Detail view when a client is picked.
  if (_SA.c360Id) return _saClient360Detail(body, _SA.c360Id);
  // Otherwise a searchable picker (client list reused from the AR by-customer feed).
  if (!_SA._clients) {
    const d = await api('/finance/ar/by-customer');
    _SA._clients = (d && d.customers) ? d.customers.slice().sort((a, b) => (b.outstanding || 0) - (a.outstanding || 0)) : [];
  }
  body.innerHTML = `
    <div style="margin-bottom:10px">
      <div style="position:relative;display:flex;align-items:center;max-width:420px">
        <span aria-hidden="true" style="position:absolute;left:12px;font-size:15px;color:var(--muted);pointer-events:none">🔍</span>
        <input type="search" data-input="salesClient360Search" data-val value="${h(_SA.c360Q || '')}" placeholder="Search a client to open their 360…"
          aria-label="Search clients" style="width:100%;padding:10px 12px 10px 36px;border:2px solid var(--border);border-radius:8px;font:inherit;background:var(--bg,#fff);color:inherit">
      </div>
    </div>
    <div class="card" style="padding:0;overflow:hidden"><div id="sa-c360-list">${_saClient360ListHtml()}</div></div>`;
}
async function _saClient360Detail(body, id) {
  body.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading client 360…</p></div>`;
  const d = await api('/analytics/client/' + encodeURIComponent(id));
  if (!d || d.error) { body.innerHTML = `<div class="card" style="padding:20px;color:var(--danger,#b3261e)">${h((d && d.error) || 'Unable to load.')}</div>`; return; }
  const m = d.metrics || {};
  const trend = d.trend || [];
  const max = Math.max(1, ...trend.map(t => t.net_sales));
  const bars = trend.map(t => `<div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:3px;min-width:0" title="${h(t.month)} · ${h(_fmtPaise(t.net_sales))}">
    <div style="width:100%;display:flex;align-items:flex-end;height:90px"><div style="width:100%;background:${t.net_sales ? 'var(--blue,#1d6fa4)' : 'var(--border)'};border-radius:3px 3px 0 0;height:${Math.max(2, Math.round((t.net_sales / max) * 100))}%"></div></div>
    <div style="font-size:9px;color:var(--muted)">${h(t.month.slice(5))}</div></div>`).join('');
  const recent = (d.recent_invoices || []).map(i => `<tr style="border-top:1px solid var(--border)">
    <td style="padding:5px 10px">${h(i.number || '')}</td><td style="padding:5px 10px;color:var(--muted)">${h(i.date || '')}</td>
    <td style="padding:5px 10px;text-align:right;font-variant-numeric:tabular-nums">${h(_fmtPaise(i.total))}</td>
    <td style="padding:5px 10px;text-align:right;font-variant-numeric:tabular-nums">${h(_fmtPaise(i.balance))}</td>
    <td style="padding:5px 10px;color:var(--muted)">${h(i.status || '')}</td></tr>`).join('');
  body.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:12px">
      <button class="btn btn-secondary btn-sm" ${dataAct('salesClearClient360')}>← All clients</button>
      <button class="btn btn-secondary btn-sm" ${dataAct('financeViewClient', id)}>Open AR statement ▸</button>
    </div>
    <div class="card" style="padding:16px;margin-bottom:14px">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
        <div style="font-size:1.2rem;font-weight:800">${h(d.name || id)}</div>${_saHealthChip((d.health || {}).status)}
      </div>
      <ul style="margin:8px 0 0;padding-left:18px;font-size:12px;color:var(--muted)">${((d.health || {}).reasons || []).map(r => `<li>${h(r)}</li>`).join('')}</ul>
    </div>
    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:14px">
      ${_saKpi('Sales (12m)', _fmtPaise(m.total_12m), 'billed last 12 months')}
      ${_saKpi('Avg / month', _fmtPaise(m.avg_monthly), `${m.active_months_12m || 0} active months`)}
      ${_saKpi('Avg invoice', _fmtPaise(m.avg_invoice), `${m.invoices || 0} invoices total`)}
      ${_saKpi('Billing cadence', (m.avg_interval_days || 0) + 'd', 'avg gap between invoices')}
      ${_saKpi('Outstanding', _fmtPaise(m.outstanding), 'open balance now')}
      ${_saKpi('Last billed', m.last_billing || '—', (m.days_since_last != null ? m.days_since_last + ' days ago' : ''))}
    </div>
    <div class="card" style="padding:16px;margin-bottom:14px">
      <div style="font-size:13px;font-weight:600;margin-bottom:10px">12-month sales</div>
      <div style="display:flex;gap:3px;align-items:flex-end">${bars}</div></div>
    <div class="card" style="padding:0;overflow-x:auto">
      <div style="padding:14px 16px 0;font-size:13px;font-weight:600">Recent invoices</div>
      <table style="width:100%;border-collapse:collapse;font-size:12px;margin-top:8px">
        <thead><tr style="background:var(--bg-subtle,#f5f5f5);text-align:left">
          <th style="padding:6px 10px">Invoice</th><th style="padding:6px 10px">Date</th>
          <th style="padding:6px 10px;text-align:right">Total</th><th style="padding:6px 10px;text-align:right">Balance</th><th style="padding:6px 10px">Status</th></tr></thead>
        <tbody>${recent || `<tr><td colspan="5" style="padding:14px;color:var(--muted)">No invoices.</td></tr>`}</tbody>
      </table></div>`;
}

// ── Tab 4: Salespeople — revenue attributed by client owner + region split ──
async function _saReps(body) {
  const period = _SA.period || 90;
  const [byRep, byRegion] = await Promise.all([
    api('/analytics/sales/by-rep?period=' + period),
    api('/analytics/sales/by-region?period=' + period),
  ]);
  if (!byRep || byRep.error) { body.innerHTML = `<div class="card" style="padding:20px;color:var(--danger,#b3261e)">${h((byRep && byRep.error) || 'Unable to load.')}</div>`; return; }
  const periodBtn = (n, label) => `<button class="btn ${period === n ? 'btn-primary' : 'btn-secondary'} btn-sm" ${dataAct('salesSetPeriod', n)}>${h(label)}</button>`;
  const repRows = (byRep.reps || []).map(r => `<tr style="border-top:1px solid var(--border)">
    <td style="padding:7px 12px">${h(r.name)}</td>
    <td style="padding:7px 12px;text-align:right;font-variant-numeric:tabular-nums;font-weight:600">${h(_fmtPaise(r.net_sales))}</td>
    <td style="padding:7px 12px;text-align:right;font-variant-numeric:tabular-nums">${h(String(r.invoices || 0))}</td>
    <td style="padding:7px 12px;text-align:right;font-variant-numeric:tabular-nums">${h(String(r.clients_billed || 0))} / ${h(String(r.clients || 0))}</td></tr>`).join('');
  const regionRows = ((byRegion && byRegion.regions) || []).map(r => `<tr style="border-top:1px solid var(--border)">
    <td style="padding:7px 12px">${h(r.region)}</td>
    <td style="padding:7px 12px;text-align:right;font-variant-numeric:tabular-nums;font-weight:600">${h(_fmtPaise(r.net))}</td>
    <td style="padding:7px 12px;text-align:right;font-variant-numeric:tabular-nums">${h(String(r.invoices || 0))}</td>
    <td style="padding:7px 12px;text-align:right;font-variant-numeric:tabular-nums">${h(String(r.clients || 0))}</td></tr>`).join('');
  const unassignedRep = (byRep.reps || []).find(r => !r.rep_id);
  body.innerHTML = `
    <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:12px">
      ${periodBtn(30, '30d')}${periodBtn(90, '90d')}${periodBtn(180, '180d')}${periodBtn(365, '1y')}
      <button class="btn btn-secondary btn-sm" ${dataAct('renderSalesAnalyticsRefresh')}>Refresh</button>
    </div>
    ${(unassignedRep && unassignedRep.net_sales > 0) ? `<div class="card" style="padding:10px 14px;margin-bottom:12px;border-left:4px solid var(--warning,#8a5a00);font-size:13px">
      <b>${h(_fmtPaise(unassignedRep.net_sales))}</b> of sales is from clients with no salesperson assigned. Assign owners under <b>Setup</b> for full attribution.</div>` : ''}
    <div class="card" style="padding:0;overflow-x:auto;margin-bottom:16px">
      <div style="padding:14px 16px 0;font-size:13px;font-weight:600">By salesperson — last ${h(String(period))} days</div>
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:10px">
        <thead><tr style="background:var(--bg-subtle,#f5f5f5);text-align:left">
          <th style="padding:8px 12px">Salesperson</th><th style="padding:8px 12px;text-align:right">Sales</th>
          <th style="padding:8px 12px;text-align:right">Invoices</th><th style="padding:8px 12px;text-align:right">Clients billed / owned</th></tr></thead>
        <tbody>${repRows || `<tr><td colspan="4" style="padding:16px;color:var(--muted)">No salespeople yet — add them under Setup.</td></tr>`}</tbody>
      </table></div>
    <div class="card" style="padding:0;overflow-x:auto">
      <div style="padding:14px 16px 0;font-size:13px;font-weight:600">By region — last ${h(String(period))} days</div>
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:10px">
        <thead><tr style="background:var(--bg-subtle,#f5f5f5);text-align:left">
          <th style="padding:8px 12px">Region</th><th style="padding:8px 12px;text-align:right">Sales</th>
          <th style="padding:8px 12px;text-align:right">Invoices</th><th style="padding:8px 12px;text-align:right">Clients</th></tr></thead>
        <tbody>${regionRows || `<tr><td colspan="4" style="padding:16px;color:var(--muted)">No region data.</td></tr>`}</tbody>
      </table></div>`;
}

// ── Tab 5: Setup — manage salespeople + assign clients (owner + region) ──
async function _saSetup(body) {
  const d = await api('/analytics/assignments');
  if (!d || d.error) { body.innerHTML = `<div class="card" style="padding:20px;color:var(--danger,#b3261e)">${h((d && d.error) || 'Unable to load.')}</div>`; return; }
  _SA._setup = d;
  const repsData = await api('/analytics/reps');
  const reps = (repsData && repsData.reps) || [];
  const repList = reps.map(r => `<tr style="border-top:1px solid var(--border)">
    <td style="padding:6px 12px">${h(r.name)}${r.active ? '' : ' <span style="color:var(--muted)">(inactive)</span>'}</td>
    <td style="padding:6px 12px;color:var(--muted)">${h(r.email || '')}</td>
    <td style="padding:6px 12px;text-align:right"><button class="btn btn-secondary btn-sm" ${dataAct('salesToggleRep', r.id, r.active ? 0 : 1)}>${r.active ? 'Deactivate' : 'Reactivate'}</button></td></tr>`).join('');
  body.innerHTML = `
    <div class="card" style="padding:16px;margin-bottom:16px">
      <div style="font-weight:600;margin-bottom:8px">Salespeople</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">
        <input id="sa-rep-name" placeholder="Name" style="flex:1;min-width:160px;padding:8px 10px;border:1px solid var(--border);border-radius:6px;font:inherit;background:var(--bg,#fff);color:inherit">
        <input id="sa-rep-email" placeholder="Email (optional)" style="flex:1;min-width:160px;padding:8px 10px;border:1px solid var(--border);border-radius:6px;font:inherit;background:var(--bg,#fff);color:inherit">
        <button class="btn btn-primary btn-sm" ${dataAct('salesAddRep')}>+ Add</button>
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:13px"><tbody>${repList || `<tr><td style="padding:8px 12px;color:var(--muted)">No salespeople yet.</td></tr>`}</tbody></table>
    </div>
    <div class="card" style="padding:16px">
      <div style="font-weight:600;margin-bottom:4px">Assign clients</div>
      <p style="font-size:12px;color:var(--muted);margin:0 0 10px">Set each client's owning salesperson and region. Changes save immediately and are preserved across Zoho syncs.</p>
      <div style="position:relative;display:flex;align-items:center;max-width:360px;margin-bottom:10px">
        <span aria-hidden="true" style="position:absolute;left:12px;color:var(--muted)">🔍</span>
        <input type="search" data-input="salesSetupSearch" data-val value="${h(_SA.setupQ || '')}" placeholder="Search clients…" style="width:100%;padding:9px 12px 9px 34px;border:2px solid var(--border);border-radius:8px;font:inherit;background:var(--bg,#fff);color:inherit">
      </div>
      <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
        <thead><tr style="background:var(--bg-subtle,#f5f5f5);text-align:left">
          <th style="padding:8px 12px">Client</th><th style="padding:8px 12px">Salesperson</th><th style="padding:8px 12px">Region</th></tr></thead>
        <tbody id="sa-assign-rows">${_saAssignRowsHtml()}</tbody></table></div>
    </div>`;
}
function _saAssignRowsHtml() {
  const d = _SA._setup; if (!d) return '';
  const q = (_SA.setupQ || '').toLowerCase();
  const reps = d.reps || [];
  const clients = (d.clients || []).filter(c => !q || String(c.name || c.client_id).toLowerCase().includes(q)).slice(0, 100);
  return clients.map(c => {
    const opts = `<option value="">— Unassigned —</option>` + reps.map(r => `<option value="${h(r.id)}" ${c.salesperson_id === r.id ? 'selected' : ''}>${h(r.name)}</option>`).join('');
    return `<tr style="border-top:1px solid var(--border)">
      <td style="padding:6px 12px">${h(c.name || c.client_id)}</td>
      <td style="padding:6px 12px"><select ${dataChangeVal('salesAssignRep', c.client_id)} style="padding:6px 8px;border:1px solid var(--border);border-radius:6px;font:inherit;background:var(--bg,#fff);color:inherit;max-width:200px">${opts}</select></td>
      <td style="padding:6px 12px"><input data-change="salesAssignRegion" data-args="${h(JSON.stringify([c.client_id]))}" data-val value="${h(c.region || '')}" placeholder="Region" style="padding:6px 8px;border:1px solid var(--border);border-radius:6px;font:inherit;background:var(--bg,#fff);color:inherit;max-width:160px"></td></tr>`;
  }).join('');
}
function salesSetupSearch(q) { _SA.setupQ = q || ''; const host = document.getElementById('sa-assign-rows'); if (host) host.innerHTML = _saAssignRowsHtml(); }
async function salesAddRep() {
  const name = (document.getElementById('sa-rep-name') || {}).value || '';
  const email = (document.getElementById('sa-rep-email') || {}).value || '';
  if (!name.trim()) { showToast('Enter a name', 'error'); return; }
  const r = await api('/analytics/reps', { method: 'POST', body: JSON.stringify({ name: name.trim(), email: email.trim() }) });
  if (r && r.ok) { showToast('Salesperson added', 'success'); const m = document.getElementById('main-content'); if (m) renderSalesAnalytics(m); }
}
async function salesToggleRep(id, active) {
  const r = await api('/analytics/reps/' + encodeURIComponent(id), { method: 'POST', body: JSON.stringify({ active: !!active }) });
  if (r && r.ok) { showToast('Updated', 'info'); const m = document.getElementById('main-content'); if (m) renderSalesAnalytics(m); }
}
async function salesAssignRep(clientId, repId) {
  const r = await api('/analytics/client-assignment', { method: 'POST', body: JSON.stringify({ client_id: clientId, salesperson_id: repId || null }) });
  if (r && r.ok) { showToast('Owner updated', 'success'); if (_SA._setup) { const c = (_SA._setup.clients || []).find(x => x.client_id === clientId); if (c) c.salesperson_id = repId || null; } }
}
async function salesAssignRegion(clientId, region) {
  const r = await api('/analytics/client-assignment', { method: 'POST', body: JSON.stringify({ client_id: clientId, region: region || null }) });
  if (r && r.ok) { showToast('Region updated', 'success'); if (_SA._setup) { const c = (_SA._setup.clients || []).find(x => x.client_id === clientId); if (c) c.region = region || null; } }
}

// ── Tab: Matrix — all clients × month revenue heatmap ──────────────────
function salesMatSetMode(m) { _SA.matMode = m; const el = document.getElementById('main-content'); if (el) renderSalesAnalytics(el); }
function _matShort(ym) { const [y, m] = ym.split('-'); return ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][parseInt(m,10)-1] + "'" + y.slice(2); }
function _matMomPct(vals, i) { if (i === 0) return null; const p = vals[i-1], c = vals[i]; if (p <= 0 && c <= 0) return null; if (p <= 0) return 999; if (c <= 0) return -100; return Math.round((c - p) / p * 100); }
// Per-client movement status from the two most recent COMPLETE months (last column is the
// in-progress current month, so compare values[len-2] vs values[len-3]).
const _SA_MSTATUS = { grow: ['Growing', 'var(--success,#2e6e12)'], steady: ['Steady', 'var(--faint,#9a988f)'], soft: ['Softening', 'var(--warning,#8a5a00)'], slip: ['Declining', 'var(--danger,#b3261e)'], lost: ['Lost', 'var(--danger,#b3261e)'], new: ['New', 'var(--blue,#1d6fa4)'] };
function _matStatus(v) {
  const n = v.length, recent = v[n - 2] || 0, prior = v[n - 3] || 0;
  if (prior > 0 && recent <= 0) return 'lost';
  if (prior <= 0 && recent > 0) return 'new';
  if (prior > 0) { const d = (recent - prior) / prior; if (d >= 0.05) return 'grow'; if (d <= -0.25) return 'slip'; if (d <= -0.05) return 'soft'; }
  return 'steady';
}
function salesMatSetView(v) { _SA.matView = v; const el = document.getElementById('main-content'); if (el) renderSalesAnalytics(el); }
function salesMatSetFilter(k) { _SA.matFilter = (_SA.matFilter === k ? null : k); const el = document.getElementById('main-content'); if (el) renderSalesAnalytics(el); }
async function _saMatrix(body) {
  const mode = _SA.matMode || 'rev', view = _SA.matView || 'grid', filter = _SA.matFilter;
  const data = await api('/analytics/sales/matrix?months=' + (_SA.matMonths || 12));
  if (!data || data.error) { body.innerHTML = `<div class="card" style="padding:20px;color:var(--danger,#b3261e)">${h((data && data.error) || 'Unable to load.')}</div>`; return; }
  const months = data.months || [], all = (data.clients || []).map(c => ({ ...c, status: _matStatus(c.values) }));
  const recentIdx = months.length - 2, priorIdx = months.length - 3;
  const recentYm = months[recentIdx], priorYm = months[priorIdx];
  const maxAll = Math.max(1, ...all.flatMap(c => c.values));
  const clients = filter ? all.filter(c => c.status === filter) : all;
  // KPI row (on the last complete month).
  const recSum = all.reduce((s, c) => s + (c.values[recentIdx] || 0), 0);
  const priSum = all.reduce((s, c) => s + (c.values[priorIdx] || 0), 0);
  const mom = priSum > 0 ? Math.round((recSum - priSum) / priSum * 100) : null;
  const counts = { grow: 0, steady: 0, soft: 0, slip: 0, lost: 0, new: 0 }; all.forEach(c => counts[c.status]++);
  const activeN = all.filter(c => (c.values[recentIdx] || 0) > 0).length;
  const needs = counts.soft + counts.slip + counts.lost;
  const kpis = `<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:12px">
    ${_saKpi(_matShort(recentYm) + ' revenue', _fmtPaise(recSum), mom == null ? 'last complete month' : (mom >= 0 ? '▲ +' : '▼ ') + mom + '% vs ' + _matShort(priorYm))}
    ${_saKpi('Active clients', String(activeN), 'billed in ' + _matShort(recentYm))}
    ${_saKpi('Growing', String(counts.grow), 'up vs prior month')}
    ${_saKpi('Needs attention', String(needs), counts.slip + ' declining · ' + counts.lost + ' lost')}
  </div>`;
  const modeBtn = (id, label) => `<button class="btn ${mode === id ? 'btn-primary' : 'btn-secondary'} btn-sm" ${dataAct('salesMatSetMode', id)}>${h(label)}</button>`;
  const viewBtn = (id, label) => `<button class="btn ${view === id ? 'btn-primary' : 'btn-secondary'} btn-sm" ${dataAct('salesMatSetView', id)}>${h(label)}</button>`;
  const chipRow = `<div style="display:flex;gap:7px;flex-wrap:wrap">${['grow','steady','soft','slip','lost','new'].map(k => {
    const [lbl, col] = _SA_MSTATUS[k]; const on = filter === k;
    return `<button ${dataAct('salesMatSetFilter', k)} style="border:1px solid ${on ? col : 'var(--border)'};${on ? 'box-shadow:inset 0 0 0 1px ' + col + ';' : ''}background:var(--surface,var(--bg,#fff));border-radius:999px;padding:4px 10px;font-size:12px;font-weight:600;cursor:pointer;color:inherit;display:inline-flex;gap:6px;align-items:center"><span style="width:8px;height:8px;border-radius:50%;background:${col}"></span>${h(lbl)}<span style="color:var(--muted)">${counts[k]}</span></button>`;
  }).join('')}</div>`;
  const cellStyle = (v, pct) => {
    if (mode === 'rev') { const a = v > 0 ? (0.10 + 0.82 * (v / maxAll)) : 0; return `background:rgba(37,99,235,${a.toFixed(3)});color:${a > 0.55 ? '#fff' : 'inherit'}`; }
    if (pct === null) return 'background:transparent';
    const mag = Math.min(1, Math.abs(pct) / 80), a = (0.12 + 0.78 * mag);
    const rgb = pct >= 0 ? '16,122,70' : '192,57,43';
    return `background:rgba(${rgb},${a.toFixed(3)});color:${a > 0.5 ? '#fff' : 'inherit'}`;
  };
  const cellText = (v, pct) => mode === 'rev' ? (v ? _fmtPaise(v) : '') : (pct === null ? '' : (pct > 0 ? '+' : '') + pct + '%');
  const nameCell = c => `<button ${dataAct('salesDrill', c.client_id)} style="background:none;border:none;padding:0;font:inherit;color:var(--blue,#1d6fa4);cursor:pointer;max-width:170px;overflow:hidden;text-overflow:ellipsis;display:inline-block;vertical-align:bottom" title="${h(c.name)}"><span style="width:8px;height:8px;border-radius:50%;background:${_SA_MSTATUS[c.status][1]};display:inline-block;margin-right:6px"></span>${h(c.name)}</button>`;
  let table;
  if (view === 'table') {
    table = `<table style="border-collapse:collapse;width:100%;min-width:720px;font-size:12px">
      <thead><tr style="background:var(--bg-subtle,#f5f5f5)"><th style="padding:7px 10px;text-align:left;position:sticky;left:0;top:0;z-index:3;background:var(--bg-subtle,#f5f5f5)">Client</th>${months.map(m => `<th style="padding:7px 6px;color:var(--muted);font-weight:600;font-size:10.5px;text-align:right;white-space:nowrap;position:sticky;top:0;z-index:2;background:var(--bg-subtle,#f5f5f5)">${h(_matShort(m))}</th>`).join('')}</tr></thead>
      <tbody>${clients.map(c => `<tr data-search="${h(c.name.toLowerCase())}" style="border-top:1px solid var(--border)"><td style="padding:6px 10px;position:sticky;left:0;z-index:1;background:var(--bg,#fff);border-right:1px solid var(--border);white-space:nowrap">${nameCell(c)}</td>${c.values.map(v => `<td style="padding:6px 8px;text-align:right;font-variant-numeric:tabular-nums">${v ? _fmtPaise(v) : '—'}</td>`).join('')}</tr>`).join('') || `<tr><td style="padding:16px;color:var(--muted)">No clients.</td></tr>`}</tbody></table>`;
  } else {
    const rows = clients.map(c => {
      const cells = c.values.map((v, i) => {
        const pct = _matMomPct(c.values, i);
        const title = `${c.name} · ${_matShort(months[i])} · ${_fmtPaise(v)}${pct === null ? '' : ` · ${pct > 0 ? '+' : ''}${pct}% MoM`}`;
        return `<td ${dataAct('salesDrill', c.client_id)} title="${h(title)}" style="padding:6px 8px;text-align:center;font-size:11px;font-weight:600;cursor:pointer;white-space:nowrap;${cellStyle(v, pct)}">${h(cellText(v, pct))}</td>`;
      }).join('');
      return `<tr data-search="${h(c.name.toLowerCase())}" style="border-top:1px solid var(--border)"><td style="padding:6px 10px;position:sticky;left:0;z-index:1;background:var(--bg,#fff);border-right:1px solid var(--border);white-space:nowrap">${nameCell(c)}</td>${cells}</tr>`;
    }).join('');
    table = `<table style="border-collapse:collapse;width:100%;min-width:720px;font-size:12px">
      <thead><tr style="background:var(--bg-subtle,#f5f5f5)"><th style="padding:7px 10px;text-align:left;position:sticky;left:0;top:0;z-index:3;background:var(--bg-subtle,#f5f5f5)">Client</th>${months.map(m => `<th style="padding:7px 6px;color:var(--muted);font-weight:600;font-size:10.5px;white-space:nowrap;position:sticky;top:0;z-index:2;background:var(--bg-subtle,#f5f5f5)">${h(_matShort(m))}</th>`).join('')}</tr></thead>
      <tbody>${rows || `<tr><td style="padding:16px;color:var(--muted)">No clients.</td></tr>`}</tbody></table>`;
  }
  const legend = view === 'table' ? '' : (mode === 'rev'
    ? `<span style="font-size:11px;color:var(--muted)">Low</span><span style="display:inline-flex;height:11px;border:1px solid var(--border);border-radius:3px;overflow:hidden">${[0.1,0.3,0.5,0.7,0.9].map(a=>`<i style="width:24px;background:rgba(37,99,235,${a})"></i>`).join('')}</span><span style="font-size:11px;color:var(--muted)">High monthly revenue</span>`
    : `<span style="font-size:11px;color:var(--muted);display:inline-flex;align-items:center;gap:5px"><i style="width:14px;height:11px;border-radius:3px;background:rgba(192,57,43,.8);display:inline-block"></i>Down</span><span style="font-size:11px;color:var(--muted);display:inline-flex;align-items:center;gap:5px"><i style="width:14px;height:11px;border-radius:3px;background:rgba(16,122,70,.8);display:inline-block"></i>Up vs previous month</span>`);
  body.innerHTML = `
    ${kpis}
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
      <div style="display:inline-flex;gap:4px">${modeBtn('rev','Revenue')}${modeBtn('mom','MoM change')}</div>
      ${chipRow}
      <span style="margin-left:auto;display:inline-flex;gap:4px">${viewBtn('grid','Matrix')}${viewBtn('table','Table')}</span>
    </div>
    <div style="margin-bottom:10px"><input type="text" id="sa-mat-search" placeholder="🔍 Search client…" value="${h(_SA.matQ || '')}" ${dataInputVal('salesMatSearch')} style="width:100%;max-width:320px;padding:6px 10px;border:1px solid var(--border);border-radius:6px;font:inherit"></div>
    <div class="card" id="sa-mat-table" style="padding:0;overflow:auto;max-height:70vh">${table}</div>
    ${legend ? `<div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin-top:10px">${legend}</div>` : ''}
    <p style="font-size:12px;color:var(--muted);margin:8px 2px 0"><span id="sa-mat-count">${clients.length}</span>${filter ? ' of ' + all.length : ''} clients · sorted by latest month · click any client or cell to drill in. Status compares ${h(_matShort(recentYm))} vs ${h(_matShort(priorYm))} (complete months).</p>`;
  if (_SA.matQ) salesMatSearch(_SA.matQ);
}
// Client-side search over the rendered matrix rows (toggles row visibility, preserves input focus).
function salesMatSearch(q) {
  _SA.matQ = q || '';
  const term = _SA.matQ.toLowerCase().trim();
  const rows = document.querySelectorAll('#sa-mat-table tbody tr[data-search]');
  let visible = 0;
  rows.forEach(r => { const match = !term || (r.dataset.search || '').includes(term); r.style.display = match ? '' : 'none'; if (match) visible++; });
  const cnt = document.getElementById('sa-mat-count'); if (cnt) cnt.textContent = String(visible);
}

// ── Tab: Movement — MoM waterfall (New + Growth − Decline − Lost) ───────
function _saWfBucketColor(k) { return { new: 'var(--success,#2e6e12)', growth: 'var(--success,#2e6e12)', decline: 'var(--danger,#b3261e)', lost: 'var(--danger,#b3261e)' }[k]; }
async function _saWaterfall(body) {
  const data = await api('/analytics/sales/waterfall' + (_SA.wfMonth ? '?month=' + encodeURIComponent(_SA.wfMonth) : ''));
  if (!data || data.error) { body.innerHTML = `<div class="card" style="padding:20px;color:var(--danger,#b3261e)">${h((data && data.error) || 'Unable to load.')}</div>`; return; }
  const b = data.buckets || {}, H = 180;
  const steps = [
    { label: _matShort(data.prev), val: data.prev_total, from: 0, to: data.prev_total, color: 'var(--muted)', abs: true },
    { label: 'New', val: b.new, color: _saWfBucketColor('new') },
    { label: 'Growth', val: b.growth, color: _saWfBucketColor('growth') },
    { label: 'Decline', val: b.decline, color: _saWfBucketColor('decline') },
    { label: 'Lost', val: b.lost, color: _saWfBucketColor('lost') },
    { label: _matShort(data.target), val: data.curr_total, from: 0, to: data.curr_total, color: 'var(--blue,#1d6fa4)', abs: true },
  ];
  let cum = data.prev_total;
  for (const s of steps) { if (!s.abs) { s.from = cum; s.to = cum + s.val; cum = s.to; } }
  const scale = Math.max(1, data.prev_total, data.curr_total, ...steps.map(s => Math.max(s.from, s.to))) * 1.08;
  const bars = steps.map(s => {
    const lo = Math.min(s.from, s.to), hi = Math.max(s.from, s.to);
    const bottom = (lo / scale) * H, height = Math.max(2, ((hi - lo) / scale) * H);
    const sign = s.abs ? '' : (s.val > 0 ? '+' : s.val < 0 ? '−' : '');
    const amt = s.abs ? _fmtPaise(s.val) : (s.val ? sign + _fmtPaise(Math.abs(s.val)) : '—');
    return `<div style="flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;gap:6px">
      <div style="font-size:11px;font-weight:700;color:${s.val < 0 && !s.abs ? 'var(--danger,#b3261e)' : s.val > 0 && !s.abs ? 'var(--success,#2e6e12)' : 'var(--text)'};white-space:nowrap">${h(amt)}</div>
      <div style="position:relative;width:100%;height:${H}px">
        <div style="position:absolute;left:14%;right:14%;bottom:${bottom}px;height:${height}px;background:${s.color};border-radius:3px"></div>
      </div>
      <div style="font-size:11px;color:var(--muted);text-align:center;white-space:nowrap">${h(s.label)}</div>
    </div>`;
  }).join('');
  const moverList = (k, title) => {
    const list = (data.movers && data.movers[k]) || [];
    if (!list.length) return '';
    return `<div class="card" style="padding:12px 14px;flex:1;min-width:200px">
      <div style="font-size:12px;font-weight:700;color:${_saWfBucketColor(k)};margin-bottom:6px">${h(title)}</div>
      ${list.map(m => `<div style="display:flex;justify-content:space-between;gap:8px;font-size:12px;padding:3px 0;border-top:1px solid var(--border)">
        <button ${dataAct('salesDrill', m.client_id)} style="background:none;border:none;padding:0;font:inherit;color:var(--blue,#1d6fa4);cursor:pointer;max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(m.name)}</button>
        <span style="font-variant-numeric:tabular-nums;font-weight:600;color:${m.delta >= 0 ? 'var(--success,#2e6e12)' : 'var(--danger,#b3261e)'}">${m.delta >= 0 ? '+' : '−'}${h(_fmtPaise(Math.abs(m.delta)))}</span></div>`).join('')}
    </div>`;
  };
  const net = data.net || 0;
  body.innerHTML = `
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px">
      <span style="font-size:13px;color:var(--muted)">What moved revenue from <b>${h(_matShort(data.prev))}</b> to <b>${h(_matShort(data.target))}</b></span>
      <button class="btn btn-secondary btn-sm" ${dataAct('renderSalesAnalyticsRefresh')}>Refresh</button>
      <span style="margin-left:auto;font-size:13px;font-weight:700;color:${net >= 0 ? 'var(--success,#2e6e12)' : 'var(--danger,#b3261e)'}">Net ${net >= 0 ? '+' : '−'}${h(_fmtPaise(Math.abs(net)))}</span>
    </div>
    <div class="card" style="padding:18px 16px 14px;margin-bottom:14px">
      <div style="display:flex;gap:4px;align-items:flex-end">${bars}</div>
    </div>
    <div style="display:flex;gap:12px;flex-wrap:wrap">
      ${moverList('growth','▲ Grew most')}${moverList('new','＋ New billing')}${moverList('decline','▼ Declined most')}${moverList('lost','✕ Lost (billed before, nothing now)')}
    </div>`;
}

// ── Sliding drill-down panel (as in the mock) — opens over the current tab ──
// Clicking any client (matrix cell, waterfall mover, dashboard/exception row) slides this
// in from the right without losing the tab's state. Uses the existing Client 360 feed.
function _saEnsureDrill() {
  if (document.getElementById('sa-drill-panel')) return;
  const scrim = document.createElement('div');
  scrim.id = 'sa-drill-scrim';
  scrim.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.34);opacity:0;pointer-events:none;transition:opacity .2s;z-index:3000';
  scrim.addEventListener('click', salesDrillClose);
  const panel = document.createElement('aside');
  panel.id = 'sa-drill-panel';
  panel.setAttribute('aria-label', 'Client detail');
  panel.style.cssText = 'position:fixed;top:0;right:0;height:100%;width:min(440px,94vw);background:var(--surface,var(--bg,#fff));border-left:1px solid var(--border);transform:translateX(100%);transition:transform .22s ease;z-index:3001;overflow-y:auto;padding:20px;box-shadow:-8px 0 24px rgba(0,0,0,.12)';
  document.body.appendChild(scrim);
  document.body.appendChild(panel);
  if (!window._saDrillKey) { window._saDrillKey = true; document.addEventListener('keydown', e => { if (e.key === 'Escape') salesDrillClose(); }); }
}
function salesDrillClose() {
  const p = document.getElementById('sa-drill-panel'), s = document.getElementById('sa-drill-scrim');
  if (p) p.style.transform = 'translateX(100%)';
  if (s) { s.style.opacity = '0'; s.style.pointerEvents = 'none'; }
}
function _saSparkSVG(trend) {
  const arr = trend.map(t => t.net_sales || 0), w = 390, hh = 96, pad = 6, max = Math.max(1, ...arr);
  if (arr.length < 2) return '';
  const pts = arr.map((v, i) => [pad + i * (w - 2 * pad) / (arr.length - 1), hh - pad - (v / max) * (hh - 2 * pad)]);
  const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const area = `M${pts[0][0].toFixed(1)} ${hh - pad} ` + pts.map(p => 'L' + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ') + ` L${pts[pts.length - 1][0].toFixed(1)} ${hh - pad} Z`;
  const last = pts[pts.length - 1];
  return `<svg viewBox="0 0 ${w} ${hh}" width="100%" height="96" preserveAspectRatio="none" role="img" aria-label="12-month revenue trend">
    <path d="${area}" fill="var(--blue,#1d6fa4)" opacity="0.12"></path>
    <path d="${line}" fill="none" stroke="var(--blue,#1d6fa4)" stroke-width="2.4" stroke-linejoin="round"></path>
    <circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="3.5" fill="var(--blue,#1d6fa4)"></circle></svg>`;
}
async function salesDrill(id) {
  _saEnsureDrill();
  const panel = document.getElementById('sa-drill-panel'), scrim = document.getElementById('sa-drill-scrim');
  panel.innerHTML = '<div class="loading-state"><div class="spinner"></div><p>Loading…</p></div>';
  scrim.style.opacity = '1'; scrim.style.pointerEvents = 'auto'; panel.style.transform = 'none';
  const d = await api('/analytics/client/' + encodeURIComponent(id));
  if (!d || d.error) { panel.innerHTML = `<button class="btn btn-secondary btn-sm" ${dataAct('salesDrillClose')}>✕ Close</button><div style="padding:18px 2px;color:var(--danger,#b3261e)">${h((d && d.error) || 'Unable to load.')}</div>`; return; }
  const m = d.metrics || {}, health = d.health || {};
  const chipMap = { stable: ['🟢 Stable', 'var(--success,#2e6e12)'], attention: ['🟡 Attention', 'var(--warning,#8a5a00)'], at_risk: ['🔴 At risk', 'var(--danger,#b3261e)'] };
  const [hl, hc] = chipMap[health.status] || chipMap.stable;
  const recent = (d.recent_invoices || []).map(i => `<tr style="border-top:1px solid var(--border)">
    <td style="padding:4px 8px">${h(i.number || '')}</td><td style="padding:4px 8px;color:var(--muted)">${h(i.date || '')}</td>
    <td style="padding:4px 8px;text-align:right;font-variant-numeric:tabular-nums">${h(_fmtPaise(i.total))}</td>
    <td style="padding:4px 8px;color:var(--muted)">${h(i.status || '')}</td></tr>`).join('');
  const stat = (l, v) => `<div style="background:var(--bg-subtle,#f5f5f5);border-radius:9px;padding:9px 11px"><div style="font-size:10px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted)">${h(l)}</div><div style="font-size:1.05rem;font-weight:800;margin-top:2px">${v}</div></div>`;
  panel.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">
      <div><div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:${hc}">${h(hl)}</div>
        <div style="font-size:1.15rem;font-weight:800;line-height:1.25;margin-top:2px">${h(d.name || id)}</div></div>
      <button class="btn btn-secondary btn-sm" ${dataAct('salesDrillClose')} aria-label="Close">✕</button>
    </div>
    <div style="margin:12px 0">${_saSparkSVG(d.trend || [])}</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:9px">
      ${stat('Sales (12m)', _fmtPaise(m.total_12m))}${stat('Avg / month', _fmtPaise(m.avg_monthly))}
      ${stat('Outstanding', _fmtPaise(m.outstanding))}${stat('Last billed', (m.last_billing || '—') + (m.days_since_last != null ? ' · ' + m.days_since_last + 'd' : ''))}
      ${stat('Billing cadence', (m.avg_interval_days || 0) + 'd')}${stat('Active months', (m.active_months_12m || 0) + ' / 12')}
    </div>
    <div style="font-size:12px;font-weight:700;margin:14px 0 4px">Why this status</div>
    <ul style="list-style:none;padding:0;margin:0;font-size:12.5px">${(health.reasons || []).map(r => `<li style="padding:6px 0;border-top:1px solid var(--border)">${h(r)}</li>`).join('')}</ul>
    ${recent ? `<div style="font-size:12px;font-weight:700;margin:14px 0 4px">Recent invoices</div>
      <table style="width:100%;border-collapse:collapse;font-size:12px"><tbody>${recent}</tbody></table>` : ''}
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:16px">
      <button class="btn btn-secondary btn-sm" ${dataAct('financeViewClient', id)}>Open AR statement →</button>
      <button class="btn btn-secondary btn-sm" ${dataAct('salesDrillFull', id)}>Full Client 360 →</button>
    </div>`;
}
function salesDrillFull(id) { salesDrillClose(); salesOpenClient360(id); }

// ── Tab: Summary — exec one-screen (KPIs + trend + top movers + exceptions) ──
async function _saSummary(body) {
  const [ov, wf, exc] = await Promise.all([
    api('/analytics/sales/overview?period=90'),
    api('/analytics/sales/waterfall'),
    api('/analytics/billing-exceptions?grain=month'),
  ]);
  if (!ov || ov.error) { body.innerHTML = `<div class="card" style="padding:20px;color:var(--danger,#b3261e)">${h((ov && ov.error) || 'Unable to load.')}</div>`; return; }
  const k = ov.kpis || {}, c = (exc && exc.counts) || {}, m = (wf && wf.movers) || {};
  const gainers = [...(m.growth || []), ...(m.new || [])].sort((a, b) => b.delta - a.delta).slice(0, 5);
  const losers = [...(m.decline || []), ...(m.lost || [])].sort((a, b) => a.delta - b.delta).slice(0, 5);
  const net = wf ? (wf.net || 0) : 0;
  const moverRow = x => `<div style="display:flex;justify-content:space-between;gap:8px;padding:4px 0;border-top:1px solid var(--border);font-size:13px">
    <button ${dataAct('salesDrill', x.client_id)} style="background:none;border:none;padding:0;font:inherit;color:var(--blue,#1d6fa4);cursor:pointer;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(x.name)}</button>
    <span style="font-variant-numeric:tabular-nums;font-weight:700;color:${x.delta >= 0 ? 'var(--success,#2e6e12)' : 'var(--danger,#b3261e)'}">${x.delta >= 0 ? '+' : '−'}${h(_fmtPaise(Math.abs(x.delta)))}</span></div>`;
  body.innerHTML = `
    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:14px">
      ${_saKpi('Sales (90d)', _fmtPaise(k.net_sales), 'billed invoice value')}
      ${_saKpi('Active clients', String(k.active_clients || 0), 'billed in period')}
      ${_saKpi('Outstanding', _fmtPaise(k.outstanding), 'open balance now')}
      ${_saKpi('Needs attention', String((c.critical || 0) + (c.attention || 0)), (c.critical || 0) + ' critical · billing exceptions')}
    </div>
    ${_saTrendChart(ov.trend || [])}
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;margin-top:14px">
      <div class="card" style="padding:14px 16px">
        <div style="font-size:13px;font-weight:700;margin-bottom:4px">Last month movement <span style="font-weight:400;color:var(--muted)">(net ${net >= 0 ? '+' : '−'}${h(_fmtPaise(Math.abs(net)))})</span></div>
        <div style="font-size:12px;font-weight:700;color:var(--success,#2e6e12);margin-top:8px">▲ Gained most</div>
        ${gainers.length ? gainers.map(moverRow).join('') : '<div style="font-size:12px;color:var(--muted);padding:4px 0">—</div>'}
        <div style="font-size:12px;font-weight:700;color:var(--danger,#b3261e);margin-top:10px">▼ Lost / declined most</div>
        ${losers.length ? losers.map(moverRow).join('') : '<div style="font-size:12px;color:var(--muted);padding:4px 0">—</div>'}
      </div>
      <div class="card" style="padding:14px 16px">
        <div style="font-size:13px;font-weight:700;margin-bottom:8px">Billing exceptions (this month)</div>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          ${_saKpi('🔴 Critical', String(c.critical || 0), 'not billed')}
          ${_saKpi('🟠 Attention', String(c.attention || 0), 'drop / not billed')}
        </div>
        <div style="font-size:12px;color:var(--muted);margin-top:8px">Potential gap <b style="color:var(--danger,#b3261e)">${h(_fmtPaise((exc && exc.potential_gap) || 0))}</b></div>
        <button class="btn btn-secondary btn-sm" ${dataAct('salesSetTab', 'exceptions')} style="margin-top:10px">Open Billing Exceptions →</button>
      </div>
    </div>`;
}

// ── Tab: Risk — churn radar (Stable / Attention / At-risk) ─────────────
function _saRiskChip(s) { const map = { at_risk: ['🔴 At risk', 'var(--danger,#b3261e)'], attention: ['🟡 Attention', 'var(--warning,#8a5a00)'], stable: ['🟢 Stable', 'var(--success,#2e6e12)'] }; return map[s] || map.stable; }
async function _saRisk(body) {
  const d = await api('/analytics/sales/health');
  if (!d || d.error) { body.innerHTML = `<div class="card" style="padding:20px;color:var(--danger,#b3261e)">${h((d && d.error) || 'Unable to load.')}</div>`; return; }
  const c = d.counts || {};
  const row = x => { const [lbl, col] = _saRiskChip(x.status); return `<tr style="border-top:1px solid var(--border)">
    <td style="padding:7px 12px"><button ${dataAct('salesDrill', x.client_id)} style="background:none;border:none;padding:0;font:inherit;color:var(--blue,#1d6fa4);cursor:pointer">${h(x.name)}</button></td>
    <td style="padding:7px 12px;white-space:nowrap"><span style="font-weight:700;color:${col}">${h(lbl)}</span></td>
    <td style="padding:7px 12px;text-align:right;font-variant-numeric:tabular-nums">${h(_fmtPaise(x.total_12m))}</td>
    <td style="padding:7px 12px;text-align:right">${x.days_since_last == null ? '—' : x.days_since_last + 'd'}</td>
    <td style="padding:7px 12px;font-size:12px;color:var(--muted)">${h((x.reasons || [])[0] || '')}</td></tr>`; };
  body.innerHTML = `
    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:14px">
      ${_saKpi('🔴 At risk', String(c.at_risk || 0), 'quiet or dropping sharply')}
      ${_saKpi('🟡 Attention', String(c.attention || 0), 'softening / sparse')}
      ${_saKpi('🟢 Stable', String(c.stable || 0), 'steady')}
    </div>
    <p style="font-size:12px;color:var(--muted);margin:0 0 8px">Ranked by risk, then size. Click a client to drill in. Scored on recency + consistency + 3-month trend.</p>
    <div class="card" style="padding:0;overflow-x:auto">
      <table style="width:100%;border-collapse:collapse;font-size:13px">
        <thead><tr style="background:var(--bg-subtle,#f5f5f5);text-align:left">
          <th style="padding:8px 12px">Client</th><th style="padding:8px 12px">Status</th>
          <th style="padding:8px 12px;text-align:right">Sales (12m)</th><th style="padding:8px 12px;text-align:right">Last billed</th>
          <th style="padding:8px 12px">Why</th></tr></thead>
        <tbody>${(d.clients || []).map(row).join('') || `<tr><td colspan="5" style="padding:16px;color:var(--muted)">No client history.</td></tr>`}</tbody>
      </table></div>`;
}

// ── Tab: Retention — new-client cohort grid ────────────────────────────
function _saRetHeat(pct) { if (pct <= 0) return 'background:var(--surface-2,transparent);color:var(--muted)'; const a = 0.12 + 0.8 * (pct / 100); return `background:rgba(16,122,70,${a.toFixed(3)});color:${a > 0.55 ? '#fff' : 'inherit'}`; }
async function _saRetention(body) {
  const d = await api('/analytics/sales/retention');
  if (!d || d.error) { body.innerHTML = `<div class="card" style="padding:20px;color:var(--danger,#b3261e)">${h((d && d.error) || 'Unable to load.')}</div>`; return; }
  const cohorts = (d.cohorts || []);
  const maxLen = Math.max(1, ...cohorts.map(c => c.retention.length));
  const headCols = Array.from({ length: maxLen }, (_, i) => `<th style="padding:6px 8px;color:var(--muted);font-weight:600;font-size:11px">M+${i}</th>`).join('');
  const rows = cohorts.map(c => {
    const cells = Array.from({ length: maxLen }, (_, i) => {
      const r = c.retention[i];
      if (!r) return `<td style="padding:6px 8px"></td>`;
      return `<td title="${h(c.month)} +${i}mo · ${r.active}/${c.size} active" style="padding:6px 8px;text-align:center;font-size:11px;font-weight:600;${_saRetHeat(r.pct)}">${r.pct}%</td>`;
    }).join('');
    return `<tr style="border-top:1px solid var(--border)"><td style="padding:6px 10px;white-space:nowrap;position:sticky;left:0;background:var(--bg,#fff);border-right:1px solid var(--border)"><b>${h(c.month)}</b> <span style="color:var(--muted);font-size:11px">· ${c.size}</span></td>${cells}</tr>`;
  }).join('');
  body.innerHTML = `
    <p style="font-size:12px;color:var(--muted);margin:0 0 10px">Each row is the clients whose <b>first</b> invoice fell in that month (count after the ·). Columns show how many were still billing that many months later — how well new wins stick.</p>
    <div class="card" style="padding:0;overflow-x:auto">
      <table style="border-collapse:collapse;width:100%;min-width:620px;font-size:12px">
        <thead><tr style="background:var(--bg-subtle,#f5f5f5)"><th style="padding:7px 10px;text-align:left;position:sticky;left:0;background:var(--bg-subtle,#f5f5f5)">Cohort · size</th>${headCols}</tr></thead>
        <tbody>${rows || `<tr><td style="padding:16px;color:var(--muted)">No cohort data.</td></tr>`}</tbody>
      </table></div>`;
}

// ════════════════════════════════════════════════════════════════════════
// Sales (Zoho) — super-admin sales dashboard wired to the Zoho Books invoice
// mirror (ar_invoices / ar_credit_notes). Month / Quarter / Indian FY / previous
// years / custom range, with client filter and invoice-number search. Money is
// RUPEES from the API. Counts by invoice date (stated on screen).
// ════════════════════════════════════════════════════════════════════════
const _SD = { view:'month', fy:null, clients:null, allClients:[], basis:'before', q:'', drafts:'all', segment:'all',
  from:'', to:'', open:new Set(), openCl:new Set(), data:null, cache:{}, loading:false, giftPrefixes:null };
function _sdDraftsQS(){ return 'drafts=' + (_SD.drafts || 'all') + '&segment=' + (_SD.segment || 'all'); }
const _SD_MON = ['Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec','Jan','Feb','Mar'];
function _sdCur(){ const d=new Date(Date.now()+5.5*3600*1000); return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0'); }
function _sdCal(s,i){ const mm=4+i; return mm<=12?{y:s,m:mm}:{y:s+1,m:mm-12}; }
function _sdYm(s,i){ const c=_sdCal(s,i); return c.y+'-'+String(c.m).padStart(2,'0'); }
function _sdLast(y,m){ return new Date(y,m,0).getDate(); }
function _sdFyLabel(s){ return 'FY '+s+'-'+String((s+1)%100).padStart(2,'0'); }
function _sdINR(n){ try{return '₹'+Math.round(n).toLocaleString('en-IN');}catch(e){return '₹'+Math.round(n);} }
function _sdShort(n){ n=Math.round(n); const a=Math.abs(n);
  if(a>=1e7)return '₹'+(n/1e7).toFixed(2)+' Cr'; if(a>=1e5)return '₹'+(n/1e5).toFixed(2)+' L'; return '₹'+n.toLocaleString('en-IN'); }
function _sdPct(c,p){ if(!p)return null; return (c-p)/p*100; }
function _sdDelta(c,p){ const x=_sdPct(c,p); if(x===null)return '<span style="color:var(--muted)">—</span>';
  const up=x>=0; return '<span style="font-weight:700;color:'+(up?'var(--success,#17774a)':'var(--danger,#b43a2c)')+'">'+(up?'▲':'▼')+' '+Math.abs(x).toFixed(1)+'%</span>'; }

function _sdClientsCsv(){ // '' = all; '__none__' = none selected
  if(!_SD.clients) return '';
  if(_SD.clients.size===0) return '__none__';
  if(_SD.clients.size===_SD.allClients.length) return '';
  return [..._SD.clients].join(',');
}
async function _sdFetch(){
  _SD.loading=true; _SD.cache={};
  const csv=_sdClientsCsv();
  if(csv==='__none__'){ _SD.data={months:{},clients:_SD.allClients,fys:_SD.data?_SD.data.fys:[],last_synced:_SD.data&&_SD.data.last_synced,non_inr:0}; _SD.loading=false; return; }
  const r=await api('/analytics/sales/details?'+_sdDraftsQS()+(csv?('&clients='+encodeURIComponent(csv)):''));
  _SD.loading=false;
  if(!r) return;
  _SD.data=r;
  if(r.gifting_prefixes) _SD.giftPrefixes=r.gifting_prefixes;
  if(!_SD.allClients.length) _SD.allClients=r.clients||[];
  if(!_SD.clients) _SD.clients=new Set((r.clients||[]).map(c=>c.id));
  if(_SD.fy===null){ const f=(r.fys||[]); _SD.fy=f.length?f[f.length-1]:(+_sdCur().slice(0,4)); }
}
async function renderSalesDetails(main){
  if(!main) return;
  if(APP.user && APP.user.role!=='super_admin'){ main.innerHTML='<div class="card" style="padding:20px">This page is available to super admins only.</div>'; return; }
  main.innerHTML='<div class="loading-state"><div class="spinner"></div><p>Loading sales from Zoho Books…</p></div>';
  if(!_SD.data) await _sdFetch();
  _sdPaint(main);
}
function _sdRerender(){ const m=document.getElementById('main-content'); if(m) _sdPaint(m); }

function _sdPeriods(){
  const cur=_sdCur(); const fut=ym=>ym>cur;
  if(_SD.view==='month'){
    return _SD_MON.map((lab,i)=>{ const ym=_sdYm(_SD.fy,i); const c=_sdCal(_SD.fy,i);
      return {key:'m'+i,label:lab+' '+c.y,refs:[ym],prev:[_sdYm(_SD.fy-1,i)],future:fut(ym),
        from:ym+'-01',to:ym+'-'+String(_sdLast(c.y,c.m)).padStart(2,'0')}; });
  }
  if(_SD.view==='quarter'){
    const Q=[['Q1 Apr–Jun',[0,1,2]],['Q2 Jul–Sep',[3,4,5]],['Q3 Oct–Dec',[6,7,8]],['Q4 Jan–Mar',[9,10,11]]];
    return Q.map((q,qi)=>{ const refs=q[1].map(i=>_sdYm(_SD.fy,i)); const prev=q[1].map(i=>_sdYm(_SD.fy-1,i));
      const c0=_sdCal(_SD.fy,q[1][0]),c1=_sdCal(_SD.fy,q[1][2]);
      return {key:'q'+qi,label:q[0],refs:refs,prev:prev,future:refs.every(fut),
        from:refs[0]+'-01',to:c1.y+'-'+String(c1.m).padStart(2,'0')+'-'+String(_sdLast(c1.y,c1.m)).padStart(2,'0')}; });
  }
  if(_SD.view==='year'){
    const fys=(_SD.data&&_SD.data.fys&&_SD.data.fys.length)?_SD.data.fys:[_SD.fy];
    return fys.map(s=>{ const refs=[],prev=[]; for(let i=0;i<12;i++){refs.push(_sdYm(s,i));prev.push(_sdYm(s-1,i));}
      return {key:'y'+s,label:_sdFyLabel(s),refs:refs,prev:prev,future:false,partial:(s+'-04')>cur? false : refs[11]>cur,
        from:s+'-04-01',to:(s+1)+'-03-31'}; });
  }
  // custom: months in [from,to]
  const f=_SD.from||((_SD.fy)+'-04-01'), t=_SD.to||cur+'-28';
  let y=+f.slice(0,4),m=+f.slice(5,7); const ey=+t.slice(0,4),em=+t.slice(5,7); const out=[]; let g=0;
  while((y<ey||(y===ey&&m<=em))&&g<60){ const ym=y+'-'+String(m).padStart(2,'0'); const s=m>=4?y:y-1,i=m>=4?m-4:m+8;
    out.push({key:'c'+ym,label:_SD_MON[i]+' '+y,refs:[ym],prev:[_sdYm(s-1,i)],future:ym>cur,
      from:ym+'-01',to:ym+'-'+String(_sdLast(y,m)).padStart(2,'0')}); m++; if(m>12){m=1;y++;} g++; }
  return out;
}
// Money is driven off `total` (invoice amount WITH tax) — the only field the Zoho Books
// list sync reliably populates. Before-tax = total − GST (equals sub_total when the tax
// breakdown is present, else the gross). Credit notes are with-tax reductions.
function _sdAgg(refs){ const o={invoices:0,subtotal:0,gst:0,total:0,cn:0}; const M=(_SD.data&&_SD.data.months)||{};
  refs.forEach(ym=>{ const d=M[ym]; if(d){o.invoices+=d.invoices;o.subtotal+=d.subtotal;o.gst+=d.gst;o.total+=d.total;o.cn+=d.credit_notes;} });
  o.gross=o.total; o.beforeTax=Math.max(0,o.total-o.gst);
  o.netWith=o.total-o.cn; o.netBefore=o.beforeTax-o.cn; return o; }
function _sdVal(a){ return _SD.basis==='before'?a.netBefore:a.netWith; }
// "Net sales" per the active basis for a client/invoice row {total,gst,credit_notes}.
function _sdRowNet(r){ const cn=r.credit_notes||0; return _SD.basis==='before'?(Math.max(0,(r.total||0)-(r.gst||0))-cn):((r.total||0)-cn); }

function _sdNiceMax(v){ if(v<=0)return 10; const p=Math.pow(10,Math.floor(Math.log10(v))); const n=v/p; const m=n<=1?1:n<=2?2:n<=2.5?2.5:n<=5?5:10; return m*p; }
function _sdChartSvg(){
  const ps=_sdPeriods(); const many=_SD.view==='month'||_SD.view==='custom';
  const W=Math.max(520,ps.length*(many?58:150)),H=250,mL=58,mR=12,mT=12,mB=32,iw=W-mL-mR,ih=H-mT-mB;
  const data=ps.map(p=>({label:p.label,cur:p.future?null:_sdVal(_sdAgg(p.refs)),prev:p.prev&&p.prev.length?_sdVal(_sdAgg(p.prev)):null,future:p.future}));
  const max=_sdNiceMax(Math.max.apply(null,data.map(d=>Math.max(d.cur||0,d.prev||0)).concat([1])));
  const g=[];
  for(let t=0;t<=4;t++){ const yy=mT+ih-ih*t/4;
    g.push('<line x1="'+mL+'" y1="'+yy.toFixed(1)+'" x2="'+(W-mR)+'" y2="'+yy.toFixed(1)+'" stroke="var(--border,#ddd)" stroke-dasharray="2 4" opacity=".7"/>');
    g.push('<text x="'+(mL-7)+'" y="'+(yy+3).toFixed(1)+'" text-anchor="end" fill="var(--muted)" font-size="10.5">'+_sdShort(max*t/4).replace('₹','')+'</text>'); }
  g.push('<line x1="'+mL+'" y1="'+(mT+ih)+'" x2="'+(W-mR)+'" y2="'+(mT+ih)+'" stroke="var(--border,#ddd)"/>');
  const step=iw/data.length, bw=Math.min(22,step*0.30);
  data.forEach((d,i)=>{ const cx=mL+step*i+step/2;
    if(d.prev!=null){ const hh=ih*(d.prev/max); g.push('<rect x="'+(cx-bw-2).toFixed(1)+'" y="'+(mT+ih-hh).toFixed(1)+'" width="'+bw+'" height="'+hh.toFixed(1)+'" rx="2" fill="var(--prev,#c08a2e)" opacity=".85"><title>'+h(d.label)+' (prev): '+_sdINR(d.prev)+'</title></rect>'); }
    if(d.cur!=null){ const h2=ih*(d.cur/max); g.push('<rect x="'+(cx+2).toFixed(1)+'" y="'+(mT+ih-h2).toFixed(1)+'" width="'+bw+'" height="'+h2.toFixed(1)+'" rx="2" fill="var(--accent,#0f766e)"><title>'+h(d.label)+': '+_sdINR(d.cur)+'</title></rect>'); }
    const lab=_SD.view==='year'?d.label:d.label.split(' ')[0];
    g.push('<text x="'+cx.toFixed(1)+'" y="'+(mT+ih+14)+'" text-anchor="middle" fill="var(--muted)" font-size="10">'+h(lab)+'</text>'); });
  return '<svg viewBox="0 0 '+W+' '+H+'" style="display:block;width:100%;min-width:520px;height:250px" preserveAspectRatio="xMidYMid meet">'+g.join('')+'</svg>';
}

function _sdEnsureCss(){ if(document.getElementById('sd-css'))return; var _st=document.createElement('style'); _st.id='sd-css'; _st.textContent=`
/* Map the names this screen uses onto the app's real theme tokens, so the teal
   accent, muted text and subtle fills resolve in BOTH light and dark themes
   (previously --accent/--muted/--bg-subtle were undefined → selected toggles,
   links and muted text rendered with no colour). */
.sd-wrap{--prev:#c08a2e;--accent:var(--primary,#0d9488);--muted:var(--text-muted,#64748b);--bg-subtle:color-mix(in srgb,var(--text,#0f172a) 7%,transparent)}
.sd-ctrls{display:flex;gap:10px 14px;flex-wrap:wrap;align-items:flex-end;margin:10px 0}
.sd-f{display:flex;flex-direction:column;gap:4px}
.sd-f label{font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--muted)}
.sd-tabs{display:inline-flex;background:var(--bg-subtle,#f1f5f4);border:1px solid var(--border);border-radius:10px;padding:3px;gap:2px}
.sd-tab{font:inherit;font-size:13px;font-weight:600;padding:6px 12px;border:0;border-radius:7px;background:transparent;color:var(--muted);cursor:pointer}
.sd-tab[aria-selected=true]{background:var(--surface,#fff);color:var(--accent);box-shadow:0 1px 3px rgba(0,0,0,.1)}
.sd-chips{display:flex;gap:6px;flex-wrap:wrap}
.sd-chip{font:inherit;font-size:12px;font-weight:600;padding:5px 10px;border-radius:999px;border:1px solid var(--border);background:var(--surface,#fff);color:var(--muted);cursor:pointer}
.sd-chip[aria-pressed=true]{background:var(--accent);color:#fff;border-color:var(--accent)}
.sd-ms{position:relative}
.sd-msbtn{font:inherit;font-size:13px;padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--surface,#fff);color:var(--text);cursor:pointer;display:flex;gap:10px;align-items:center;justify-content:space-between;min-width:180px;max-width:240px}
.sd-msbtn>span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sd-pop{position:absolute;z-index:30;top:calc(100% + 5px);left:0;width:300px;max-width:84vw;background:var(--surface,#fff);border:1px solid var(--border);border-radius:11px;box-shadow:0 8px 24px rgba(0,0,0,.18);padding:8px}
.sd-popsearch{width:100%;font:inherit;font-size:13px;padding:7px 9px;border:1px solid var(--border);border-radius:7px;background:var(--surface,#fff);color:var(--text);margin-bottom:6px}
.sd-popacts{display:flex;gap:8px;margin-bottom:6px}
.sd-popacts button{font:inherit;font-size:12px;font-weight:600;padding:4px 9px;border-radius:7px;border:1px solid var(--border);background:var(--bg-subtle,#f5f5f5);color:var(--accent);cursor:pointer}
.sd-pop-list{max-height:260px;overflow-y:auto;display:flex;flex-direction:column;gap:1px}
.sd-opt{font:inherit;font-size:13px;text-align:left;display:flex;gap:9px;align-items:center;padding:6px 8px;border:0;border-radius:6px;background:transparent;color:var(--text);cursor:pointer;width:100%}
.sd-opt:hover{background:var(--bg-subtle,#f5f5f5)}
.sd-box{flex:0 0 16px;width:16px;height:16px;border:1.5px solid var(--border);border-radius:4px;display:inline-flex;align-items:center;justify-content:center;font-size:11px;color:#fff;line-height:1}
.sd-opt[aria-pressed=true] .sd-box{background:var(--accent);border-color:var(--accent)}
.sd-popmore{font-size:12px;color:var(--muted);padding:7px 8px}
.sd-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:14px 0}
.sd-kpi{background:var(--surface,#fff);border:1px solid var(--border);border-radius:12px;padding:12px 14px}
.sd-kpi .l{font-size:11px;font-weight:600;color:var(--muted)} .sd-kpi .v{font-size:22px;font-weight:700;font-variant-numeric:tabular-nums;letter-spacing:-.02em}
.sd-kpi .s{font-size:12px;color:var(--muted)}
.sd-seg{display:inline-flex;border:1px solid var(--border);border-radius:9px;overflow:hidden;background:var(--bg-subtle)}
.sd-seg button{font:inherit;font-size:12px;font-weight:600;padding:7px 14px;border:0;background:transparent;color:var(--muted);cursor:pointer;transition:background .12s,color .12s}
.sd-seg button+button{border-left:1px solid var(--border)}
.sd-seg button:hover:not([aria-pressed=true]){color:var(--text)}
.sd-seg button[aria-pressed=true]{background:var(--accent);color:#fff;box-shadow:0 1px 2px rgba(0,0,0,.25)}
.sd-tbl{width:100%;border-collapse:collapse;min-width:640px;font-size:13px}
.sd-tbl th,.sd-tbl td{padding:8px 11px;text-align:right;white-space:nowrap}
.sd-tbl th:first-child,.sd-tbl td:first-child{text-align:left}
.sd-tbl thead th{font-size:11px;text-transform:uppercase;letter-spacing:.03em;color:var(--muted);border-bottom:1px solid var(--border)}
.sd-tbl tbody tr{border-bottom:1px solid var(--border)}
.sd-tbl tr.p{cursor:pointer} .sd-tbl tr.p:hover{background:var(--bg-subtle,#f5f5f5)}
.sd-tbl tr.sub td{background:var(--bg-subtle,#f5f5f5);font-size:12px}
.sd-tbl tr.sub .cl{padding-left:28px;cursor:pointer}
.sd-tbl tr.iv td{font-size:12px}
.sd-tbl tr.iv .no{padding-left:44px;font-variant-numeric:tabular-nums}
.sd-tbl tfoot td{border-top:2px solid var(--border);font-weight:700}
.sd-car{display:inline-block;width:13px;color:var(--muted)} .sd-tbl tr.open>.one .sd-car,.sd-tbl tr.open .cl .sd-car{transform:rotate(90deg);display:inline-block}
.sd-pill{font-size:11px;font-weight:700;padding:1px 7px;border-radius:999px;background:var(--bg-subtle,#eee);color:var(--muted)}
.sd-pill.dr{background:#f3e7cf;color:#8a5a12}
.sd-link{color:var(--accent);text-decoration:underline;cursor:pointer}
.sd-hit{background:#f3e7cf;border-radius:3px;padding:0 2px}
.sd-tnum{font-variant-numeric:tabular-nums}
.sd-note{font-size:12px;color:var(--muted);background:var(--bg-subtle,#f5f5f5);border:1px dashed var(--border);border-radius:9px;padding:7px 11px;margin:8px 0}
/* one consistent card + control system across all four views */
.sd-card{background:var(--surface,#fff);border:1px solid var(--border);border-radius:12px;margin:0 0 14px;overflow:hidden}
.sd-card-h{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 14px;border-bottom:1px solid var(--border)}
.sd-card-h h3{margin:0;font-size:14px;font-weight:700;letter-spacing:-.01em}
.sd-card-b{padding:12px 14px}
.sd-ctrls .sd-f{min-height:52px;justify-content:flex-end}
.sd-f.period{min-width:210px}
.sd-sel,.sd-in,.sd-dates input{font:inherit;font-size:13px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--surface,#fff);color:var(--text);height:38px}
.sd-sel,.sd-in{min-width:200px}
.sd-in{min-width:170px}
.sd-dates{display:flex;gap:8px}
.sd-dates input{min-width:0;flex:1}
.sd-static{font:inherit;font-size:13px;padding:0 12px;border:1px solid var(--border);border-radius:8px;background:var(--bg-subtle,#f5f5f5);color:var(--muted);min-width:200px;height:38px;display:flex;align-items:center}
.sd-msbtn{height:38px}
.sd-legend{font-size:12px;color:var(--muted);display:inline-flex;align-items:center;gap:6px}
.sd-swatch{display:inline-block;width:10px;height:10px;border-radius:2px}
/* Primary All-Sales / Gifting-Sales segment tabs + rules */
.sd-segbar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:12px 0 2px;border-bottom:2px solid var(--border)}
.sd-ptabs{display:inline-flex;gap:4px}
.sd-ptab{font:inherit;font-size:14px;font-weight:700;padding:9px 16px;border:0;border-bottom:3px solid transparent;margin-bottom:-2px;background:transparent;color:var(--muted);cursor:pointer}
.sd-ptab:hover{color:var(--text)}
.sd-ptab[aria-selected=true]{color:var(--accent);border-bottom-color:var(--accent)}
.sd-cfg{font:inherit;font-size:12px;font-weight:600;padding:5px 10px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--muted);cursor:pointer}
.sd-cfg:hover{color:var(--text);border-color:var(--border-mid,var(--border))}
.sd-giftnote{font-size:12.5px;color:var(--text);background:var(--bg-subtle);border:1px solid var(--border);border-radius:9px;padding:7px 11px;margin:8px 0 0}
.sd-linkbtn{font:inherit;font-size:12.5px;font-weight:600;border:0;background:transparent;color:var(--accent);text-decoration:underline;cursor:pointer;padding:0}
.sd-gc{min-width:min(460px,86vw)}
.sd-gcrow{display:flex;gap:8px;align-items:center;margin-bottom:8px}
.sd-gcrow .sd-gcfy{width:150px}
.sd-gcrow .sd-gcpre{flex:1;min-width:0}
.sd-gcrow input{font:inherit;font-size:13px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text)}
.sd-gcdel{font:inherit;font-size:14px;line-height:1;width:34px;height:34px;flex:0 0 34px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--danger);cursor:pointer}
`; document.head.appendChild(_st); }

// Explains why invoice sales may be hidden (the recurring "only credit notes" case):
// counts invoices by state so the cause is visible, with the fix.
function _sdDiagBanner(dg){
  if(!dg || !dg.excluded) return '';
  const draftNoE = Math.max(0, (dg.draft||0) - (dg.draft_einvoiced||0));
  const strong = dg.counted===0 && dg.total_invoices>0;
  const bg = strong ? '#fdeeee' : 'var(--bg-subtle,#f5f5f5)';
  const bd = strong ? '#f3b4b4' : 'var(--border)';
  const head = strong ? 'No invoice sales are being counted — only credit notes.' : `${dg.excluded} of ${dg.total_invoices} invoices are hidden.`;
  return `<div style="margin:10px 0 0;padding:10px 12px;border-radius:9px;border:1px solid ${bd};background:${bg};font-size:12.5px;line-height:1.5">
    <b>${head}</b> Sales counts invoices that aren't Void and aren't Draft (a Draft counts only once its Zoho e-invoice is generated).
    Hidden: ${draftNoE} draft not e-invoiced${dg.void?`, ${dg.void} void`:''}. Counted: ${dg.counted}. Credit notes: ${dg.credit_notes}.
    <br>To include them, in Zoho mark the invoices as <b>Sent</b> / generate their <b>e-invoice</b> (then Refresh) — or ask to <b>count drafts as sales</b>.
  </div>`;
}
function _sdPaint(main){
  const d=_SD.data||{months:{},clients:[],fys:[]};
  const fys=(d.fys||[]).slice().reverse();
  const cust=_SD.view==='custom', yr=_SD.view==='year';
  if(!_SD.from)_SD.from=(_SD.fy||+_sdCur().slice(0,4))+'-04-01';
  if(!_SD.to)_SD.to=_sdCur()+'-28';
  const tab=(id,l)=>`<button class="sd-tab" role="tab" aria-selected="${_SD.view===id}" ${dataAct('sdSetView',id)}>${h(l)}</button>`;
  const nSel=_SD.clients?_SD.clients.size:0, nAll=_SD.allClients.length;
  const clientLbl=(nSel===0)?'No clients':(nSel>=nAll?'All clients ('+nAll+')':nSel+' of '+nAll+' clients');
  const clientFilter=`<div class="sd-ms">
    <button class="sd-msbtn" ${dataAct('sdClientToggle')} aria-expanded="${!!_SD.clientPopOpen}"><span>${h(clientLbl)}</span><span style="color:var(--muted)">▾</span></button>
    ${_SD.clientPopOpen?`<div class="sd-pop" id="sd-pop">
      <input type="search" class="sd-popsearch" placeholder="Filter clients…" value="${h(_SD.clientQ||'')}" ${dataInputVal('sdClientSearch')}>
      <div class="sd-popacts"><button ${dataAct('sdAllClients')}>Select all</button><button ${dataAct('sdClearClients')}>Clear</button></div>
      <div class="sd-pop-list" id="sd-cl-list">${_sdClientListHtml()}</div>
    </div>`:''}
  </div>`;
  _sdEnsureCss();
  main.innerHTML=`<div class="sd-wrap">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
      <h2 style="margin:0">Sales <span style="font-size:12px;font-weight:500;color:var(--muted)">· from Zoho Books</span></h2>
      <div style="display:flex;gap:8px;align-items:center">
        <span style="font-size:12px;color:var(--muted)" id="sd-sync">${d.last_synced?('Synced '+h(String(d.last_synced).replace('T',' ').slice(0,16))):'Not synced yet'}</span>
        <button class="btn btn-secondary btn-sm" ${dataAct('sdBackfillTax')} title="Fetch each invoice's exact taxable value and GST from Zoho — fills the Before-tax / GST split the list sync can't provide. Safe to run anytime; resumes where it left off.">⟳ Fill tax split</button>
        <button class="btn btn-secondary btn-sm" ${dataAct('sdRefresh')}>↻ Refresh</button>
      </div>
    </div>
    <p style="font-size:12px;color:var(--muted);margin:2px 0 0">Super-admin only · counts by <b>invoice date</b> · ₹ INR · Void excluded · ${_SD.drafts==='final'?'drafts only when e-invoiced':'drafts included'}.${d.non_inr?(' <b style="color:var(--danger,#b43a2c)">'+d.non_inr+' non-INR invoice(s) present</b>'):''}</p>
    <div class="sd-segbar">
      <div class="sd-ptabs" role="tablist">
        <button class="sd-ptab" role="tab" aria-selected="${_SD.segment==='all'}" ${dataAct('sdSetSegment','all')}>All Sales</button>
        <button class="sd-ptab" role="tab" aria-selected="${_SD.segment==='gifting'}" ${dataAct('sdSetSegment','gifting')}>🎁 Gifting Sales</button>
      </div>
      <button class="sd-cfg" ${dataAct('sdGiftConfig')} title="Set which invoice-number prefixes count as gifting, per financial year">⚙ Gifting rules</button>
    </div>
    ${_SD.segment==='gifting'?`<p class="sd-giftnote">Gifting = invoices numbered ${_sdGiftRulesHtml()||'<b>(no rules set — add one)</b>'}. <button class="sd-linkbtn" ${dataAct('sdGiftConfig')}>Edit</button></p>`:''}
    ${_sdDiagBanner(d.diag)}
    <div class="sd-ctrls">
      <div class="sd-f"><label>View</label><div class="sd-tabs" role="tablist">${tab('month','Monthly')}${tab('quarter','Quarterly')}${tab('year','Yearly (FY)')}${tab('custom','Custom')}</div></div>
      <div class="sd-f period"><label>${cust?'Date range':(yr?'Scope':'Financial year (Apr–Mar)')}</label>
        ${yr?`<div class="sd-static">All financial years</div>`
          :cust?`<div class="sd-dates"><input type="date" value="${h(_SD.from)}" ${dataChangeVal('sdFrom')}><input type="date" value="${h(_SD.to)}" ${dataChangeVal('sdTo')}></div>`
          :`<select class="sd-sel" ${dataChangeVal('sdSetFy')}>${fys.map(s=>`<option value="${s}" ${s===_SD.fy?'selected':''}>${_sdFyLabel(s)}${s===Math.max.apply(null,d.fys||[s])?' (to date)':''}</option>`).join('')}</select>`}
      </div>
      <div class="sd-f"><label>Clients</label>${clientFilter}</div>
      <div class="sd-f"><label>Invoices</label>
        <span class="sd-seg"><button aria-pressed="${_SD.drafts==='all'}" ${dataAct('sdSetDrafts','all')} title="Count every invoice that isn't Void, drafts included">All (incl. drafts)</button><button aria-pressed="${_SD.drafts==='final'}" ${dataAct('sdSetDrafts','final')} title="Exclude drafts unless their e-invoice is generated">Exclude drafts</button></span></div>
      <div class="sd-f"><label>Search invoice</label><input type="search" class="sd-in" placeholder="INV number…" value="${h(_SD.q)}" ${dataInputVal('sdSearch')}></div>
    </div>
    <div class="sd-kpis" id="sd-kpis"></div>
    <div class="sd-card"><div class="sd-card-h"><h3 id="sd-ct">Net sales</h3>
      <span style="display:flex;gap:14px;align-items:center;flex-wrap:wrap"><span class="sd-legend"><span class="sd-swatch" style="background:var(--accent)"></span> This FY <span class="sd-swatch" style="background:var(--prev)"></span> Prev FY</span>
      <span class="sd-seg"><button aria-pressed="${_SD.basis==='before'}" ${dataAct('sdBasis','before')}>Before tax</button><button aria-pressed="${_SD.basis==='with'}" ${dataAct('sdBasis','with')}>With tax</button></span></span></div>
      <div class="sd-card-b" style="overflow-x:auto" id="sd-chart"></div></div>
    <div id="sd-search"></div>
    <div class="sd-card"><div class="sd-card-h"><h3 id="sd-tt">Breakdown</h3><span style="font-size:12px;color:var(--muted)">Click a period → clients → invoices</span></div>
      <div style="overflow-x:auto" id="sd-table"></div></div>
    <p style="font-size:12px;color:var(--muted);margin-top:12px">Future months show empty, not zero. Figures are from Zoho Books; this page never computes sales from orders or DCs.</p>
  </div>`;
  _sdKpis(); _sdChartPaint(); _sdSearch(); _sdTable();
}
function _sdKpis(){
  const host=document.getElementById('sd-kpis'); if(!host)return;
  const ps=_sdPeriods().filter(p=>!p.future);
  let cur={total:0,gst:0,cn:0,invoices:0},prev={total:0,gst:0,cn:0};
  ps.forEach(p=>{ const a=_sdAgg(p.refs); cur.total+=a.total;cur.gst+=a.gst;cur.cn+=a.cn;cur.invoices+=a.invoices;
    const b=_sdAgg(p.prev||[]); prev.total+=b.total;prev.gst+=b.gst;prev.cn+=b.cn; });
  const gross=cur.total, netB=(cur.total-cur.gst)-cur.cn, netW=cur.total-cur.cn, pNetB=(prev.total-prev.gst)-prev.cn;
  const scope=_SD.view==='year'?'all FYs':(_SD.view==='custom'?'selected range':_sdFyLabel(_SD.fy));
  const tiles=[
    {l:'Amount (with tax)',v:_sdShort(gross),s:'gross invoiced '+scope},
    {l:'Net sales (before tax)',v:_sdShort(netB),s:_sdDelta(netB,pNetB)+' '+scope},
    {l:'GST',v:_sdShort(cur.gst),s:cur.gst?'output tax':'not itemised'},
    {l:'Net sales (with tax)',v:_sdShort(netW),s:'after credit notes'},
    {l:'Invoices',v:cur.invoices.toLocaleString('en-IN'),s:(_SD.clients?_SD.clients.size:0)+' of '+_SD.allClients.length+' clients'},
    {l:'Credit notes',v:_sdShort(cur.cn),s:cur.cn?'netted off':'none'},
  ];
  host.innerHTML=tiles.map(t=>`<div class="sd-kpi"><div class="l">${h(t.l)}</div><div class="v sd-tnum">${t.v}</div><div class="s">${t.s}</div></div>`).join('');
}
function _sdChartPaint(){ const el=document.getElementById('sd-chart'); if(el)el.innerHTML=_sdChartSvg();
  const ct=document.getElementById('sd-ct'); if(ct)ct.textContent=_SD.view==='year'?'Net sales by financial year':(_SD.view==='quarter'?'Net sales by quarter — '+_sdFyLabel(_SD.fy):(_SD.view==='custom'?'Net sales — custom range':'Net sales by month — '+_sdFyLabel(_SD.fy)));
  const tt=document.getElementById('sd-tt'); if(tt)tt.textContent=(_SD.view==='year'?'Yearly':_SD.view==='quarter'?'Quarterly':_SD.view==='custom'?'Custom range':'Monthly')+' breakdown';
}
function _sdHl(txt){ if(!_SD.q)return h(txt); const i=txt.toLowerCase().indexOf(_SD.q.toLowerCase()); if(i<0)return h(txt);
  return h(txt.slice(0,i))+'<span class="sd-hit">'+h(txt.slice(i,i+_SD.q.length))+'</span>'+h(txt.slice(i+_SD.q.length)); }
function _sdTable(){
  const host=document.getElementById('sd-table'); if(!host)return;
  const ps=_sdPeriods(); const rows=[]; let tot={invoices:0,gross:0,gst:0,cn:0,net:0};
  const netLbl=_SD.basis==='before'?'Net (before tax)':'Net (with tax)';
  ps.forEach(p=>{ const a=_sdAgg(p.refs); const net=_sdVal(a); const prevNet=p.prev&&p.prev.length?_sdVal(_sdAgg(p.prev)):null;
    if(!p.future){tot.invoices+=a.invoices;tot.gross+=a.gross;tot.gst+=a.gst;tot.cn+=a.cn;tot.net+=net;}
    const op=_SD.open.has(p.key);
    rows.push('<tr class="p '+(op?'open':'')+'" style="'+(p.future?'color:var(--muted)':'')+'" '+dataAct('sdToggleRow',p.key,p.from,p.to)+'><td class="one"><span class="sd-car">▸</span> '+h(p.label)+(p.partial?' <span style="color:var(--muted)">(to date)</span>':'')+'</td>'+
      '<td class="sd-tnum">'+(p.future?'—':a.invoices)+'</td>'+
      '<td class="sd-tnum" style="font-weight:700">'+(p.future?'—':_sdINR(a.gross))+'</td>'+
      '<td class="sd-tnum">'+(p.future?'—':_sdINR(net))+'</td>'+
      '<td class="sd-tnum">'+(p.future?'—':(a.gst?_sdINR(a.gst):'—'))+'</td>'+
      '<td class="sd-tnum">'+(p.future?'—':(a.cn?_sdINR(a.cn):'—'))+'</td>'+
      '<td class="sd-tnum">'+(p.future?'—':_sdDelta(net,prevNet))+'</td></tr>');
    if(op&&!p.future){
      const bk=_SD.cache['b|'+p.from+'|'+p.to];
      if(!bk){ rows.push('<tr class="sub"><td colspan="7" style="padding-left:28px;color:var(--muted)">Loading clients…</td></tr>'); }
      else bk.forEach(cr=>{ const ck=p.key+'|'+cr.id; const co=_SD.openCl.has(ck); const net=_sdRowNet(cr);
        rows.push('<tr class="sub '+(co?'open':'')+'"><td class="cl" '+dataAct('sdToggleCl',ck,p.from,p.to,cr.id)+'><span class="sd-car">▸</span> '+h(cr.name)+'</td>'+
          '<td class="sd-tnum">'+cr.invoices+'</td><td class="sd-tnum" style="font-weight:700">'+_sdINR(cr.total)+'</td><td class="sd-tnum">'+_sdINR(net)+'</td><td class="sd-tnum">'+(cr.gst?_sdINR(cr.gst):'—')+'</td><td class="sd-tnum">'+(cr.credit_notes?_sdINR(cr.credit_notes):'—')+'</td><td></td></tr>');
        if(co){ const iv=_SD.cache['i|'+p.from+'|'+p.to+'|'+cr.id];
          if(!iv){ rows.push('<tr class="iv"><td colspan="7" style="padding-left:44px;color:var(--muted)">Loading invoices…</td></tr>'); }
          else if(!iv.length){ rows.push('<tr class="iv"><td colspan="7" style="padding-left:44px;color:var(--muted)">No invoices.</td></tr>'); }
          else iv.forEach(x=>{ const draft=String(x.status||'').toLowerCase()==='draft';
            rows.push('<tr class="iv"><td class="no"><span class="sd-link" title="Opens in Zoho">'+_sdHl(String(x.number||''))+'</span> '+(draft?'<span class="sd-pill dr">Draft</span>':'')+'</td>'+
              '<td class="sd-tnum">'+h(x.date)+'</td><td class="sd-tnum" style="font-weight:700">'+_sdINR(x.total)+'</td><td class="sd-tnum">'+_sdINR(_sdRowNet(x))+'</td><td class="sd-tnum">'+(x.gst?_sdINR(x.gst):'—')+'</td><td>—</td><td></td></tr>'); });
        }
      });
    }
  });
  host.innerHTML='<table class="sd-tbl"><thead><tr><th>Period</th><th>Invoices</th><th>Amount (with tax)</th><th>'+netLbl+'</th><th>GST</th><th>Credit notes</th><th>Δ vs prev yr</th></tr></thead><tbody>'+rows.join('')+
    '</tbody><tfoot><tr><td>Total</td><td class="sd-tnum">'+tot.invoices+'</td><td class="sd-tnum">'+_sdINR(tot.gross)+'</td><td class="sd-tnum">'+_sdINR(tot.net)+'</td><td class="sd-tnum">'+(tot.gst?_sdINR(tot.gst):'—')+'</td><td class="sd-tnum">'+(tot.cn?_sdINR(tot.cn):'—')+'</td><td></td></tr></tfoot></table>';
}
function _sdSearch(){
  const host=document.getElementById('sd-search'); if(!host)return;
  if(!_SD.q){ host.innerHTML=''; return; }
  const key='s|'+_SD.q; const hits=_SD.cache[key];
  if(hits===undefined){ host.innerHTML='<div class="sd-note">Searching…</div>'; return; }
  const body=hits.length?('<div style="overflow-x:auto"><table class="sd-tbl"><thead><tr><th>Invoice</th><th>Client</th><th>Date</th><th>Amount (with tax)</th><th>Net (before tax)</th><th>GST</th></tr></thead><tbody>'+
    hits.map(x=>'<tr><td><span class="sd-link">'+_sdHl(String(x.number||''))+'</span></td><td style="text-align:left">'+h(x.client_name||'')+'</td><td class="sd-tnum">'+h(x.date)+'</td><td class="sd-tnum" style="font-weight:700">'+_sdINR(x.total)+'</td><td class="sd-tnum">'+_sdINR(Math.max(0,(x.total||0)-(x.gst||0)))+'</td><td class="sd-tnum">'+(x.gst?_sdINR(x.gst):'—')+'</td></tr>').join('')+'</tbody></table></div>'):'<div class="sd-note">No invoices match “'+h(_SD.q)+'”.</div>';
  host.innerHTML='<div class="sd-card"><div class="sd-card-h"><h3>Search results'+(hits.length?' ('+hits.length+')':'')+'</h3><span style="font-size:12px;color:var(--muted)">current client filter</span></div>'+body+'</div>';
}
function _sdClientListHtml(){
  const q=(_SD.clientQ||'').toLowerCase();
  let list=_SD.allClients; if(q) list=list.filter(c=>String(c.name||'').toLowerCase().includes(q));
  const cap=list.slice(0,300);
  const sel=_SD.clients||new Set();
  const rows=cap.map(c=>`<button class="sd-opt" aria-pressed="${sel.has(c.id)}" ${dataAct('sdToggleClient',c.id)}><span class="sd-box">${sel.has(c.id)?'✓':''}</span>${h(c.name)}</button>`).join('');
  const more=list.length>cap.length?`<div class="sd-popmore">${list.length-cap.length} more — type to filter</div>`:'';
  const none=list.length===0?'<div class="sd-popmore">No client matches.</div>':'';
  return rows+more+none;
}
function _sdBindOutside(){ if(_SD._outside)return; _SD._outside=true;
  document.addEventListener('click',function(e){ if(_SD.clientPopOpen && !(e.target.closest&&e.target.closest('.sd-ms'))){ _SD.clientPopOpen=false; const p=document.getElementById('sd-pop'); if(p)p.remove(); const b=document.querySelector('.sd-msbtn'); if(b)b.setAttribute('aria-expanded','false'); } },true); }
// ── handlers ──
function sdClientToggle(){ _SD.clientPopOpen=!_SD.clientPopOpen; _sdRerender(); _sdBindOutside(); }
function sdClientSearch(v){ _SD.clientQ=v; const el=document.getElementById('sd-cl-list'); if(el)el.innerHTML=_sdClientListHtml(); }
async function sdClearClients(){ _SD.clients=new Set(); _SD.open.clear(); _SD.openCl.clear(); await _sdFetch(); _sdRerender(); }
function sdSetView(v){ _SD.view=v; _SD.open.clear(); _SD.openCl.clear(); _sdRerender(); }
function sdSetFy(v){ _SD.fy=+v; _SD.open.clear(); _SD.openCl.clear(); _sdRerender(); }
function sdBasis(b){ _SD.basis=b; _sdRerender(); }
async function sdSetDrafts(m){ if(_SD.drafts===m)return; _SD.drafts=m; _SD.open.clear(); _SD.openCl.clear(); _SD.cache={}; _SD.data=null; await _sdFetch(); _sdRerender(); }
async function sdSetSegment(s){ if(_SD.segment===s)return; _SD.segment=s; _SD.open.clear(); _SD.openCl.clear(); _SD.cache={}; _SD.data=null; await _sdFetch(); _sdRerender(); }
// Human-readable "prefix in FY20xx-yy" list for the configured gifting rules.
function _sdGiftRulesHtml(){ const p=_SD.giftPrefixes||{}; const es=Object.keys(p).sort();
  if(!es.length) return ''; return es.map(fy=>'<b>'+h(p[fy])+'</b>…  in '+h(_sdFyLabel(+fy))).join(', '); }
function sdGiftConfig(){
  const p=_SD.giftPrefixes||{}; const rows=Object.keys(p).sort();
  const rowHtml=(fy,pre)=>`<div class="sd-gcrow"><input type="number" class="sd-gcfy" placeholder="FY start yr (e.g. 2026)" value="${h(String(fy||''))}"><input type="text" class="sd-gcpre" placeholder="Invoice prefix (e.g. 426G-)" value="${h(String(pre||''))}"><button type="button" class="sd-gcdel" ${dataActEl('sdGiftRowDel')}>✕</button></div>`;
  const body=`<div class="sd-gc">
    <p style="font-size:13px;color:var(--muted);margin:0 0 10px">An invoice counts as <b>gifting</b> when its number starts with the prefix set for the financial year (Apr–Mar) its date falls in. Add a row per year so the prefix can change year on year.</p>
    <div id="sd-gc-rows">${(rows.length?rows:['']).map(fy=>rowHtml(fy, rows.length?p[fy]:'')).join('')}</div>
    <button type="button" class="btn btn-secondary btn-sm" ${dataAct('sdGiftRowAdd')} style="margin-top:8px">+ Add year</button>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px">
      <button type="button" class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
      <button type="button" class="btn btn-primary" ${dataAct('sdGiftConfigSave')}>Save rules</button>
    </div></div>`;
  openModal('Gifting sales rules', body);
}
function sdGiftRowAdd(){ const host=document.getElementById('sd-gc-rows'); if(!host)return;
  const div=document.createElement('div'); div.className='sd-gcrow';
  div.innerHTML='<input type="number" class="sd-gcfy" placeholder="FY start yr (e.g. 2026)"><input type="text" class="sd-gcpre" placeholder="Invoice prefix (e.g. 426G-)"><button type="button" class="sd-gcdel" '+dataActEl('sdGiftRowDel')+'>✕</button>';
  host.appendChild(div); }
function sdGiftRowDel(el){ const r=el&&el.closest&&el.closest('.sd-gcrow'); if(r)r.remove(); }
async function sdGiftConfigSave(){
  const prefixes={};
  document.querySelectorAll('#sd-gc-rows .sd-gcrow').forEach(row=>{
    const fy=(row.querySelector('.sd-gcfy')||{}).value||''; const pre=((row.querySelector('.sd-gcpre')||{}).value||'').trim();
    if(/^\d{4}$/.test(fy.trim()) && /^[A-Za-z0-9/-]{1,24}$/.test(pre)) prefixes[fy.trim()]=pre;
  });
  const r=await api('/analytics/sales/gifting-config',{method:'POST',body:JSON.stringify({prefixes})});
  if(r&&r.ok){ _SD.giftPrefixes=r.prefixes||{}; closeModal(); showToast('Gifting rules saved'); _SD.cache={}; _SD.data=null; await _sdFetch(); _sdRerender(); }
  else showToast('Could not save gifting rules');
}
function sdFrom(v){ _SD.from=v; _SD.open.clear(); _sdRerender(); }
function sdTo(v){ _SD.to=v; _SD.open.clear(); _sdRerender(); }
async function sdAllClients(){ _SD.clients=new Set(_SD.allClients.map(c=>c.id)); _SD.open.clear();_SD.openCl.clear(); await _sdFetch(); _sdRerender(); }
async function sdToggleClient(id){ if(!_SD.clients)_SD.clients=new Set(); if(_SD.clients.has(id))_SD.clients.delete(id); else _SD.clients.add(id);
  _SD.open.clear();_SD.openCl.clear(); await _sdFetch(); _sdRerender(); }
let _sdQT=null;
function sdSearch(v){ _SD.q=(v||'').trim(); if(_sdQT)clearTimeout(_sdQT);
  _sdQT=setTimeout(async()=>{ if(_SD.q){ const key='s|'+_SD.q; if(_SD.cache[key]===undefined){ _SD.cache[key]=undefined; _sdSearch();
    const csv=_sdClientsCsv(); const r=await api('/analytics/sales/details/invoices?from=0000&to=9999&'+_sdDraftsQS()+'&q='+encodeURIComponent(_SD.q)+(csv&&csv!=='__none__'?'&clients='+encodeURIComponent(csv):'')); _SD.cache[key]=(r&&r.invoices)||[]; } }
    _sdSearch(); _sdTable(); },300); }
async function sdRefresh(){ showToast('Refreshing from Zoho Books…'); _SD.data=null; await _sdFetch(); _sdRerender(); }
// Loop the server-side stepper (40 invoices/call) until the tax split is filled.
async function sdBackfillTax(){
  showToast('Fetching tax split from Zoho…'); let total=0;
  for(let i=0;i<300;i++){
    const r=await api('/finance/books/backfill-tax',{method:'POST',body:'{}'});
    if(!r) return; // api() already surfaced the error
    if(r.status==='not_configured'){ showToast('Zoho Books is not connected'); return; }
    total+=r.updated||0;
    if(r.status==='error'){ showToast('Stopped after '+total+' — '+((r.errors&&r.errors[0])||'error')); break; }
    if((r.scanned||0)===0 || (r.remaining||0)<=0) break;
    showToast('Tax split… '+total+' filled, '+r.remaining+' to go');
  }
  showToast('Tax split filled for '+total+' invoice(s)');
  _SD.data=null; await _sdFetch(); _sdRerender();
}
async function sdToggleRow(key,from,to){ if(_SD.open.has(key)){_SD.open.delete(key);_sdTable();return;} _SD.open.add(key); _sdTable();
  const ck='b|'+from+'|'+to; if(_SD.cache[ck]===undefined){ const csv=_sdClientsCsv(); const r=await api('/analytics/sales/details/breakdown?from='+from+'&to='+to+'&'+_sdDraftsQS()+(csv&&csv!=='__none__'?'&clients='+encodeURIComponent(csv):'')); _SD.cache[ck]=(r&&r.clients)||[]; _sdTable(); } }
async function sdToggleCl(ck,from,to,cid){ if(_SD.openCl.has(ck)){_SD.openCl.delete(ck);_sdTable();return;} _SD.openCl.add(ck); _sdTable();
  const ik='i|'+from+'|'+to+'|'+cid; if(_SD.cache[ik]===undefined){ const r=await api('/analytics/sales/details/invoices?from='+from+'&to='+to+'&'+_sdDraftsQS()+'&client_id='+encodeURIComponent(cid)); _SD.cache[ik]=(r&&r.invoices)||[]; _sdTable(); } }
