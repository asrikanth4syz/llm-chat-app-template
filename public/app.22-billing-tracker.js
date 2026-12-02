// Billing & Invoice Tracker (core) — a tab inside the Billing page. Records
// externally-issued invoices against unbilled delivery challans and tracks
// preparation → submission. Backend: /api/billing/*. Finance/Ops only.

const BT_FREQ = ['Monthly', 'Fortnightly', 'Weekly'];
// Invoice category types (billing categories).
const BT_CATEGORIES = ['Pantry', 'Newspaper', 'Milk', 'HK', 'Stationary', 'Gifting', 'Other'];
// Compact per-channel submission summary for the register, e.g. "Email ✓ · Portal ⌛".
function btSubProcess(i) {
  if (i.status !== 'Recorded') return '—';
  const p = [];
  if (Number(i.req_email)) p.push('Email ' + (i.email_date ? '✓' : '⌛'));
  if (Number(i.req_portal)) p.push('Portal ' + (i.portal_date ? '✓' : '⌛'));
  if (Number(i.req_hardcopy)) p.push('Hard copy ' + (i.hardcopy_date ? '✓' : '⌛'));
  return p.length ? p.join(' · ') : '—';
}

function btInjectCss() {
  if (APP._bt && APP._bt._css) return; if (APP._bt) APP._bt._css = true;
  const s = document.createElement('style');
  s.textContent = `
  .btdrawer-scrim{position:fixed;inset:0;background:rgba(10,16,30,.45);opacity:0;pointer-events:none;transition:opacity .15s;z-index:1200}
  .btdrawer-scrim.on{opacity:1;pointer-events:auto}
  .btdrawer{position:fixed;top:0;right:0;bottom:0;width:min(560px,100%);background:var(--surface);border-left:1px solid var(--border);transform:translateX(100%);transition:transform .18s;z-index:1201;display:flex;flex-direction:column;box-shadow:-8px 0 28px rgba(0,0,0,.18)}
  .btdrawer.on{transform:none}
  .btdrawer .hd{padding:14px 16px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:flex-start;gap:10px}
  .btdrawer .tabs2{display:flex;gap:4px;padding:8px 12px;border-bottom:1px solid var(--border);overflow-x:auto}
  .btdrawer .tabs2 button{border:0;background:none;padding:7px 11px;border-radius:7px;font-size:.82rem;font-weight:600;color:var(--text-muted);cursor:pointer;white-space:nowrap}
  .btdrawer .tabs2 button.on{background:var(--navy);color:#fff}
  .btdrawer .in{padding:16px;overflow:auto;flex:1}
  .btreg th{position:sticky;top:0;background:var(--surface);z-index:1;cursor:pointer;white-space:nowrap;user-select:none}
  .btreg th .ar{font-size:.6rem;color:var(--text-muted)}
  .btreg td{white-space:nowrap}
  .btreg tbody tr:hover{background:var(--bg,var(--surface-2))}
  .bttw{border-collapse:separate;border-spacing:0;width:100%;font-size:.83rem}
  .bttw th,.bttw td{padding:8px 10px;text-align:right;white-space:nowrap;border-bottom:1px solid var(--border)}
  .bttw thead th{position:sticky;top:0;background:var(--surface-2,var(--bg));z-index:3;font-size:.68rem;text-transform:uppercase;letter-spacing:.03em;color:var(--text-muted);font-weight:700}
  .bttw th.l,.bttw td.l{text-align:left}
  .bttw th.fz,.bttw td.fz{position:sticky;left:0;z-index:2;background:var(--surface)}
  .bttw thead th.fz{z-index:4;background:var(--surface-2,var(--bg))}
  .bttw tbody tr.cli{cursor:pointer}
  .bttw tbody tr.cli:hover td,.bttw tbody tr.cli:hover td.fz{background:var(--bg,var(--surface-2))}
  .bttw tr.cat td{background:var(--bg,var(--surface-2));font-size:.8rem}
  .bttw tr.cat td.catn{padding-left:30px;color:var(--text-muted)}
  .bttw tfoot td{position:sticky;bottom:0;background:var(--surface-2,var(--bg));font-weight:800;border-top:2px solid var(--border)}
  .bttw .tw-num.clk{cursor:pointer} .bttw .tw-num.clk:hover{color:var(--navy);text-decoration:underline}
  .bttw .zero{color:var(--text-muted)}
  .bttw .twirl{display:inline-block;width:14px;color:var(--text-muted);transition:transform .15s}
  .bttw tr.on .twirl{transform:rotate(90deg)}
  .tw-prog{display:flex;gap:6px;align-items:center;justify-content:flex-end}
  .tw-prog .tk{width:52px;height:6px;border-radius:9px;background:var(--border);overflow:hidden}
  .tw-prog .fl{height:100%;background:var(--navy)} .tw-prog.ok .fl{background:var(--success)} .tw-prog.bad .fl{background:var(--danger)}
  @media (max-width:560px){ .btdrawer{width:100%} }
  `;
  document.head.appendChild(s);
}
async function renderBillingTracker(el) {
  APP._bt = APP._bt || { tab: 'tower', clientId: '', periodId: '', sel: {} };
  btInjectCss();
  APP._bt.el = el;
  el.innerHTML = `<div class="u-muted" style="padding:16px">Loading…</div>`;
  if (!APP._bt.clients) {
    APP._bt.clients = ((await api('/clients').catch(() => [])) || []).filter(c => c.active !== 0)
      .map(c => ({ id: c.id, name: c.display_name || c.name })).sort((a, b) => a.name.localeCompare(b.name));
    APP._bt.users = ((await api('/users').catch(() => [])) || [])
      .filter(u => u.active !== 0 && ['super_admin', 'ops_admin', 'finance_admin'].includes(u.role))
      .map(u => ({ id: u.id, name: u.name }));
  }
  btRender();
}

function btSubtab(id, label) {
  return `<button type="button" class="tab-btn${APP._bt.tab === id ? ' active' : ''}" ${dataAct('btGo', id)}>${label}</button>`;
}
function btRender() {
  const el = APP._bt.el; if (!el) return;
  el.innerHTML = `
    <div class="tabs" style="margin-bottom:14px">
      ${btSubtab('tower', 'Control Tower')}
      ${btSubtab('owners', 'Owner Performance')}
      ${btSubtab('closure', 'Monthly Closure')}
      ${btSubtab('overview', 'Overview')}
      ${btSubtab('mytasks', 'My Tasks')}
      ${btSubtab('tobill', 'To Be Billed')}
      ${btSubtab('invoices', 'Invoices')}
      ${btSubtab('rules', 'Billing Rules')}
      ${btSubtab('reports', 'Reports')}
    </div>
    <div id="bt-body"><div class="u-muted" style="padding:16px">Loading…</div></div>`;
  btBody();
}
function btGo(tab) { APP._bt.tab = tab; btRender(); }

async function btBody() {
  const body = document.getElementById('bt-body'); if (!body) return;
  if (APP._bt.tab === 'tower') return btTower(body);
  if (APP._bt.tab === 'owners') return btOwners(body);
  if (APP._bt.tab === 'closure') return btClosure(body);
  if (APP._bt.tab === 'overview') return btOverview(body);
  if (APP._bt.tab === 'mytasks') return btMyTasks(body);
  if (APP._bt.tab === 'tobill') return btToBill(body);
  if (APP._bt.tab === 'invoices') return btInvoices(body);
  if (APP._bt.tab === 'rules') return btRules(body);
  if (APP._bt.tab === 'reports') return btReports(body);
}
// Billing write access (Super Admin / Accounts Manager / Accounts User / Operations).
// ops_manager is read-only (Management). Backend enforces this too.
function btCanWrite() { return ['super_admin', 'finance_admin', 'ops_admin'].includes(APP.user?.role); }
function btIsManager() { return ['super_admin', 'finance_admin'].includes(APP.user?.role); }

async function btMyTasks(body) {
  const r = await api('/billing/my-tasks'); if (!r) return;
  const c = r.counts || {};
  const groups = [
    { key: 'overdue', title: 'Overdue', accent: 'var(--danger)' },
    { key: 'due_today', title: 'Due today', accent: '#B5731A' },
    { key: 'upcoming', title: 'Upcoming', accent: 'var(--navy)' },
    { key: 'completed', title: 'Completed', accent: 'var(--success)' },
  ];
  const byBucket = { overdue: [], due_today: [], upcoming: [], completed: [] };
  (r.tasks || []).forEach(t => { (byBucket[t.bucket] || byBucket.upcoming).push(t); });
  const row = t => `<tr>
    <td><b>${clientLabel(t.client_name, t.client_display_name)}</b>${t.category ? ` <span class="badge" style="font-size:.6rem;background:var(--bg);border:1px solid var(--border)">${h(t.category)}</span>` : ''}${t.cycle_label ? `<div class="u-subtiny">${h(t.cycle_label)}</div>` : ''}</td>
    <td><span class="badge" style="background:var(--bg);border:1px solid var(--border);font-size:.66rem">${h(t.lifecycle || t.status)}</span></td>
    <td><b>${h(t.next_action)}</b></td>
    <td>${t.deadline ? fmtDate(t.deadline) : '—'}<div class="u-subtiny">${t.deadline_kind === 'submission' ? 'submission' : 'invoice'}${t.bucket === 'overdue' ? ` · ${t.overdue_days}d late` : ''}</div></td>
    <td class="u-right">${t.total_amount != null ? fmt(t.total_amount) : fmt(t.allocated_value)}</td>
    <td><button class="btn btn-sm btn-secondary" ${dataAct('btOpen', t.id)}>Open</button></td>
  </tr>`;
  body.innerHTML = `
    <div class="tile-grid" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr));margin-bottom:16px">
      ${tileHtml({ label: 'Overdue', value: c.overdue || 0, accent: c.overdue ? 'var(--danger)' : 'var(--success)' })}
      ${tileHtml({ label: 'Due today', value: c.due_today || 0, accent: c.due_today ? '#B5731A' : 'var(--text-muted)' })}
      ${tileHtml({ label: 'Upcoming', value: c.upcoming || 0, accent: 'var(--navy)' })}
      ${tileHtml({ label: 'Completed', value: c.completed || 0, accent: 'var(--success)' })}
    </div>
    ${(r.tasks || []).length ? groups.map(g => byBucket[g.key].length ? `
      <div class="card" style="margin-bottom:12px"><div class="card-header"><span style="color:${g.accent}">${g.title} (${byBucket[g.key].length})</span></div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Client / period</th><th>Stage</th><th>Next action</th><th>Target</th><th class="u-right">Amount</th><th></th></tr></thead>
        <tbody>${byBucket[g.key].map(row).join('')}</tbody></table></div></div>` : '').join('')
      : '<div class="card"><p class="u-muted" style="margin:0">No billing tasks assigned to you. Tasks appear here once rules generate them or a manager assigns one.</p></div>'}`;
}

async function btGenerate() {
  const r = await api('/billing/generate', { method: 'POST', body: '{}' });
  if (!r) return;
  showToast(`Generated ${r.cyclesCreated} cycle${r.cyclesCreated === 1 ? '' : 's'} and ${r.tasksCreated} task${r.tasksCreated === 1 ? '' : 's'}.`);
  btRender();
}

// ── Control Tower (PRD v1.2, slice 1) ────────────────────────────────────────
function btUomTip(byUom) {
  if (!byUom || typeof byUom !== 'object') return '';
  const parts = Object.keys(byUom).map(u => `${u}: ${byUom[u]}`);
  return parts.length ? parts.join(' · ') : '';
}
function btMonthLabel(m) {
  if (!m || !/^\d{4}-\d{2}$/.test(m)) return m || '—';
  const d = new Date(m + '-01T00:00:00Z');
  return d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}
function btTowerState() { APP._bt.tower = APP._bt.tower || { month: '', location: '', status: '', owner: '', expanded: {}, allExpanded: false }; return APP._bt.tower; }
function btTowerCols() {
  const n = (k, crit) => i => btTwNum(i[k], crit, i.client_name);
  const m = k => i => btTwMoney(i[k], i.client_name);
  return [
    { k: 'company', label: 'Company', always: 1, fz: 1, l: 1 },
    { k: 'tasks', label: 'Tasks', def: 1, get: n('tasks') },
    { k: 'tobill', label: 'To bill', def: 1, get: n('tobill') },
    { k: 'invoiced', label: 'Invoiced', def: 1, get: n('invoiced') },
    { k: 'tosubmit', label: 'To submit', def: 1, get: n('tosubmit') },
    { k: 'submitted', label: 'Submitted', def: 1, get: n('submitted') },
    { k: 'overdue', label: 'Overdue', def: 1, get: n('overdue', 1) },
    { k: 'unbilled_value', label: 'Unbilled value', def: 1, get: m('unbilled_value') },
    { k: 'prev_outstanding_value', label: 'Prev. outstanding', def: 1, get: m('prev_outstanding_value') },
    { k: 'invoiced_value', label: 'Invoiced value', def: 0, get: m('invoiced_value') },
    { k: 'unbilled_line_count', label: 'Unbilled lines', def: 0, get: i => `<span class="tw-num">${Number(i.unbilled_line_count) || 0}</span>` },
    { k: 'unbilled_qty', label: 'Unbilled qty', def: 0, get: i => `<span class="tw-num" title="${h(btUomTip(i.unbilled_qty_by_uom))}">${Number(i.unbilled_qty) || 0}</span>` },
    { k: 'billing_pct', label: 'Billing %', def: 0, get: i => `<span class="tw-num">${i.billing_pct}%</span>` },
    { k: 'submission_pct', label: 'Submission %', def: 0, get: i => `<span class="tw-num">${i.submission_pct}%</span>` },
    { k: 'progress', label: 'Progress', def: 1, special: 'progress' },
    { k: 'status', label: 'Status', def: 1, special: 'status' },
    { k: 'closure_status', label: 'Closure', def: 1, special: 'closure' },
  ];
}
function btClosureBadge(s) {
  const map = { closed: ['Closed', 'var(--success)'], exception: ['Exception', 'var(--danger)'], open: ['Open', 'var(--text-muted)'] };
  const [l, c] = map[s] || map.open;
  return `<span class="badge" style="background:var(--bg);border:1px solid var(--border);color:${c};font-size:.66rem">${l}</span>`;
}
function btMonthShort(m) {
  if (!m || !/^\d{4}-\d{2}$/.test(m)) return m || '';
  const d = new Date(m + '-01T00:00:00Z');
  return d.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }) + " '" + m.slice(2, 4);
}
function btTowerVisible() {
  const cols = btTowerCols();
  let stored = null; try { stored = JSON.parse(localStorage.getItem('bt.tower.cols') || 'null'); } catch (e) {}
  if (!stored || !Array.isArray(stored)) return cols.filter(c => c.always || c.def);
  return cols.filter(c => c.always || stored.includes(c.k));
}
function btTwNum(v, crit, name) {
  v = Number(v) || 0;
  if (v === 0) return '<span class="zero">0</span>';
  return `<span class="tw-num clk"${crit ? ' style="color:var(--danger);font-weight:700"' : ''} ${dataAct('btTowerDrill', name)}>${v}</span>`;
}
function btTwMoney(v, name) {
  v = Number(v) || 0;
  return v ? `<span class="tw-num clk" ${dataAct('btTowerDrill', name)}>${fmt(v)}</span>` : `<span class="zero">${fmt(0)}</span>`;
}
async function btTower(body) {
  const st = btTowerState();
  const qs = new URLSearchParams();
  if (st.month) qs.set('month', st.month);
  if (st.location) qs.set('location', st.location);
  if (st.owner) qs.set('owner', st.owner);
  body.innerHTML = `<div class="u-muted" style="padding:16px">Loading…</div>`;
  const r = await api('/billing/control-tower' + (qs.toString() ? '?' + qs : '')); if (!r) return;
  APP._bt.towerData = r;
  if (!st.month) st.month = r.month;
  btTowerRender(body);
}
function btTowerRender(body) {
  body = body || document.getElementById('bt-body'); if (!body) return;
  const st = btTowerState(), r = APP._bt.towerData || { rows: [], totals: {}, months: [], locations: [] };
  const T = r.totals || {};
  let rows = (r.rows || []).filter(x => !st.status || x.status === st.status);
  const vis = btTowerVisible();
  const kpi = (label, val, alert) => `<div class="tile" style="padding:11px 13px;border:1px solid var(--border);border-radius:10px;background:var(--surface)">
    <div style="font-family:var(--font-head,inherit);font-size:1.4rem;font-weight:700${alert && val ? ';color:var(--danger)' : ''}">${val}</div>
    <div class="u-subtiny">${label}</div></div>`;
  const vcard = (label, val, bg, col) => `<div style="border:1px solid var(--border);border-radius:10px;padding:12px 14px;background:${bg}">
    <div class="u-subtiny" style="${col ? 'color:' + col : ''}">${label}</div>
    <div style="font-size:1.35rem;font-weight:700;margin-top:3px;${col ? 'color:' + col : ''}">${fmt(val || 0)}</div></div>`;
  const th = c => `<th class="${c.fz ? 'fz ' : ''}${c.l ? 'l' : ''}">${h(c.label)}</th>`;
  const bodyRows = rows.map(x => {
    const open = !!st.expanded[x.key];
    let tds = vis.map(c => {
      if (c.k === 'company') return `<td class="fz l"><span style="display:flex;gap:7px;align-items:flex-start"><span class="twirl">▸</span><span style="min-width:0"><b>${clientLabel(x.client_name, x.client_display_name)}</b>${x.location_name ? `<div class="u-subtiny">${h(x.location_name)}</div>` : ''}</span></span></td>`;
      if (c.special === 'status') return `<td>${btTowerStatus(x.status)}</td>`;
      if (c.special === 'closure') return `<td>${btClosureBadge(x.closure_status)}</td>`;
      if (c.special === 'progress') { const p = x.progress_pct || 0, cls = p >= 100 ? 'ok' : (x.overdue > 0 ? 'bad' : ''); return `<td><span class="tw-prog ${cls}"><span class="tk"><span class="fl" style="width:${p}%"></span></span><span class="u-subtiny">${p}%</span></span></td>`; }
      return `<td>${c.get(x)}</td>`;
    }).join('');
    let out = `<tr class="cli ${open ? 'on' : ''}" ${dataAct('btTowerToggle', x.key)}>${tds}</tr>`;
    if (open) (x.categories || []).forEach(cat => {
      out += '<tr class="cat">' + vis.map(c => {
        if (c.k === 'company') return `<td class="fz catn">↳ ${h(cat.category)}</td>`;
        if (c.special === 'status' || c.special === 'closure') return '<td></td>';
        if (c.special === 'progress') { const p = cat.tasks ? Math.round(cat.submitted / cat.tasks * 100) : 0; return `<td class="u-subtiny">${p}%</td>`; }
        if (c.k === 'prev_outstanding_value') return `<td class="u-subtiny"></td>`;
        if (c.k === 'unbilled_value') return `<td class="u-subtiny">${fmt(cat.unbilled_value || 0)}</td>`;
        if (c.k === 'invoiced_value') return `<td class="u-subtiny">${fmt(cat.invoiced_value || 0)}</td>`;
        if (c.k === 'billing_pct') { const p = cat.tasks ? Math.round(cat.invoiced / cat.tasks * 100) : 0; return `<td class="u-subtiny">${p}%</td>`; }
        if (c.k === 'submission_pct') { const p = cat.invoiced ? Math.round(cat.submitted / cat.invoiced * 100) : 0; return `<td class="u-subtiny">${p}%</td>`; }
        return `<td class="u-subtiny">${Number(cat[c.k]) || 0}</td>`;
      }).join('') + '</tr>';
    });
    return out;
  }).join('');
  const foot = '<tr>' + vis.map(c => {
    if (c.k === 'company') return '<td class="fz l">Total</td>';
    if (c.special === 'status') return '<td></td>';
    if (c.special === 'progress') { const p = T.tasks ? Math.round(T.submitted / T.tasks * 100) : 0; return `<td>${p}%</td>`; }
    if (c.k === 'billing_pct') return `<td>${T.billing_pct || 0}%</td>`;
    if (c.k === 'submission_pct') { const p = T.invoiced ? Math.round(T.submitted / T.invoiced * 100) : 0; return `<td>${p}%</td>`; }
    if (c.k === 'unbilled_value' || c.k === 'invoiced_value' || c.k === 'prev_outstanding_value') return `<td>${fmt(T[c.k] || 0)}</td>`;
    return `<td>${Number(T[c.k]) || 0}</td>`;
  }).join('') + '</tr>';
  body.innerHTML = `
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-bottom:14px">
      <div><label class="u-subtiny" style="display:block;margin-bottom:3px">BILLING MONTH</label>
        <select id="tw-month" style="padding:8px 10px;border:1px solid var(--border);border-radius:7px;background:var(--surface);color:var(--text)">
          ${(r.months || [st.month]).map(m => `<option value="${h(m)}" ${st.month === m ? 'selected' : ''}>${h(btMonthLabel(m))}</option>`).join('')}</select></div>
      <div><label class="u-subtiny" style="display:block;margin-bottom:3px">LOCATION</label>
        <select id="tw-loc" style="padding:8px 10px;border:1px solid var(--border);border-radius:7px;background:var(--surface);color:var(--text)">
          <option value="">All locations</option>${(r.locations || []).map(l => `<option value="${h(l.id)}" ${st.location === l.id ? 'selected' : ''}>${h(l.name)}</option>`).join('')}</select></div>
      <div><label class="u-subtiny" style="display:block;margin-bottom:3px">STATUS</label>
        <select id="tw-status" style="padding:8px 10px;border:1px solid var(--border);border-radius:7px;background:var(--surface);color:var(--text)">
          <option value="">All statuses</option>${['Open', 'Overdue', 'Completed'].map(s => `<option ${st.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
      <div><label class="u-subtiny" style="display:block;margin-bottom:3px">OWNER</label>
        <select id="tw-owner" style="padding:8px 10px;border:1px solid var(--border);border-radius:7px;background:var(--surface);color:var(--text)">
          <option value="">All owners</option>${(r.owners || []).map(o => `<option ${st.owner === o.owner_name ? 'selected' : ''}>${h(o.owner_name)}</option>`).join('')}</select></div>
      <div style="margin-left:auto;display:flex;gap:8px;align-items:center">
        <button class="btn btn-secondary btn-sm" ${dataAct('btTowerColsMenu')}>⚙ Columns</button>
        <button class="btn btn-secondary btn-sm" ${dataAct('btTowerExpandAll')}>${st.allExpanded ? '⊟ Collapse all' : '⊞ Expand all'}</button>
        <button class="btn btn-secondary btn-sm" ${dataAct('btTowerCopy')}>⧉ Copy</button>
        <button class="btn btn-secondary btn-sm" ${dataAct('btTowerXlsx')}>⬇ Excel</button>
      </div>
    </div>
    <div class="tile-grid" style="grid-template-columns:repeat(auto-fill,minmax(130px,1fr));margin-bottom:12px">
      ${kpi('Total clients', T.clients || 0)}${kpi('Billing tasks', T.tasks || 0)}${kpi('Yet to be billed', T.tobill || 0)}
      ${kpi('Pending submission', T.tosubmit || 0)}${kpi('Submitted', T.submitted || 0)}${kpi('Overdue tasks', T.overdue || 0, 1)}
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;margin-bottom:16px">
      ${vcard('Total monthly billing scope', T.scope, 'var(--navy)', '#fff').replace('var(--border)', 'transparent')}
      ${vcard('Yet to bill (estimated)', T.unbilled_value, 'var(--amber-bg,#fbf0d8)', 'var(--amber-text,#9a6400)')}
      ${vcard('Invoiced, pending submission', T.pending_value, 'var(--bg)', '')}
      ${vcard('Submitted invoice value', T.submitted_value, 'var(--success-bg,#e3f3ea)', 'var(--success)')}
    </div>
    <div class="card" style="padding:0"><div class="table-wrap" style="max-height:60vh;overflow:auto"><table class="bttw">
      <thead><tr>${vis.map(th).join('')}</tr></thead>
      <tbody>${bodyRows || `<tr><td colspan="${vis.length}" class="u-empty" style="text-align:center;padding:24px">No billing activity for ${h(btMonthLabel(st.month))}.</td></tr>`}</tbody>
      <tfoot>${foot}</tfoot>
    </table></div></div>
    <div class="u-subtiny" style="margin-top:8px">${rows.length} of ${(r.rows || []).length} rows · click a company or a number to open its invoices · ${h(btMonthLabel(st.month))}</div>`;
  const mo = document.getElementById('tw-month'); if (mo) mo.onchange = () => { st.month = mo.value; btTower(body); };
  const lo = document.getElementById('tw-loc'); if (lo) lo.onchange = () => { st.location = lo.value; btTower(body); };
  const so = document.getElementById('tw-status'); if (so) so.onchange = () => { st.status = so.value; btTowerRender(body); };
  const ow = document.getElementById('tw-owner'); if (ow) ow.onchange = () => { st.owner = ow.value; btTower(body); };
}
function btTowerStatus(s) {
  const map = { Completed: 'var(--success)', Open: 'var(--text-muted)', Overdue: 'var(--danger)' };
  return `<span class="badge" style="background:var(--bg);border:1px solid var(--border);color:${map[s] || 'var(--text-muted)'};font-size:.68rem">${h(s)}</span>`;
}
function btTowerToggle(key) { const st = btTowerState(); st.expanded[key] = !st.expanded[key]; btTowerRender(); }
function btTowerExpandAll() {
  const st = btTowerState(); st.allExpanded = !st.allExpanded;
  (APP._bt.towerData?.rows || []).forEach(x => { st.expanded[x.key] = st.allExpanded; });
  btTowerRender();
}
function btTowerDrill(name) { const s = btRegState(); s.q = name; s.status = ''; s.page = 0; APP._bt.tab = 'invoices'; btRender(); }
function btTowerColsMenu() {
  const cols = btTowerCols().filter(c => !c.always);
  const visKeys = new Set(btTowerVisible().map(c => c.k));
  openModal('Control Tower columns',
    `<div style="display:grid;gap:4px">${cols.map(c => `<label style="display:flex;gap:8px;align-items:center;padding:4px 2px;font-size:.86rem"><input type="checkbox" data-twcol="${c.k}" ${visKeys.has(c.k) ? 'checked' : ''}> ${h(c.label)}</label>`).join('')}</div>`,
    `<button class="btn btn-primary" ${dataAct('closeModal')}>Done</button>`);
  setTimeout(() => {
    document.querySelectorAll('[data-twcol]').forEach(cb => cb.addEventListener('change', () => {
      const keys = [...document.querySelectorAll('[data-twcol]')].filter(x => x.checked).map(x => x.getAttribute('data-twcol'));
      try { localStorage.setItem('bt.tower.cols', JSON.stringify(keys)); } catch (e) {}
      btTowerRender();
    }));
  }, 0);
}
function btTowerCopy() {
  const vis = btTowerVisible().filter(c => c.special !== 'progress');
  const rows = (APP._bt.towerData?.rows || []).filter(x => { const st = btTowerState(); return !st.status || x.status === st.status; });
  const head = vis.map(c => c.k === 'company' ? 'Company / location' : c.label);
  const lines = [head.join('\t')];
  rows.forEach(x => lines.push(vis.map(c => {
    if (c.k === 'company') return x.client_name + (x.location_name ? ' — ' + x.location_name : '');
    if (c.special === 'status') return x.status;
    if (c.k === 'billing_pct' || c.k === 'submission_pct') return x[c.k] + '%';
    return Number(x[c.k]) || 0;
  }).join('\t')));
  const text = lines.join('\n');
  const done = () => showToast('Control Tower copied — paste into Excel.');
  try { navigator.clipboard.writeText(text).then(done, () => btFallbackCopy(text, done)); } catch (e) { btFallbackCopy(text, done); }
}
// Multi-sheet .xlsx export (slice 4). SheetJS is lazy-loaded from the CSP-allowed CDN
// only when the user exports, so it never weighs on normal page loads.
function btEnsureXlsx() {
  return new Promise((resolve, reject) => {
    if (typeof XLSX !== 'undefined') return resolve();
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
    s.onload = () => resolve(); s.onerror = () => reject(new Error('load failed'));
    document.head.appendChild(s);
  });
}
async function btTowerXlsx() {
  try { await btEnsureXlsx(); } catch (e) { showToast('Could not load the Excel library', 'error'); return; }
  const r = APP._bt.towerData || {}, st = btTowerState();
  const rows = (r.rows || []).filter(x => !st.status || x.status === st.status);
  const wb = XLSX.utils.book_new();
  const sheet = (name, arr) => XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(arr.length ? arr : [{}]), name);
  sheet('Client Summary', rows.map(x => ({ Company: x.client_name, Location: x.location_name || '', Tasks: x.tasks, 'To bill': x.tobill, Invoiced: x.invoiced, 'To submit': x.tosubmit, Submitted: x.submitted, Overdue: x.overdue, 'Unbilled value': x.unbilled_value, 'Prev outstanding': x.prev_outstanding_value, 'Invoiced value': x.invoiced_value, 'Billing %': x.billing_pct, 'Submission %': x.submission_pct, Status: x.status, Closure: x.closure_status })));
  const cat = []; rows.forEach(x => (x.categories || []).forEach(c => cat.push({ Company: x.client_name, Location: x.location_name || '', Category: c.category, Tasks: c.tasks, Invoiced: c.invoiced, Submitted: c.submitted, 'Invoiced value': c.invoiced_value, 'Submitted value': c.submitted_value })));
  sheet('Category Summary', cat);
  sheet('Owner Performance', (r.owners || []).map(o => ({ Owner: o.owner_name, Clients: o.clients, Tasks: o.tasks, 'To bill': o.tobill, 'To submit': o.tosubmit, Submitted: o.submitted, Overdue: o.overdue, 'Invoiced value': o.invoiced_value, 'Submitted value': o.submitted_value })));
  sheet('Outstanding DCs', rows.filter(x => x.unbilled_value || x.unbilled_count).map(x => ({ Company: x.client_name, Location: x.location_name || '', Challans: x.unbilled_count, Lines: x.unbilled_line_count || 0, Qty: x.unbilled_qty || 0, 'By UOM': btUomTip(x.unbilled_qty_by_uom), 'Unbilled value': x.unbilled_value, 'Prev outstanding': x.prev_outstanding_value })));
  try { XLSX.writeFile(wb, `control-tower-${st.month || r.month || 'export'}.xlsx`); showToast('Excel workbook downloaded.'); }
  catch (e) { showToast('Export failed in this view', 'error'); }
}
function btFallbackCopy(text, done) {
  const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); done(); } catch (e) { showToast('Copy not available here', 'error'); }
  document.body.removeChild(ta);
}

// ── Owner Performance (Slice 2) ──────────────────────────────────────────────
async function btOwners(body) {
  const st = btTowerState();
  const qs = new URLSearchParams();
  if (st.month) qs.set('month', st.month);
  if (st.location) qs.set('location', st.location);
  body.innerHTML = `<div class="u-muted" style="padding:16px">Loading…</div>`;
  const r = await api('/billing/control-tower' + (qs.toString() ? '?' + qs : '')); if (!r) return;
  if (!st.month) st.month = r.month;
  const owners = r.owners || [];
  const row = o => `<tr style="cursor:pointer" ${dataAct('btOwnerPick', o.owner_name)}>
    <td><b>${h(o.owner_name)}</b><div class="u-subtiny">${o.submitted || 0} of ${o.tasks || 0} submitted</div></td>
    <td class="u-right">${o.clients || 0}</td><td class="u-right">${o.tasks || 0}</td>
    <td class="u-right">${o.tobill || 0}</td><td class="u-right">${o.tosubmit || 0}</td>
    <td class="u-right">${o.submitted || 0}</td>
    <td class="u-right" style="${o.overdue ? 'color:var(--danger);font-weight:700' : ''}">${o.overdue || 0}</td>
    <td class="u-right" style="font-variant-numeric:tabular-nums">${fmt(o.invoiced_value || 0)}</td>
    <td class="u-right" style="font-variant-numeric:tabular-nums">${fmt(o.submitted_value || 0)}</td></tr>`;
  body.innerHTML = `
    <div style="display:flex;gap:10px;align-items:flex-end;margin-bottom:14px">
      <div><label class="u-subtiny" style="display:block;margin-bottom:3px">BILLING MONTH</label>
        <select id="ow-month" style="padding:8px 10px;border:1px solid var(--border);border-radius:7px;background:var(--surface);color:var(--text)">
          ${(r.months || [st.month]).map(m => `<option value="${h(m)}" ${st.month === m ? 'selected' : ''}>${h(btMonthLabel(m))}</option>`).join('')}</select></div>
      <div class="u-subtiny" style="margin-left:auto">Click an owner to filter the Control Tower by that owner.</div>
    </div>
    <div class="card" style="padding:0"><div class="table-wrap"><table class="table">
      <thead><tr><th>Owner</th><th class="u-right">Clients</th><th class="u-right">Tasks</th><th class="u-right">To bill</th><th class="u-right">To submit</th><th class="u-right">Submitted</th><th class="u-right">Overdue</th><th class="u-right">Invoiced value</th><th class="u-right">Submitted value</th></tr></thead>
      <tbody>${owners.map(row).join('') || `<tr><td colspan="9" class="u-empty" style="text-align:center;padding:24px">No billing owners for ${h(btMonthLabel(st.month))}.</td></tr>`}</tbody>
    </table></div></div>`;
  const mo = document.getElementById('ow-month'); if (mo) mo.onchange = () => { st.month = mo.value; btOwners(body); };
}
function btOwnerPick(name) { const st = btTowerState(); st.owner = name; APP._bt.tab = 'tower'; btRender(); }

// ── Monthly Closure (Slice 3) ────────────────────────────────────────────────
const BT_ROLE_LABEL = { super_admin: 'Super Admin', finance_admin: 'Accounts Manager', ops_admin: 'Accounts Executive', ops_manager: 'Management' };
async function btClosure(body) {
  const r = await api('/billing/closures'); if (!r) return;
  APP._bt.clos = r;
  const canClose = !!r.can_close;
  const thisMonth = new Date().toISOString().slice(0, 7);
  const cmap = {}; (r.closures || []).forEach(c => { cmap[c.client_id + '|' + c.month] = c; });
  const cellTones = { closed: ['var(--success)', 'var(--success-bg,#e3f3ea)'], exception: ['var(--danger)', 'var(--crit-bg,#fae4e6)'], open: ['var(--warning)', 'var(--amber-bg,#fbf0d8)'], future: ['var(--text-muted)', 'transparent'] };
  const cell = (cid, m) => {
    const future = m > thisMonth;
    const c = cmap[cid + '|' + m];
    const st = c ? (c.status === 'exception' ? 'exception' : 'closed') : (future ? 'future' : 'open');
    const label = { closed: 'Closed', exception: 'Exc', open: 'Open', future: '·' }[st];
    const [col, bg] = cellTones[st];
    const act = canClose && !future ? dataAct('btClosureCell', cid, m, st) : '';
    const tip = c ? `by ${h(c.closed_by_name || '')}${c.remarks ? ' — ' + h(c.remarks) : ''}` : (future ? 'future period' : 'open');
    return `<td style="text-align:center;padding:5px 6px"><span ${act} title="${tip}" style="display:inline-block;min-width:52px;padding:3px 6px;border-radius:6px;font-size:.68rem;font-weight:700;color:${col};background:${bg};${canClose && !future ? 'cursor:pointer' : ''}">${label}</span></td>`;
  };
  const months = r.months || [];
  const rows = (r.clients || []).map(cl => `<tr>
    <td style="position:sticky;left:0;background:var(--surface);font-weight:600;white-space:nowrap;z-index:1">${clientLabel(cl.name, cl.display_name)}</td>
    ${months.map(m => cell(cl.id, m)).join('')}</tr>`).join('');
  body.innerHTML = `
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px">
      <h3 style="margin:0;font-size:1rem">Monthly closure matrix</h3>
      <span class="u-subtiny">${h(btMonthLabel(r.from))} → ${h(btMonthLabel(r.to))}</span>
      <div style="margin-left:auto;display:flex;gap:8px">${APP.user?.role === 'super_admin' ? `<button class="btn btn-secondary btn-sm" ${dataAct('btClosureConfig')}>⚙ Authorisers</button>` : ''}</div>
    </div>
    ${canClose ? `<div class="u-subtiny" style="margin-bottom:8px">Click a cell to close a month or reopen a closed one. A closed month locks its billing tasks from edits.</div>`
      : `<div class="u-subtiny" style="margin-bottom:8px">View only — you are not an authorised closer.</div>`}
    <div class="card" style="padding:0"><div class="table-wrap" style="overflow:auto"><table class="table" style="min-width:${120 + months.length * 70}px">
      <thead><tr><th style="position:sticky;left:0;background:var(--surface-2,var(--bg));z-index:2">Company</th>${months.map(m => `<th style="text-align:center;font-size:.68rem;white-space:nowrap">${h(btMonthShort(m))}</th>`).join('')}</tr></thead>
      <tbody>${rows || `<tr><td colspan="${months.length + 1}" class="u-empty" style="text-align:center;padding:24px">No active clients.</td></tr>`}</tbody>
    </table></div></div>
    <div class="u-subtiny" style="margin-top:10px;display:flex;gap:14px;flex-wrap:wrap;align-items:center">
      ${btClosureBadge('closed')} reconciled &amp; submitted · ${btClosureBadge('exception')} closed with a carve-out · ${btClosureBadge('open')} still open · <span style="color:var(--text-muted)">· future</span>
    </div>`;
}
function btClosureCell(cid, m, st) {
  const r = APP._bt.clos || {};
  const cl = (r.clients || []).find(c => c.id === cid);
  const nm = cl ? clientLabelText(cl.name, cl.display_name) : cid;
  if (st === 'closed' || st === 'exception') {
    openModal(`Reopen ${h(nm)} · ${h(btMonthLabel(m))}`,
      `<p class="u-muted" style="font-size:.84rem;margin:0 0 10px">Reopening unlocks this month's billing tasks for edits.</p>
       <div class="form-group"><label>Reason <span style="color:var(--danger)">*</span></label><textarea id="cl-reason" rows="2" placeholder="Why reopen this month?"></textarea></div>`,
      `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button><button class="btn btn-danger" ${dataAct('btClosureReopen', cid, m)}>Reopen month</button>`);
  } else {
    openModal(`Close ${h(nm)} · ${h(btMonthLabel(m))}`,
      `<p class="u-muted" style="font-size:.84rem;margin:0 0 10px">Confirm all cycles are reconciled and submissions complete. A closed month locks its tasks from edits.</p>
       <div class="form-group"><label>Outcome</label><select id="cl-status" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:7px"><option value="closed">Closed</option><option value="exception">Closed with exception</option></select></div>
       <div class="form-group"><label>Remarks <span class="u-subtiny">(required for an exception)</span></label><textarea id="cl-remarks" rows="2"></textarea></div>`,
      `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button><button class="btn btn-primary" ${dataAct('btClosureClose', cid, m)}>Close month</button>`);
  }
}
async function btClosureClose(cid, m) {
  const status = document.getElementById('cl-status')?.value || 'closed';
  const remarks = (document.getElementById('cl-remarks')?.value || '').trim();
  if (status === 'exception' && !remarks) { showToast('A reason is required for an exception', 'error'); return; }
  const r = await api('/billing/closures', { method: 'POST', body: JSON.stringify({ client_id: cid, month: m, status, remarks }) });
  if (!r) return; closeModal(); showToast(`Month closed${status === 'exception' ? ' (exception)' : ''}.`); btClosure(document.getElementById('bt-body'));
}
async function btClosureReopen(cid, m) {
  const reason = (document.getElementById('cl-reason')?.value || '').trim();
  if (!reason) { showToast('A reason is required', 'error'); return; }
  const r = await api('/billing/closures/reopen', { method: 'POST', body: JSON.stringify({ client_id: cid, month: m, reason }) });
  if (!r) return; closeModal(); showToast('Month reopened.'); btClosure(document.getElementById('bt-body'));
}
async function btClosureConfig() {
  const r = APP._bt.clos || (await api('/billing/closure-config')) || {};
  const roles = r.roles || ['super_admin'];
  const assignable = r.assignable_roles || ['super_admin', 'finance_admin', 'ops_admin', 'ops_manager'];
  openModal('Closure authorisers',
    `<p class="u-muted" style="font-size:.84rem;margin:0 0 10px">Choose which roles may close or reopen a billing month. Super Admin is always allowed.</p>
     <div style="display:grid;gap:4px">${assignable.map(rl => `<label style="display:flex;gap:8px;align-items:center;font-size:.86rem;padding:3px 2px"><input type="checkbox" data-crole="${h(rl)}" ${roles.includes(rl) ? 'checked' : ''} ${rl === 'super_admin' ? 'disabled checked' : ''}> ${h(BT_ROLE_LABEL[rl] || rl)}</label>`).join('')}</div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button><button class="btn btn-primary" ${dataAct('btClosureConfigSave')}>Save</button>`);
}
async function btClosureConfigSave() {
  const roles = [...document.querySelectorAll('[data-crole]')].filter(x => x.checked).map(x => x.getAttribute('data-crole'));
  const r = await api('/billing/closure-config', { method: 'PUT', body: JSON.stringify({ roles }) });
  if (!r) return; closeModal(); showToast('Authorisers updated.'); btClosure(document.getElementById('bt-body'));
}

// ── Overview ────────────────────────────────────────────────────────────────
async function btOverview(body) {
  const o = await api('/billing/overview'); if (!o) return;
  body.innerHTML = `
    ${btIsManager() ? `<div style="display:flex;justify-content:flex-end;margin-bottom:10px"><button class="btn btn-secondary btn-sm" ${dataAct('btGenerate')} title="Create billing cycles and tasks for all active rules">↻ Generate billing now</button></div>` : ''}
    <div class="tile-grid" style="grid-template-columns:repeat(auto-fill,minmax(180px,1fr));margin-bottom:18px">
      ${tileHtml({ label: 'Unbilled DCs', value: o.unbilled_dcs, sub: `${fmt(o.unbilled_value)} to bill`, accent: o.unbilled_dcs ? 'var(--warning)' : 'var(--success)', act: dataAct('btGo', 'tobill') })}
      ${tileHtml({ label: 'Drafts', value: o.drafts, sub: `${fmt(o.draft_value)} reserved`, accent: 'var(--navy)', act: dataAct('btGo', 'invoices') })}
      ${tileHtml({ label: 'Pending submission', value: o.pending_submission, sub: `${fmt(o.pending_submission_value)} recorded, not sent`, accent: o.pending_submission ? '#B5731A' : 'var(--success)', act: dataAct('btGo', 'invoices') })}
      ${tileHtml({ label: 'Overdue submission', value: o.overdue_submission, sub: o.overdue_submission ? 'past target date' : 'all on time', accent: o.overdue_submission ? 'var(--danger)' : 'var(--success)' })}
      ${tileHtml({ label: 'Billed this month', value: o.billed_this_month, sub: fmt(o.billed_this_month_value), accent: 'var(--success)' })}
    </div>
    <div class="card"><div class="u-muted" style="font-size:.86rem;line-height:1.6">
      <b style="color:var(--navy)">How this works —</b> pick a client and billing period under <b>To Be Billed</b>, tick the delivered challans to include, and <b>Create Invoice</b> (this reserves those DCs so no one double-bills). Then record the actual invoice number, date and amount from your accounting system, and track each submission channel until it's sent.
    </div></div>`;
}

// ── To Be Billed ────────────────────────────────────────────────────────────
async function btToBill(body) {
  const clients = APP._bt.clients || [];
  body.innerHTML = `
    <div class="card" style="margin-bottom:14px"><div style="display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end">
      <div><label style="font-size:.72rem;font-weight:700;color:var(--text-muted);display:block;margin-bottom:3px">CLIENT</label>
        <select id="bt-client" style="padding:8px 10px;border:1px solid var(--border);border-radius:7px;min-width:220px;background:var(--surface);color:var(--text)">
          <option value="">Select a client…</option>
          ${clients.map(c => `<option value="${h(c.id)}" ${APP._bt.clientId === c.id ? 'selected' : ''}>${h(c.name)}</option>`).join('')}
        </select></div>
      <div id="bt-period-wrap"></div>
      <div style="margin-left:auto">${APP._bt.clientId && btIsManager() ? `<button class="btn btn-secondary btn-sm" ${dataAct('btConfig')}>⚙ Billing setup</button>` : ''}</div>
    </div></div>
    <div id="bt-unbilled"></div>`;
  const sel = document.getElementById('bt-client');
  if (sel) sel.onchange = () => { APP._bt.clientId = sel.value; APP._bt.sel = {}; btToBill(body); };
  if (APP._bt.clientId) await btLoadPeriods();
}

// Default the month range to the current IST month (both ends). Everything billed
// before "from" still surfaces in the carry-forward bucket, so a one-month default
// never hides older pending DCs.
function btCurMonth() { const d = new Date(Date.now() + 5.5 * 3600 * 1000); return d.toISOString().slice(0, 7); }
function fmtMonth(ym) { if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym || '—'; const m = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']; return `${m[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`; }

async function btLoadPeriods() {
  const wrap = document.getElementById('bt-period-wrap'); if (!wrap) return;
  const [cfg, pr] = await Promise.all([
    api(`/billing/clients/${APP._bt.clientId}/config`),
    api(`/billing/clients/${APP._bt.clientId}/periods`),
  ]);
  APP._bt.config = cfg; APP._bt.periods = (pr && pr.periods) || [];
  if (!APP._bt.from) APP._bt.from = btCurMonth();
  if (!APP._bt.to) APP._bt.to = btCurMonth();
  wrap.innerHTML = `
    <div><label style="font-size:.72rem;font-weight:700;color:var(--text-muted);display:block;margin-bottom:3px">FROM MONTH</label>
      <input type="month" id="bt-from" value="${h(APP._bt.from)}" style="padding:8px 10px;border:1px solid var(--border);border-radius:7px;background:var(--surface);color:var(--text)"></div>
    <div><label style="font-size:.72rem;font-weight:700;color:var(--text-muted);display:block;margin-bottom:3px">TO MONTH</label>
      <input type="month" id="bt-to" value="${h(APP._bt.to)}" style="padding:8px 10px;border:1px solid var(--border);border-radius:7px;background:var(--surface);color:var(--text)"></div>`;
  const f = document.getElementById('bt-from'), t = document.getElementById('bt-to');
  const onRange = () => { APP._bt.from = (f.value || btCurMonth()); APP._bt.to = (t.value || btCurMonth()); APP._bt.sel = {}; btUnbilled(); };
  if (f) f.onchange = onRange;
  if (t) t.onchange = onRange;
  await btUnbilled();
}

async function btUnbilled() {
  const host = document.getElementById('bt-unbilled'); if (!host) return;
  if (!APP._bt.clientId) { host.innerHTML = ''; return; }
  const from = APP._bt.from || btCurMonth(), to = APP._bt.to || btCurMonth();
  const r = await api(`/billing/clients/${APP._bt.clientId}/unbilled?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
  if (!r) return;
  APP._bt._unbilled = [...(r.in_period || []), ...(r.carry_forward || [])];
  APP._bt._source = r.source;
  const rangeLabel = from === to ? fmtMonth(from) : `${fmtMonth(from)} – ${fmtMonth(to)}`;
  const rows = (list, tag) => list.map(dc => `<tr>
      <td style="width:34px"><input type="checkbox" data-btdc="${h(dc.id)}" ${APP._bt.sel[dc.id] ? 'checked' : ''}></td>
      <td><b>${h(dc.dc_number || dc.id)}</b>${tag ? ` <span class="badge" style="font-size:.6rem;background:var(--bg);border:1px solid var(--border)">carry-forward</span>` : ''}</td>
      <td>${h(dc.category || '—')}</td>
      <td>${fmtDate(dc.delivered_at || dc.dispatched_at)}</td>
      <td class="u-right" style="font-variant-numeric:tabular-nums">${fmt(dc.dc_value)}</td>
    </tr>`).join('');
  const empty = !(r.in_period || []).length && !(r.carry_forward || []).length;
  const srcNote = r.source === 'zoho'
    ? `<span class="badge" style="font-size:.6rem;background:#EAF3FF;border:1px solid #BcD8FF;color:#1F5BB5">Zoho DC tracker</span>`
    : `<span class="badge" style="font-size:.6rem;background:var(--bg);border:1px solid var(--border)" title="This client has no Zoho contact linked — showing internal order-flow challans.">Internal DCs</span>`;
  host.innerHTML = `
    <div class="card">
      <div class="card-header"><span>Eligible delivery challans · ${h(rangeLabel)} ${srcNote}</span>
        <span style="font-size:.82rem;color:var(--text-muted)">In range ${fmt(r.in_period_value)}${(r.carry_forward || []).length ? ` · carry-forward ${fmt(r.carry_forward_value)}` : ''}</span></div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th><input type="checkbox" id="bt-all"></th><th>DC #</th><th>Category</th><th>Delivered</th><th class="u-right">Value</th></tr></thead>
        <tbody>
          ${rows(r.in_period || [], false)}
          ${(r.carry_forward || []).length ? `<tr><td colspan="5" style="background:var(--bg);font-size:.72rem;font-weight:700;color:var(--text-muted)">Earlier unbilled (before ${h(fmtMonth(from))}) — carry-forward</td></tr>` : ''}
          ${rows(r.carry_forward || [], true)}
          ${empty ? `<tr><td colspan="5" class="u-empty">Nothing pending for billing in this range${r.source === 'zoho' ? ' (not invoiced in Zoho, not yet billed here)' : ''}.</td></tr>` : ''}
        </tbody>
      </table></div>
    </div>
    <div id="bt-selbar"></div>`;
  const all = document.getElementById('bt-all');
  if (all) all.onchange = () => { APP._bt._unbilled.forEach(d => { APP._bt.sel[d.id] = all.checked; }); document.querySelectorAll('[data-btdc]').forEach(cb => { cb.checked = all.checked; }); btSelBar(); };
  document.querySelectorAll('[data-btdc]').forEach(cb => { cb.onchange = () => { APP._bt.sel[cb.dataset.btdc] = cb.checked; btSelBar(); }; });
  btSelBar();
}

function btSelBar() {
  const bar = document.getElementById('bt-selbar'); if (!bar) return;
  const chosen = (APP._bt._unbilled || []).filter(d => APP._bt.sel[d.id]);
  if (!chosen.length) { bar.innerHTML = ''; return; }
  const val = chosen.reduce((s, d) => s + Number(d.dc_value || 0), 0);
  const owners = APP._bt.users || [];
  const defOwner = (APP._bt.config && APP._bt.config.default_owner) || '';
  bar.innerHTML = `<div style="position:sticky;bottom:10px;margin-top:12px;background:var(--navy);color:#fff;border-radius:12px;padding:12px 14px;display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap">
    <span><b>${chosen.length} DC${chosen.length > 1 ? 's' : ''}</b> · ${fmt(val)}</span>
    <span style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
      <select id="bt-owner" style="padding:6px 9px;border-radius:7px;border:1px solid rgba(255,255,255,.4);background:var(--navy);color:#fff;font-size:.82rem">
        <option value="">Owner: unassigned</option>
        ${owners.map(u => `<option value="${h(u.id)}" ${defOwner === u.id ? 'selected' : ''}>${h(u.name)}</option>`).join('')}
      </select>
      ${btCanWrite() ? `<button class="btn btn-sm btn-primary" ${dataAct('btCreateInvoice')}>Create invoice →</button>` : '<span class="u-muted" style="font-size:.76rem">Read-only</span>'}
    </span></div>`;
}

async function btCreateInvoice() {
  const chosen = (APP._bt._unbilled || []).filter(d => APP._bt.sel[d.id]).map(d => d.id);
  if (!chosen.length) return;
  const owner = document.getElementById('bt-owner')?.value || '';
  const r = await api('/billing/invoices', { method: 'POST', body: JSON.stringify({ client_id: APP._bt.clientId, period_id: APP._bt.periodId || '', from: APP._bt.from, to: APP._bt.to, dc_ids: chosen, owner }) });
  if (!r) return;
  APP._bt.sel = {};
  showToast(`Draft invoice created — ${r.dc_count} DC${r.dc_count > 1 ? 's' : ''}, ${fmt(r.allocated_value)}. Record it under Invoices.`);
  APP._bt.tab = 'invoices'; APP._bt.openId = r.id; btRender();
}

function btNoBilling() {
  openModal('Mark “No billing required”',
    `<p class="u-muted" style="font-size:.85rem;margin:0 0 10px">This records that the period was reviewed and nothing needs billing.</p>
     <div class="form-group"><label>Reason <span style="color:var(--danger)">*</span></label><textarea id="bt-nb" rows="2" placeholder="e.g. No deliveries this period"></textarea></div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button><button class="btn btn-primary" ${dataAct('btNoBillingSubmit')}>Confirm</button>`);
}
async function btNoBillingSubmit() {
  const reason = (document.getElementById('bt-nb')?.value || '').trim();
  if (!reason) { showToast('A reason is required', 'error'); return; }
  const r = await api(`/billing/periods/${APP._bt.periodId}/no-billing`, { method: 'POST', body: JSON.stringify({ reason }) });
  if (!r) return; closeModal(); showToast('Period marked — No billing required.'); btLoadPeriods();
}

// ── Billing setup (per client) ──────────────────────────────────────────────
function btConfig() {
  const c = APP._bt.config || {};
  const owners = APP._bt.users || [];
  openModal('Billing setup',
    `<div class="form-group"><label>Billing frequency</label>
       <select id="bc-freq">${BT_FREQ.map(f => `<option value="${f}" ${c.frequency === f ? 'selected' : ''}>${f}${f === 'Fortnightly' ? ' (1–15 / 16–end)' : f === 'Weekly' ? ' (7-day windows)' : ''}</option>`).join('')}</select></div>
     <div style="display:flex;gap:10px"><div class="form-group" style="flex:1"><label>Invoice target (days after period end)</label><input type="number" id="bc-itd" min="0" value="${Number(c.invoice_target_days ?? 2)}"></div>
       <div class="form-group" style="flex:1"><label>Submission target (days after period end)</label><input type="number" id="bc-std" min="0" value="${Number(c.submission_target_days ?? 5)}"></div></div>
     <div class="form-group"><label>Default owner</label><select id="bc-owner"><option value="">Unassigned</option>${owners.map(u => `<option value="${h(u.id)}" ${c.default_owner === u.id ? 'selected' : ''}>${h(u.name)}</option>`).join('')}</select></div>
     <div class="form-group"><label>Required submission channels</label>
       <label style="display:block;font-weight:400;font-size:.86rem"><input type="checkbox" id="bc-email" ${Number(c.req_email) ? 'checked' : ''}> Email</label>
       <label style="display:block;font-weight:400;font-size:.86rem"><input type="checkbox" id="bc-portal" ${Number(c.req_portal) ? 'checked' : ''}> Portal</label>
       <label style="display:block;font-weight:400;font-size:.86rem"><input type="checkbox" id="bc-hard" ${Number(c.req_hardcopy) ? 'checked' : ''}> Hard copy</label></div>
     <div class="form-group"><label>Verification</label>
       <label style="display:block;font-weight:400;font-size:.86rem"><input type="checkbox" id="bc-verify" ${Number(c.verify_required) ? 'checked' : ''}> Require manager verification before an invoice is finalised</label></div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button><button class="btn btn-primary" ${dataAct('btConfigSave')}>Save setup</button>`);
}
async function btConfigSave() {
  const body = {
    frequency: document.getElementById('bc-freq').value,
    invoice_target_days: Number(document.getElementById('bc-itd').value) || 0,
    submission_target_days: Number(document.getElementById('bc-std').value) || 0,
    default_owner: document.getElementById('bc-owner').value || null,
    req_email: document.getElementById('bc-email').checked,
    req_portal: document.getElementById('bc-portal').checked,
    req_hardcopy: document.getElementById('bc-hard').checked,
    verify_required: document.getElementById('bc-verify').checked,
  };
  const r = await api(`/billing/clients/${APP._bt.clientId}/config`, { method: 'PUT', body: JSON.stringify(body) });
  if (!r) return; closeModal(); showToast('Billing setup saved.'); APP._bt.periodId = ''; btRender();
}

// ── Invoices register ───────────────────────────────────────────────────────
function btSubBadge(s) {
  const map = { 'Not Ready': 'var(--text-muted)', 'Ready': '#3b82f6', 'Partially Submitted': '#B5731A', 'Submitted': 'var(--success)', 'Acknowledged': 'var(--success)' };
  return `<span class="badge" style="background:var(--bg);border:1px solid var(--border);color:${map[s] || 'var(--text-muted)'}">${h(s || '—')}</span>`;
}
function btStatusBadge(s) {
  const map = { Draft: 'var(--text-muted)', PendingVerification: '#B5731A', CorrectionRequired: 'var(--danger)', Recorded: 'var(--success)', Cancelled: 'var(--danger)' };
  const label = s === 'PendingVerification' ? 'Pending verification' : s === 'CorrectionRequired' ? 'Correction required' : s;
  return `<span class="badge" style="background:var(--bg);border:1px solid var(--border);color:${map[s] || 'var(--text-muted)'}">${h(label)}</span>`;
}
// ── Excel-style invoice register (FR-004) ─────────────────────────────────────
const BT_FREQ_LABEL2 = { Weekly: 'Weekly', Fortnightly: 'Twice monthly', Monthly: 'Monthly', TwoMonthly: 'Every two months', Quarterly: 'Quarterly', AdHoc: 'Ad hoc' };
function btStageOf(i) { return i.exception || i.lifecycle || (i.status === 'Recorded' ? 'Invoice Generated' : 'Under Preparation'); }
// Column registry. def=shown by default; opt columns are toggled via the selector.
function btRegColumns() {
  const td = s => s ? fmtDate(s) : '—';
  return [
    { key: 'owner', label: 'Owner', def: 1, get: i => h(i.owner_name || '—'), val: i => i.owner_name || '' },
    { key: 'client', label: 'Company', def: 1, get: i => `<b>${clientLabel(i.client_name, i.client_display_name)}</b>`, val: i => i.client_name || '' },
    { key: 'category', label: 'Category', def: 1, get: i => i.category ? h(i.category) : '<span class="u-muted">All</span>', val: i => i.category || '' },
    { key: 'frequency', label: 'Frequency', def: 1, get: i => h(BT_FREQ_LABEL2[i.frequency] || i.frequency || '—'), val: i => i.frequency || '' },
    { key: 'period', label: 'Period', def: 1, get: i => h(i.period_label || '—'), val: i => i.period_label || '' },
    { key: 'stage', label: 'Stage', def: 1, get: i => `<span class="badge" style="background:var(--bg);border:1px solid var(--border);font-size:.66rem;color:${i.exception ? 'var(--danger)' : 'var(--text-muted)'}">${h(btStageOf(i))}</span>`, val: i => btStageOf(i) },
    { key: 'dc_count', label: 'DCs', def: 1, right: 1, get: i => String(i.dc_count || 0), val: i => Number(i.dc_count || 0) },
    { key: 'invoice_no', label: 'Invoice No.', def: 1, get: i => i.invoice_no ? `<b>${h(i.invoice_no)}</b>` : '<span class="u-muted">—</span>', val: i => i.invoice_no || '' },
    { key: 'invoice_date', label: 'Invoice date', def: 1, get: i => td(i.invoice_date), val: i => i.invoice_date || '' },
    { key: 'estimated', label: 'Estimated', def: 0, right: 1, get: i => fmt(i.allocated_value), val: i => Number(i.allocated_value || 0) },
    { key: 'taxable', label: 'Taxable', def: 1, right: 1, get: i => i.taxable_amount != null ? fmt(i.taxable_amount) : '—', val: i => Number(i.taxable_amount || 0) },
    { key: 'gst', label: 'GST', def: 1, right: 1, get: i => i.gst_amount != null ? fmt(i.gst_amount) : '—', val: i => Number(i.gst_amount || 0) },
    { key: 'actual', label: 'Amount with tax', def: 1, right: 1, get: i => i.total_amount != null ? fmt(i.total_amount) : '—', val: i => Number(i.total_amount || 0) },
    { key: 'po', label: 'PO', def: 0, get: i => h(i.po_number || '—'), val: i => i.po_number || '' },
    { key: 'prep_target', label: 'Prep target', def: 0, get: i => td(i.invoice_target_date), val: i => i.invoice_target_date || '' },
    { key: 'sub_target', label: 'Submission target', def: 1, get: i => td(i.submission_target_date), val: i => i.submission_target_date || '' },
    { key: 'submission', label: 'Submission', def: 1, get: i => i.status === 'Recorded' ? btSubBadge(i.submission_status) : '—', val: i => i.submission_status || '' },
    { key: 'sub_process', label: 'Submission process', def: 1, get: i => h(btSubProcess(i)), val: i => btSubProcess(i) },
    { key: 'submitted_date', label: 'Submitted', def: 1, get: i => td(i.submitted_date), val: i => i.submitted_date || '' },
    { key: 'overdue_days', label: 'Overdue', def: 0, right: 1, get: i => { const od = btOverdueDays(i); return od > 0 ? `<span style="color:var(--danger);font-weight:700">${od}d</span>` : '—'; }, val: i => btOverdueDays(i) },
    { key: 'remarks', label: 'Remarks', def: 0, get: i => h(i.remarks || '—'), val: i => i.remarks || '' },
    { key: 'updated', label: 'Last updated', def: 0, get: i => td((i.updated_at || i.created_at || '').slice(0, 10)), val: i => i.updated_at || i.created_at || '' },
    { key: 'status', label: 'Status', def: 1, get: i => btStatusBadge(i.status), val: i => i.status || '' },
  ];
}
function btOverdueDays(i) {
  if (i.status !== 'Recorded' || i.submission_status === 'Submitted' || !i.submission_target_date) return 0;
  const t = new Date().toISOString().slice(0, 10);
  return i.submission_target_date < t ? Math.round((Date.parse(t) - Date.parse(i.submission_target_date)) / 86400000) : 0;
}
function btVisibleCols() {
  const cols = btRegColumns();
  let stored = null;
  try { stored = JSON.parse(localStorage.getItem('bt.reg.visible') || 'null'); } catch (e) {}
  if (!stored || !Array.isArray(stored)) return cols.filter(c => c.def);
  return cols.filter(c => stored.includes(c.key));
}
function btRegState() { APP._bt.reg = APP._bt.reg || { q: '', status: '', owner: '', freq: '', cat: '', sort: { key: 'invoice_date', dir: 'desc' }, page: 0 }; return APP._bt.reg; }

async function btInvoices(body) {
  const r = await api('/billing/invoices'); if (!r) return;
  APP._bt._inv = r.invoices || [];
  btRegRender(body);
  if (APP._bt.openId) { const id = APP._bt.openId; APP._bt.openId = null; btOpen(id); }
}
function btRegRender(body) {
  body = body || document.getElementById('bt-body'); if (!body) return;
  const s = btRegState();
  const owners = [...new Set((APP._bt._inv || []).map(i => i.owner_name).filter(Boolean))].sort();
  // filter
  let rows = (APP._bt._inv || []).filter(i => {
    if (s.status && i.status !== s.status) return false;
    if (s.owner && i.owner_name !== s.owner) return false;
    if (s.freq && i.frequency !== s.freq) return false;
    if (s.cat && i.category !== s.cat) return false;
    if (s.q) { const q = s.q.toLowerCase(); const hay = [i.client_name, i.client_display_name, i.invoice_no, i.po_number, i.owner_name, i.category].map(x => (x || '').toLowerCase()).join(' '); if (!hay.includes(q)) return false; }
    return true;
  });
  // sort
  const cols = btRegColumns(); const col = cols.find(c => c.key === s.sort.key) || cols[0];
  rows.sort((a, b) => { const av = col.val(a), bv = col.val(b); const r2 = (av < bv ? -1 : av > bv ? 1 : 0); return s.sort.dir === 'asc' ? r2 : -r2; });
  const est = rows.reduce((t, i) => t + Number(i.allocated_value || 0), 0);
  const act = rows.reduce((t, i) => t + Number(i.total_amount || 0), 0);
  const PAGE = 50; const total = rows.length; const pages = Math.max(1, Math.ceil(total / PAGE));
  if (s.page >= pages) s.page = pages - 1;
  const pageRows = rows.slice(s.page * PAGE, s.page * PAGE + PAGE);
  const vis = btVisibleCols();
  const mgr = btIsManager(); APP._bt.regSel = APP._bt.regSel || new Set();
  const selTh = mgr ? '<th style="width:30px"></th>' : '';
  const selTd = i => mgr ? `<td style="width:30px"><input type="checkbox" ${dataAct('btRegToggleSel', i.id)} ${APP._bt.regSel.has(i.id) ? 'checked' : ''}></td>` : '';
  const th = c => `<th class="${c.right ? 'u-right' : ''}" ${dataAct('btRegSort', c.key)}>${h(c.label)}${s.sort.key === c.key ? ` <span class="ar">${s.sort.dir === 'asc' ? '▲' : '▼'}</span>` : ''}</th>`;
  body.innerHTML = `
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px">
      <input type="text" id="reg-q" value="${h(s.q)}" placeholder="Search client, invoice, PO, owner…" style="flex:1;min-width:200px;padding:8px 11px;border:1px solid var(--border);border-radius:8px">
      <select id="reg-status" style="padding:8px;border:1px solid var(--border);border-radius:8px"><option value="">All statuses</option>${['Draft', 'Recorded', 'Cancelled'].map(x => `<option ${s.status === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
      <select id="reg-owner" style="padding:8px;border:1px solid var(--border);border-radius:8px"><option value="">All owners</option>${owners.map(o => `<option ${s.owner === o ? 'selected' : ''}>${h(o)}</option>`).join('')}</select>
      <select id="reg-freq" style="padding:8px;border:1px solid var(--border);border-radius:8px"><option value="">All frequencies</option>${Object.keys(BT_FREQ_LABEL2).map(f => `<option value="${f}" ${s.freq === f ? 'selected' : ''}>${BT_FREQ_LABEL2[f]}</option>`).join('')}</select>
      <select id="reg-cat" style="padding:8px;border:1px solid var(--border);border-radius:8px"><option value="">All categories</option>${BT_CATEGORIES.map(ct => `<option ${s.cat === ct ? 'selected' : ''}>${ct}</option>`).join('')}</select>
      <button class="btn btn-secondary btn-sm" ${dataAct('btRegColsModal')}>⚙ Columns</button>
      <button class="btn btn-secondary btn-sm" ${dataAct('btExportCsv')}>⬇ CSV</button>
    </div>
    <div class="card" style="padding:0"><div class="table-wrap" style="max-height:62vh;overflow:auto"><table class="table btreg">
      <thead><tr>${selTh}${vis.map(th).join('')}</tr></thead>
      <tbody>${pageRows.map(i => `<tr ${dataAct('btOpen', i.id)} style="cursor:pointer">${selTd(i)}${vis.map(c => `<td class="${c.right ? 'u-right' : ''}" style="${c.right ? 'font-variant-numeric:tabular-nums' : ''}">${c.get(i)}</td>`).join('')}</tr>`).join('')
      || `<tr><td colspan="${vis.length + (mgr ? 1 : 0)}" class="u-empty">No invoices match. Create one under To Be Billed.</td></tr>`}</tbody>
    </table></div></div>
    <div id="bt-bulkbar"></div>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;flex-wrap:wrap;gap:8px">
      <span class="u-muted" style="font-size:.82rem">${total} task${total === 1 ? '' : 's'} · Estimated <b>${fmt(est)}</b> · Actual <b>${fmt(act)}</b></span>
      ${pages > 1 ? `<span style="display:flex;gap:6px;align-items:center"><button class="btn btn-sm btn-secondary" ${dataAct('btRegPage', -1)} ${s.page === 0 ? 'disabled' : ''}>‹ Prev</button><span class="u-muted" style="font-size:.8rem">Page ${s.page + 1} / ${pages}</span><button class="btn btn-sm btn-secondary" ${dataAct('btRegPage', 1)} ${s.page >= pages - 1 ? 'disabled' : ''}>Next ›</button></span>` : ''}
    </div>`;
  const bind = (id, k) => { const e = document.getElementById(id); if (e) e.onchange = () => { s[k] = e.value; s.page = 0; btRegRender(); }; };
  const q = document.getElementById('reg-q'); if (q) q.oninput = () => { s.q = q.value; s.page = 0; clearTimeout(APP._bt._qt); APP._bt._qt = setTimeout(() => btRegRender(), 200); };
  bind('reg-status', 'status'); bind('reg-owner', 'owner'); bind('reg-freq', 'freq'); bind('reg-cat', 'cat');
  btBulkBarRender();
}
function btRegSort(key) { const s = btRegState(); if (s.sort.key === key) s.sort.dir = s.sort.dir === 'asc' ? 'desc' : 'asc'; else s.sort = { key, dir: 'asc' }; btRegRender(); }
function btRegPage(delta) { const s = btRegState(); s.page = Math.max(0, s.page + delta); btRegRender(); }
function btRegColsModal() {
  const vis = new Set(btVisibleCols().map(c => c.key));
  openModal('Choose columns',
    `<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">${btRegColumns().map(c => `<label style="font-size:.84rem;font-weight:400"><input type="checkbox" data-col="${c.key}" ${vis.has(c.key) ? 'checked' : ''}> ${h(c.label)}</label>`).join('')}</div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button><button class="btn btn-primary" ${dataAct('btRegColsSave')}>Apply</button>`);
}
function btRegColsSave() {
  const visible = [...document.querySelectorAll('[data-col]')].filter(cb => cb.checked).map(cb => cb.dataset.col);
  try { localStorage.setItem('bt.reg.visible', JSON.stringify(visible)); } catch (e) {}
  closeModal(); btRegRender();
}
function btExportCsv() {
  const vis = btVisibleCols();
  const s = btRegState();
  const rows = (APP._bt._inv || []).filter(i => {
    if (s.status && i.status !== s.status) return false;
    if (s.owner && i.owner_name !== s.owner) return false;
    if (s.freq && i.frequency !== s.freq) return false;
    if (s.cat && i.category !== s.cat) return false;
    if (s.q) { const q = s.q.toLowerCase(); const hay = [i.client_name, i.invoice_no, i.po_number, i.owner_name, i.category].map(x => (x || '').toLowerCase()).join(' '); if (!hay.includes(q)) return false; }
    return true;
  });
  const esc = v => { const str = String(v == null ? '' : v); return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str; };
  const header = vis.map(c => c.label);
  const lines = [header.map(esc).join(',')];
  for (const i of rows) lines.push(vis.map(c => esc(typeof c.val === 'function' ? c.val(i) : '')).join(','));
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `billing-register-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); URL.revokeObjectURL(a.href);
  showToast(`Exported ${rows.length} row${rows.length === 1 ? '' : 's'}.`);
}

// ── Detail workspace drawer (FR-005) ──────────────────────────────────────────
function btDrawerEl() {
  let scrim = document.getElementById('bt-scrim');
  if (!scrim) {
    scrim = document.createElement('div'); scrim.id = 'bt-scrim'; scrim.className = 'btdrawer-scrim';
    scrim.onclick = btDrawerClose;
    const panel = document.createElement('div'); panel.id = 'bt-drawer'; panel.className = 'btdrawer';
    panel.onclick = e => e.stopPropagation();
    scrim.appendChild(panel); document.body.appendChild(scrim);
  }
  return document.getElementById('bt-drawer');
}
function btDrawerClose() { const s = document.getElementById('bt-scrim'); if (s) { s.classList.remove('on'); s.querySelector('.btdrawer')?.classList.remove('on'); } APP._bt.drawer = null; }
async function btOpen(id, tab) {
  const [inv, hist] = await Promise.all([api(`/billing/invoices/${id}`), api(`/billing/invoices/${id}/history`).catch(() => ({ history: [] }))]);
  if (!inv) return;
  APP._bt.drawer = { inv, history: (hist && hist.history) || [], tab: tab || (APP._bt.drawer && APP._bt.drawer.inv && APP._bt.drawer.inv.id === id ? APP._bt.drawer.tab : 'details') };
  btDrawerRender();
  const s = document.getElementById('bt-scrim'); requestAnimationFrame(() => { s.classList.add('on'); document.getElementById('bt-drawer').classList.add('on'); });
}
async function btDrawerReload() { if (APP._bt.drawer) await btOpen(APP._bt.drawer.inv.id, APP._bt.drawer.tab); if (APP._bt.tab === 'invoices') btInvoices(document.getElementById('bt-body')); }
// ── Invoice attachments (slice 4) ─────────────────────────────────────────────
async function btLoadDocs(id) {
  const r = await api(`/billing/invoices/${id}/documents`);
  if (APP._bt.drawer && APP._bt.drawer.inv.id === id) { APP._bt.drawer.docs = (r && r.documents) || []; btDrawerRender(); }
}
async function btDocUpload(id) {
  const sel = document.getElementById('bt-doc-type'); const fileEl = document.getElementById('bt-doc-file');
  const f = fileEl && fileEl.files && fileEl.files[0];
  if (!f) { showToast('Choose a file first', 'error'); return; }
  if (f.size > 10 * 1024 * 1024) { showToast('File too large (max 10 MB)', 'error'); return; }
  let b64;
  try { b64 = await new Promise((res, rej) => { const rd = new FileReader(); rd.onload = () => res(String(rd.result).split(',')[1] || ''); rd.onerror = rej; rd.readAsDataURL(f); }); }
  catch (e) { showToast('Could not read the file', 'error'); return; }
  const r = await api(`/billing/invoices/${id}/documents`, { method: 'POST', body: JSON.stringify({ doc_type: sel ? sel.value : 'other', filename: f.name, mime_type: f.type, content_b64: b64, file_size: f.size }) });
  if (!r) return; showToast('Attachment uploaded.'); if (APP._bt.drawer) APP._bt.drawer.docs = undefined; btLoadDocs(id);
}
async function btDocDownload(id, docId) {
  const r = await api(`/billing/invoices/${id}/documents/${docId}`);
  if (!r || !r.content_b64) { showToast('Could not fetch the file', 'error'); return; }
  try {
    const a = document.createElement('a');
    a.href = `data:${r.mime_type || 'application/octet-stream'};base64,${r.content_b64}`;
    a.download = r.filename || 'attachment'; document.body.appendChild(a); a.click(); a.remove();
  } catch (e) { showToast('Download not available here', 'error'); }
}
async function btDocDelete(id, docId) {
  const r = await api(`/billing/invoices/${id}/documents/${docId}`, { method: 'DELETE' });
  if (!r) return; showToast('Attachment removed.'); if (APP._bt.drawer) APP._bt.drawer.docs = undefined; btLoadDocs(id);
}
function btDrawerRender() {
  const d = APP._bt.drawer; if (!d) return;
  const i = d.inv; const el = btDrawerEl();
  const TABS = [['details', 'Details'], ['dcs', `DCs (${(i.dcs || []).length})`], ['invoice', 'Invoice'], ['submission', 'Submission'], ['files', 'Files'], ['history', 'History']];
  el.innerHTML = `
    <div class="hd">
      <div><div style="font-weight:800;color:var(--navy);font-size:1rem">${i.invoice_no ? h(i.invoice_no) : 'Draft invoice'}</div>
        <div class="u-muted" style="font-size:.82rem">${clientLabel(i.client_name, i.client_display_name)}${i.category ? ' · ' + h(i.category) : ''}</div></div>
      <button class="btn btn-sm btn-secondary" ${dataAct('btDrawerClose')}>✕</button></div>
    <div style="padding:8px 16px 0;display:flex;gap:8px;flex-wrap:wrap;align-items:center">${btStatusBadge(i.status)} ${i.status === 'Recorded' ? btSubBadge(i.submission_status) : ''}
      <span class="u-muted" style="font-size:.76rem;margin-left:auto">${(i.dcs || []).length} DC${(i.dcs || []).length === 1 ? '' : 's'} · est ${fmt(i.allocated_value)}${i.total_amount != null ? ' · actual ' + fmt(i.total_amount) : ''}</span></div>
    <div class="tabs2">${TABS.map(([k, l]) => `<button class="${d.tab === k ? 'on' : ''}" ${dataAct('btDrawerTab', k)}>${l}</button>`).join('')}</div>
    <div class="in" id="bt-drawer-in">${btDrawerTabHtml()}</div>`;
  if (d.tab === 'invoice') btVarCheck();
}
function btDrawerTab(tab) { APP._bt.drawer.tab = tab; btDrawerRender(); }
async function btDcToggle(dcId) {
  const d = APP._bt.drawer; if (!d) return;
  d.dcOpen = d.dcOpen || {}; d.dcLines = d.dcLines || {};
  d.dcOpen[dcId] = !d.dcOpen[dcId];
  if (d.dcOpen[dcId] && !d.dcLines[dcId]) {
    const r = await api(`/billing/dc/${encodeURIComponent(dcId)}/lines`);
    d.dcLines[dcId] = (r && r.lines) ? r.lines : [];
  }
  btDrawerRender();
}
function btDrawerTabHtml() {
  const i = APP._bt.drawer.inv, tab = APP._bt.drawer.tab;
  const isDraft = i.status === 'Draft', isRec = i.status === 'Recorded', isCorr = i.status === 'CorrectionRequired';
  const isEditable = isDraft || isCorr;
  const kv = (k, v) => `<div style="display:flex;justify-content:space-between;gap:12px;padding:5px 0;border-bottom:1px solid var(--border)"><span class="u-muted" style="font-size:.82rem">${k}</span><span style="font-size:.84rem;text-align:right">${v}</span></div>`;
  if (tab === 'details') return `
    ${i.exception === 'On Hold' ? `<div class="card" style="margin-bottom:10px;border-color:var(--amber,#B5731A)"><div class="u-subtiny" style="color:var(--amber,#B5731A);font-weight:700">⏸ On hold</div><div style="font-size:.84rem">${h(i.remarks || 'This task is paused.')}</div></div>` : ''}
    ${kv('Company', clientLabel(i.client_name, i.client_display_name))}
    ${kv('GSTIN', i.client_gstin ? h(i.client_gstin) : '—')}
    ${kv('Category', i.category ? h(i.category) : 'All')}
    ${kv('Period', h(i.period_label || '—'))}
    ${kv('Owner', h(i.owner_name || '—'))}
    ${kv('Stage', h(btStageOf(i)))}
    ${kv('Invoice target', i.invoice_target_date ? fmtDate(i.invoice_target_date) : '—')}
    ${kv('Submission target', i.submission_target_date ? fmtDate(i.submission_target_date) : '—')}
    ${kv('PO', h(i.po_number || '—'))}
    ${kv('Remarks', h(i.remarks || '—'))}
    ${(btIsManager() || btCanWrite()) && i.status !== 'Cancelled' ? `<div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">
      ${btIsManager() ? `<button class="btn btn-sm btn-secondary" ${dataAct('btReassignForm', i.id)}>↪ Reassign owner</button>` : ''}
      ${btCanWrite() && i.status !== 'Recorded' ? (i.exception === 'On Hold'
        ? `<button class="btn btn-sm btn-secondary" ${dataAct('btUnhold', i.id)}>▶ Release hold</button>`
        : `<button class="btn btn-sm btn-secondary" ${dataAct('btHold', i.id)}>⏸ Put on hold</button>`) : ''}
    </div>` : ''}`;
  if (tab === 'dcs') {
    const dcs = i.dcs || [];
    const d = APP._bt.drawer; d.dcOpen = d.dcOpen || {}; d.dcLines = d.dcLines || {};
    const dcRows = dcs.map(x => {
      const dcId = x.dc_id, open = !!d.dcOpen[dcId];
      let html = `<tr style="cursor:pointer" ${dataAct('btDcToggle', dcId)}>
        <td><span style="display:inline-block;width:12px;color:var(--text-muted);transition:transform .15s;${open ? 'transform:rotate(90deg)' : ''}">▸</span> <b>${h(x.dc_number || dcId)}</b></td>
        <td class="u-right">${fmt(x.dc_value)}</td></tr>`;
      if (open) {
        const lines = d.dcLines[dcId];
        if (!lines) html += `<tr><td colspan="2" class="u-subtiny" style="padding-left:26px">Loading lines…</td></tr>`;
        else if (!lines.length) html += `<tr><td colspan="2" class="u-subtiny" style="padding-left:26px">No line items recorded for this DC.</td></tr>`;
        else html += lines.map(l => `<tr style="background:var(--bg,var(--surface-2))">
          <td style="padding-left:26px;font-size:.8rem">${h(l.name || l.sku)}${l.brand ? ` · <span class="u-subtiny">${h(l.brand)}</span>` : ''}<div class="u-subtiny" style="font-family:monospace">${h(l.sku || '')}</div></td>
          <td class="u-right" style="font-size:.8rem">${Number(l.qty_delivered) || 0} ${h(l.uom || '')}<div class="u-subtiny">ordered ${Number(l.qty_ordered) || 0}</div></td></tr>`).join('');
      }
      return html;
    }).join('');
    return `<div class="u-subtiny" style="margin-bottom:6px">Tap a challan to see its product lines (SKU · brand · ordered / delivered).</div>
      <div class="table-wrap"><table class="table"><thead><tr><th>DC # / product lines</th><th class="u-right">Value / qty</th></tr></thead>
      <tbody>${dcRows || '<tr><td colspan="2" class="u-empty">No DCs yet</td></tr>'}</tbody>
      <tfoot><tr><td><b>Total</b></td><td class="u-right"><b>${fmt(i.allocated_value)}</b></td></tr></tfoot></table></div>
      ${isEditable && btCanWrite() ? `<div style="margin-top:10px;display:flex;gap:8px"><button class="btn btn-sm btn-secondary" ${dataAct('btAddDcsForm', i.id, i.client_id)}>＋ Add DCs</button></div>` : ''}`;
  }
  if (tab === 'invoice') {
    const varLine = t => Math.abs(Number(t || 0) - Number(i.allocated_value || 0)) > 0.5 && Number(i.allocated_value || 0) > 0
      ? `<div style="color:var(--danger);font-size:.8rem;margin-top:6px">⚠ Differs from allocated DC value (${fmt(i.allocated_value)}) by ${fmt(Math.abs(Number(t) - Number(i.allocated_value)))}${i.variance_reason ? ` — ${h(i.variance_reason)}` : ''}</div>` : '';
    if (isRec || i.status === 'PendingVerification') {
      const summary = `<div style="font-size:.9rem;line-height:1.9">
        ${kv('Invoice number', '<b>' + h(i.invoice_no) + '</b>')}${kv('Invoice date', fmtDate(i.invoice_date))}
        ${kv('Taxable', fmt(i.taxable_amount))}${kv('GST', fmt(i.gst_amount))}${kv('Total (incl tax)', '<b>' + fmt(i.total_amount) + '</b>')}
        ${varLine(i.total_amount)}${i.verified_by_name ? kv('Verified by', h(i.verified_by_name)) : ''}</div>`;
      if (i.status === 'PendingVerification') {
        return summary + (btIsManager()
          ? `<div class="card" style="margin-top:12px;border-color:var(--amber)"><div class="u-subtiny" style="margin-bottom:6px;color:var(--amber);font-weight:700">Awaiting your verification</div>
             <div style="display:flex;gap:8px"><button class="btn btn-primary" ${dataAct('btVerify', i.id, 'approve')}>Verify &amp; finalise</button><button class="btn btn-secondary" ${dataAct('btVerifyReject', i.id)}>Send back</button></div></div>`
          : `<div class="u-muted" style="font-size:.84rem;margin-top:10px">Submitted for verification — an Accounts Manager will finalise it.</div>`);
      }
      // Recorded (finalised): a manager can reverse it back into the correction loop,
      // which releases its DCs for re-billing.
      return summary + (btIsManager()
        ? `<div class="card" style="margin-top:12px;border-color:var(--danger)"><div class="u-subtiny" style="margin-bottom:6px;color:var(--danger);font-weight:700">Correction</div>
           <p class="u-muted" style="font-size:.8rem;margin:0 0 8px">Reversing un-bills this invoice's DCs and sends it back for correction.</p>
           <button class="btn btn-sm btn-danger" ${dataAct('btReverse', i.id)}>↩ Reverse invoice</button></div>`
        : '');
    }
    if (!btCanWrite()) return `<p class="u-muted" style="font-size:.85rem">This invoice is not yet recorded. You have read-only billing access.</p>`;
    const alloc = Number(i.allocated_value || 0);
    return `${isCorr ? `<div class="card" style="margin-bottom:10px;border-color:var(--danger)"><div class="u-subtiny" style="color:var(--danger);font-weight:700;margin-bottom:4px">${i.reversed_at ? 'Reversed for correction' : 'Sent back for correction'}</div><div style="font-size:.84rem">${h(i.reversal_reason || 'Correct and re-record this invoice.')}</div>${i.reversed_by_name ? `<div class="u-subtiny" style="margin-top:4px">by ${h(i.reversed_by_name)}</div>` : ''}</div>` : ''}
      <p class="u-muted" style="font-size:.85rem">Enter the actual invoice from your accounting system. Allocated DC value: <b>${fmt(alloc)}</b>.</p>
      <div class="form-group"><label>Invoice number <span style="color:var(--danger)">*</span></label><input type="text" id="ri-no" value="${h(i.invoice_no || '')}" placeholder="e.g. INV-2026-0142"></div>
      <div class="form-group"><label>Invoice date <span style="color:var(--danger)">*</span></label><input type="date" id="ri-date" value="${i.invoice_date || new Date().toISOString().slice(0, 10)}"></div>
      <div style="display:flex;gap:10px"><div class="form-group" style="flex:1"><label>Taxable</label><input type="number" id="ri-tax" step="0.01" value="${i.taxable_amount != null ? i.taxable_amount : ''}" oninput="btRecalc()"></div>
        <div class="form-group" style="flex:1"><label>GST</label><input type="number" id="ri-gst" step="0.01" value="${i.gst_amount != null ? i.gst_amount : ''}" oninput="btRecalc()"></div></div>
      <div class="form-group"><label>Amount with tax <span style="color:var(--danger)">*</span></label><input type="number" id="ri-total" step="0.01" value="${i.total_amount != null ? i.total_amount : ''}" oninput="btVarCheck()"></div>
      <div class="form-group" id="ri-var-wrap" style="display:none"><label>Reason for the difference <span style="color:var(--danger)">*</span></label><input type="text" id="ri-var" value="${h(i.variance_reason || '')}" placeholder="Why the invoice differs from the DC value"></div>
      <div style="display:flex;gap:8px"><button class="btn btn-primary" ${dataAct('btRecordSubmit', i.id)} ${(i.dcs || []).length ? '' : 'disabled title="Add a DC first"'}>${isCorr ? 'Re-record invoice' : 'Record invoice'}</button>
        <button class="btn btn-secondary" ${dataAct('btCancelInvoice', i.id)}>${isCorr ? 'Cancel invoice' : 'Cancel draft'}</button></div>`;
  }
  if (tab === 'submission') {
    if (!isRec) return `<p class="u-muted" style="font-size:.85rem">Submission opens once the invoice is recorded.</p>`;
    if (!btCanWrite()) return `<div class="u-muted" style="font-size:.84rem">Submission status: <b>${h(i.submission_status)}</b>${i.submitted_date ? ' · submitted ' + fmtDate(i.submitted_date) : ''}. You have read-only billing access.</div>`;
    const req = [i.req_email && 'Email', i.req_portal && 'Portal', i.req_hardcopy && 'Hard copy'].filter(Boolean).join(' · ') || 'None required';
    return `<div class="u-muted" style="font-size:.78rem;margin-bottom:8px">Required: ${req}</div>
      <div style="display:grid;gap:8px">
        ${i.req_email ? btDateRow('se-email', 'Email sent', i.email_date) : ''}
        ${i.req_portal ? btDateRow('se-portal', 'Portal uploaded', i.portal_date) : ''}
        ${i.req_hardcopy ? btDateRow('se-hard', 'Hard copy delivered', i.hardcopy_date) : ''}
        ${!i.req_email && !i.req_portal && !i.req_hardcopy ? btDateRow('se-sub', 'Submitted on', i.submitted_date) : ''}
        <div style="border-top:1px solid var(--border);margin-top:4px;padding-top:8px"><div class="u-subtiny" style="margin-bottom:4px">Client acknowledgement (optional — tracked separately)</div>
          <div style="display:flex;gap:10px;align-items:center;justify-content:space-between"><label for="se-ackref" style="font-size:.84rem">Reference</label><input type="text" id="se-ackref" value="${h(i.ack_reference || '')}" placeholder="e.g. portal ticket / received by" style="padding:6px 9px;border:1px solid var(--border);border-radius:7px;flex:1;margin-left:10px"></div>
          ${btDateRow('se-ackdate', 'Acknowledged on', i.ack_date)}</div>
        <div><label style="font-size:.72rem;font-weight:700;color:var(--text-muted)">Remarks</label><input type="text" id="se-remarks" value="${h(i.remarks || '')}" style="width:100%;padding:7px 10px;border:1px solid var(--border);border-radius:7px"></div>
        <button class="btn btn-primary" ${dataAct('btSubmissionSave', i.id)}>Save submission</button>
      </div>`;
  }
  if (tab === 'files') {
    const d = APP._bt.drawer;
    if (d.docs === undefined) { btLoadDocs(i.id); return '<p class="u-muted" style="font-size:.85rem">Loading attachments…</p>'; }
    const tl = { invoice_pdf: 'Invoice PDF', submission_proof: 'Submission proof', other: 'Other' };
    const list = (d.docs || []).map(x => `<div style="display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--border)">
      <div style="flex:1;min-width:0"><div style="font-size:.84rem;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(x.filename || '(file)')}</div>
        <div class="u-subtiny">${h(tl[x.doc_type] || x.doc_type)}${x.file_size ? ' · ' + Math.max(1, Math.round(x.file_size / 1024)) + ' KB' : ''}${x.uploaded_by ? ' · ' + h(x.uploaded_by) : ''}${x.uploaded_at ? ' · ' + fmtDate(String(x.uploaded_at).slice(0, 10)) : ''}</div></div>
      <button class="btn btn-sm btn-secondary" ${dataAct('btDocDownload', i.id, x.id)}>Download</button>
      ${btCanWrite() ? `<button class="btn btn-sm btn-secondary" ${dataAct('btDocDelete', i.id, x.id)} title="Remove">✕</button>` : ''}
    </div>`).join('') || '<p class="u-muted" style="font-size:.85rem;margin:0 0 4px">No attachments yet.</p>';
    const uploader = btCanWrite() ? `<div style="margin-top:14px;border-top:1px solid var(--border);padding-top:12px">
      <div class="form-group"><label>Attachment type</label>
        <select id="bt-doc-type" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:7px"><option value="invoice_pdf">Invoice PDF</option><option value="submission_proof">Submission proof</option><option value="other">Other</option></select></div>
      <input type="file" id="bt-doc-file" accept="application/pdf,image/*,.pdf" style="font-size:.84rem">
      <div style="margin-top:8px"><button class="btn btn-sm btn-primary" ${dataAct('btDocUpload', i.id)}>⬆ Upload</button></div>
      <div class="u-subtiny" style="margin-top:4px">Invoice PDF or submission proof (PDF / image), up to 10 MB.</div></div>` : '';
    return list + uploader;
  }
  // history
  const hs = APP._bt.drawer.history || [];
  return `<div style="display:grid;gap:8px">${hs.map(e => `<div style="border-left:2px solid var(--border);padding:2px 0 6px 10px">
    <div style="font-size:.82rem;font-weight:600">${h((e.action || '').replace(/^BILLING_/, '').replace(/_/g, ' ').toLowerCase())}</div>
    <div class="u-subtiny">${h(e.actor_name || '—')} · ${fmtDate((e.created_at || '').slice(0, 10))}${e.new_value ? ' · ' + h(String(e.new_value).slice(0, 60)) : ''}</div></div>`).join('') || '<p class="u-muted" style="font-size:.85rem;margin:0">No history yet.</p>'}</div>`;
}
function btDateRow(id, label, val) {
  return `<div style="display:flex;gap:10px;align-items:center;justify-content:space-between">
    <label for="${id}" style="font-size:.84rem">${label}</label>
    <input type="date" id="${id}" value="${val || ''}" style="padding:6px 9px;border:1px solid var(--border);border-radius:7px;background:var(--surface);color:var(--text)"></div>`;
}

function btRecordForm(id) {
  openModal('Record invoice',
    `<p class="u-muted" style="font-size:.84rem;margin:0 0 10px">Enter the actual invoice details from your accounting system. This marks the selected DCs as billed.</p>
     <div class="form-group"><label>Invoice number <span style="color:var(--danger)">*</span></label><input type="text" id="ri-no" placeholder="e.g. INV-2026-0142"></div>
     <div class="form-group"><label>Invoice date <span style="color:var(--danger)">*</span></label><input type="date" id="ri-date" value="${new Date().toISOString().slice(0, 10)}"></div>
     <div style="display:flex;gap:10px">
       <div class="form-group" style="flex:1"><label>Taxable amount</label><input type="number" id="ri-tax" step="0.01" oninput="btRecalc()"></div>
       <div class="form-group" style="flex:1"><label>GST</label><input type="number" id="ri-gst" step="0.01" oninput="btRecalc()"></div></div>
     <div class="form-group"><label>Amount with tax <span style="color:var(--danger)">*</span></label><input type="number" id="ri-total" step="0.01"></div>`,
    `<button class="btn btn-secondary" ${dataAct('btOpen', id)}>Back</button><button class="btn btn-primary" ${dataAct('btRecordSubmit', id)}>Record</button>`);
}
function btRecalc() {
  const t = Number(document.getElementById('ri-tax')?.value) || 0;
  const g = Number(document.getElementById('ri-gst')?.value) || 0;
  const tot = document.getElementById('ri-total'); if (tot && (t || g)) tot.value = (Math.round((t + g) * 100) / 100);
  btVarCheck();
}
// Show the variance-reason field when the recorded total differs from the allocated DC value.
function btVarCheck() {
  const wrap = document.getElementById('ri-var-wrap'); if (!wrap) return;
  const alloc = Number(APP._bt.drawer?.inv?.allocated_value || 0);
  const total = Number(document.getElementById('ri-total')?.value) || 0;
  const tol = Math.max(1, alloc * 0.005);
  wrap.style.display = (alloc > 0 && Math.abs(total - alloc) > tol) ? '' : 'none';
}
async function btRecordSubmit(id) {
  const invoice_no = (document.getElementById('ri-no')?.value || '').trim();
  const invoice_date = document.getElementById('ri-date')?.value || '';
  const taxable_amount = Number(document.getElementById('ri-tax')?.value) || 0;
  const gst_amount = Number(document.getElementById('ri-gst')?.value) || 0;
  const total_amount = Number(document.getElementById('ri-total')?.value) || 0;
  const variance_reason = (document.getElementById('ri-var')?.value || '').trim();
  if (!invoice_no) { showToast('Invoice number is required', 'error'); return; }
  if (!invoice_date) { showToast('Invoice date is required', 'error'); return; }
  if (!(total_amount > 0)) { showToast('Amount with tax is required', 'error'); return; }
  const alloc = Number(APP._bt.drawer?.inv?.allocated_value || 0);
  if (alloc > 0 && Math.abs(total_amount - alloc) > Math.max(1, alloc * 0.005) && !variance_reason) {
    btVarCheck(); showToast('This differs from the allocated DC value — add a reason', 'error'); return;
  }
  const r = await api(`/billing/invoices/${id}/record`, { method: 'POST', body: JSON.stringify({ invoice_no, invoice_date, taxable_amount, gst_amount, total_amount, variance_reason }) });
  if (!r) return;
  if (r.status === 'PendingVerification') { showToast('Submitted for verification.'); if (APP._bt.drawer) APP._bt.drawer.tab = 'invoice'; }
  else { showToast(`Invoice ${invoice_no} recorded — DCs billed.`); if (APP._bt.drawer) APP._bt.drawer.tab = 'submission'; }
  btDrawerReload();
}
async function btVerify(id, decision) {
  const r = await api(`/billing/invoices/${id}/verify`, { method: 'POST', body: JSON.stringify({ decision }) });
  if (!r) return; showToast('Invoice verified & finalised.'); if (APP._bt.drawer) APP._bt.drawer.tab = 'submission'; btDrawerReload();
}
function btReverse(id) {
  openModal('Reverse invoice',
    `<p class="u-muted" style="font-size:.84rem;margin:0 0 10px">This un-bills the invoice's delivery challans and moves it to <b>Correction required</b>, where it can be fixed and re-recorded. The owner is notified.</p>
     <div class="form-group"><label>Reason <span style="color:var(--danger)">*</span></label><textarea id="rv-r" rows="2" placeholder="Why is this invoice being reversed?"></textarea></div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button><button class="btn btn-danger" ${dataAct('btReverseSubmit', id)}>Reverse invoice</button>`);
}
async function btReverseSubmit(id) {
  const reason = (document.getElementById('rv-r')?.value || '').trim();
  if (!reason) { showToast('A reason is required', 'error'); return; }
  const r = await api(`/billing/invoices/${id}/reverse`, { method: 'POST', body: JSON.stringify({ reason }) });
  if (!r) return; closeModal(); showToast(`Invoice reversed — ${r.released_dcs || 0} DC${(r.released_dcs === 1) ? '' : 's'} released for correction.`); if (APP._bt.drawer) APP._bt.drawer.tab = 'invoice'; btDrawerReload();
}
function btHold(id) {
  openModal('Put task on hold',
    `<p class="u-muted" style="font-size:.84rem;margin:0 0 10px">A held task is paused and cannot be recorded until released.</p>
     <div class="form-group"><label>Reason <span style="color:var(--danger)">*</span></label><textarea id="hold-r" rows="2" placeholder="Why is this on hold?"></textarea></div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button><button class="btn btn-warning" ${dataAct('btHoldSubmit', id)}>Put on hold</button>`);
}
async function btHoldSubmit(id) {
  const reason = (document.getElementById('hold-r')?.value || '').trim();
  if (!reason) { showToast('A reason is required', 'error'); return; }
  const r = await api(`/billing/invoices/${id}/hold`, { method: 'POST', body: JSON.stringify({ reason }) });
  if (!r) return; closeModal(); showToast('Task put on hold.'); btDrawerReload();
}
async function btUnhold(id) {
  const r = await api(`/billing/invoices/${id}/unhold`, { method: 'POST', body: '{}' });
  if (!r) return; showToast('Hold released.'); btDrawerReload();
}
function btVerifyReject(id) {
  openModal('Send invoice back',
    `<div class="form-group"><label>Reason <span style="color:var(--danger)">*</span></label><textarea id="vr-c" rows="2" placeholder="What needs correcting?"></textarea></div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button><button class="btn btn-danger" ${dataAct('btVerifyRejectSubmit', id)}>Send back</button>`);
}
async function btVerifyRejectSubmit(id) {
  const comment = (document.getElementById('vr-c')?.value || '').trim();
  if (!comment) { showToast('A reason is required', 'error'); return; }
  const r = await api(`/billing/invoices/${id}/verify`, { method: 'POST', body: JSON.stringify({ decision: 'reject', comment }) });
  if (!r) return; closeModal(); showToast('Sent back for correction — owner notified.'); if (APP._bt.drawer) APP._bt.drawer.tab = 'invoice'; btDrawerReload();
}
async function btSubmissionSave(id) {
  const g = x => document.getElementById(x)?.value || null;
  const t = x => (document.getElementById(x)?.value || '').trim() || null;
  const r = await api(`/billing/invoices/${id}/submission`, { method: 'POST', body: JSON.stringify({
    email_date: g('se-email'), portal_date: g('se-portal'), hardcopy_date: g('se-hard'), submitted_date: g('se-sub'), remarks: g('se-remarks'),
    ack_reference: t('se-ackref'), ack_date: g('se-ackdate'),
  }) });
  if (!r) return; showToast(`Submission updated — ${r.submission_status}.`); btDrawerReload();
}
async function btCancelInvoice(id) {
  const r = await api(`/billing/invoices/${id}/cancel`, { method: 'POST', body: '{}' });
  if (!r) return; showToast('Draft cancelled — DCs released.'); btDrawerClose(); if (APP._bt.tab === 'invoices') btInvoices(document.getElementById('bt-body'));
}

// Add DCs to an existing (often auto-generated) draft task.
async function btAddDcsForm(id, clientId) {
  const r = await api(`/billing/clients/${clientId}/unbilled`);
  if (!r) return;
  const list = r.in_period || [];
  openModal('Add delivery challans',
    list.length ? `<div class="table-wrap" style="max-height:50vh;overflow:auto"><table class="table">
      <thead><tr><th><input type="checkbox" id="ad-all"></th><th>DC #</th><th>Category</th><th>Delivered</th><th class="u-right">Value</th></tr></thead>
      <tbody>${list.map(d => `<tr><td><input type="checkbox" data-addc="${h(d.id)}"></td><td><b>${h(d.dc_number || d.id)}</b></td><td>${h(d.category || '—')}</td><td>${fmtDate(d.delivered_at || d.dispatched_at)}</td><td class="u-right">${fmt(d.dc_value)}</td></tr>`).join('')}</tbody></table></div>`
      : `<p class="u-muted" style="margin:0">No unbilled challans available for this client.</p>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Back</button>${list.length ? `<button class="btn btn-primary" ${dataAct('btAddDcsSubmit', id)}>Add selected</button>` : ''}`);
  const all = document.getElementById('ad-all');
  if (all) all.onchange = () => document.querySelectorAll('[data-addc]').forEach(cb => { cb.checked = all.checked; });
}
async function btAddDcsSubmit(id) {
  const ids = [...document.querySelectorAll('[data-addc]:checked')].map(cb => cb.dataset.addc);
  if (!ids.length) { showToast('Select at least one DC', 'error'); return; }
  const r = await api(`/billing/invoices/${id}/add-dcs`, { method: 'POST', body: JSON.stringify({ dc_ids: ids }) });
  if (!r) return; closeModal(); showToast(`${r.dc_count} DC${r.dc_count > 1 ? 's' : ''} on this invoice (${fmt(r.allocated_value)}).`); if (APP._bt.drawer) APP._bt.drawer.tab = 'dcs'; btDrawerReload();
}

// ── Billing Rules ─────────────────────────────────────────────────────────────
const BT_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const BT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const BT_FREQ_LABEL = { Weekly: 'Weekly', Fortnightly: 'Twice monthly', Monthly: 'Monthly', TwoMonthly: 'Every two months', Quarterly: 'Quarterly', AdHoc: 'Ad hoc' };
const BT_FREQ_ALL = ['Weekly', 'Fortnightly', 'Monthly', 'TwoMonthly', 'Quarterly', 'AdHoc'];

async function btRules(body) {
  const r = await api('/billing/rules'); if (!r) return;
  const rules = r.rules || [];
  APP._bt._rules = rules;
  body.innerHTML = `
    <div style="display:flex;gap:10px;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap">
      <span class="u-muted" style="font-size:.84rem">Rules drive the schedule: each active rule auto-generates a billing task per period.</span>
      ${btIsManager() ? `<span style="display:flex;gap:8px"><button class="btn btn-secondary btn-sm" ${dataAct('btGenerate')}>↻ Generate now</button><button class="btn btn-primary btn-sm" ${dataAct('btRuleForm', '')}>＋ New rule</button></span>` : '<span class="u-muted" style="font-size:.76rem">Read-only</span>'}
    </div>
    <div class="card"><div class="table-wrap"><table class="table">
      <thead><tr><th>Rule</th><th>Client</th><th>Category</th><th>Frequency</th><th>Owner</th><th>Targets (prep/sub)</th><th>Effective</th><th>Status</th><th></th></tr></thead>
      <tbody>${rules.map(x => `<tr${x.active ? '' : ' style="opacity:.55"'}>
        <td><b>${h(x.rule_name)}</b></td>
        <td>${h(x.client_name || '—')}</td>
        <td>${x.category ? h(x.category) : '<span class="u-muted">All</span>'}</td>
        <td>${h(BT_FREQ_LABEL[x.frequency] || x.frequency)}${x.frequency === 'Weekly' && x.closing_weekday != null ? ` · ${BT_WEEKDAYS[x.closing_weekday]}` : ''}${x.frequency === 'Monthly' && x.cutoff_day ? ` · cut-off ${x.cutoff_day}` : ''}${(x.frequency === 'TwoMonthly' || x.frequency === 'Quarterly') && x.anchor_month ? ` · from ${BT_MONTHS[x.anchor_month - 1]}` : ''}</td>
        <td>${h(x.primary_owner_name || '—')}${x.backup_owner_name ? `<div class="u-subtiny">backup: ${h(x.backup_owner_name)}</div>` : ''}</td>
        <td>${x.prep_target_days}d / ${x.submission_target_days}d${x.use_working_days ? ' <span class="u-subtiny">(working)</span>' : ''}</td>
        <td>${x.effective_start ? fmtDate(x.effective_start) : '—'}${x.effective_end ? ' → ' + fmtDate(x.effective_end) : ''}</td>
        <td><span class="badge ${x.active ? 'badge-success' : ''}" style="${x.active ? '' : 'background:var(--bg);border:1px solid var(--border)'}">${x.active ? 'Active' : 'Inactive'}</span></td>
        <td style="white-space:nowrap">${btIsManager() ? `<button class="btn btn-sm btn-secondary" ${dataAct('btRuleForm', x.id)}>Edit</button> <button class="btn btn-sm btn-secondary" ${dataAct('btToggleRule', x.id, x.active ? 0 : 1)}>${x.active ? 'Deactivate' : 'Activate'}</button>` : '—'}</td>
      </tr>`).join('') || '<tr><td colspan="9" class="u-empty">No billing rules yet. Create one to start the schedule.</td></tr>'}
      </tbody></table></div></div>`;
}

function btRuleForm(id) {
  const rule = id ? (APP._bt._rules || []).find(r => r.id === id) : null;
  // refresh rule cache from the last list render if needed
  const clients = APP._bt.clients || [], owners = APP._bt.users || [];
  const g = (k, d) => rule ? (rule[k] ?? d) : d;
  const freq = g('frequency', 'Monthly');
  openModal(id ? 'Edit billing rule' : 'New billing rule',
    `<div style="display:flex;gap:10px"><div class="form-group" style="flex:2"><label>Rule name <span style="color:var(--danger)">*</span></label><input type="text" id="br-name" value="${h(g('rule_name', ''))}" placeholder="e.g. Chaayos — monthly, Pantry"></div>
       <div class="form-group" style="flex:1"><label>Category</label><select id="br-cat"><option value="">All categories</option>${[...BT_CATEGORIES, ...((rule && rule.category && !BT_CATEGORIES.includes(rule.category)) ? [rule.category] : [])].map(ct => `<option ${g('category', '') === ct ? 'selected' : ''}>${h(ct)}</option>`).join('')}</select></div></div>
     <div class="form-group"><label>Client <span style="color:var(--danger)">*</span></label><select id="br-client" ${id ? 'disabled' : ''}><option value="">Select…</option>${clients.map(c => `<option value="${h(c.id)}" ${g('client_id', APP._bt.clientId) === c.id ? 'selected' : ''}>${h(c.name)}</option>`).join('')}</select></div>
     <div style="display:flex;gap:10px"><div class="form-group" style="flex:1"><label>Frequency</label><select id="br-freq" onchange="btRuleFreqHint()">${BT_FREQ_ALL.map(f => `<option value="${f}" ${freq === f ? 'selected' : ''}>${BT_FREQ_LABEL[f]}</option>`).join('')}</select></div>
       <div class="form-group" style="flex:1"><label>Cut-off detail <span id="br-cut-hint" class="u-subtiny"></span></label>
         <select id="br-wday" style="display:none">${BT_WEEKDAYS.map((w, i) => `<option value="${i}" ${Number(g('closing_weekday', 0)) === i ? 'selected' : ''}>${w}</option>`).join('')}</select>
         <input type="number" id="br-cutoff" min="1" max="28" placeholder="Day of month (blank = month end)" value="${g('cutoff_day', '') || ''}" style="display:none">
         <select id="br-anchor" style="display:none">${BT_MONTHS.map((m, i) => `<option value="${i + 1}" ${Number(g('anchor_month', 1)) === i + 1 ? 'selected' : ''}>${m}</option>`).join('')}</select>
         <span id="br-cut-none" class="u-muted" style="font-size:.8rem">No extra setting</span></div></div>
     <div style="display:flex;gap:10px"><div class="form-group" style="flex:1"><label>Primary owner</label><select id="br-owner"><option value="">Unassigned</option>${owners.map(u => `<option value="${h(u.id)}" ${g('primary_owner', '') === u.id ? 'selected' : ''}>${h(u.name)}</option>`).join('')}</select></div>
       <div class="form-group" style="flex:1"><label>Backup owner</label><select id="br-backup"><option value="">None</option>${owners.map(u => `<option value="${h(u.id)}" ${g('backup_owner', '') === u.id ? 'selected' : ''}>${h(u.name)}</option>`).join('')}</select></div></div>
     <div style="display:flex;gap:10px"><div class="form-group" style="flex:1"><label>Prep target (days after cut-off)</label><input type="number" id="br-prep" min="0" value="${g('prep_target_days', 2)}"></div>
       <div class="form-group" style="flex:1"><label>Submission target (days)</label><input type="number" id="br-sub" min="0" value="${g('submission_target_days', 5)}"></div></div>
     <label style="display:block;font-size:.86rem;margin-bottom:8px"><input type="checkbox" id="br-wd" ${Number(g('use_working_days', 0)) ? 'checked' : ''}> Count targets in working days</label>
     <div style="display:flex;gap:10px"><div class="form-group" style="flex:1"><label>Effective from</label><input type="date" id="br-eff" value="${g('effective_start', new Date().toISOString().slice(0, 10))}"></div>
       <div class="form-group" style="flex:1"><label>Effective to (optional)</label><input type="date" id="br-effend" value="${g('effective_end', '') || ''}"></div></div>
     <div class="form-group"><label>Required submission channels</label>
       <label style="font-weight:400;font-size:.86rem;margin-right:12px"><input type="checkbox" id="br-email" ${Number(g('req_email', 1)) ? 'checked' : ''}> Email</label>
       <label style="font-weight:400;font-size:.86rem;margin-right:12px"><input type="checkbox" id="br-hard" ${Number(g('req_hardcopy', 0)) ? 'checked' : ''}> Hard copy</label>
       <label style="font-weight:400;font-size:.86rem"><input type="checkbox" id="br-signed" ${Number(g('req_signed_dc', 0)) ? 'checked' : ''}> Signed DC</label></div>
     <div class="form-group"><label>Default PO (optional)</label><input type="text" id="br-po" value="${h(g('po_default', '') || '')}"></div>
     <div class="form-group"><label>Standing instructions</label><textarea id="br-inst" rows="2">${h(g('instructions', '') || '')}</textarea></div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button><button class="btn btn-primary" ${dataAct('btRuleSave', id)}>${id ? 'Save' : 'Create rule'}</button>`);
  btRuleFreqHint();
}
function btRuleFreqHint() {
  const f = document.getElementById('br-freq')?.value;
  const show = (el, on) => { const e = document.getElementById(el); if (e) e.style.display = on ? '' : 'none'; };
  show('br-wday', f === 'Weekly'); show('br-cutoff', f === 'Monthly'); show('br-anchor', f === 'TwoMonthly' || f === 'Quarterly');
  show('br-cut-none', !['Weekly', 'Monthly', 'TwoMonthly', 'Quarterly'].includes(f));
  const hint = document.getElementById('br-cut-hint');
  if (hint) hint.textContent = f === 'Weekly' ? '(closing weekday)' : f === 'Monthly' ? '(closing day)' : (f === 'TwoMonthly' || f === 'Quarterly') ? '(window start month)' : '';
}
async function btRuleSave(id) {
  const v = x => document.getElementById(x);
  const freq = v('br-freq').value;
  const body = {
    rule_name: v('br-name').value.trim(), category: v('br-cat').value.trim() || null, frequency: freq,
    primary_owner: v('br-owner').value || null, backup_owner: v('br-backup').value || null,
    prep_target_days: Number(v('br-prep').value) || 0, submission_target_days: Number(v('br-sub').value) || 0,
    use_working_days: v('br-wd').checked, effective_start: v('br-eff').value || null, effective_end: v('br-effend').value || null,
    req_email: v('br-email').checked, req_hardcopy: v('br-hard').checked, req_signed_dc: v('br-signed').checked,
    po_default: v('br-po').value.trim() || null, instructions: v('br-inst').value.trim() || null,
    closing_weekday: freq === 'Weekly' ? Number(v('br-wday').value) : null,
    cutoff_day: freq === 'Monthly' && v('br-cutoff').value ? Number(v('br-cutoff').value) : null,
    anchor_month: (freq === 'TwoMonthly' || freq === 'Quarterly') ? Number(v('br-anchor').value) : null,
  };
  if (!body.rule_name) { showToast('Rule name is required', 'error'); return; }
  let r;
  if (id) r = await api(`/billing/rules/${id}`, { method: 'PUT', body: JSON.stringify(body) });
  else { body.client_id = v('br-client').value; if (!body.client_id) { showToast('Select a client', 'error'); return; } r = await api('/billing/rules', { method: 'POST', body: JSON.stringify(body) }); }
  if (!r) return; closeModal(); showToast(id ? 'Rule saved.' : 'Rule created.'); btRender();
}
async function btToggleRule(id, active) {
  const r = await api(`/billing/rules/${id}`, { method: 'PUT', body: JSON.stringify({ active: !!active }) });
  if (!r) return; showToast(active ? 'Rule activated.' : 'Rule deactivated.'); btRender();
}

// ── Reports (FR-014 KPIs + FR-015 reports) ────────────────────────────────────
async function btReports(body) {
  const r = await api('/billing/reports'); if (!r) return;
  const k = r.kpis || {}, R = r.reports || {};
  const tile = (label, value, sub, accent) => tileHtml({ label, value, sub: sub || '', accent: accent || 'var(--navy)' });
  const money = v => fmt(v || 0);
  // Grouped table: client / category / owner / PO
  const grp = (title, data, labelHead) => `<div class="card" style="margin-bottom:12px"><div class="card-header"><span>${title}</span><button class="btn btn-sm btn-secondary" ${dataAct('btReportCsv', title)}>⬇ CSV</button></div>
    <div class="table-wrap"><table class="table"><thead><tr><th>${labelHead}</th><th class="u-right">Tasks</th><th class="u-right">Estimated</th><th class="u-right">Generated</th><th class="u-right">Actual</th><th class="u-right">Submitted</th><th class="u-right">Overdue</th></tr></thead>
    <tbody>${(data || []).map(g => `<tr><td><b>${h(g.label)}</b></td><td class="u-right">${g.tasks}</td><td class="u-right">${money(g.estimated)}</td><td class="u-right">${g.generated}</td><td class="u-right">${money(g.actual)}</td><td class="u-right">${g.submitted}</td><td class="u-right">${g.overdue ? `<span style="color:var(--danger);font-weight:700">${g.overdue}</span>` : '0'}</td></tr>`).join('') || `<tr><td colspan="7" class="u-empty">No data</td></tr>`}</tbody></table></div></div>`;
  const overdueTbl = `<div class="card" style="margin-bottom:12px"><div class="card-header"><span>Overdue (${(R.overdue || []).length})</span><button class="btn btn-sm btn-secondary" ${dataAct('btReportCsv', 'Overdue')}>⬇ CSV</button></div>
    <div class="table-wrap"><table class="table"><thead><tr><th>Client</th><th>Category</th><th>Owner</th><th>Milestone</th><th>Target</th><th class="u-right">Days</th><th class="u-right">Amount</th></tr></thead>
    <tbody>${(R.overdue || []).map(x => `<tr ${dataAct('btOpen', x.id)} style="cursor:pointer"><td><b>${h(x.client)}</b></td><td>${h(x.category || '—')}</td><td>${h(x.owner || '—')}</td><td>${h(x.milestone)}</td><td>${x.target ? fmtDate(x.target) : '—'}</td><td class="u-right" style="color:var(--danger);font-weight:700">${x.days}d</td><td class="u-right">${money(x.amount)}</td></tr>`).join('') || `<tr><td colspan="7" class="u-empty">Nothing overdue 🎉</td></tr>`}</tbody></table></div></div>`;
  const pendTbl = `<div class="card" style="margin-bottom:12px"><div class="card-header"><span>Pending submission (${(R.pending_submission || []).length})</span><button class="btn btn-sm btn-secondary" ${dataAct('btReportCsv', 'Pending submission')}>⬇ CSV</button></div>
    <div class="table-wrap"><table class="table"><thead><tr><th>Client</th><th>Invoice</th><th>Owner</th><th>Status</th><th>Target</th><th class="u-right">Amount</th></tr></thead>
    <tbody>${(R.pending_submission || []).map(x => `<tr ${dataAct('btOpen', x.id)} style="cursor:pointer"><td><b>${h(x.client)}</b></td><td>${h(x.invoice_no || '—')}</td><td>${h(x.owner || '—')}</td><td>${btSubBadge(x.submission_status)}</td><td>${x.target ? fmtDate(x.target) : '—'}</td><td class="u-right">${money(x.amount)}</td></tr>`).join('') || `<tr><td colspan="6" class="u-empty">All submitted</td></tr>`}</tbody></table></div></div>`;
  const hcTbl = `<div class="card" style="margin-bottom:12px"><div class="card-header"><span>Hard copy pending (${(R.hardcopy_pending || []).length})</span><button class="btn btn-sm btn-secondary" ${dataAct('btReportCsv', 'Hard copy pending')}>⬇ CSV</button></div>
    <div class="table-wrap"><table class="table"><thead><tr><th>Client</th><th>Invoice</th><th>Submission target</th></tr></thead>
    <tbody>${(R.hardcopy_pending || []).map(x => `<tr ${dataAct('btOpen', x.id)} style="cursor:pointer"><td><b>${h(x.client)}</b></td><td>${h(x.invoice_no || '—')}</td><td>${x.target ? fmtDate(x.target) : '—'}</td></tr>`).join('') || `<tr><td colspan="3" class="u-empty">None pending</td></tr>`}</tbody></table></div></div>`;
  APP._bt._reports = R;
  body.innerHTML = `
    <div class="tile-grid" style="grid-template-columns:repeat(auto-fill,minmax(160px,1fr));margin-bottom:18px">
      ${tile('Unbilled DCs', k.unbilled_dcs || 0, money(k.unbilled_value) + ' to bill', (k.unbilled_dcs ? 'var(--warning)' : 'var(--success)'))}
      ${tile('Pending tasks', k.pending_tasks || 0, 'not yet invoiced')}
      ${tile('Generated', money(k.generated_value), (k.generated_count || 0) + ' invoices', 'var(--success)')}
      ${tile('Pending submission', money(k.pending_submission_value), (k.pending_submission_count || 0) + ' invoices', (k.pending_submission_count ? '#B5731A' : 'var(--success)'))}
      ${tile('Submission %', (k.submission_completion_pct || 0) + '%', 'completed')}
      ${tile('On-time %', (k.on_time_pct || 0) + '%', 'by target')}
      ${tile('Overdue', k.overdue_count || 0, 'invoice or submission', (k.overdue_count ? 'var(--danger)' : 'var(--success)'))}
      ${tile('Turnaround', (k.turnaround_days || 0) + 'd', 'invoice → submitted')}
    </div>
    ${overdueTbl}
    ${grp('By client', R.by_client, 'Client')}
    ${grp('By category', R.by_category, 'Category')}
    ${grp('By owner (workload)', R.by_owner, 'Owner')}
    ${pendTbl}
    ${hcTbl}
    ${grp('By PO', R.po_wise, 'PO')}`;
}
function btReportCsv(title) {
  const R = APP._bt._reports || {};
  const sets = {
    'By client': R.by_client, 'By category': R.by_category, 'By owner (workload)': R.by_owner, 'By PO': R.po_wise,
  };
  let header, lines = [];
  const esc = v => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  if (sets[title]) { header = ['Label', 'Tasks', 'Estimated', 'Generated', 'Actual', 'Submitted', 'Overdue']; lines = (sets[title] || []).map(g => [g.label, g.tasks, g.estimated, g.generated, g.actual, g.submitted, g.overdue]); }
  else if (title === 'Overdue') { header = ['Client', 'Category', 'Owner', 'Milestone', 'Target', 'Days', 'Amount']; lines = (R.overdue || []).map(x => [x.client, x.category, x.owner, x.milestone, x.target, x.days, x.amount]); }
  else if (title === 'Pending submission') { header = ['Client', 'Invoice', 'Owner', 'Status', 'Target', 'Amount']; lines = (R.pending_submission || []).map(x => [x.client, x.invoice_no, x.owner, x.submission_status, x.target, x.amount]); }
  else if (title === 'Hard copy pending') { header = ['Client', 'Invoice', 'Submission target']; lines = (R.hardcopy_pending || []).map(x => [x.client, x.invoice_no, x.target]); }
  else return;
  const csv = [header.map(esc).join(',')].concat(lines.map(r => r.map(esc).join(','))).join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `billing-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); URL.revokeObjectURL(a.href);
  showToast('Exported.');
}

// ── Ownership reassignment (FR-008) ───────────────────────────────────────────
function btReassignForm(id) {
  const owners = APP._bt.users || [];
  openModal('Reassign owner',
    `<div class="form-group"><label>New owner <span style="color:var(--danger)">*</span></label>
       <select id="rg-owner"><option value="">Select…</option>${owners.map(u => `<option value="${h(u.id)}">${h(u.name)}</option>`).join('')}</select></div>
     <div class="form-group"><label>Reason <span style="color:var(--danger)">*</span></label><textarea id="rg-reason" rows="2" placeholder="Why is this being reassigned?"></textarea></div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button><button class="btn btn-primary" ${dataAct('btReassignSubmit', id)}>Reassign</button>`);
}
async function btReassignSubmit(id) {
  const owner = document.getElementById('rg-owner')?.value || '';
  const reason = (document.getElementById('rg-reason')?.value || '').trim();
  if (!owner) { showToast('Select an owner', 'error'); return; }
  if (!reason) { showToast('A reason is required', 'error'); return; }
  const r = await api(`/billing/invoices/${id}/reassign`, { method: 'POST', body: JSON.stringify({ owner, reason }) });
  if (!r) return; closeModal(); showToast('Owner reassigned — new owner notified.'); btDrawerReload();
}
// Bulk reassign from the register selection.
function btBulkReassignForm() {
  const ids = [...(APP._bt.regSel || new Set())];
  if (!ids.length) { showToast('Select tasks first', 'error'); return; }
  const owners = APP._bt.users || [];
  openModal(`Reassign ${ids.length} task${ids.length > 1 ? 's' : ''}`,
    `<div class="form-group"><label>New owner <span style="color:var(--danger)">*</span></label>
       <select id="rg-owner"><option value="">Select…</option>${owners.map(u => `<option value="${h(u.id)}">${h(u.name)}</option>`).join('')}</select></div>
     <div class="form-group"><label>Reason <span style="color:var(--danger)">*</span></label><textarea id="rg-reason" rows="2"></textarea></div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button><button class="btn btn-primary" ${dataAct('btBulkReassignSubmit')}>Reassign ${ids.length}</button>`);
}
async function btBulkReassignSubmit() {
  const ids = [...(APP._bt.regSel || new Set())];
  const owner = document.getElementById('rg-owner')?.value || '';
  const reason = (document.getElementById('rg-reason')?.value || '').trim();
  if (!owner) { showToast('Select an owner', 'error'); return; }
  if (!reason) { showToast('A reason is required', 'error'); return; }
  const r = await api('/billing/invoices/reassign', { method: 'POST', body: JSON.stringify({ ids, owner, reason }) });
  if (!r) return; closeModal(); APP._bt.regSel = new Set();
  showToast(`${r.reassigned} task${r.reassigned === 1 ? '' : 's'} reassigned${r.errors && r.errors.length ? `, ${r.errors.length} skipped` : ''}.`);
  btInvoices(document.getElementById('bt-body'));
}
function btRegToggleSel(id) {
  APP._bt.regSel = APP._bt.regSel || new Set();
  if (APP._bt.regSel.has(id)) APP._bt.regSel.delete(id); else APP._bt.regSel.add(id);
  const bar = document.getElementById('bt-bulkbar'); if (bar) btBulkBarRender();
}
function btBulkBarRender() {
  const bar = document.getElementById('bt-bulkbar'); if (!bar) return;
  const n = (APP._bt.regSel || new Set()).size;
  bar.innerHTML = n ? `<div style="position:sticky;bottom:10px;margin-top:10px;background:var(--navy);color:#fff;border-radius:12px;padding:10px 14px;display:flex;gap:12px;align-items:center;justify-content:space-between">
    <span><b>${n}</b> selected</span>
    <span style="display:flex;gap:8px"><button class="btn btn-sm" ${dataAct('btRegClearSel')} style="border-color:#fff;background:transparent;color:#fff">Clear</button>
    <button class="btn btn-sm btn-primary" ${dataAct('btBulkReassignForm')}>↪ Reassign selected</button></span></div>` : '';
}
function btRegClearSel() { APP._bt.regSel = new Set(); btInvoices(document.getElementById('bt-body')); }
