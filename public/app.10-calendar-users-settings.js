/* ============================================================
   DELIVERY CALENDAR — Phase 1
   Month planner + right rail over existing delivery challans:
   at-risk flags, next-7-days, 14-day agenda, reschedule in place.
   ============================================================ */
let _dcal = null;

function dcalKey(d) { return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
// Which date a DC sits on: delivered → delivery date; else planned date; else dispatch; else creation.
function dcalDcDate(dc) {
  if (dc.status === 'DELIVERED' && dc.delivered_at) return String(dc.delivered_at).slice(0,10);
  if (dc.scheduled_date) return String(dc.scheduled_date).slice(0,10);
  if (dc.dispatched_at)  return String(dc.dispatched_at).slice(0,10);
  if (dc.delivered_at)   return String(dc.delivered_at).slice(0,10);
  return String(dc.created_at||'').slice(0,10);
}
function dcalIsRisk(dc, k) { return !['DELIVERED','CANCELLED','RETURNED'].includes(dc.status) && k && k < dcalKey(new Date()); }
function dcalCls(dc, k) {
  if (dc.status === 'DELIVERED') return 'del';
  if (dcalIsRisk(dc, k)) return 'ris';
  if (['IN_TRANSIT','DISPATCHED'].includes(dc.status)) return 'tra';
  return 'sch';
}

async function renderDeliveryCalendar(el) {
  el.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading deliveries…</p></div>`;
  const [dcs, sos, pol] = await Promise.all([
    api('/delivery-challans'),
    api('/standing-orders').catch(() => null),
    api('/delivery-calendar/settings').catch(() => null),
  ]);
  if (!dcs) { el.innerHTML = '<div style="padding:32px;text-align:center;color:var(--text-muted)">Could not load deliveries.</div>'; return; }
  const now = new Date();
  _dcal = { y: now.getFullYear(), m: now.getMonth(), sel: dcalKey(now), view: 'month', client: '', status: '', dcs, sos: sos || [],
    pol: pol || { email_t1: true, dayof: true, ghost_nudge: true, capacity: 6 } };
  const clients = [...new Set(dcs.map(d => d.client_name).filter(Boolean))].sort();

  el.innerHTML = `
  ${pageHeader('Delivery Calendar', 'Pre-planned deliveries — booked, in transit, delivered & at risk on one calendar')}
  <style id="dcal-style">
    #dcal-kpis{display:grid;grid-template-columns:repeat(5,1fr);gap:10px;margin-bottom:14px}
    @media(max-width:860px){#dcal-kpis{grid-template-columns:repeat(2,1fr)}}
    .dcal-kp{background:var(--surface);border:1px solid var(--border);border-top:3px solid var(--navy);border-radius:11px;padding:10px 13px;text-align:left;font-family:inherit}
    .dcal-kp .l{font-size:.62rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--text-muted)}
    .dcal-kp .v{font-size:1.35rem;font-weight:800;color:var(--navy);line-height:1.15;margin-top:2px}
    .dcal-kp .s{font-size:.66rem;color:var(--text-muted)}
    .dcal-kp.com{border-top-color:var(--success)} .dcal-kp.com .v{color:var(--success)}
    .dcal-kp.upc{border-top-color:#2f6bd6}
    .dcal-kp.ris{border-top-color:var(--danger);cursor:pointer;transition:.13s} .dcal-kp.ris .v{color:var(--danger)}
    .dcal-kp.ris:hover{border-color:var(--danger)}
    .dcal-kp.rec{border-top-color:var(--primary)} .dcal-kp.rec .v{color:var(--primary-hover)}
    #dcal-body{display:grid;grid-template-columns:1fr 290px;gap:14px;align-items:start}
    @media(max-width:1000px){#dcal-body{grid-template-columns:1fr}}
    .dcal-grid{display:grid;grid-template-columns:repeat(7,1fr);min-width:680px}
    .dcal-dow{padding:7px 9px;font-size:.62rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--text-muted);border-bottom:1px solid var(--border)}
    .dcal-day{min-height:92px;border:none;border-bottom:1px solid var(--border-light);border-right:1px solid var(--border-light);padding:6px 7px;cursor:pointer;background:var(--surface);text-align:left;font-family:inherit;transition:.12s}
    .dcal-day:nth-child(7n){border-right:none}
    .dcal-day:hover{background:var(--surface-2)}
    .dcal-day.out{background:var(--surface-2);opacity:.55}
    .dcal-day.sel{box-shadow:inset 0 0 0 2px var(--primary)}
    .dcal-day .dn{font-size:.74rem;font-weight:700;color:var(--text-muted);display:flex;align-items:center;gap:5px}
    .dcal-day.today .dn i{font-style:normal;background:var(--primary);color:#fff;border-radius:50%;width:20px;height:20px;display:inline-flex;align-items:center;justify-content:center;font-size:.7rem}
    .dcal-day .dn .n{margin-left:auto;font-size:.6rem;color:var(--text-muted);font-weight:700}
    .dcal-day .dn .n.full{color:var(--danger)}
    .dcal-riskbadge{font-size:.52rem;font-weight:800;background:var(--danger);color:#fff;border-radius:20px;padding:1px 6px}
    .dcal-chip{display:block;width:100%;margin-top:4px;font-size:.63rem;font-weight:700;padding:2px 6px;border-radius:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:left}
    .dcal-chip.sch{background:#e9eef4;color:#25384d;border:1px solid #c6d2e0}
    .dcal-chip.tra{background:var(--amber-bg);color:#b45309;border:1px solid #fde68a}
    .dcal-chip.del{background:#d1fae5;color:#047857;border:1px solid #a7f3d0}
    .dcal-chip.ris{background:var(--danger-soft-bg);color:var(--danger);border:1px solid #fecaca}
    .dcal-chip.gho{background:var(--primary-light);color:var(--primary-hover);border:1.5px dashed var(--primary-border)}
    .dcal-more{margin-top:3px;font-size:.6rem;color:var(--text-muted);font-weight:700}
    .dcal-rail-card{background:var(--surface);border:1px solid var(--border);border-radius:11px;padding:11px 13px;margin-bottom:12px}
    .dcal-rc-h{font-size:.63rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--text-muted);margin-bottom:8px;display:flex;justify-content:space-between;gap:8px}
    .dcal-rl{display:flex;align-items:center;gap:8px;width:100%;background:none;border:none;border-bottom:1px solid var(--border-light);padding:7px 2px;cursor:pointer;text-align:left;font-family:inherit}
    .dcal-rl:last-child{border-bottom:none}
    .dcal-rl:hover .t{color:var(--primary)}
    .dcal-dot{width:8px;height:8px;border-radius:50%;flex-shrink:0}
    .dcal-rl .m{flex:1;min-width:0}
    .dcal-rl .t{font-size:.76rem;font-weight:700;color:var(--navy);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block}
    .dcal-rl .s{font-size:.65rem;color:var(--text-muted);display:block}
    .dcal-pill{font-size:.58rem;font-weight:800;padding:2px 7px;border-radius:20px;white-space:nowrap}
    .dcal-pill.red{background:var(--danger-soft-bg);color:var(--danger)}.dcal-pill.amb{background:var(--amber-bg);color:#b45309}.dcal-pill.blu{background:#e9eef4;color:#25384d}.dcal-pill.grn{background:#d1fae5;color:#047857}.dcal-pill.org{background:#ccfbf1;color:var(--primary-hover)}
    .dcal-vbtn{padding:6px 13px;font-size:.76rem;font-weight:700;border:1px solid var(--border);background:var(--surface);border-radius:20px;cursor:pointer;color:var(--text-muted)}
    .dcal-vbtn.on{background:var(--primary);border-color:var(--primary);color:#fff}
  </style>
  <div id="dcal-kpis"></div>
  <div class="card" style="padding:10px 14px;margin-bottom:12px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
    <div style="display:inline-flex;border:1px solid var(--border);border-radius:9px;overflow:hidden">
      <button ${dataAct('dcalNav', -1)} aria-label="Previous month" style="border:none;background:var(--surface);padding:6px 11px;cursor:pointer;font-size:.9rem">‹</button>
      <span id="dcal-month-label" style="padding:6px 12px;font-weight:700;color:var(--navy);min-width:130px;text-align:center"></span>
      <button ${dataAct('dcalNav', 1)} aria-label="Next month" style="border:none;background:var(--surface);padding:6px 11px;cursor:pointer;font-size:.9rem">›</button>
    </div>
    <button class="btn btn-secondary btn-sm" ${dataAct('dcalToday')}>Today</button>
    <button class="dcal-vbtn on" id="dcal-v-month" ${dataAct('dcalSetView', 'month')}>Month</button>
    <button class="dcal-vbtn" id="dcal-v-agenda" ${dataAct('dcalSetView', 'agenda')}>Next 14 days</button>
    <select id="dcal-f-client" class="form-control" style="max-width:180px;font-size:.8rem" ${dataChange('dcalApplyFilters')}>
      <option value="">Client: All</option>${clients.map(c=>`<option value="${h(c)}">${h(c)}</option>`).join('')}
    </select>
    <select id="dcal-f-status" class="form-control" style="max-width:160px;font-size:.8rem" ${dataChange('dcalApplyFilters')}>
      <option value="">Status: All</option>
      <option value="sch">Scheduled</option>
      <option value="tra">In transit</option>
      <option value="del">Delivered</option>
      <option value="ris">At risk</option>
      <option value="gho">Recurring (projected)</option>
    </select>
    <div style="margin-left:auto;display:flex;gap:12px;font-size:.72rem;color:var(--text-muted);flex-wrap:wrap">
      <span>🟦 Scheduled</span><span>🟨 In transit</span><span>🟩 Delivered</span><span>🟥 At risk</span><span style="color:var(--primary-hover)">◌ Projected</span>
    </div>
  </div>
  <div id="dcal-body">
    <div style="min-width:0">
      <div class="card" style="padding:0;overflow:hidden;margin-bottom:0">
        <div id="dcal-view-month" style="overflow-x:auto"><div class="dcal-grid" id="dcal-grid"></div></div>
        <div id="dcal-view-agenda" style="display:none;padding:14px"></div>
      </div>
      <div class="card" id="dcal-agenda" style="margin-top:12px;margin-bottom:0;padding:14px 16px"></div>
    </div>
    <aside id="dcal-rail"></aside>
  </div>`;
  // On phones the 7-column month grid is a forced horizontal scroll — default to
  // the agenda ("Next 14 days") list instead; Month stays available via the toggle.
  if (window.innerWidth <= 700) dcalSetView('agenda'); else dcalRefresh();
}

function dcalFiltered() {
  const s = _dcal;
  return (s.dcs || []).filter(dc => {
    if (dc.status === 'CANCELLED') return false;
    if (s.client && dc.client_name !== s.client) return false;
    if (s.status && dcalCls(dc, dcalDcDate(dc)) !== s.status) return false;
    return true;
  });
}

function dcalByDate() {
  const map = {};
  dcalFiltered().forEach(dc => {
    const k = dcalDcDate(dc);
    if (!k) return;
    (map[k] = map[k] || []).push(dc);
  });
  Object.values(map).forEach(a => a.sort((x,y) => (x.scheduled_time||'99').localeCompare(y.scheduled_time||'99')));
  return map;
}

// Recurring-order projection: step a cycle date forward by its frequency.
function dcalAdvance(dateStr, freq) {
  const d = new Date(dateStr + 'T00:00:00');
  const f = String(freq || 'MONTHLY').toUpperCase();
  if (f.startsWith('DAI')) d.setDate(d.getDate() + 1);
  else if (f.startsWith('WEEK')) d.setDate(d.getDate() + 7);
  else if (f.startsWith('FORT') || f === 'BIWEEKLY') d.setDate(d.getDate() + 14);
  else if (f.startsWith('QUART')) d.setMonth(d.getMonth() + 3);
  else d.setMonth(d.getMonth() + 1);
  return dcalKey(d);
}

// Ghosts: future occurrences of active standing orders (next 60 days) that are
// not yet resolved (created/skipped) and not already covered by a DC for the
// same client on that date.
function dcalGhosts() {
  const out = {};
  if (_dcal.status && _dcal.status !== 'gho') return out; // status filter hides ghosts
  const today = dcalKey(new Date());
  const horizon = dcalKey(new Date(Date.now() + 60 * 86400000));
  const dcDates = {};
  (_dcal.dcs || []).forEach(dc => {
    if (dc.status === 'CANCELLED' || !dc.client_id) return;
    (dcDates[dc.client_id] = dcDates[dc.client_id] || new Set()).add(dcalDcDate(dc));
  });
  (_dcal.sos || []).forEach(so => {
    if (!so.active) return;
    if (_dcal.client && so.client_name !== _dcal.client) return;
    const done = new Set((so.events || []).map(e => e.cycle_date));
    let k = String(so.next_run_date || today).slice(0, 10) || today;
    let guard = 0;
    while (k < today && guard++ < 400) k = dcalAdvance(k, so.frequency);
    guard = 0;
    while (k <= horizon && guard++ < 90) {
      if (!done.has(k) && !(dcDates[so.client_id] && dcDates[so.client_id].has(k))) (out[k] = out[k] || []).push(so);
      k = dcalAdvance(k, so.frequency);
    }
  });
  return out;
}

function dcalRefresh() {
  if (!_dcal || !document.getElementById('dcal-kpis')) return;
  const by = _dcal.status === 'gho' ? {} : dcalByDate();
  const gh = dcalGhosts();
  dcalKpis(by, gh);
  const ml = document.getElementById('dcal-month-label');
  if (ml) ml.textContent = new Date(_dcal.y, _dcal.m, 1).toLocaleDateString('en-IN', { month:'long', year:'numeric' });
  if (_dcal.view === 'month') dcalGrid(by, gh); else dcalAgendaView(by, gh);
  dcalAgendaDay(by, gh);
  dcalRail(by, gh);
}

function dcalKpis(by, gh) {
  const pfx = `${_dcal.y}-${String(_dcal.m+1).padStart(2,'0')}`;
  let tot = 0, com = 0, upc = 0, ris = 0;
  Object.keys(by).forEach(k => by[k].forEach(dc => {
    const risk = dcalIsRisk(dc, k);
    if (risk) ris++;
    if (!k.startsWith(pfx)) return;
    tot++;
    if (dc.status === 'DELIVERED') com++;
    else if (!risk) upc++;
  }));
  const in30 = dcalKey(new Date(Date.now() + 30 * 86400000));
  let rec = 0;
  Object.keys(gh || {}).forEach(k => { if (k <= in30) rec += gh[k].length; });
  const kp = (cls, l, v, s) => `<div class="dcal-kp ${cls}"><div class="l">${l}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
  document.getElementById('dcal-kpis').innerHTML =
    kp('', 'This month', tot, 'delivery challans')
    + kp('com', 'Completed', com, tot ? Math.round(com/tot*100) + '% of month' : '—')
    + kp('upc', 'Upcoming', upc, 'scheduled & in transit')
    + `<button class="dcal-kp ris" ${dataAct('dcalJumpRisk')}><div class="l">⚠ At risk</div><div class="v">${ris}</div><div class="s">past date, undelivered — click to view</div></button>`
    + kp('rec', 'Recurring due', rec, 'next 30 days — unconfirmed');
}

function dcalJumpRisk() {
  const by = dcalByDate();
  const today = dcalKey(new Date());
  const k = Object.keys(by).sort().find(k => k < today && by[k].some(dc => dcalIsRisk(dc, k)));
  if (!k) { showToast('Nothing at risk 🎉'); return; }
  dcalSelect(k);
}

function dcalGrid(by, gh) {
  const { y, m } = _dcal, today = dcalKey(new Date());
  const lead = (new Date(y, m, 1).getDay() + 6) % 7; // Monday-start
  const start = new Date(y, m, 1 - lead);
  let html = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d => `<div class="dcal-dow">${d}</div>`).join('');
  for (let i = 0; i < 42; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const k = dcalKey(d), inM = d.getMonth() === m;
    const list = by[k] || [];
    const ghosts = (gh && gh[k]) || [];
    const total = list.length + ghosts.length;
    const risk = list.some(dc => dcalIsRisk(dc, k));
    const chipArr = list.map(dc =>
      `<span class="dcal-chip ${dcalCls(dc,k)}" title="${h(dc.dc_number||dc.id)} · ${h(dc.client_name||'')}">${dc.scheduled_time ? dc.scheduled_time+' ' : ''}${h(dc.client_name||dc.dc_number||dc.id)}${dc.reminder_armed===1?' 🔔':''}</span>`)
      .concat(ghosts.map(so =>
      `<span class="dcal-chip gho" title="Projected from standing order ${h(so.id)}">◌ ${h(so.client_name||so.name)}</span>`));
    const cap = (_dcal.pol && _dcal.pol.capacity) || 6;
    const atCap = list.length >= cap;
    html += `<button class="dcal-day${inM?'':' out'}${k===today?' today':''}${k===_dcal.sel?' sel':''}" ${dataAct('dcalSelect', k)}>
      <span class="dn">${k===today?`<i>${d.getDate()}</i>`:d.getDate()}${risk?'<span class="dcal-riskbadge">At risk</span>':''}${total?`<span class="n${atCap?' full':''}" title="${list.length}/${cap} fleet slots used">${list.length ? list.length+'/'+cap : total}</span>`:''}</span>
      ${chipArr.slice(0,3).join('')}${total>3?`<div class="dcal-more">+${total-3} more</div>`:''}</button>`;
  }
  document.getElementById('dcal-grid').innerHTML = html;
}

function dcalSelect(k) {
  _dcal.sel = k;
  const [yy, mm] = k.split('-').map(Number);
  if (yy !== _dcal.y || mm - 1 !== _dcal.m) { _dcal.y = yy; _dcal.m = mm - 1; }
  if (_dcal.view !== 'month') { dcalSetView('month'); return; }
  dcalRefresh();
}

function dcalAgItem(dc, k) {
  const today = dcalKey(new Date());
  const risk = dcalIsRisk(dc, k);
  const days = Math.max(0, Math.round((new Date(today) - new Date(k)) / 86400000));
  let pill;
  if (dc.status === 'DELIVERED') pill = '<span class="dcal-pill grn">Delivered</span>';
  else if (risk) pill = `<span class="dcal-pill red">Overdue ${days}d</span>`;
  else if (['IN_TRANSIT','DISPATCHED'].includes(dc.status)) pill = '<span class="dcal-pill amb">In transit</span>';
  else if (k === today) pill = '<span class="dcal-pill amb">Due today</span>';
  else pill = '<span class="dcal-pill blu">Scheduled</span>';
  const dateEdit = dc.status !== 'DELIVERED'
    ? `<span style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap">
        <input type="date" id="dcal-date-${h(String(dc.id))}" class="form-control" style="max-width:150px;font-size:.78rem" value="${dcalDcDate(dc)}">
        <button class="btn btn-primary btn-sm" ${dataAct('dcalSaveDate', h(String(dc.id)))}>${risk ? 'Reschedule' : 'Set date'}</button></span>`
    : '';
  const bellState = dc.reminder_armed === 1 ? '🔔 On' : dc.reminder_armed === 0 ? '🔕 Muted' : '🔔 Auto';
  const bell = dc.status !== 'DELIVERED'
    ? `<button class="btn btn-secondary btn-sm" title="Reminder for this delivery — Auto follows the global policy, then On, then Muted" ${dataActEl('dcalCycleBell', String(dc.id))}>${bellState}</button>`
    : '';
  return `<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;border:1px solid ${risk?'var(--red-soft-bg)':'var(--border)'};background:${risk?'#fff5f5':'var(--surface)'};border-radius:10px;padding:10px 13px">
    <span style="font-family:monospace;font-size:.78rem;font-weight:700;width:52px">${dc.scheduled_time||'—'}</span>
    <div style="flex:1;min-width:170px">
      <div style="font-weight:700;font-size:.85rem;color:var(--navy)">${h(dc.dc_number||dc.id)} · ${h(dc.client_name||'—')} ${pill}</div>
      <div class="u-muted-xs">${dc.driver_name?`🧑‍✈️ ${h(dc.driver_name)}`:'driver unassigned'}${dc.vehicle_no?` · ${h(dc.vehicle_no)}`:''}${dc.order_id?` · order ${h(dc.order_id)}`:''}</div>
    </div>
    ${dateEdit}${bell}
    <button class="btn btn-secondary btn-sm" ${dataAct('navigate', 'delivery')}>Open in Deliveries</button></div>`;
}

// Ghost row: a projected recurring occurrence — not an order yet.
function dcalGhostItem(so, k) {
  let n = 0;
  try { n = JSON.parse(so.items || '[]').length; } catch { /* ignore */ }
  return `<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;border:1.5px dashed var(--primary-border);background:var(--primary-light);border-radius:10px;padding:10px 13px">
    <span style="font-family:monospace;font-size:.78rem;font-weight:700;width:52px">—</span>
    <div style="flex:1;min-width:170px">
      <div style="font-weight:700;font-size:.85rem;color:var(--navy)">${h(so.name||so.id)} · ${h(so.client_name||'—')} <span class="dcal-pill org">Projected</span></div>
      <div class="u-muted-xs">Standing order ${h(so.id)} · ${h(so.frequency||'MONTHLY')}${n?` · ${n} item${n===1?'':'s'}`:''} · no order created yet</div>
    </div>
    <button class="btn btn-primary btn-sm" ${dataActEl('dcalGhostCreate', so.id, k)}>Create order</button>
    <button class="btn btn-secondary btn-sm" ${dataActEl('dcalGhostSkip', so.id, k)}>Skip this cycle</button></div>`;
}

function dcalAgendaDay(by, gh) {
  const el = document.getElementById('dcal-agenda'); if (!el) return;
  const k = _dcal.sel, list = by[k] || [], ghosts = (gh && gh[k]) || [];
  const total = list.length + ghosts.length;
  const d = new Date(k + 'T00:00:00');
  el.innerHTML = `<div style="display:flex;align-items:baseline;gap:10px;margin-bottom:10px;flex-wrap:wrap">
      <span style="font-weight:800;color:var(--navy);font-size:1rem">${d.toLocaleDateString('en-IN',{weekday:'long',day:'numeric',month:'long'})}</span>
      <span style="font-size:.74rem;color:var(--text-muted)">${total||'no'} entr${total===1?'y':'ies'}</span></div>`
    + (total
      ? `<div style="display:flex;flex-direction:column;gap:8px">${list.map(dc => dcalAgItem(dc, k)).join('')}${ghosts.map(so => dcalGhostItem(so, k)).join('')}</div>`
      : `<div style="padding:14px;text-align:center;color:var(--text-muted);font-size:.83rem">Nothing scheduled this day.</div>`);
}

function dcalAgendaView(by, gh) {
  const el = document.getElementById('dcal-view-agenda'); if (!el) return;
  const now = new Date();
  let out = '';
  for (let i = 0; i < 14; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const k = dcalKey(d), list = by[k] || [], ghosts = (gh && gh[k]) || [];
    if (!list.length && !ghosts.length) continue;
    out += `<div style="margin-bottom:14px"><div style="font-weight:800;color:var(--navy);font-size:.9rem;margin-bottom:7px">${d.toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short'})}${i===0?' <span style="font-size:.7rem;color:var(--text-muted)">· today</span>':''}</div>
      <div style="display:flex;flex-direction:column;gap:8px">${list.map(dc => dcalAgItem(dc, k)).join('')}${ghosts.map(so => dcalGhostItem(so, k)).join('')}</div></div>`;
  }
  el.innerHTML = out || '<div style="padding:20px;text-align:center;color:var(--text-muted)">Nothing in the next 14 days.</div>';
}

function dcalRail(by, gh) {
  const el = document.getElementById('dcal-rail'); if (!el) return;
  const today = dcalKey(new Date()), now = new Date();
  const dotColor = { sch:'#33475f', tra:'#d97706', del:'#16a34a', ris:'#dc2626' };
  const ghostRow = (k, so) => `<button class="dcal-rl" ${dataAct('dcalSelect', k)}><span class="dcal-dot" style="background:transparent;border:2px dashed var(--primary)"></span>
    <span class="m"><span class="t">${h(so.client_name||so.name)}</span>
    <span class="s">${fmtDate(k)} · ${h(so.frequency||'MONTHLY')}</span></span><span class="dcal-pill org">Projected</span></button>`;
  const row = (k, dc) => {
    const c = dcalCls(dc, k);
    const days = Math.max(0, Math.round((new Date(today) - new Date(k)) / 86400000));
    const pill = c==='ris' ? `<span class="dcal-pill red">Overdue ${days}d</span>`
      : c==='del' ? '<span class="dcal-pill grn">Delivered</span>'
      : k===today ? `<span class="dcal-pill amb">${c==='tra'?'In transit':'Due today'}</span>`
      : '<span class="dcal-pill blu">Upcoming</span>';
    return `<button class="dcal-rl" ${dataAct('dcalSelect', k)}><span class="dcal-dot" style="background:${dotColor[c]}"></span>
      <span class="m"><span class="t">${dc.scheduled_time?dc.scheduled_time+' · ':''}${h(dc.client_name||dc.dc_number||dc.id)}</span>
      <span class="s">${fmtDate(k)} · ${h(dc.dc_number||dc.id)}</span></span>${pill}</button>`;
  };
  let next = '';
  for (let i = 0; i < 7; i++) {
    const k = dcalKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + i));
    (by[k] || []).forEach(dc => { if (dc.status !== 'DELIVERED') next += row(k, dc); });
    ((gh && gh[k]) || []).forEach(so => { next += ghostRow(k, so); });
  }
  let risk = '';
  Object.keys(by).sort().forEach(k => {
    if (k > today) return;
    by[k].forEach(dc => {
      if (dcalIsRisk(dc, k)) risk += row(k, dc);
      else if (k === today && dc.status !== 'DELIVERED') risk += row(k, dc);
    });
  });
  const pol = _dcal.pol || {};
  const polRow = (field, label, sub) => `<label style="display:flex;align-items:flex-start;gap:8px;font-size:.78rem;padding:4px 0;cursor:pointer;color:var(--navy)">
    <input type="checkbox" ${pol[field]?'checked':''} ${dataChangeEl('dcalPolSave', field)} style="margin-top:2px">
    <span><b>${label}</b><span style="display:block;font-size:.66rem;color:var(--text-muted)">${sub}</span></span></label>`;
  const policyCard = `<div class="dcal-rail-card"><div class="dcal-rc-h">Reminders &amp; capacity <span style="text-transform:none;font-weight:600">global policy</span></div>
    ${polRow('email_t1','1 day before','email + alert to ops')}
    ${polRow('dayof','Day-of digest','morning summary of today’s runs')}
    ${polRow('ghost_nudge','Recurring nudges','unconfirmed cycles, 2 days out')}
    <div style="display:flex;align-items:center;gap:8px;padding:7px 0 2px;font-size:.78rem;color:var(--navy)"><b>Fleet capacity / day</b>
      <input type="number" min="1" max="99" value="${pol.capacity||6}" class="form-control" style="width:64px;font-size:.8rem;padding:4px 8px" ${dataChangeEl('dcalPolSave', 'capacity')}></div>
    <button class="btn btn-secondary btn-sm" style="width:100%;margin-top:9px" ${dataActEl('dcalSendReminders')}>📨 Send reminders now</button>
    <div style="font-size:.63rem;color:var(--text-muted);margin-top:7px;line-height:1.5">Runs automatically every morning (9:00 IST). Bells on individual deliveries override this policy.</div>
  </div>`;
  el.innerHTML =
    `<div class="dcal-rail-card"><div class="dcal-rc-h">Next 7 days <span style="text-transform:none;font-weight:600">from today</span></div>${next||'<div style="font-size:.75rem;color:var(--text-muted);padding:4px 0">Nothing upcoming.</div>'}</div>
     <div class="dcal-rail-card"><div class="dcal-rc-h" style="color:var(--danger)">⚠ At risk <span style="text-transform:none;font-weight:600">needs action</span></div>${risk||'<div style="font-size:.75rem;color:var(--text-muted);padding:4px 0">Nothing at risk 🎉</div>'}</div>`
    + policyCard;
}

function dcalNav(d) { _dcal.m += d; if (_dcal.m < 0) { _dcal.m = 11; _dcal.y--; } if (_dcal.m > 11) { _dcal.m = 0; _dcal.y++; } dcalRefresh(); }
function dcalToday() { const n = new Date(); _dcal.y = n.getFullYear(); _dcal.m = n.getMonth(); _dcal.sel = dcalKey(n); dcalRefresh(); }
function dcalSetView(v) {
  _dcal.view = v;
  document.getElementById('dcal-v-month')?.classList.toggle('on', v === 'month');
  document.getElementById('dcal-v-agenda')?.classList.toggle('on', v === 'agenda');
  const vm = document.getElementById('dcal-view-month'), va = document.getElementById('dcal-view-agenda'), ag = document.getElementById('dcal-agenda');
  if (vm) vm.style.display = v === 'month' ? '' : 'none';
  if (va) va.style.display = v === 'agenda' ? '' : 'none';
  if (ag) ag.style.display = v === 'month' ? '' : 'none';
  dcalRefresh();
}
function dcalApplyFilters() {
  _dcal.client = document.getElementById('dcal-f-client')?.value || '';
  _dcal.status = document.getElementById('dcal-f-status')?.value || '';
  dcalRefresh();
}
async function dcalSaveDate(id) {
  const val = document.getElementById('dcal-date-' + id)?.value;
  if (!val) { showToast('Pick a date first', 'error'); return; }
  // capacity heads-up (warn, don't block)
  const cap = (_dcal.pol && _dcal.pol.capacity) || 6;
  const cnt = (dcalByDate()[val] || []).filter(d => String(d.id) !== String(id)).length;
  if (cnt >= cap) showToast(`Heads up: ${fmtDate(val)} already has ${cnt} deliveries (capacity ${cap})`, 'error');
  const res = await api('/delivery-challans/' + encodeURIComponent(id), { method:'PATCH', body: JSON.stringify({ scheduled_date: val }) });
  if (!res) return;
  const dc = (_dcal.dcs || []).find(d => String(d.id) === String(id));
  if (dc) dc.scheduled_date = val;
  showToast('Delivery scheduled for ' + fmtDate(val));
  dcalSelect(val);
}

// Ghost → real order: runs the standing order through the normal order
// pipeline (approvals, reservations, notifications) for this cycle date.
async function dcalGhostCreate(soId, date, btn) {
  if (btn) { btn.disabled = true; btn.textContent = 'Creating…'; }
  const res = await api(`/standing-orders/${encodeURIComponent(soId)}/materialize`, { method:'POST', body: JSON.stringify({ date }) });
  if (btn) { btn.disabled = false; btn.textContent = 'Create order'; }
  if (!res) return;
  const so = (_dcal.sos || []).find(s => s.id === soId);
  if (so) {
    (so.events = so.events || []).push({ cycle_date: date, action:'CREATED', order_id: res.order_id });
    if (res.next_run_date) so.next_run_date = res.next_run_date;
  }
  showToast(`Order ${res.order_id} created (${res.order_status}) — dispatch it from Orders`);
  dcalRefresh();
}

async function dcalGhostSkip(soId, date, btn) {
  if (btn) btn.disabled = true;
  const res = await api(`/standing-orders/${encodeURIComponent(soId)}/skip`, { method:'POST', body: JSON.stringify({ date }) });
  if (btn) btn.disabled = false;
  if (!res) return;
  const so = (_dcal.sos || []).find(s => s.id === soId);
  if (so) (so.events = so.events || []).push({ cycle_date: date, action:'SKIPPED' });
  showToast('Cycle skipped — the next occurrence stays on the calendar');
  dcalRefresh();
}

// Per-delivery reminder override: Auto (follow policy) → On → Muted → Auto
async function dcalCycleBell(id, btn) {
  const dc = (_dcal.dcs || []).find(d => String(d.id) === String(id));
  if (!dc) return;
  const cur = dc.reminder_armed;
  const next = cur === 1 ? 0 : cur === 0 ? null : 1;
  if (btn) btn.disabled = true;
  const res = await api('/delivery-challans/' + encodeURIComponent(id), { method:'PATCH', body: JSON.stringify({ reminder_armed: next }) });
  if (btn) btn.disabled = false;
  if (!res) return;
  dc.reminder_armed = next;
  showToast(next === 1 ? 'Reminder ON for this delivery — pinged the day before'
    : next === 0 ? 'Reminders muted for this delivery'
    : 'Following the global reminder policy');
  dcalRefresh();
}

// Save one field of the global reminder/capacity policy
async function dcalPolSave(field, el) {
  const val = field === 'capacity' ? Math.max(1, Math.min(99, parseInt(el.value) || 6)) : !!el.checked;
  const res = await api('/delivery-calendar/settings', { method:'POST', body: JSON.stringify({ [field]: val }) });
  if (!res) { dcalRefresh(); return; } // revert UI to server state
  _dcal.pol = { ..._dcal.pol, [field]: val };
  showToast('Reminder settings saved');
  if (field === 'capacity') dcalRefresh();
}

// Manual trigger of the daily sweep
async function dcalSendReminders(btn) {
  if (btn) { btn.disabled = true; btn.textContent = '📨 Sending…'; }
  const res = await api('/delivery-calendar/run-reminders', { method:'POST', body: JSON.stringify({}) });
  if (btn) { btn.disabled = false; btn.textContent = '📨 Send reminders now'; }
  if (!res) return;
  showToast(`Reminders sent — ${res.t1||0} for tomorrow, ${res.dayof||0} today, ${res.overdue||0} at risk, ${res.ghosts||0} recurring nudge${(res.ghosts||0)===1?'':'s'}`);
}

/* ============================================================
   USERS
   ============================================================ */
async function renderUsers(el) {
  const users = await api('/users');
  if (!users) return;
  APP._usersCache = Object.fromEntries(users.map(u=>[u.id,u]));

  // Item 1: only a super admin (4SYZ) promotes/demotes, and only while the flag is on.
  let promoFlagOn = false;
  if (APP.user?.role === 'super_admin') { const f = await api('/admin/client-admin-promotion-flag').catch(()=>null); promoFlagOn = !!(f && f.enabled); }
  const canPromote = APP.user?.role === 'super_admin' && promoFlagOn;

  const activeUsers   = users.filter(u=>u.active);
  const inactiveUsers = users.filter(u=>!u.active);
  const with2FA       = users.filter(u=>u.two_fa_enabled).length;

  const ROLE_COLOR = {
    super_admin:    '#7c3aed',
    ops_admin:      '#2563eb',
    ops_user:       '#3b82f6',
    vendor_admin:   '#d97706',
    vendor_user:    '#f59e0b',
    client_admin:   '#059669',
    client_user:    '#10b981',
    client_approver:'#0891b2',
    delivery_exec:  '#6b7280',
  };

  function userCard(u) {
    const rc = ROLE_COLOR[u.role] || '#6b7280';
    const roleName = (ROLES[u.role]?.label || u.role).replace(/_/g,' ');
    return `
    <div style="background:var(--surface);border-radius:12px;box-shadow:0 1px 4px rgba(0,0,0,.08);padding:16px 18px;display:flex;align-items:center;gap:14px;opacity:${u.active?1:.6}">
      <div style="width:44px;height:44px;border-radius:50%;background:${u.active?rc:'#9ca3af'};color:#fff;display:flex;align-items:center;justify-content:center;font-size:.82rem;font-weight:700;flex-shrink:0">${u.initials||u.name[0]}</div>
      <div class="u-flex1">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <span style="font-weight:700;font-size:.9rem;color:var(--navy)">${h(u.name)}</span>
          ${u.active?'':'<span style="font-size:.66rem;font-weight:700;background:var(--danger-soft-bg);color:var(--danger);border-radius:4px;padding:1px 6px">INACTIVE</span>'}
        </div>
        <div style="font-size:.76rem;color:var(--text-muted);margin-top:2px">${h(u.email)}</div>
        <div style="display:flex;align-items:center;gap:6px;margin-top:5px;flex-wrap:wrap">
          <span style="font-size:.68rem;font-weight:700;background:${rc}1a;color:${rc};border-radius:4px;padding:2px 7px">${roleName}</span>
          <span style="font-size:.68rem;color:var(--text-muted)">${h(u.org)}</span>
          ${u.location_name?`<span style="font-size:.66rem;font-weight:600;background:#eef2f6;color:#475569;border-radius:4px;padding:1px 6px" title="Location">📍 ${h(u.location_name)}</span>`:''}
          ${u.two_fa_enabled?`<span style="font-size:.66rem;font-weight:600;background:var(--success-soft-bg);color:var(--success-strong);border-radius:4px;padding:1px 6px">🔐 2FA</span>`:''}
        </div>
      </div>
      <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px;flex-shrink:0">
        <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;font-size:.72rem;color:var(--text-muted)">
          <input type="checkbox" ${u.two_fa_enabled?'checked':''} ${dataChangeEl('toggle2FAEl', u.id)}>
          2FA
        </label>
        <div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end">
          <button class="btn btn-secondary btn-sm" ${dataAct('editUserModal', u.id)} style="font-size:.7rem;padding:3px 8px">✏️ Edit</button>
          ${canPromote && u.active && u.role === 'site_admin' ? `<button class="btn btn-secondary btn-sm" ${dataAct('promoteClientAdminModal', u.id)} style="font-size:.7rem;padding:3px 8px" title="Promote this Site Admin to Client Admin">⬆ Make Client Admin</button>` : ''}
          ${canPromote && u.active && u.role === 'client_admin' && u.promoted_from === 'site_admin' ? `<button class="btn btn-secondary btn-sm" ${dataAct('demoteClientAdminModal', u.id)} style="font-size:.7rem;padding:3px 8px" title="Revert to Site Admin, restoring prior site access">⬇ Revert to Site Admin</button>` : ''}
          ${u.active
            ? `<button class="btn btn-danger btn-sm" ${dataAct('deactivateUser', u.id, u.name)} style="font-size:.7rem;padding:3px 8px">Deactivate</button>`
            : `<button class="btn btn-primary btn-sm" ${dataAct('activateUser', u.id)} style="font-size:.7rem;padding:3px 8px">Activate</button>`}
        </div>
      </div>
    </div>`;
  }

  el.innerHTML = `
  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:10px">
    <div>
      <div style="font-size:1.2rem;font-weight:800;color:var(--navy)">Users & Roles</div>
      <div style="font-size:.82rem;color:var(--text-muted);margin-top:2px">${users.length} total · ${activeUsers.length} active · ${with2FA} with 2FA</div>
    </div>
    <button class="btn btn-gold" ${dataAct('addUserModal')}>${iconPlus(14)} Add User</button>
  </div>

  <!-- KPI tiles -->
  <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:18px">
    <div style="background:var(--surface);border-radius:12px;padding:16px;box-shadow:0 1px 4px rgba(0,0,0,.08);border-top:3px solid var(--blue)">
      <div class="u-label2">Total Users</div>
      <div style="font-size:2rem;font-weight:800;color:var(--navy);margin-top:6px">${users.length}</div>
    </div>
    <div style="background:var(--surface);border-radius:12px;padding:16px;box-shadow:0 1px 4px rgba(0,0,0,.08);border-top:3px solid var(--success)">
      <div class="u-label2">Active</div>
      <div style="font-size:2rem;font-weight:800;color:var(--navy);margin-top:6px">${activeUsers.length}</div>
    </div>
    <div style="background:var(--surface);border-radius:12px;padding:16px;box-shadow:0 1px 4px rgba(0,0,0,.08);border-top:3px solid ${inactiveUsers.length?'var(--gray-light)':'var(--gray-light)'}">
      <div class="u-label2">Inactive</div>
      <div style="font-size:2rem;font-weight:800;color:var(--navy);margin-top:6px">${inactiveUsers.length}</div>
    </div>
    <div style="background:var(--surface);border-radius:12px;padding:16px;box-shadow:0 1px 4px rgba(0,0,0,.08);border-top:3px solid var(--purple)">
      <div class="u-label2">2FA Enabled</div>
      <div style="font-size:2rem;font-weight:800;color:var(--navy);margin-top:6px">${with2FA}</div>
      <div class="u-subtiny">${users.length?Math.round(with2FA/users.length*100):0}% of users</div>
    </div>
  </div>

  <!-- Active users by role group -->
  ${Object.entries(
    activeUsers.reduce((g,u)=>{
      const group = ROLES[u.role]?.nav==='client'||ROLES[u.role]?.nav==='client_user'||ROLES[u.role]?.nav==='approver' ? 'Client'
                  : ROLES[u.role]?.nav==='vendor'||ROLES[u.role]?.nav==='vendor_user' ? 'Vendor'
                  : ROLES[u.role]?.nav==='delivery_exec' ? 'Delivery'
                  : u.role==='super_admin' ? 'Super Admin'
                  : 'Operations';
      if (!g[group]) g[group]=[];
      g[group].push(u);
      return g;
    }, {})
  ).map(([group, groupUsers])=>`
  <div style="margin-bottom:18px">
    <div style="font-size:.82rem;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px">${group} (${groupUsers.length})</div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:10px">
      ${groupUsers.map(u=>userCard(u)).join('')}
    </div>
  </div>`).join('')}

  ${inactiveUsers.length ? `
  <div style="margin-top:10px">
    <div style="font-size:.82rem;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px">Inactive (${inactiveUsers.length})</div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:10px">
      ${inactiveUsers.map(u=>userCard(u)).join('')}
    </div>
  </div>` : ''}
  `;
}

const CLIENT_ROLES = ['client_admin','client_approver','client_user','site_admin'];
const VENDOR_ROLES = ['vendor_admin','vendor_user'];

// The picker label for a client location: "<display name> · <client>".
function userLocLabel(l) { return l ? `${l.display_name}${l.client_name ? ' · ' + l.client_name : ''}` : ''; }

/* Org field by role: client-location combobox / vendor dropdown / fixed VistarOne Platform */
function userOrgFieldHtml(prefix, role, clients, vendors, locations, cur) {
  cur = cur || {};
  if (CLIENT_ROLES.includes(role)) {
    if (!locations.length) {
      return `<div class="alert alert-warning" style="margin:0">No client locations yet. Onboard a client and add its locations (Clients → 🏢 Locations) first, then create its users.</div>`;
    }
    return `<input type="hidden" id="${prefix}-loc-id" value="${h(cur.locationId||'')}">
    <input type="text" id="${prefix}-loc-input" autocomplete="off" placeholder="Search by client or location…"
      value="${h(cur.locationLabel||'')}" ${dataInput('userLocFilter', prefix)} data-focusact="userLocFilterEl" data-args="${h(JSON.stringify([prefix]))}" style="width:100%">
    <div id="${prefix}-loc-list" class="combo-list" style="display:none;border:1px solid var(--border);border-top:0;border-radius:0 0 6px 6px;max-height:210px;overflow:auto;background:var(--surface)"></div>
    <div style="font-size:.72rem;color:var(--text-muted);margin-top:4px">Client users belong to a specific client location. Type to filter by client or location name.</div>`;
  }
  if (VENDOR_ROLES.includes(role)) {
    if (!vendors.length) {
      return `<div class="alert alert-warning" style="margin:0">No vendors created yet. Add the vendor first (Vendors page), then create its users.</div>`;
    }
    return `<select id="${prefix}-vendor">
      <option value="">— Select vendor —</option>
      ${vendors.map(v=>`<option value="${v.id}" ${v.name===cur.org?'selected':''}>${h(v.name)}</option>`).join('')}
    </select>
    <div style="font-size:.72rem;color:var(--text-muted);margin-top:4px">Vendor users must belong to an existing vendor</div>`;
  }
  // Platform roles (Super Admin, Ops, Delivery, Finance…) — company is fixed
  return `<input type="text" id="${prefix}-org" value="VistarOne Platform" readonly
    style="background:var(--surface-alt,#f3f4f6);color:var(--text-muted);cursor:not-allowed">
  <div style="font-size:.72rem;color:var(--text-muted);margin-top:4px">Platform roles always belong to VistarOne Platform</div>`;
}

// Filter the client-location combobox list on both client name and location display name.
// Any keystroke clears a prior pick so the saved value is always an explicit selection.
function userLocFilter(prefix) {
  const hid = document.getElementById(prefix+'-loc-id'); if (hid) hid.value = '';
  const q = (document.getElementById(prefix+'-loc-input')?.value || '').trim().toLowerCase();
  const list = document.getElementById(prefix+'-loc-list'); if (!list) return;
  const all = APP._userLocCache || [];
  const matches = (q ? all.filter(l => (l.client_name||'').toLowerCase().includes(q) || (l.display_name||'').toLowerCase().includes(q)) : all).slice(0, 60);
  if (!matches.length) { list.style.display = 'none'; list.innerHTML = ''; return; }
  list.innerHTML = matches.map(l => `<div class="combo-opt" ${dataAct('userLocPick', prefix, l.id)} style="padding:7px 10px;cursor:pointer;border-bottom:1px solid var(--border)"><div style="font-weight:600;color:var(--navy)">${h(l.display_name)}</div><div style="font-size:.72rem;color:var(--text-muted)">${h(l.client_name)}</div></div>`).join('');
  list.style.display = '';
}
// Opening the field (focus) shows the full list; data-focusact passes the element, so
// this variant ignores it and delegates to userLocFilter by prefix.
function userLocFilterEl(prefix) { userLocFilter(prefix); }
function userLocPick(prefix, id) {
  const l = (APP._userLocCache || []).find(x => x.id === id); if (!l) return;
  const inp = document.getElementById(prefix+'-loc-input'); const hid = document.getElementById(prefix+'-loc-id');
  if (inp) inp.value = userLocLabel(l);
  if (hid) hid.value = id;
  const list = document.getElementById(prefix+'-loc-list'); if (list) { list.style.display = 'none'; list.innerHTML = ''; }
}

function bindUserRoleToggle(prefix, clients, vendors, locations, cur) {
  const roleSel = document.getElementById(`${prefix}-role`);
  if (!roleSel) return;
  roleSel.onchange = () => {
    const wrap = document.getElementById(`${prefix}-org-wrap`);
    if (wrap) wrap.innerHTML = userOrgFieldHtml(prefix, roleSel.value, clients, vendors, locations, cur);
  };
}

async function addUserModal() {
  if (APP.user.role !== 'super_admin') { showToast('Only Super Admin can add users','error'); return; }
  const [clientsRaw, vendorsRaw, locsRaw] = await Promise.all([
    api('/clients').catch(()=>[]),
    api('/vendors').catch(()=>[]),
    api('/client-locations').catch(()=>null),
  ]);
  const clients = (clientsRaw||[]).filter(c=>c.active);
  const vendors = (vendorsRaw||[]);
  const locations = (locsRaw && locsRaw.locations) || [];
  APP._userLocCache = locations;
  const firstRole = Object.keys(ROLES)[0];
  openModal('Add User',
    `<div class="form-group"><label>Full Name</label><input type="text" id="u-name"></div>
     <div class="form-group"><label>Email</label><input type="email" id="u-email"></div>
     <div class="form-group"><label>Role</label>
       <select id="u-role">
         ${Object.entries(ROLES).map(([k,v])=>`<option value="${k}">${v.label}</option>`).join('')}
       </select>
     </div>
     <div class="form-group"><label>Company / Client location / Vendor</label>
       <div id="u-org-wrap">${userOrgFieldHtml('u', firstRole, clients, vendors, locations, {})}</div>
     </div>
     <div class="form-group"><label>Temporary Password</label><input type="password" id="u-pw" value="password"></div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     <button class="btn btn-primary" ${dataAct('saveUser')}>Create User</button>`);
  bindUserRoleToggle('u', clients, vendors, locations, {});
}

async function saveUser() {
  const role = document.getElementById('u-role').value;
  const body = {
    name: document.getElementById('u-name').value,
    email: document.getElementById('u-email').value,
    role,
    password: document.getElementById('u-pw').value || 'password',
  };
  if (!body.name||!body.email) { showToast('Name and email required','error'); return; }
  if (CLIENT_ROLES.includes(role)) {
    const locId = document.getElementById('u-loc-id')?.value;
    if (!locId) { showToast('Pick a client location from the list','error'); return; }
    body.location_id = locId;
  } else if (VENDOR_ROLES.includes(role)) {
    const vendorId = document.getElementById('u-vendor')?.value;
    if (!vendorId) { showToast('Select a vendor — vendor users must belong to an existing vendor','error'); return; }
    body.vendor_id = vendorId;
  }
  // Platform roles: org is fixed server-side to VistarOne Platform
  const res = await api('/users', { method:'POST', body: JSON.stringify(body) });
  if (!res) return;
  closeModal();
  showToast('User created — credentials sent via email'); navigate('users');
}

async function editUserModal(id) {
  if (APP.user.role !== 'super_admin') { showToast('Only Super Admin can edit users','error'); return; }
  const u = APP._usersCache?.[id];
  if (!u) { showToast('User not found','error'); return; }
  const [clientsRaw, vendorsRaw, locsRaw] = await Promise.all([
    api('/clients').catch(()=>[]),
    api('/vendors').catch(()=>[]),
    api('/client-locations').catch(()=>null),
  ]);
  const clients = (clientsRaw||[]).filter(c=>c.active);
  const vendors = (vendorsRaw||[]);
  const locations = (locsRaw && locsRaw.locations) || [];
  APP._userLocCache = locations;
  const cur = {
    clientId: u.client_id, org: u.org, locationId: u.location_id || '',
    locationLabel: u.location_name ? userLocLabel({ display_name: u.location_name, client_name: u.client_name || u.org }) : '',
  };
  // R2 site access: for a client user, a checklist of the sites they may use (order to /
  // see). Only meaningful while Multi-Site R2 is on; harmless to set beforehand.
  // Only site-restricted roles get a site-access list; a client_admin has an all-sites
  // view of their client, so assigning sites wouldn't restrict them.
  // Which roles are site-scoped is a configured policy (Settings → Site Visibility), so read it
  // rather than hardcoding — otherwise scoping Client Approvers wouldn't offer them a site list.
  const _pol = await api('/admin/site-visibility').catch(() => null);
  const SITE_RESTRICTED = (_pol && Array.isArray(_pol.scoped_roles) && _pol.scoped_roles.length) ? _pol.scoped_roles : ['client_user', 'site_admin'];
  const curSites = SITE_RESTRICTED.includes(u.role) ? (((await api('/users/' + id + '/sites').catch(() => null)) || {}).site_ids || []) : [];
  const clientSites = SITE_RESTRICTED.includes(u.role) && u.client_id ? locations.filter(l => l.client_id === u.client_id) : [];
  const siteAccessBlock = clientSites.length ? `
     <div class="form-group" style="border-top:1px solid var(--border);padding-top:12px">
       <label>Site access <span style="font-weight:400;color:var(--text-muted);font-size:.76rem">(which sites this user may order to / see — applies when Multi-Site is on)</span></label>
       <div style="background:var(--bg-subtle,rgba(127,127,127,.08));border:1px solid var(--border);border-radius:6px;padding:7px 10px;margin-bottom:8px;font-size:.78rem;color:var(--text-muted);line-height:1.4">
         Only site-scoped roles (per Settings → Site Visibility) are restricted to the sites ticked here. Client Admins always see every site of their company — no need to assign them.
       </div>
       <div style="display:flex;gap:6px;align-items:stretch;margin-bottom:6px">
         <input type="text" id="eu-site-filter" placeholder="Filter sites…" oninput="window.__euSiteFilter&&window.__euSiteFilter(this.value)"
                style="flex:1;min-width:0;height:32px;box-sizing:border-box;padding:0 10px;font-size:.84rem;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text)">
         <button type="button" style="height:32px;box-sizing:border-box;padding:0 12px;font-size:.8rem;white-space:nowrap;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--text);cursor:pointer" onclick="window.__euSiteAll&&window.__euSiteAll(true)">Select all</button>
         <button type="button" style="height:32px;box-sizing:border-box;padding:0 12px;font-size:.8rem;white-space:nowrap;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--text);cursor:pointer" onclick="window.__euSiteAll&&window.__euSiteAll(false)">Clear</button>
       </div>
       <div id="eu-site-list" style="display:flex;flex-direction:column;gap:2px;max-height:180px;overflow:auto;padding:4px;border:1px solid var(--border);border-radius:6px">
         ${clientSites.map(s => `<label class="eu-site-row" data-name="${h((s.display_name || s.id).toLowerCase())} ${h((s.site_code || '').toLowerCase())}" style="display:flex;gap:9px;align-items:center;font-weight:400;font-size:.88rem;padding:6px 8px;border-radius:5px;cursor:pointer">
           <input type="checkbox" class="eu-site" value="${h(s.id)}" ${curSites.includes(s.id) ? 'checked' : ''} onchange="window.__euSiteCount&&window.__euSiteCount()" style="flex-shrink:0;margin:0">
           <span style="min-width:0">${h(s.display_name || s.id)}${s.site_code ? ` <span style="color:var(--text-muted);font-size:.78rem">(${h(s.site_code)})</span>` : ''}</span></label>`).join('')}
       </div>
       <div id="eu-site-count" style="margin-top:6px;font-size:.78rem;color:var(--text-muted)"></div>
     </div>` : '';
  openModal(`Edit User — ${u.name}`,
    `<div class="form-group"><label>Full Name</label><input type="text" id="eu-name" value="${h(u.name)}"></div>
     <div class="form-group"><label>Email</label><input type="email" id="eu-email" value="${h(u.email)}"></div>
     <div class="form-group"><label>Role</label>
       <select id="eu-role">
         ${Object.entries(ROLES).map(([k,v])=>`<option value="${k}" ${u.role===k?'selected':''}>${v.label}</option>`).join('')}
       </select>
     </div>
     <div class="form-group"><label>Company / Client location / Vendor</label>
       <div id="eu-org-wrap">${userOrgFieldHtml('eu', u.role, clients, vendors, locations, cur)}</div>
     </div>
     <div class="form-group">
       <label>Reset Password <span style="font-weight:400;color:var(--text-muted);font-size:.76rem">(leave blank to keep current)</span></label>
       <input type="password" id="eu-pw" placeholder="New password">
     </div>
     ${siteAccessBlock}`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     <button class="btn btn-primary" ${dataAct('saveUserEdit', id)}>Save Changes</button>`);
  bindUserRoleToggle('eu', clients, vendors, locations, cur);
  // Site-access helpers: quick add/remove (Select all / Clear), a type-ahead filter, and a
  // live count so a client's many sites can be assigned without hunting through the list.
  if (clientSites.length) {
    const rows = () => [...document.querySelectorAll('#eu-site-list .eu-site-row')];
    window.__euSiteCount = () => {
      const boxes = [...document.querySelectorAll('.eu-site')];
      const n = boxes.filter(b => b.checked).length;
      const el = document.getElementById('eu-site-count');
      if (el) el.textContent = n === 0 ? 'No sites selected — this user will see none while Multi-Site is on.' : `${n} of ${boxes.length} site${boxes.length === 1 ? '' : 's'} selected`;
    };
    window.__euSiteAll = (on) => {
      // Only toggles rows currently visible (respects an active filter).
      rows().forEach(r => { if (r.style.display !== 'none') { const b = r.querySelector('.eu-site'); if (b) b.checked = !!on; } });
      window.__euSiteCount();
    };
    window.__euSiteFilter = (q) => {
      const needle = String(q || '').trim().toLowerCase();
      rows().forEach(r => { r.style.display = !needle || (r.getAttribute('data-name') || '').includes(needle) ? '' : 'none'; });
    };
    window.__euSiteCount();
  }
}

async function saveUserEdit(id) {
  const u = APP._usersCache?.[id] || {};
  const name  = document.getElementById('eu-name')?.value?.trim();
  const email = document.getElementById('eu-email')?.value?.trim();
  const role  = document.getElementById('eu-role')?.value;
  const pw    = document.getElementById('eu-pw')?.value;
  if (!name || !email) { showToast('Name and email are required','error'); return; }

  const body = {};
  if (name  !== u.name)  body.name  = name;
  if (email !== u.email) body.email = email;
  if (role  !== u.role)  body.role  = role;
  if (CLIENT_ROLES.includes(role)) {
    const locId = document.getElementById('eu-loc-id')?.value;
    if (!locId) { showToast('Pick a client location from the list','error'); return; }
    if (locId !== u.location_id) body.location_id = locId;
  } else if (VENDOR_ROLES.includes(role)) {
    const vendorSel = document.getElementById('eu-vendor');
    const vendorId = vendorSel?.value;
    if (!vendorId) { showToast('Select a vendor — vendor users must belong to an existing vendor','error'); return; }
    const vendorName = vendorSel.options[vendorSel.selectedIndex]?.text;
    if (vendorName !== u.org) body.vendor_id = vendorId;
    if (u.client_id) body.client_id = ''; // unlink client when moving to a vendor role
  } else {
    // Platform role — org fixed server-side; just ensure client link is removed
    if (u.client_id && role !== u.role) body.client_id = '';
  }
  if (pw) body.password = pw;

  // R2 site access: sync the checklist independently of the other fields (so changing
  // only site access still saves). The block only renders for client users.
  const siteEls = [...document.querySelectorAll('.eu-site')];
  const sitesTouched = siteEls.length > 0 && ['client_user', 'site_admin'].includes(role);
  const siteIds = siteEls.filter(c => c.checked).map(c => c.value);

  if (!Object.keys(body).length && !sitesTouched) { closeModal(); showToast('No changes made','info'); return; }

  if (Object.keys(body).length) {
    const res = await api(`/users/${id}`, { method:'PATCH', body: JSON.stringify(body) });
    if (!res) return;
  }
  if (sitesTouched) {
    const sres = await api(`/users/${id}/sites`, { method:'PUT', body: JSON.stringify({ site_ids: siteIds }) });
    if (!sres) return;
  }
  closeModal();
  showToast(`${name} updated${body.role?' — role changed to '+(ROLES[role]?.label||role):''}`); navigate('users');
}

function deactivateUser(id, name) {
  openModal('Deactivate User',
    `<p style="margin:0;color:var(--text-muted)">Are you sure you want to deactivate <b>${name||'this user'}</b>? They will no longer be able to log in.</p>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     <button class="btn btn-danger" ${dataAct('confirmDeactivateUser', id)}>Deactivate</button>`);
}

async function confirmDeactivateUser(id) {
  const res = await api(`/users/${id}`, { method:'PATCH', body: JSON.stringify({ active:0 }) });
  closeModal();
  if (res) { showToast('User deactivated'); navigate('users'); }
}

async function activateUser(id) {
  const res = await api(`/users/${id}`, { method:'PATCH', body: JSON.stringify({ active:1 }) });
  if (res) { showToast('User reactivated'); navigate('users'); }
}

// ── Item 1: Site Admin ↔ Client Admin (super-admin / 4SYZ only) ──────────────
function promoteClientAdminModal(id) {
  const u = APP._usersCache?.[id];
  if (!u) { showToast('User not found', 'error'); return; }
  openModal(`Make Client Admin · ${h(u.name)}`,
    `<div class="u-muted" style="font-size:.84rem;line-height:1.55;margin-bottom:12px">
       <b>${h(u.name)}</b> will become a <b>Client Admin</b> for <b>${h(u.client_name || u.org || 'their organisation')}</b>, with full access across the client's sites. Their current site assignments are kept, so you can revert them to Site Admin later and their site access returns exactly as it is now. The client's existing Client Admins are notified, and the change is audited.
     </div>
     <div class="form-group"><label>Reason (required)</label>
       <textarea id="ca-reason" rows="2" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:6px" placeholder="e.g. taking over client-wide administration for this account"></textarea></div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     <button class="btn btn-primary" ${dataAct('saveClientAdminRole', id, 'promote')}>Make Client Admin</button>`);
}
function demoteClientAdminModal(id) {
  const u = APP._usersCache?.[id];
  if (!u) { showToast('User not found', 'error'); return; }
  openModal(`Revert to Site Admin · ${h(u.name)}`,
    `<div class="u-muted" style="font-size:.84rem;line-height:1.55;margin-bottom:12px">
       <b>${h(u.name)}</b> will go back to <b>Site Admin</b>, and their prior site access is restored. This is blocked if they are the only Client Admin left for the organisation. The change is audited and the remaining Client Admins are notified.
     </div>
     <div class="form-group"><label>Reason (required)</label>
       <textarea id="ca-reason" rows="2" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:6px" placeholder="e.g. no longer administering the whole client"></textarea></div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     <button class="btn btn-danger" ${dataAct('saveClientAdminRole', id, 'demote')}>Revert to Site Admin</button>`);
}
async function saveClientAdminRole(id, action) {
  const reason = document.getElementById('ca-reason')?.value?.trim();
  if (!reason) { showToast('Please enter a reason', 'error'); return; }
  // Enabling MFA makes this a step-up action; api() handles the STEP_UP_REQUIRED retry.
  const res = await api(`/users/${id}/client-admin-role`, { method: 'POST', body: JSON.stringify({ action, reason }) });
  if (res && res.ok) {
    closeModal();
    showToast(action === 'promote' ? 'Promoted to Client Admin' : 'Reverted to Site Admin');
    navigate('users');
  }
}

/* ============================================================
   SETTINGS (Gaps 3,4,6,7,11 — real forms + approval rules + audit logs)
   ============================================================ */
const SETTINGS_NAV = [
  { id:'auth',          icon:'🔐', label:'Auth & OTP',       desc:'OTP, MFA, JWT session' },
  { id:'notifications', icon:'🔔', label:'Notifications',    desc:'Email & SMS config' },
  { id:'integrations',  icon:'🔗', label:'Integrations',     desc:'Zoho Books & Inventory' },
  { id:'budgets',       icon:'💰', label:'Client Budgets',   desc:'Monthly budgets & approval thresholds' },
  { id:'approval',      icon:'✅', label:'Approval Rules',   desc:'Order approval thresholds' },
  { id:'warehouses',    icon:'🏭', label:'Warehouses',       desc:'Manage warehouse config' },
  { id:'audit',         icon:'📋', label:'Audit Log',        desc:'All system actions' },
  { id:'categories',    icon:'📂', label:'Categories',       desc:'Item category setup' },
  { id:'hsngst',        icon:'🧾', label:'HSN → GST',        desc:'HSN code to GST slab map' },
  { id:'pipeline_sla',  icon:'⏱️', label:'Pipeline SLA',      desc:'Per-stage SLA targets' },
  { id:'zones',         icon:'📍', label:'Location Zones',    desc:'Delivery / client zones' },
  { id:'branding',      icon:'🏢', label:'Company Profile',    desc:'Legal identity & letterhead', superOnly:true },
  { id:'multisite',     icon:'📍', label:'Multi-Site',        desc:'Site model kill switch', superOnly:true },
  { id:'grouping',      icon:'🔗', label:'Group Records',     desc:'Consolidate client records into one org', superOnly:true },
  { id:'mfa',           icon:'🔒', label:'Admin MFA',         desc:'Mandatory 2-step for admins', superOnly:true },
  { id:'delivered_dc',  icon:'🗑', label:'Edit Delivered DCs', desc:'Allow super-admin void/amend of delivered challans', superOnly:true },
  { id:'ca_promotion',  icon:'⬆', label:'Client Admin Promotion', desc:'Promote a Site Admin to Client Admin', superOnly:true },
  { id:'site_catalog',  icon:'🗂', label:'Site Catalogue Scope', desc:'Limit which items a site can order', superOnly:true },
  { id:'billing_entities', icon:'🧾', label:'Billing Entities', desc:'Central vs separate billing + unmapped-DC queue', superOnly:true },
  { id:'site_visibility', icon:'👁', label:'Site Visibility', desc:'Which roles are limited to their assigned site', superOnly:true },
  { id:'tagging_review', icon:'🩺', label:'Data Health', desc:'Client / site / order tagging review across the ERP', superOnly:true },
  { id:'cleanup',       icon:'🧹', label:'Order Cleanup',     desc:'Delete test / old orders', superOnly:true },
];

async function renderSettings(el) {
  if (!APP._settingsTab) APP._settingsTab = 'auth';
  el.innerHTML = `
  ${pageHeader('Platform Settings', 'System configuration & administration')}
  <div style="display:grid;grid-template-columns:220px 1fr;gap:20px;align-items:start">
    <div class="card" style="padding:8px">
      ${SETTINGS_NAV.filter(n=>!n.superOnly || APP.user?.role==='super_admin').map(n=>`
      <button ${dataActEl('settingsTab', n.id)} class="settings-nav-btn ${APP._settingsTab===n.id?'active':''}"
        style="width:100%;text-align:left;background:${APP._settingsTab===n.id?'var(--primary)':'transparent'};color:${APP._settingsTab===n.id?'#fff':'inherit'};border:none;border-radius:8px;padding:10px 12px;cursor:pointer;display:flex;align-items:center;gap:10px;margin-bottom:2px;transition:background .15s">
        <span style="font-size:1.1rem;flex-shrink:0">${n.icon}</span>
        <div>
          <div style="font-weight:600;font-size:.88rem">${n.label}</div>
          <div style="font-size:.72rem;opacity:.7">${n.desc}</div>
        </div>
      </button>`).join('')}
    </div>
    <div id="settings-content"><div class="loading-state"><div class="spinner"></div></div></div>
  </div>`;
  settingsTab(APP._settingsTab, document.querySelector('.settings-nav-btn.active'));
}

async function settingsTab(tab, btn) {
  APP._settingsTab = tab;
  document.querySelectorAll('.settings-nav-btn').forEach(b=>{
    b.classList.remove('active');
    b.style.background = 'transparent'; b.style.color = 'inherit';
  });
  if (btn) { btn.classList.add('active'); btn.style.background = 'var(--primary)'; btn.style.color = '#fff'; }
  const el = document.getElementById('settings-content');
  el.innerHTML = '<div class="loading-state"><div class="spinner"></div></div>';

  const envNote = `<div class="alert alert-warning" style="font-size:.82rem;margin-bottom:0">
    ⚙️ These settings are controlled by environment variables in <code>wrangler.jsonc</code>. The status shown is live from the server — to change values, update the env vars and redeploy.
  </div>`;

  const statusPill = (ok, trueLabel='Enabled', falseLabel='Disabled') =>
    ok ? `<span class="badge badge-success">${trueLabel}</span>`
       : `<span class="badge badge-warning">${falseLabel}</span>`;

  if (tab === 'auth') {
    const s = await api('/settings') || {};
    el.innerHTML = `
    <div class="card">
      <div class="card-header"><span>Authentication & OTP</span></div>
      <div class="card-body" style="display:grid;gap:16px;padding:20px">
        ${envNote}
        <div style="display:grid;gap:12px;padding:16px;background:var(--bg);border-radius:10px;border:1px solid var(--border)">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <div>
              <div style="font-weight:600;font-size:.9rem">OTP / MFA</div>
              <div style="font-size:.78rem;color:var(--text-muted)">Two-factor authentication via email/SMS</div>
            </div>
            ${statusPill(s.otp_enabled)}
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center">
            <div>
              <div style="font-weight:600;font-size:.9rem">MSG91 SMS</div>
              <div style="font-size:.78rem;color:var(--text-muted)">OTP delivery via SMS</div>
            </div>
            ${statusPill(s.msg91_configured, 'Configured', 'Not configured')}
          </div>
        </div>
        <div style="font-size:.82rem;color:var(--text-muted)">To enable OTP: set <code>OTP_ENABLED=true</code> in wrangler.jsonc vars and redeploy.</div>
      </div>
    </div>`;
  }

  else if (tab === 'notifications') {
    const s = await api('/settings') || {};
    el.innerHTML = `
    <div class="card">
      <div class="card-header"><span>Email & SMS Configuration</span></div>
      <div class="card-body" style="display:grid;gap:16px;padding:20px">
        ${envNote}
        <div style="display:grid;gap:12px;padding:16px;background:var(--bg);border-radius:10px;border:1px solid var(--border)">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <div>
              <div style="font-weight:600;font-size:.9rem">MailChannels Email</div>
              <div style="font-size:.78rem;color:var(--text-muted)">Transactional email delivery</div>
            </div>
            ${statusPill(s.mailchannels_enabled)}
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center">
            <div>
              <div style="font-weight:600;font-size:.9rem">MSG91 SMS</div>
              <div style="font-size:.78rem;color:var(--text-muted)">OTP and alert delivery via SMS</div>
            </div>
            ${statusPill(s.msg91_configured, 'Configured', 'Not configured')}
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center">
            <div>
              <div style="font-weight:600;font-size:.9rem">Twilio Voice/SMS</div>
              <div style="font-size:.78rem;color:var(--text-muted)">Alternate SMS/voice notifications</div>
            </div>
            ${statusPill(s.twilio_configured, 'Configured', 'Not configured')}
          </div>
        </div>
        <button class="btn btn-secondary" style="width:fit-content" ${dataAct('testEmail')}>Send Test Email</button>
      </div>
    </div>`;
  }

  else if (tab === 'integrations') {
    const [s, zi] = await Promise.all([api('/settings'), api('/integrations/zoho-inventory/status')]);
    const st = s || {}, z = zi || {};
    const origin = window.location.origin;
    el.innerHTML = `
    <div class="card">
      <div class="card-header"><span>Zoho Books Integration</span></div>
      <div class="card-body" style="display:grid;gap:16px;padding:20px">
        ${envNote}
        <div style="display:grid;gap:12px;padding:16px;background:var(--bg);border-radius:10px;border:1px solid var(--border)">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <div>
              <div style="font-weight:600;font-size:.9rem">Zoho Books API</div>
              <div style="font-size:.78rem;color:var(--text-muted)">Org ID + Client ID configured</div>
            </div>
            ${statusPill(st.zoho_configured, 'Configured', 'Not configured')}
          </div>
        </div>
        <div style="background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:14px">
          <div style="font-size:.82rem;font-weight:600;margin-bottom:6px">Webhook URL</div>
          <div style="display:flex;align-items:center;gap:8px">
            <code style="font-size:.8rem;background:var(--bg);padding:6px 10px;border-radius:6px;flex:1;word-break:break-all">${origin}/api/integrations/zoho/webhook</code>
            <button class="btn btn-secondary btn-sm" ${dataAct('copyText', origin+'/api/integrations/zoho/webhook')}>Copy</button>
          </div>
          <div style="font-size:.76rem;color:var(--text-muted);margin-top:6px">Configure this URL in Zoho Books → Settings → Webhooks</div>
        </div>
      </div>
    </div>

    ${APP.user?.role === 'super_admin' ? `
    <div class="card" style="margin-top:16px">
      <div class="card-header"><span>Zoho Inventory Sync</span>
        ${z.enabled ? '<span class="badge badge-success">On</span>' : '<span class="badge badge-warning">Off</span>'}
        <span class="badge ${z.mode==='live'?'badge-danger':'badge-info'}">${z.mode==='live'?'LIVE':'Dry-run'}</span>
      </div>
      <div class="card-body" style="display:grid;gap:16px;padding:20px">
        <div class="alert alert-info" style="font-size:.82rem;margin-bottom:0">
          ℹ️ Only the Zoho <b>API credentials</b> are Worker secrets (change those by redeploying). Everything on this card — <b>Enable/Disable</b>, <b>Mode</b>, and the <b>Sync now / Full reconcile</b> buttons — is controlled here and takes effect immediately, no redeploy needed.
        </div>
        <div style="display:grid;gap:12px;padding:16px;background:var(--bg);border-radius:10px;border:1px solid var(--border)">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px">
            <div>
              <div style="font-weight:600;font-size:.9rem">Pull stock &amp; catalogue from Zoho Inventory</div>
              <div style="font-size:.78rem;color:var(--text-muted)">One-way: <b>Zoho → this app</b>. Zoho owns stock (Model A); this app never writes back to Zoho.</div>
            </div>
            <button class="btn btn-sm ${z.enabled ? 'btn-danger' : 'btn-success'}" ${dataAct('zohoInvToggle', !z.enabled)}>
              ${z.enabled ? 'Disable' : 'Enable'} Sync
            </button>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:.8rem">
            ${statusPill(z.configured, 'API configured', 'API not configured')}
            <label style="display:flex;align-items:center;gap:6px">Mode
              <select ${dataChangeVal('zohoInvSetMode')} class="input" style="padding:2px 6px;font-size:.8rem">
                <option value="dryrun" ${z.mode!=='live'?'selected':''}>Dry-run (writes nothing)</option>
                <option value="live" ${z.mode==='live'?'selected':''}>Live (writes stock)</option>
              </select>
            </label>
            <span style="color:var(--text-muted)">${z.item_count ?? 0} active · <b>${z.zoho_stamped_count ?? 0}</b> Zoho-owned · <b style="color:${(z.non_zoho_active_count ?? 0) > 0 ? 'var(--warning)' : 'inherit'}">${z.non_zoho_active_count ?? 0}</b> non-Zoho</span>
          </div>
          ${!z.configured ? `<div style="font-size:.76rem;color:var(--text-muted)">
            ${(z.missing_secrets && z.missing_secrets.length)
              ? `<div style="margin-bottom:4px">Missing Worker secret${z.missing_secrets.length>1?'s':''}: ${z.missing_secrets.map(s=>`<code style="color:var(--danger)">${h(s)}</code>`).join(', ')}</div>`
              : ''}
            Set <code>ZOHO_CLIENT_ID</code>, <code>ZOHO_CLIENT_SECRET</code>, <code>ZOHO_INVENTORY_ORG_ID</code> and <code>ZOHO_DC</code> as Worker <b>secrets</b> (not vars). For <code>ZOHO_REFRESH_TOKEN</code>, use <b>Connect Zoho</b> below — it's easier than the manual exchange.</div>` : ''}
        </div>

        <div style="display:grid;gap:8px;padding:14px 16px;background:var(--bg);border-radius:10px;border:1px solid var(--border)">
          <div style="font-weight:600;font-size:.85rem">🔗 Connect Zoho (get a refresh token)</div>
          <div style="font-size:.76rem;color:var(--text-muted)">In the Zoho API console (<code>api-console.zoho.&lt;your DC&gt;</code>) open your Self Client → <b>Generate Code</b> (scope <code>ZohoInventory.items.READ</code>, 10-min expiry) → paste the code here. We exchange it server-side with your configured client id/secret and <code>ZOHO_DC</code>, then store the refresh token. The code expires in minutes — paste it right away.</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            <input id="zoho-code" class="input" placeholder="Paste authorization code (1000.xxxx…)" style="flex:1;min-width:220px;font-size:.82rem">
            <button class="btn btn-primary btn-sm" ${dataAct('zohoInvConnect')}>Connect</button>
          </div>
        </div>

        <div style="display:grid;gap:8px;padding:14px 16px;background:var(--bg);border-radius:10px;border:1px solid var(--border)">
          <div style="font-weight:600;font-size:.85rem">🔎 Verify a synced item</div>
          <div style="font-size:.76rem;color:var(--text-muted)">Search the app catalogue by SKU, name or Zoho item id — including inactive items — to see whether a Zoho item actually landed, and why it may not be visible (inactive, or not in any client catalogue).</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            <input id="zoho-lookup" class="input" placeholder="e.g. Adukule Butter Chakli" style="flex:1;min-width:220px;font-size:.82rem">
            <button class="btn btn-secondary btn-sm" ${dataAct('zohoInvLookup')}>Look up</button>
          </div>
          <div id="zoho-lookup-result" style="font-size:.8rem"></div>
        </div>

        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <button class="btn btn-primary" ${dataAct('zohoInvSyncNow')} ${z.enabled ? '' : 'disabled title="Enable sync first"'}>🔄 Sync now (delta)</button>
          <button class="btn btn-secondary" ${dataAct('zohoInvFullReconcile')} ${z.enabled ? '' : 'disabled title="Enable sync first"'}>🌙 Full reconcile</button>
          <button class="btn btn-secondary" ${dataAct('zohoTestFetch')}>🩺 Test Zoho fetch</button>
          <button class="btn btn-secondary" ${dataAct('zohoDuplicateSkus')}>🔁 Duplicate SKU report</button>
          <button class="btn btn-success" ${dataAct('zohoReactivateAll')}>✅ Activate all Zoho items</button>
          <button class="btn btn-secondary" ${dataAct('zohoExportClientCatalog')}>⬇ Backup client lists (CSV)</button>
          ${(z.non_zoho_active_count ?? 0) > 0 && (z.zoho_stamped_count ?? 0) > 0 ? `<button class="btn btn-secondary" ${dataAct('zohoMergePreview')}>🔍 Preview matches</button>` : ''}
          ${(z.non_zoho_active_count ?? 0) > 0 && (z.zoho_stamped_count ?? 0) > 0 ? `<button class="btn btn-secondary" ${dataAct('zohoDownloadNameMatch')}>⬇ Name-match (CSV)</button>` : ''}
          ${(z.non_zoho_active_count ?? 0) > 0 && (z.zoho_stamped_count ?? 0) > 0 ? `<label style="display:flex;align-items:center;gap:5px;font-size:.78rem">Match:<select id="zoho-merge-score" class="input" style="padding:2px 6px;font-size:.78rem"><option value="1">Exact name</option><option value="0.8">≥ 80%</option><option value="0.6">≥ 60%</option></select></label><button class="btn btn-primary" ${dataAct('zohoMergeApplyDry')}>🔗 Step 1 · Map client-assigned</button>` : ''}
          ${(z.non_zoho_active_count ?? 0) > 0 ? `<label style="display:flex;align-items:center;gap:4px;font-size:.76rem"><input type="checkbox" id="zoho-purge-assigned"> incl. demo assignments</label><button class="btn btn-danger" ${dataAct('zohoPurgeNonZoho')} ${(z.zoho_stamped_count ?? 0) > 0 ? '' : 'disabled title="Run a Live full reconcile first"'}>🧹 Step 2 · Retire non-Zoho</button>` : ''}
          ${(z.inactive_non_zoho_count ?? 0) > 0 ? `<button class="btn btn-danger" ${dataAct('zohoDeleteInactiveNonZoho')}>🗑 Delete ${z.inactive_non_zoho_count} inactive non-Zoho</button>` : ''}
          <div style="font-size:.8rem;color:var(--text-muted)">
            ${z.last_sync_at ? `Last run: <b>${fmtDateTime(z.last_sync_at)}</b>` : 'Never synced'}
            ${z.last_result ? ` · ${h(`${z.last_result.scope||''} ${z.last_result.mode||''}: ${z.last_result.written??0} written, ${z.last_result.deactivated??0} deactivated, ${z.last_result.failed??0} failed`)}` : ''}
          </div>
        </div>
        <div id="zoho-merge-result" style="font-size:.8rem"></div>
        <div style="display:grid;gap:8px;padding:14px 16px;background:var(--bg);border-radius:10px;border:1px solid var(--border)">
          <div style="font-weight:600;font-size:.85rem">🗂️ Assign Zoho catalogue to a client</div>
          <div style="font-size:.76rem;color:var(--text-muted)">After clearing demo items, give a client the full real catalogue — assigns every active Zoho-owned item to the selected client (skips ones already assigned).</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            <select id="zoho-assign-client" class="input" style="min-width:200px;font-size:.82rem">
              <option value="">Select client…</option>
              ${(st.clients||[]).map(c=>`<option value="${h(String(c.id))}">${h(String(c.name||c.id))}</option>`).join('')}
            </select>
            <button class="btn btn-primary btn-sm" ${dataAct('zohoAssignCatalog')}>Assign all Zoho items</button>
          </div>
        </div>
        ${z.last_result && z.last_result.status === 'error' && z.last_result.error ? `
        <div style="background:var(--danger-bg);border:1px solid var(--danger);border-radius:8px;padding:8px 12px;font-size:.8rem;color:var(--danger)">
          <b>Last sync failed:</b> ${h(String(z.last_result.error))}
          ${/auth:/i.test(String(z.last_result.error)) ? `<div style="margin-top:4px;color:var(--text-muted)">An <code>auth:</code> error means Zoho rejected the token refresh — check <code>ZOHO_CLIENT_ID</code>/<code>ZOHO_CLIENT_SECRET</code>/<code>ZOHO_REFRESH_TOKEN</code> and that <code>ZOHO_DC</code> matches your Zoho region (in / com / eu / com.au).</div>` : ''}
        </div>` : ''}
        <div style="font-size:.78rem;color:var(--text-muted);display:flex;flex-wrap:wrap;gap:12px">
          <span>Cursor: <b>${z.cursor_utc ? fmtDateTime(z.cursor_utc) : '—'}</b></span>
          <span>Last full reconcile: <b>${z.last_full_at ? fmtDateTime(z.last_full_at) : 'never'}</b>${z.last_full_stale ? ' <span class="badge badge-warning">stale &gt;48h</span>' : ''}</span>
        </div>

        ${(z.recent_log||[]).length ? `
        <div style="background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:6px">
          <table class="table" style="margin:0">
            <thead><tr><th>When</th><th>Run</th><th>Fetched</th><th>Written</th><th>Failed</th></tr></thead>
            <tbody>${z.recent_log.map(l=>`<tr>
              <td style="font-size:.8rem;color:var(--text-muted)">${fmtDateTime(l.created_at)}</td>
              <td style="font-size:.8rem">${h(String(l.type||'').replace(/^zoho-sync-?/,'') || 'sync')}</td>
              <td>${l.total ?? 0}</td>
              <td>${l.success_count ?? 0}</td>
              <td>${(l.failed_count ?? 0) > 0 ? `<span style="color:var(--danger,#dc2626)">${l.failed_count}</span>` : '0'}</td>
            </tr>${(l.failed_count ?? 0) > 0 && l.errors ? `<tr><td colspan="5" style="font-size:.74rem;color:var(--text-muted);background:var(--danger-bg);padding:6px 10px">${(()=>{try{const e=JSON.parse(l.errors);const arr=Array.isArray(e)?e:[];return arr.slice(0,6).map(x=>'• '+h(String(x))).join('<br>')+(arr.length>6?`<br>…and ${arr.length-6} more`:'');}catch{return h(String(l.errors));}})()}</td></tr>`:''}`).join('')}</tbody>
          </table>
        </div>` : ''}
      </div>
    </div>` : ''}`;
  }

  else if (tab === 'budgets') {
    const s = await api('/settings') || {};
    const clients = s.clients || [];
    el.innerHTML = `
    <div class="card">
      <div class="card-header">
        <span>Client Budgets & Approval Thresholds</span>
        <button class="btn btn-primary btn-sm" ${dataAct('saveClientBudgets')}>Save Changes</button>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Client</th><th>Monthly Budget (₹)</th><th>Auto-Approve Below (₹)</th></tr></thead>
          <tbody>
            ${clients.length ? clients.map(c=>`<tr>
              <td class="u-b600">${h(c.name)}</td>
              <td><input type="number" class="budget-input" data-id="${c.id}" data-field="monthly_budget"
                value="${c.monthly_budget||''}" min="0" placeholder="No limit"
                style="width:140px;padding:6px 10px;border:1.5px solid var(--border);border-radius:7px;font-size:.86rem"></td>
              <td><input type="number" class="threshold-input" data-id="${c.id}" data-field="approval_threshold"
                value="${c.approval_threshold||''}" min="0" placeholder="No auto-approve"
                style="width:160px;padding:6px 10px;border:1.5px solid var(--border);border-radius:7px;font-size:.86rem"></td>
            </tr>`).join('')
            : '<tr><td colspan="3" class="u-empty">No clients found</td></tr>'}
          </tbody>
        </table>
      </div>
      <div style="padding:12px 16px;font-size:.8rem;color:var(--text-muted)">
        Monthly Budget: maximum spend per calendar month. Auto-Approve Below: orders under this value skip manual approval.
      </div>
    </div>`;
  }

  else if (tab === 'approval') {
    const rules = await api('/approval-rules') || [];
    el.innerHTML = `
    <div class="card">
      <div class="card-header"><span>Approval Rules</span>
        <button class="btn btn-gold btn-sm" ${dataAct('addApprovalRuleModal')}>+ Add Rule</button>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Client</th><th>Category</th><th>Min Amount</th><th>Max Amount</th><th>Required Role</th><th>Auto-Approve</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>${rules.map(r=>`<tr>
            <td>${r.client_id||'All clients'}</td>
            <td>${r.category||'All categories'}</td>
            <td>${fmt(r.min_amount)}</td>
            <td>${r.max_amount ? fmt(r.max_amount) : 'No limit'}</td>
            <td><span class="badge badge-primary">${r.approver_role||'—'}</span></td>
            <td>${r.auto_approve ? '<span class="badge badge-success">Yes</span>' : '<span class="badge badge-warning">No</span>'}</td>
            <td>${r.active ? '<span class="badge badge-success">Active</span>' : '<span class="badge badge-danger">Inactive</span>'}</td>
            <td>
              <button class="btn btn-danger btn-sm" ${dataAct('deactivateApprovalRule', r.id)}>Disable</button>
            </td>
          </tr>`).join('')||'<tr><td colspan="8" class="u-empty">No rules configured</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>`;
  }

  else if (tab === 'warehouses') {
    const warehouses = await api('/warehouses') || [];
    el.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;flex-wrap:wrap;gap:10px">
      <div style="font-size:.82rem;color:var(--text-muted)">
        Showing warehouse summary. For full GRN, bins and stock transfers →
        <button class="btn btn-secondary btn-sm" style="margin-left:6px" ${dataAct('navigate', 'warehouse')}>Open Warehouse page</button>
      </div>
      <button class="btn btn-primary btn-sm" ${dataAct('addWarehouseModal')}>+ Add Warehouse</button>
    </div>
    <div class="card">
      <div class="card-header"><span>Warehouses (${warehouses.length})</span></div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Name</th><th>Location</th><th>Type</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            ${warehouses.length ? warehouses.map(w=>`<tr>
              <td><b>${h(w.name)}</b></td>
              <td>${w.location||'—'}</td>
              <td>${w.type||'—'}</td>
              <td>${w.active ? '<span class="badge badge-success">Active</span>' : '<span class="badge badge-secondary">Inactive</span>'}</td>
              <td><button class="btn btn-secondary btn-sm" ${dataAct('navigate', 'warehouse')}>Manage</button></td>
            </tr>`).join('')
            : '<tr><td colspan="5" class="u-empty">No warehouses configured</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>`;
  }

  else if (tab === 'audit') {
    const logs = await api('/audit-logs?limit=100') || [];
    el.innerHTML = `
    <div class="card">
      <div class="card-header"><span>Audit Log</span><span style="font-size:.84rem;color:var(--text-muted)">${logs.length} recent entries</span></div>
      <div class="table-wrap" style="max-height:60vh;overflow-y:auto">
        <table class="table">
          <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Entity</th><th>Entity ID</th><th>Before</th><th>After</th></tr></thead>
          <tbody>${logs.map(l=>`<tr>
            <td style="white-space:nowrap;font-size:.8rem">${fmtDate(l.created_at)}</td>
            <td>${l.actor_name||'—'}</td>
            <td><span class="badge badge-primary">${l.action}</span></td>
            <td>${l.entity_type}</td>
            <td style="font-family:monospace;font-size:.8rem">${l.entity_id||'—'}</td>
            <td style="font-size:.8rem;color:var(--text-muted)">${l.old_value||'—'}</td>
            <td style="font-size:.8rem">${l.new_value||'—'}</td>
          </tr>`).join('')||'<tr><td colspan="7" class="u-empty">No audit logs yet</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>`;
  }

  else if (tab === 'categories') {
    const [cats, inv] = await Promise.all([api('/categories'), api('/inventory')]).then(r => [r[0]||[], r[1]||[]]);
    const catMap = {};
    inv.forEach(i => {
      if (!catMap[i.category]) catMap[i.category] = { count:0, hsn: i.hsn_code||'—' };
      catMap[i.category].count++;
    });
    const catList = Array.isArray(cats) ? cats : [];
    el.innerHTML = `
    <div class="card">
      <div class="card-header"><span>Item Categories</span>
        <span style="font-size:.83rem;color:var(--text-muted)">Categories are derived from inventory items</span>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Category</th><th>HSN Code (sample)</th><th>Item Count</th></tr></thead>
          <tbody>${catList.map(c=>`<tr>
            <td><b>${c}</b></td>
            <td>${catMap[c]?.hsn||'—'}</td>
            <td>${catMap[c]?.count||0} items</td>
          </tr>`).join('')||'<tr><td colspan="3" class="u-empty">No categories yet — add inventory items first</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
    <div class="card" style="margin-top:16px">
      <div class="card-body" style="padding:16px">
        <b>Add items to the catalogue</b> to create and manage categories. Each inventory item is assigned a category.
        <button class="btn btn-secondary btn-sm" style="margin-top:8px;display:block" ${dataAct('navigate', 'inventory')}>Go to Inventory</button>
      </div>
    </div>`;
  }

  else if (tab === 'hsngst') {
    const rates = await api('/hsn-gst-rates') || [];
    const list = Array.isArray(rates) ? rates : [];
    const slabBadge = r => {
      const c = { 0:'#6b7280', 5:'#0891b2', 12:'#2563eb', 18:'#d97706', 28:'#dc2626', 40:'#9f1239' }[r] || '#6b7280';
      return `<span class="badge" style="background:${c};color:#fff">${r}%</span>`;
    };
    el.innerHTML = `
    <div class="card">
      <div class="card-header"><span>HSN → GST Slab Map</span>
        <div style="display:flex;align-items:center;gap:10px">
          <span style="font-size:.83rem;color:var(--text-muted)">A product's GST is derived from its HSN code (0/5/12/18/28/40%)</span>
          <button class="btn btn-secondary btn-sm" ${dataAct('recalcGstFromHsn')} title="Apply the mappings below to every catalogue item">↻ Recalc GST from HSN</button>
          <button class="btn btn-secondary btn-sm" ${dataAct('assignAeratedHsn')} title="Stamp HSN 220210 on 40% items missing an HSN (GST 2.0 aerated/sugary drinks)">⊕ Assign HSN to 40% items</button>
        </div>
      </div>
      <div class="card-body" style="padding:20px;display:grid;gap:16px">
        <div class="alert alert-info" style="font-size:.82rem;margin-bottom:0">
          Add or edit HSN mappings below. Use the <b>6-digit</b> HSN (8-digit also accepted) — the lookup falls back from 8→6→4→2 digits when an item's code is longer.
          After changing mappings, use <b>↻ Recalc GST from HSN</b> on the Inventory page to apply them to existing items.
        </div>
        <div class="hg-form">
          <div class="form-group" style="margin:0"><label>HSN Code</label><input type="text" id="hg-hsn" inputmode="numeric" maxlength="8" placeholder="e.g. 220210"></div>
          <div class="form-group" style="margin:0"><label>GST Slab</label>
            <select id="hg-rate"><option value="0">0%</option><option value="5">5%</option><option value="12">12%</option><option value="18" selected>18%</option><option value="28">28%</option><option value="40">40%</option></select>
          </div>
          <div class="form-group" style="margin:0"><label>Description</label><input type="text" id="hg-desc" placeholder="e.g. Aerated beverages"></div>
          <button class="btn btn-primary" ${dataAct('saveHsnGstRate')}>Add / Update</button>
        </div>
      </div>
      <div class="table-wrap">
        <table class="table table-cards">
          <thead><tr><th>HSN</th><th>GST Slab</th><th>Description</th><th>Updated</th><th></th></tr></thead>
          <tbody>${list.map(r=>`<tr>
            <td data-label="HSN" class="card-title-cell"><b>${r.hsn}</b></td>
            <td data-label="GST Slab">${slabBadge(Number(r.gst_rate))}</td>
            <td data-label="Description">${r.description||'—'}</td>
            <td data-label="Updated" style="font-size:.76rem;color:var(--text-muted)">${(r.updated_at||'').slice(0,10)||'—'}</td>
            <td><button class="btn btn-sm btn-secondary" style="width:100%" ${dataAct('editHsnGstRate', r.hsn, Number(r.gst_rate), r.description||'')}>Edit</button></td>
          </tr>`).join('')||'<tr><td colspan="5" class="u-empty">No HSN mappings yet — add one above</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>`;
  }

  else if (tab === 'pipeline_sla') {
    const cfg = await api('/pipeline/sla') || { targets:{}, risk_pace:0.6, defaults:{}, stages:{} };
    const t = cfg.targets || {}, def = cfg.defaults || {};
    const meta = cfg.stages || {};
    const rowsOrder = ['approval','inventory','vendor_po','dispatch','delivery','pod','billing'];
    const label = { approval:'Approval', inventory:'Inventory', vendor_po:'Vendor PO', dispatch:'Dispatch', delivery:'Delivery', pod:'POD', billing:'Billing' };
    const sub = { approval:'submitted → approved', inventory:'stock check / reserve', vendor_po:'procurement lead time', dispatch:'pick, pack, QC', delivery:'in transit → delivered', pod:'proof of delivery', billing:'delivered → invoiced' };
    const pacePct = Math.round((cfg.risk_pace ?? 0.6) * 100);
    el.innerHTML = `
    <div class="card">
      <div class="card-header"><span>Pipeline SLA thresholds</span>
        <span style="font-size:.83rem;color:var(--text-muted)">Days an order may sit in each stage before it's flagged</span>
      </div>
      <div class="card-body" style="padding:20px;display:grid;gap:16px">
        <div class="alert alert-info" style="font-size:.82rem;margin-bottom:0">
          These targets drive the Pipeline board's on-track / at-risk / overdue chips, the "overdue" KPI and SLA alerts. Leave a field blank to use the default.
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>Stage</th><th style="width:150px">Target (days)</th><th>Default</th></tr></thead>
            <tbody>${rowsOrder.map(k=>`<tr>
              <td><b>${label[k]}</b><div style="font-size:.74rem;color:var(--text-muted)">${meta[k]?String(meta[k].no).padStart(2,'0')+' · ':''}${sub[k]}</div></td>
              <td><input type="number" id="sla-${k}" min="0.25" max="60" step="0.25" value="${t[k] ?? def[k] ?? ''}" style="width:110px"></td>
              <td style="font-size:.8rem;color:var(--text-muted)">${def[k] ?? '—'}d</td>
            </tr>`).join('')}</tbody>
          </table>
        </div>
        <div style="display:grid;gap:6px;max-width:420px">
          <label style="font-weight:600;font-size:.86rem">At-risk warning</label>
          <div style="font-size:.8rem;color:var(--text-muted)">Flag an order <b>at risk</b> once it has used this share of its stage target.</div>
          <div style="display:flex;align-items:center;gap:12px">
            <input type="range" id="sla-pace" min="10" max="95" step="5" value="${pacePct}" style="flex:1" oninput="document.getElementById('sla-pace-val').textContent=this.value+'% of target'">
            <b id="sla-pace-val" style="font-family:ui-monospace,monospace;color:var(--blue);white-space:nowrap">${pacePct}% of target</b>
          </div>
        </div>
        <div style="display:flex;gap:10px;justify-content:flex-end">
          <button class="btn btn-secondary" ${dataAct('resetPipelineSla')}>Reset to defaults</button>
          <button class="btn btn-primary" ${dataAct('savePipelineSla')}>Save thresholds</button>
        </div>
      </div>
    </div>`;
  }

  else if (tab === 'zones') {
    const zones = await api('/zones') || [];
    el.innerHTML = `<div class="card">
      <div class="card-header"><span>Location Zones</span>
        <span style="font-size:.83rem;color:var(--text-muted)">Zones offered when adding or editing a client</span>
      </div>
      ${zonesManagerHTML(Array.isArray(zones) ? zones : [])}
    </div>`;
  }

  else if (tab === 'branding') {
    await renderBrandingTab(el);
  }

  else if (tab === 'multisite') {
    await renderMultisiteTab(el);
  }

  else if (tab === 'grouping') {
    await renderGroupingTab(el);
  }

  else if (tab === 'mfa') {
    await renderMfaTab(el);
  }

  else if (tab === 'delivered_dc') {
    await renderDeliveredDcTab(el);
  }

  else if (tab === 'ca_promotion') {
    await renderCaPromotionTab(el);
  }

  else if (tab === 'site_catalog') {
    await renderSiteCatalogTab(el);
  }

  else if (tab === 'billing_entities') {
    await renderBillingEntitiesTab(el);
  }

  else if (tab === 'site_visibility') {
    await renderSiteVisibilityTab(el);
  }

  else if (tab === 'tagging_review') {
    await renderTaggingReviewTab(el);
  }

  else if (tab === 'cleanup') {
    await renderOrderCleanupTab(el);
  }
}

// ── Multi-Site kill switch (super-admin) ──────────────────────────────────
// Reads/writes the multisite_r1 flag via /api/admin/multisite. ON (default) is the
// normal state; turning it OFF reverts only the new site-change + re-pricing flow on
// orders to pre-R1 behaviour (the open-orders deactivation guard stays on regardless).
async function renderMultisiteTab(el) {
  if (APP.user?.role !== 'super_admin') {
    el.innerHTML = `<div class="alert alert-warning">The Multi-Site kill switch is restricted to super admins.</div>`;
    return;
  }
  el.innerHTML = `<div class="loading-state"><div class="spinner"></div></div>`;
  const r = await api('/admin/multisite').catch(() => null);
  if (!r || r.error) { el.innerHTML = `<div class="alert alert-warning">Could not read the Multi-Site flag${r && r.error ? ': ' + h(r.error) : ''}.</div>`; return; }
  const on = !!r.enabled;
  el.innerHTML = `<div class="card">
    <div class="card-header"><span>Multi-Site (R1)</span>
      ${on ? `<span class="badge badge-success">On</span>` : `<span class="badge badge-warning">Off — reverted to pre-R1</span>`}
    </div>
    <div class="card-body" style="display:grid;gap:16px;padding:20px">
      <div style="font-size:.9rem;line-height:1.55;color:var(--text)">
        The Site model is <b>${on ? 'active' : 'turned off'}</b>. This is a safety kill switch — leave it <b>On</b> for normal operation.
      </div>
      <div style="display:grid;gap:8px;padding:14px;background:var(--bg);border-radius:10px;border:1px solid var(--border);font-size:.84rem;color:var(--text-muted)">
        <div><b>On</b> — an order's delivery site can be changed while it is a draft (prices re-resolve) and is locked once submitted.</div>
        <div><b>Off</b> — order site-changes are ignored, exactly as before Multi-Site shipped. Use only to roll back if a problem appears.</div>
        <div>Not affected either way: sites still can't be deactivated while they have open orders, and DCs still show the site.</div>
      </div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        ${on
          ? `<button class="btn btn-secondary" style="color:var(--danger);border-color:#fca5a5" ${dataAct('toggleMultisite', 'off')}>Turn Multi-Site off</button>`
          : `<button class="btn btn-primary" ${dataAct('toggleMultisite', 'on')}>Turn Multi-Site on</button>`}
        <span style="font-size:.78rem;color:var(--text-muted)">Every change is audited.</span>
      </div>
    </div>
  </div>`;
}

async function toggleMultisite(dir) {
  const enable = dir === 'on';
  if (!enable && !confirm('Turn Multi-Site OFF? Order site-changes will be ignored (pre-R1 behaviour). Use only to roll back.')) return;
  const res = await api('/admin/multisite', { method: 'PUT', body: JSON.stringify({ enabled: enable }) }).catch(() => null);
  if (res && !res.error) {
    showToast(res.enabled ? 'Multi-Site is on' : 'Multi-Site turned off', res.enabled ? 'success' : 'info');
    renderMultisiteTab(document.getElementById('settings-content'));
  } else showToast((res && res.error) || 'Could not change the flag', 'error');
}

// ── R1b grouping wizard (super-admin) ─────────────────────────────────────
// Consolidate separate client records (ServiceNow-FW, -PV, …) into one organisation,
// linking each record as a site. "Link, never merge" — no orders/DCs/invoices change.
// Maker-checker: one super admin proposes, a different one approves, then execute. Undo
// is available until the first new order under the group. All gated by multisite_grouping.
async function renderGroupingTab(el) {
  if (APP.user?.role !== 'super_admin') {
    el.innerHTML = `<div class="alert alert-warning">Record grouping is restricted to super admins.</div>`;
    return;
  }
  el.innerHTML = `<div class="loading-state"><div class="spinner"></div></div>`;
  const [flag, list] = await Promise.all([
    api('/admin/grouping-flag').catch(() => null),
    api('/admin/grouping').catch(() => null),
  ]);
  const on = !!(flag && flag.enabled);
  const selfOk = !!(flag && flag.allow_self_approve);
  const groups = (list && list.groups) || [];
  const stateBadge = (s) => {
    const m = { proposed:'badge-warning', approved:'badge-info', executed:'badge-success', undone:'badge-muted' };
    return `<span class="badge ${m[s] || 'badge-muted'}">${h(s)}</span>`;
  };
  el.innerHTML = `<div class="card">
    <div class="card-header"><span>Group client records into an organisation</span>
      ${on ? `<span class="badge badge-success">On</span>` : `<span class="badge badge-warning">Off</span>`}
    </div>
    <div class="card-body" style="display:grid;gap:16px;padding:20px">
      <div style="font-size:.88rem;line-height:1.55;color:var(--text)">
        Turn several existing client records (for example <b>ServiceNow … - FW</b>, <b>- PV</b>, <b>- MoveWorks</b>) into one
        organisation with a site per record. Every record keeps its own orders, DCs, invoices and Zoho mapping — nothing is
        merged or re-numbered. A second super admin must approve before it takes effect, and it can be undone until the first
        new order is placed under the organisation.
      </div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        ${on
          ? `<button class="btn btn-primary" ${dataAct('grpStart')}>➕ New grouping</button>
             <button class="btn btn-secondary" style="color:var(--danger);border-color:#fca5a5" ${dataAct('grpFlag','off')}>Turn off</button>`
          : `<button class="btn btn-primary" ${dataAct('grpFlag','on')}>Turn grouping on</button>`}
        <span style="font-size:.78rem;color:var(--text-muted)">Every step is audited and needs a password re-confirm when Admin MFA is on.</span>
      </div>
      ${on ? `<div style="display:flex;gap:10px;align-items:flex-start;padding:12px;background:${selfOk?'rgba(220,38,38,.06)':'var(--bg)'};border:1px solid ${selfOk?'#fca5a5':'var(--border)'};border-radius:10px">
        <div style="flex:1;font-size:.82rem;line-height:1.5">
          <div style="font-weight:600">Single-admin approval ${selfOk ? '<span class="badge badge-warning">On</span>' : '<span class="badge badge-muted">Off</span>'}</div>
          <div style="color:var(--text-muted)">Normally a <b>different</b> super admin must approve a grouping than the one who proposed it. If you run with only one super-admin account, turn this on to let the same person approve. ${selfOk ? '<b style="color:var(--danger)">This drops the two-person control — every self-approval is audited.</b>' : ''}</div>
        </div>
        ${selfOk
          ? `<button class="btn btn-secondary btn-sm" ${dataAct('grpSelfApprove','off')}>Turn off</button>`
          : `<button class="btn btn-secondary btn-sm" ${dataAct('grpSelfApprove','on')}>Allow single-admin</button>`}
      </div>` : ''}
      ${groups.length ? `<div style="border-top:1px solid var(--border);padding-top:14px">
        <div style="font-weight:600;font-size:.86rem;margin-bottom:8px">Organisations</div>
        <div style="display:grid;gap:6px">
          ${groups.map(g => `<div style="display:flex;gap:10px;align-items:center;justify-content:space-between;padding:8px 10px;background:var(--bg);border:1px solid var(--border);border-radius:8px">
            <div style="min-width:0">
              <div style="font-weight:600;font-size:.86rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(g.display_name || g.legal_group_name)}</div>
              <div style="font-size:.72rem;color:var(--text-muted)">${h(g.legal_group_name)}${g.code ? ' · ' + h(g.code) : ''}</div>
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-shrink:0">
              ${stateBadge(g.state)}
              <button class="btn btn-secondary btn-sm" ${dataAct('grpOpen', g.id)} style="font-size:.74rem;padding:3px 8px">Open</button>
            </div>
          </div>`).join('')}
        </div>
      </div>` : `<div style="font-size:.8rem;color:var(--text-muted)">No organisations yet.</div>`}
    </div>
  </div>`;
}

async function grpFlag(dir) {
  const enable = dir === 'on';
  if (!enable && !confirm('Turn record grouping OFF? Pending wizards will be blocked until it is turned back on.')) return;
  const res = await api('/admin/grouping-flag', { method:'PUT', body: JSON.stringify({ enabled: enable }) }).catch(() => null);
  if (res && !res.error) { showToast(res.enabled ? 'Grouping is on' : 'Grouping turned off', res.enabled ? 'success' : 'info'); renderGroupingTab(document.getElementById('settings-content')); }
  else showToast((res && res.error) || 'Could not change the flag', 'error');
}

async function grpSelfApprove(dir) {
  const on = dir === 'on';
  if (on && !confirm('Allow the SAME super admin to approve their own grouping?\n\nThis removes the two-person control that normally requires a different super admin to approve. Every self-approval is audited. Use only if you operate with a single super-admin account.')) return;
  const res = await api('/admin/grouping-flag', { method:'PUT', body: JSON.stringify({ allow_self_approve: on }) }).catch(() => null);
  if (res && !res.error) { showToast(on ? 'Single-admin approval is on' : 'Single-admin approval turned off', on ? 'info' : 'success'); renderGroupingTab(document.getElementById('settings-content')); }
  else showToast((res && res.error) || 'Could not change the setting', 'error');
}

// Step 1 — pick a seed record; we then suggest its siblings.
async function grpStart() {
  const clients = (await api('/clients').catch(() => [])) || [];
  const opts = clients.filter(c => c.active !== false && c.active !== 0)
    .map(c => `<option value="${h(c.id)}">${h(c.display_name || c.name || c.id)}</option>`).join('');
  openModal('New grouping — pick a starting record',
    `<div class="form-group"><label>Start from this client record</label>
       <select id="grp-seed" style="width:100%">${opts}</select>
       <div style="font-size:.76rem;color:var(--text-muted);margin-top:6px">We'll suggest other records that look like the same organisation (shared PAN, email domain, Zoho customer or legal-name stem). You choose which to include.</div>
     </div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     <button class="btn btn-primary" ${dataAct('grpFindCandidates')}>Find matches →</button>`);
}

// Step 2 — show the seed + suggested candidates (pre-ticked), let the user adjust the set.
async function grpFindCandidates() {
  const seed = document.getElementById('grp-seed')?.value;
  if (!seed) return;
  const r = await api('/admin/grouping/candidates?seed=' + encodeURIComponent(seed)).catch(() => null);
  if (!r || r.error) { showToast((r && r.error) || 'Could not load matches', 'error'); return; }
  APP._grp = { seed: r.seed };
  const sigLabel = { pan:'same PAN', email_domain:'same email domain', zoho_customer:'same Zoho customer', legal_name_stem:'same name' };
  const rows = (r.candidates || []).map(c => `<label style="display:flex;gap:9px;align-items:flex-start;padding:8px;border:1px solid var(--border);border-radius:8px">
      <input type="checkbox" class="grp-cand" value="${h(c.id)}" checked style="margin-top:3px">
      <div style="min-width:0">
        <div style="font-weight:600;font-size:.86rem">${h(c.legal_name || c.name || c.id)}</div>
        <div style="font-size:.72rem;color:var(--text-muted)">${(c.signals || []).map(s => sigLabel[s] || s).join(' · ')}</div>
      </div></label>`).join('');
  openModal('New grouping — choose the records',
    `<div style="font-size:.82rem;color:var(--text-muted);margin-bottom:10px">Organisation will start from
       <b>${h(r.seed.legal_name || r.seed.name)}</b>${r.seed.pan ? ` (PAN ${h(r.seed.pan)})` : ''}. Tick the records to include:</div>
     <div style="display:grid;gap:7px;max-height:300px;overflow:auto">
       ${rows || '<div style="font-size:.82rem;color:var(--text-muted)">No similar records found. You can still group manually by picking a different starting record.</div>'}
     </div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     <button class="btn btn-primary" ${dataAct('grpPreviewImpact')}>Preview impact →</button>`);
}

// Step 3 — read-only impact preview + org details + per-site names, then propose.
async function grpPreviewImpact() {
  const seedId = APP._grp?.seed?.id;
  const picked = [...document.querySelectorAll('.grp-cand:checked')].map(c => c.value);
  const ids = [...new Set([seedId, ...picked].filter(Boolean))];
  if (ids.length < 2) { showToast('Pick at least one more record to group with the starting record', 'error'); return; }
  const r = await api('/admin/grouping/impact', { method:'POST', body: JSON.stringify({ client_ids: ids }) }).catch(() => null);
  if (!r || r.error) { showToast((r && r.error) || 'Could not preview impact', 'error'); return; }
  APP._grp.records = r.records;
  const flagLabel = { MULTIPLE_PANS:'⚠ Records have different PANs (different legal entities)', MISSING_OR_INVALID_GSTIN:'⚠ A record has no valid GSTIN', SEPARATE_BILLING_PROPOSED:'Separate billing entities (distinct GSTIN/Zoho)', CENTRAL_BILLING_PROPOSED:'One central billing entity' };
  const flags = (r.flags || []).map(f => `<div style="font-size:.76rem;color:${f.startsWith('MULTIPLE')||f.startsWith('MISSING')?'var(--danger)':'var(--text-muted)'}">${h(flagLabel[f] || f)}</div>`).join('');
  const siteRows = r.records.map(rec => `<tr>
      <td style="padding:5px 6px">${h(rec.legal_name || rec.name || rec.client_id)}</td>
      <td style="padding:5px 6px"><input type="text" class="grp-site-name" data-cid="${h(rec.client_id)}" value="${h(rec.name || '')}" style="width:150px;padding:3px 6px;font-size:.8rem"></td>
      <td style="padding:5px 6px;text-align:center">${rec.users}</td>
      <td style="padding:5px 6px;text-align:center">${rec.open_orders}</td>
      <td style="padding:5px 6px;text-align:center">${rec.total_orders}</td>
      <td style="padding:5px 6px;font-size:.74rem;color:var(--text-muted)">${h(rec.pan || '—')}</td>
    </tr>`).join('');
  openModal('New grouping — review & name the organisation',
    `<div class="form-group"><label>Organisation legal name</label><input type="text" id="grp-legal" value="${h(APP._grp.seed.legal_name || APP._grp.seed.name || '')}"></div>
     <div class="form-group" style="display:flex;gap:10px">
       <div style="flex:1"><label>Display name</label><input type="text" id="grp-disp" value=""></div>
       <div style="width:120px"><label>Code</label><input type="text" id="grp-code" maxlength="16" value=""></div>
     </div>
     ${flags ? `<div style="display:grid;gap:3px;padding:8px 10px;background:var(--bg);border:1px solid var(--border);border-radius:8px;margin-bottom:10px">${flags}</div>` : ''}
     <div style="font-size:.8rem;font-weight:600;margin-bottom:4px">Sites (one per record) — counts shown must not change after grouping</div>
     <div style="overflow:auto;max-height:260px"><table style="width:100%;border-collapse:collapse;font-size:.82rem">
       <thead><tr style="text-align:left;color:var(--text-muted);font-size:.72rem">
         <th style="padding:5px 6px">Record</th><th style="padding:5px 6px">Site name</th><th style="padding:5px 6px">Users</th><th style="padding:5px 6px">Open</th><th style="padding:5px 6px">Total</th><th style="padding:5px 6px">PAN</th></tr></thead>
       <tbody>${siteRows}</tbody></table></div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     <button class="btn btn-primary" ${dataAct('grpPropose')}>Propose grouping</button>`);
}

async function grpPropose() {
  const legal = document.getElementById('grp-legal')?.value?.trim();
  if (!legal) { showToast('An organisation legal name is required', 'error'); return; }
  const members = [...document.querySelectorAll('.grp-site-name')].map(i => ({ client_id: i.getAttribute('data-cid'), site_name: i.value.trim() }));
  const body = { legal_group_name: legal, display_name: document.getElementById('grp-disp')?.value?.trim() || legal, code: document.getElementById('grp-code')?.value?.trim(), members };
  const r = await api('/admin/grouping', { method:'POST', body: JSON.stringify(body) }).catch(() => null);
  if (!r || r.error) { showToast((r && r.error) || 'Could not propose the grouping', 'error'); return; }
  closeModal();
  showToast('Grouping proposed — a different super admin must now approve it', 'success');
  renderGroupingTab(document.getElementById('settings-content'));
}

// Open an existing group — show members + reconciliation and the maker-checker actions.
async function grpOpen(gid) {
  const [r, flag] = await Promise.all([
    api('/admin/grouping/' + encodeURIComponent(gid)).catch(() => null),
    api('/admin/grouping-flag').catch(() => null),
  ]);
  if (!r || r.error) { showToast((r && r.error) || 'Could not open the group', 'error'); return; }
  const selfOk = !!(flag && flag.allow_self_approve);
  const g = r.group || {}, members = r.members || [];
  const recon = g.reconciliation;
  const reconLine = g.state === 'executed'
    ? (recon && recon.matched ? `<div style="color:var(--success);font-size:.8rem">✓ Reconciled — every record's counts are unchanged</div>`
       : `<div style="color:var(--danger);font-size:.8rem">⚠ Reconciliation mismatch — review before relying on this group</div>`)
    : '';
  const memRows = members.map(m => `<tr>
      <td style="padding:4px 6px">${h(m.site_name || m.client_id)}</td>
      <td style="padding:4px 6px">${h(m.site_code || '—')}</td>
      <td style="padding:4px 6px;font-size:.74rem;color:var(--text-muted)">${h(m.billing_entity_key || '')}</td>
    </tr>`).join('');
  const me = APP.user?.id;
  const isPreparer = g.prepared_by === me;
  const canApprove = g.state === 'proposed' && (!isPreparer || selfOk);
  const actions = [];
  if (g.state === 'proposed') {
    actions.push(canApprove
      ? `<button class="btn btn-primary" ${dataAct('grpAct', gid, 'approve')}>Approve${isPreparer ? ' (single-admin)' : ' (as second super admin)'}</button>`
      : `<span style="font-size:.78rem;color:var(--text-muted)">You prepared this — a different super admin must approve it, or enable single-admin approval in Group Records settings.</span>`);
  } else if (g.state === 'approved') {
    actions.push(`<button class="btn btn-primary" ${dataAct('grpAct', gid, 'execute')}>Execute grouping</button>`);
  } else if (g.state === 'executed') {
    actions.push(`<button class="btn btn-secondary" style="color:var(--danger);border-color:#fca5a5" ${dataAct('grpAct', gid, 'undo')}>Undo</button>`);
  }
  openModal(`Organisation — ${h(g.display_name || g.legal_group_name || '')}`,
    `<div style="font-size:.8rem;color:var(--text-muted);margin-bottom:8px">State: <b>${h(g.state)}</b>${g.prepared_by ? ` · prepared by ${h(g.prepared_by)}` : ''}${g.approved_by ? ` · approved by ${h(g.approved_by)}` : ''}</div>
     ${reconLine}
     <div style="overflow:auto;max-height:260px;margin-top:8px"><table style="width:100%;border-collapse:collapse;font-size:.82rem">
       <thead><tr style="text-align:left;color:var(--text-muted);font-size:.72rem"><th style="padding:4px 6px">Site</th><th style="padding:4px 6px">Code</th><th style="padding:4px 6px">Billing key</th></tr></thead>
       <tbody>${memRows}</tbody></table></div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>${actions.join('')}`);
}

async function grpAct(gid, action) {
  const labels = { approve:'approve', execute:'execute', undo:'undo' };
  if (action === 'undo' && !confirm('Undo this grouping and restore the standalone records? Allowed only until the first new order under the organisation.')) return;
  const r = await api(`/admin/grouping/${encodeURIComponent(gid)}/${action}`, { method:'POST', body: JSON.stringify({}) }).catch(() => null);
  if (!r || r.error) { showToast((r && r.error) || `Could not ${labels[action]} the grouping`, 'error'); return; }
  closeModal();
  const msg = action === 'approve' ? 'Approved — you can now execute it' : action === 'execute' ? (r.reconciliation && r.reconciliation.matched ? 'Grouped and reconciled' : 'Grouped — review reconciliation') : 'Grouping undone';
  showToast(msg, action === 'undo' ? 'info' : 'success');
  renderGroupingTab(document.getElementById('settings-content'));
}

// ── Admin MFA enforcement (super-admin) ───────────────────────────────────
// Reads/writes the mfa_required flag via /api/admin/mfa. When On, a second factor
// (email OTP) is mandatory at login for admins, and sensitive actions require a step-up
// re-auth. Default Off — keep it off until email OTP delivery is confirmed working.
async function renderMfaTab(el) {
  if (APP.user?.role !== 'super_admin') {
    el.innerHTML = `<div class="alert alert-warning">Admin MFA is restricted to super admins.</div>`;
    return;
  }
  el.innerHTML = `<div class="loading-state"><div class="spinner"></div></div>`;
  const r = await api('/admin/mfa').catch(() => null);
  if (!r || r.error) { el.innerHTML = `<div class="alert alert-warning">Could not read the MFA flag${r && r.error ? ': ' + h(r.error) : ''}.</div>`; return; }
  const on = !!r.enabled;
  el.innerHTML = `<div class="card">
    <div class="card-header"><span>Admin MFA</span>
      ${on ? `<span class="badge badge-success">On — enforced</span>` : `<span class="badge badge-warning">Off</span>`}
    </div>
    <div class="card-body" style="display:grid;gap:16px;padding:20px">
      <div style="font-size:.9rem;line-height:1.55">
        Mandatory two-step verification is <b>${on ? 'enforced' : 'off'}</b>.
      </div>
      <div style="display:grid;gap:8px;padding:14px;background:var(--bg);border-radius:10px;border:1px solid var(--border);font-size:.84rem;color:var(--text-muted)">
        <div><b>On</b> — super admins and client/site admins must enter an emailed one-time code at login, and sensitive actions (creating admins, flipping a kill switch) ask for the password again.</div>
        <div><b>Off</b> — login works with password only (current behaviour).</div>
      </div>
      <div class="alert alert-warning" style="font-size:.82rem;margin:0">
        ⚠️ Turn this on <b>only after</b> confirming the login code actually arrives by email for a test admin — otherwise admins can't receive their code and are locked out.
      </div>
      <div style="display:grid;gap:8px;padding:14px;background:var(--bg);border-radius:10px;border:1px solid var(--border)">
        <div style="font-weight:600;font-size:.86rem">Step 1 — verify email delivery</div>
        <div style="font-size:.82rem;color:var(--text-muted)">Send a test email to yourself (${h(APP.user?.email || 'your address')}) and confirm it arrives.</div>
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
          <button class="btn btn-secondary btn-sm" ${dataAct('sendTestEmail')}>✉️ Send test email to me</button>
          <span id="mfa-test-result" style="font-size:.8rem;color:var(--text-muted)"></span>
        </div>
      </div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        <span style="font-weight:600;font-size:.86rem">Step 2 —</span>
        ${on
          ? `<button class="btn btn-secondary" style="color:var(--danger);border-color:#fca5a5" ${dataAct('toggleMfa', 'off')}>Turn MFA off</button>`
          : `<button class="btn btn-primary" ${dataAct('toggleMfa', 'on')}>Turn MFA on</button>`}
        <span style="font-size:.78rem;color:var(--text-muted)">Turning it off will ask for your password. Every change is audited.</span>
      </div>
    </div>
  </div>`;
}

async function sendTestEmail() {
  const out = document.getElementById('mfa-test-result');
  if (out) { out.textContent = 'Sending…'; out.style.color = 'var(--text-muted)'; }
  const res = await api('/admin/test-email', { method: 'POST', body: '{}' }).catch(() => null);
  if (!out) return;
  if (res && res.sent) { out.textContent = `✓ Sent via ${res.provider}. Check your inbox (and spam).`; out.style.color = 'var(--success, #1f7a53)'; }
  else if (res && res.provider === 'none') { out.textContent = '✕ No email provider configured — see the note below.'; out.style.color = 'var(--danger)'; }
  else if (res) { out.textContent = `✕ The ${res.provider} provider rejected the message. Check the Worker email secrets.`; out.style.color = 'var(--danger)'; }
  else { out.textContent = '✕ Could not send (request failed).'; out.style.color = 'var(--danger)'; }
}

async function toggleMfa(dir) {
  const enable = dir === 'on';
  if (enable && !confirm('Turn Admin MFA ON? Admins will need an emailed code at login. Make sure email delivery works for a test admin first, or they could be locked out.')) return;
  // Turning it off triggers a server step-up (403 STEP_UP_REQUIRED), which api() handles
  // by prompting for the password and retrying automatically.
  const res = await api('/admin/mfa', { method: 'PUT', body: JSON.stringify({ enabled: enable }) }).catch(() => null);
  if (res && !res.error) {
    showToast(res.enabled ? 'Admin MFA is on' : 'Admin MFA turned off', res.enabled ? 'success' : 'info');
    renderMfaTab(document.getElementById('settings-content'));
  } else if (res !== null) showToast((res && res.error) || 'Could not change the flag', 'error');
}

// Reads/writes the delivered_dc_edit flag via /api/admin/delivered-dc-flag. When on, a super
// admin can void (and amend) an already-DELIVERED challan from the order view, with full stock
// reversal. Default off — current behaviour is that a delivered challan is final.
async function renderDeliveredDcTab(el) {
  if (APP.user?.role !== 'super_admin') {
    el.innerHTML = `<div class="alert alert-warning">Editing delivered challans is restricted to super admins.</div>`;
    return;
  }
  el.innerHTML = `<div class="loading-state"><div class="spinner"></div></div>`;
  const r = await api('/admin/delivered-dc-flag').catch(() => null);
  if (!r || r.error) { el.innerHTML = `<div class="alert alert-warning">Could not read the flag${r && r.error ? ': ' + h(r.error) : ''}.</div>`; return; }
  const on = !!r.enabled;
  el.innerHTML = `<div class="card">
    <div class="card-header"><span>Edit Delivered DCs</span>
      ${on ? `<span class="badge badge-success">On</span>` : `<span class="badge badge-warning">Off</span>`}
    </div>
    <div class="card-body" style="display:grid;gap:16px;padding:20px">
      <div style="font-size:.9rem;line-height:1.55">
        Voiding a delivered challan is <b>${on ? 'allowed' : 'off'}</b> for super admins.
      </div>
      <div style="display:grid;gap:8px;padding:14px;background:var(--bg);border-radius:10px;border:1px solid var(--border);font-size:.84rem;color:var(--text-muted)">
        <div><b>On</b> — a super admin can <b>void</b> a DELIVERED challan from the order view (a “🗑 Void delivery” button). Voiding restores warehouse stock, reduces the client's store inventory, and re-evaluates the order's status. The challan becomes CANCELLED but keeps its number. Correcting a delivered quantity (⚖) stays available to super/ops admins as before.</div>
        <div><b>Off</b> — a delivered challan is final; it can be corrected but not voided (current behaviour).</div>
      </div>
      <div class="alert alert-warning" style="font-size:.82rem;margin:0">
        A billed challan can't be voided or amended until it is removed from its invoice (unbilled). Every void is audited.
      </div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        ${on
          ? `<button class="btn btn-secondary" style="color:var(--danger);border-color:#fca5a5" ${dataAct('toggleDeliveredDc', 'off')}>Turn off</button>`
          : `<button class="btn btn-primary" ${dataAct('toggleDeliveredDc', 'on')}>Turn on</button>`}
        <span style="font-size:.78rem;color:var(--text-muted)">Turning it on will ask for your password. Every change is audited.</span>
      </div>
    </div>
  </div>`;
}

async function toggleDeliveredDc(dir) {
  const enable = dir === 'on';
  if (enable && !confirm('Allow super admins to VOID delivered challans? Voiding reverses stock and can re-open a closed order. This is an administrative correction tool.')) return;
  // Turning it ON triggers a server step-up (403 STEP_UP_REQUIRED), which api() handles by
  // prompting for the password and retrying automatically.
  const res = await api('/admin/delivered-dc-flag', { method: 'PUT', body: JSON.stringify({ enabled: enable }) }).catch(() => null);
  if (res && !res.error) {
    showToast(res.enabled ? 'Delivered-DC editing is on' : 'Delivered-DC editing turned off', res.enabled ? 'success' : 'info');
    renderDeliveredDcTab(document.getElementById('settings-content'));
  } else if (res !== null) showToast((res && res.error) || 'Could not change the flag', 'error');
}

// Tenant-wide site-visibility policy (/api/admin/site-visibility). A master on/off plus a
// checklist of which client roles are limited to their assigned site(s). Client Admin and
// internal roles are never scopable — they always see every site. Reads scopable_roles from
// the server so the matrix stays in sync with the backend policy.
async function renderSiteVisibilityTab(el) {
  if (APP.user?.role !== 'super_admin') {
    el.innerHTML = `<div class="alert alert-warning">The site-visibility policy is restricted to super admins.</div>`;
    return;
  }
  el.innerHTML = `<div class="loading-state"><div class="spinner"></div></div>`;
  const r = await api('/admin/site-visibility').catch(() => null);
  if (!r || r.error) { el.innerHTML = `<div class="alert alert-warning">Could not read the policy${r && r.error ? ': ' + h(r.error) : ''}.</div>`; return; }
  const on = !!r.enabled;
  const scoped = new Set(r.scoped_roles || []);
  const roleLabel = (role) => (typeof ROLES !== 'undefined' && ROLES[role] && ROLES[role].label) || role;
  const roleRows = (r.scopable_roles || []).map(role => `
    <label style="display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--border);border-radius:8px;cursor:pointer">
      <input type="checkbox" id="sv-role-${h(role)}" ${scoped.has(role) ? 'checked' : ''} style="width:16px;height:16px">
      <div><div style="font-weight:600;font-size:.88rem">${h(roleLabel(role))}</div>
        <div style="font-size:.72rem;color:var(--text-muted)">Limited to the site(s) assigned to the user</div></div>
    </label>`).join('');
  el.innerHTML = `<div class="card">
    <div class="card-header"><span>Site Visibility</span>
      ${on ? `<span class="badge badge-success">Scoping ON</span>` : `<span class="badge badge-warning">Scoping OFF</span>`}
    </div>
    <div class="card-body" style="display:grid;gap:16px;padding:20px">
      <div style="font-size:.9rem;line-height:1.55">Controls who, within a client, sees that client's orders. <b>Client Admin</b> and internal/ops roles always see <b>all</b> of the client's sites. The roles ticked below are limited to the site(s) they're assigned — but only while scoping is <b>ON</b>.</div>
      <label style="display:flex;align-items:center;gap:10px;padding:12px 14px;background:var(--bg);border-radius:10px;border:1px solid var(--border)">
        <input type="checkbox" id="sv-enabled" ${on ? 'checked' : ''} style="width:18px;height:18px">
        <div><div style="font-weight:700;font-size:.9rem">Enable site-scoped visibility (Multi-Site R2)</div>
          <div style="font-size:.74rem;color:var(--text-muted)">Tenant-wide. While off, every user sees all of their client's orders regardless of the ticks below.</div></div>
      </label>
      <div>
        <div style="font-size:.72rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--text-muted);margin:0 2px 8px">Roles limited to their assigned site</div>
        <div style="display:grid;gap:8px">${roleRows}</div>
      </div>
      <div class="alert alert-warning" style="font-size:.82rem;margin:0">A scoped user with <b>no site assigned</b> will see <b>nothing</b>. Assign each scoped user to their site first (Clients → Sites → 👤 on the site row), then enable scoping. Use the 👁 <b>Site access</b> button on a client's Sites screen to review the effect.</div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        <button class="btn btn-primary" ${dataAct('saveSiteVisibility')}>Save policy</button>
        <span style="font-size:.78rem;color:var(--text-muted)">Saving asks for your password (step-up). Every change is audited.</span>
      </div>
    </div>
  </div>
  <div id="sv-review"><div class="loading-state"><div class="spinner"></div><p>Loading access review…</p></div></div>`;
  loadSiteVisibilityReview();
}

// Tenant-wide governance review: counts every client user by effective visibility and lists the
// ones who would see NOTHING (a scoped role with no site assigned) — the misconfiguration to fix.
async function loadSiteVisibilityReview() {
  const box = document.getElementById('sv-review');
  if (!box) return;
  const r = await api('/admin/site-visibility/review').catch(() => null);
  if (!r || r.error) { box.innerHTML = `<div class="alert alert-warning" style="margin-top:14px">Could not load the access review${r && r.error ? ': ' + h(r.error) : ''}.</div>`; return; }
  const t = r.totals || {};
  const tile = (label, n, color) => `<div class="card" style="padding:10px 14px;border-top:3px solid ${color};margin:0;min-width:110px">
      <div style="font-size:.66rem;font-weight:700;text-transform:uppercase;color:var(--text-muted)">${label}</div>
      <div style="font-size:1.4rem;font-weight:800;color:${color}">${Number(n || 0).toLocaleString('en-IN')}</div></div>`;
  const riskRows = (r.at_risk || []).map(u => `<tr>
      <td style="padding:6px 8px"><b>${h(u.user_name || u.user_id)}</b></td>
      <td style="padding:6px 8px">${h((typeof ROLES !== 'undefined' && ROLES[u.role] && ROLES[u.role].label) || u.role)}</td>
      <td style="padding:6px 8px">${h(u.client_label)}</td>
    </tr>`).join('');
  const riskTable = (r.at_risk || []).length
    ? `<div class="alert alert-warning" style="margin:12px 0 8px;font-size:.84rem"><b>${r.at_risk.length} user${r.at_risk.length === 1 ? '' : 's'} would see no orders</b> — a scoped role with no site assigned. Assign each to a site (Clients → Sites → 👤) or change their role.</div>
       <div style="overflow:auto;max-height:260px;border:1px solid var(--border);border-radius:8px"><table style="width:100%;border-collapse:collapse;font-size:.84rem"><thead><tr style="text-align:left;color:var(--text-muted);font-size:.72rem"><th style="padding:6px 8px">User</th><th style="padding:6px 8px">Role</th><th style="padding:6px 8px">Client</th></tr></thead><tbody>${riskRows}</tbody></table></div>`
    : `<div style="font-size:.84rem;color:var(--success-strong,#0C8E6D);margin:12px 0 4px">✓ No at-risk users — every scoped user has at least one site assigned.</div>`;
  box.innerHTML = `<div class="card" style="margin-top:14px">
    <div class="card-header"><span>Access review — all clients</span>
      <span class="badge ${r.enabled ? 'badge-success' : 'badge-warning'}">${r.enabled ? 'Scoping ON' : 'Scoping OFF'}</span></div>
    <div class="card-body" style="padding:18px;display:grid;gap:12px">
      <div style="font-size:.84rem;color:var(--text-muted)">Across <b>${Number(t.clients || 0)}</b> active client${t.clients === 1 ? '' : 's'}, effective order visibility for <b>${Number(t.users || 0)}</b> client user${t.users === 1 ? '' : 's'} under the current policy.</div>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        ${tile('See all sites', t.sees_all, 'var(--navy)')}
        ${tile('Assigned only', t.sees_assigned, '#0C8E6D')}
        ${tile('See nothing', t.sees_nothing, 'var(--danger)')}
      </div>
      ${riskTable}
      <div style="display:flex;gap:10px;align-items:center"><button class="btn btn-secondary btn-sm" ${dataAct('reloadSvReview')}>↻ Refresh</button>
        <span style="font-size:.74rem;color:var(--text-muted)">Read-only. "See nothing" counts only scoped roles; Client Admins and internal roles always see all.</span></div>
    </div>
  </div>`;
}
function reloadSvReview() {
  const box = document.getElementById('sv-review');
  if (box) box.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Refreshing…</p></div>`;
  loadSiteVisibilityReview();
}

async function saveSiteVisibility() {
  const enabled = !!(document.getElementById('sv-enabled') || {}).checked;
  const boxes = Array.from(document.querySelectorAll('[id^="sv-role-"]'));
  const scoped_roles = boxes.filter(b => b.checked).map(b => b.id.replace('sv-role-', ''));
  if (enabled && scoped_roles.length && !confirm('Apply site-scoped visibility now? Scoped users with no site assigned will see no orders until you assign their site(s). Client Admins keep seeing all sites.')) return;
  // PUT triggers a server step-up (403 STEP_UP_REQUIRED); api() prompts for the password and retries.
  const res = await api('/admin/site-visibility', { method: 'PUT', body: JSON.stringify({ enabled, scoped_roles }) }).catch(() => null);
  if (res && !res.error) {
    showToast(res.enabled ? 'Site-scoped visibility saved (ON)' : 'Site-scoped visibility saved (OFF)', res.enabled ? 'success' : 'info');
    renderSiteVisibilityTab(document.getElementById('settings-content'));
  } else if (res !== null) showToast((res && res.error) || 'Could not save the policy', 'error');
}

// Reads/writes client_admin_promotion via /api/admin/client-admin-promotion-flag. When on, a
// super admin can promote a Site Admin to Client Admin (and revert) from Settings → Users.
// Default off — current behaviour is that client roles are only changed via the Edit form.
async function renderCaPromotionTab(el) {
  if (APP.user?.role !== 'super_admin') {
    el.innerHTML = `<div class="alert alert-warning">Client Admin promotion is restricted to super admins.</div>`;
    return;
  }
  el.innerHTML = `<div class="loading-state"><div class="spinner"></div></div>`;
  const r = await api('/admin/client-admin-promotion-flag').catch(() => null);
  if (!r || r.error) { el.innerHTML = `<div class="alert alert-warning">Could not read the flag${r && r.error ? ': ' + h(r.error) : ''}.</div>`; return; }
  const on = !!r.enabled;
  el.innerHTML = `<div class="card">
    <div class="card-header"><span>Client Admin Promotion</span>
      ${on ? `<span class="badge badge-success">On</span>` : `<span class="badge badge-warning">Off</span>`}
    </div>
    <div class="card-body" style="display:grid;gap:16px;padding:20px">
      <div style="font-size:.9rem;line-height:1.55">
        Promoting a Site Admin to Client Admin from the Users screen is <b>${on ? 'allowed' : 'off'}</b> (super admin / 4SYZ only).
      </div>
      <div style="display:grid;gap:8px;padding:14px;background:var(--bg);border-radius:10px;border:1px solid var(--border);font-size:.84rem;color:var(--text-muted)">
        <div><b>On</b> — Settings → Users shows “⬆ Make Client Admin” on a Site Admin and “⬇ Revert to Site Admin” on a promoted Client Admin. The user keeps their client; their site assignments are preserved so a revert restores exactly the prior access. A reason is required, every change is audited, the client's other Client Admins are notified, and the only remaining Client Admin can never be demoted.</div>
        <div><b>Off</b> — client roles are only changed through the normal Edit User form (current behaviour).</div>
      </div>
      <div class="alert alert-warning" style="font-size:.82rem;margin:0">
        Only a super admin ever promotes or demotes. With Admin MFA on, each change asks for your password again.
      </div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        ${on
          ? `<button class="btn btn-secondary" style="color:var(--danger);border-color:#fca5a5" ${dataAct('toggleCaPromotion', 'off')}>Turn off</button>`
          : `<button class="btn btn-primary" ${dataAct('toggleCaPromotion', 'on')}>Turn on</button>`}
        <span style="font-size:.78rem;color:var(--text-muted)">Turning it on will ask for your password. Every change is audited.</span>
      </div>
    </div>
  </div>`;
}

async function toggleCaPromotion(dir) {
  const enable = dir === 'on';
  if (enable && !confirm('Allow super admins to promote a Site Admin to Client Admin from the Users screen?')) return;
  const res = await api('/admin/client-admin-promotion-flag', { method: 'PUT', body: JSON.stringify({ enabled: enable }) }).catch(() => null);
  if (res && !res.error) {
    showToast(res.enabled ? 'Client Admin promotion is on' : 'Client Admin promotion turned off', res.enabled ? 'success' : 'info');
    renderCaPromotionTab(document.getElementById('settings-content'));
  } else if (res !== null) showToast((res && res.error) || 'Could not change the flag', 'error');
}

// Reads/writes site_catalog_scope via /api/admin/site-catalog-flag. When on, each site orders
// only its allowed catalogue (set per site in Sites → 🗂). Default off — every site shows the
// whole client catalogue.
async function renderSiteCatalogTab(el) {
  if (APP.user?.role !== 'super_admin') {
    el.innerHTML = `<div class="alert alert-warning">Site catalogue scope is restricted to super admins.</div>`;
    return;
  }
  el.innerHTML = `<div class="loading-state"><div class="spinner"></div></div>`;
  const r = await api('/admin/site-catalog-flag').catch(() => null);
  if (!r || r.error) { el.innerHTML = `<div class="alert alert-warning">Could not read the flag${r && r.error ? ': ' + h(r.error) : ''}.</div>`; return; }
  const on = !!r.enabled;
  el.innerHTML = `<div class="card">
    <div class="card-header"><span>Site Catalogue Scope</span>
      ${on ? `<span class="badge badge-success">On</span>` : `<span class="badge badge-warning">Off</span>`}
    </div>
    <div class="card-body" style="display:grid;gap:16px;padding:20px">
      <div style="font-size:.9rem;line-height:1.55">
        Per-site catalogue limits are <b>${on ? 'enforced' : 'off'}</b>.
      </div>
      <div style="display:grid;gap:8px;padding:14px;background:var(--bg);border-radius:10px;border:1px solid var(--border);font-size:.84rem;color:var(--text-muted)">
        <div><b>On</b> — a site only offers the items ticked for it (Clients → a client's Sites → 🗂). Site-restricted users don't see excluded items, and an order placed to a site is refused if it includes one. Pricing is unaffected.</div>
        <div><b>Off</b> — every site shows the client's whole catalogue (current behaviour).</div>
      </div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        ${on
          ? `<button class="btn btn-secondary" style="color:var(--danger);border-color:#fca5a5" ${dataAct('toggleSiteCatalog', 'off')}>Turn off</button>`
          : `<button class="btn btn-primary" ${dataAct('toggleSiteCatalog', 'on')}>Turn on</button>`}
        <span style="font-size:.78rem;color:var(--text-muted)">Turning it on will ask for your password. Every change is audited.</span>
      </div>
    </div>
  </div>`;
}

async function toggleSiteCatalog(dir) {
  const enable = dir === 'on';
  if (enable && !confirm('Enforce per-site catalogue limits? Sites with items unticked will refuse those items on orders.')) return;
  const res = await api('/admin/site-catalog-flag', { method: 'PUT', body: JSON.stringify({ enabled: enable }) }).catch(() => null);
  if (res && !res.error) {
    showToast(res.enabled ? 'Site catalogue scope is on' : 'Site catalogue scope turned off', res.enabled ? 'success' : 'info');
    renderSiteCatalogTab(document.getElementById('settings-content'));
  } else if (res !== null) showToast((res && res.error) || 'Could not change the flag', 'error');
}

// R5: the billing_entities flag + the Unmapped-DC queue (challans that can't be billed because
// their site has no billing entity under separate billing). Entities themselves are managed per
// client from Clients → a client's Sites → 🧾.
async function renderBillingEntitiesTab(el) {
  if (APP.user?.role !== 'super_admin') {
    el.innerHTML = `<div class="alert alert-warning">Billing entities are restricted to super admins.</div>`;
    return;
  }
  el.innerHTML = `<div class="loading-state"><div class="spinner"></div></div>`;
  const r = await api('/admin/billing-entities-flag').catch(() => null);
  if (!r || r.error) { el.innerHTML = `<div class="alert alert-warning">Could not read the flag${r && r.error ? ': ' + h(r.error) : ''}.</div>`; return; }
  const on = !!r.enabled;
  const q = on ? await api('/billing/unmapped-dcs').catch(() => null) : { rows: [] };
  const rows = ((q && q.rows) || []);
  const queueHtml = !on
    ? `<div class="u-muted" style="font-size:.82rem">Turn the flag on to see challans that need a billing entity.</div>`
    : rows.length
      ? `<div style="overflow:auto"><table style="width:100%;border-collapse:collapse;font-size:.83rem"><thead><tr style="text-align:left;color:var(--text-muted);font-size:.72rem"><th style="padding:6px 8px">Challan</th><th style="padding:6px 8px">Client</th><th style="padding:6px 8px">Site</th><th style="padding:6px 8px">Status</th></tr></thead><tbody>${rows.map(d => `<tr><td style="padding:6px 8px"><b>${h(d.dc_number || d.dc_id)}</b></td><td style="padding:6px 8px">${h(d.client_name || d.client_legal || '')}</td><td style="padding:6px 8px">${h(d.site_name || '—')}${d.site_code ? ' (' + h(d.site_code) + ')' : ''}</td><td style="padding:6px 8px">${h(d.status || '')}</td></tr>`).join('')}</tbody></table></div>`
      : `<div class="u-muted" style="font-size:.82rem">✓ No unmapped challans — every separate-billing site has a billing entity.</div>`;
  el.innerHTML = `<div class="card">
    <div class="card-header"><span>Billing Entities</span>${on ? `<span class="badge badge-success">On</span>` : `<span class="badge badge-warning">Off</span>`}</div>
    <div class="card-body" style="display:grid;gap:16px;padding:20px">
      <div style="font-size:.9rem;line-height:1.55">Billing-entity resolution is <b>${on ? 'enabled' : 'off'}</b>.</div>
      <div style="display:grid;gap:8px;padding:14px;background:var(--bg);border-radius:10px;border:1px solid var(--border);font-size:.84rem;color:var(--text-muted)">
        <div><b>On</b> — a challan's Bill-To is resolved from the client's billing entity (central = the default entity; separate = the site's mapped entity) and frozen at dispatch. Manage entities, the central/separate mode and per-site mapping from Clients → a client's Sites → 🧾.</div>
        <div><b>Off</b> — Bill-To is the client's legal entity (current behaviour).</div>
      </div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        ${on
          ? `<button class="btn btn-secondary" style="color:var(--danger);border-color:#fca5a5" ${dataAct('toggleBillingEntities', 'off')}>Turn off</button>`
          : `<button class="btn btn-primary" ${dataAct('toggleBillingEntities', 'on')}>Turn on</button>`}
        <span style="font-size:.78rem;color:var(--text-muted)">Turning it on will ask for your password. Every change is audited.</span>
      </div>
      <div>
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><span style="font-weight:700;font-size:.86rem;color:var(--navy)">Unmapped challans</span>${on ? `<span class="badge badge-muted" style="font-size:.66rem">${rows.length}</span>` : ''}<div style="flex:1;height:1px;background:var(--border);margin-left:4px"></div></div>
        ${queueHtml}
      </div>
    </div>
  </div>`;
}

async function toggleBillingEntities(dir) {
  const enable = dir === 'on';
  if (enable && !confirm('Enable billing-entity resolution? Challans will resolve Bill-To from the client\'s billing entity instead of its legal entity.')) return;
  const res = await api('/admin/billing-entities-flag', { method: 'PUT', body: JSON.stringify({ enabled: enable }) }).catch(() => null);
  if (res && !res.error) {
    showToast(res.enabled ? 'Billing entities on' : 'Billing entities off', res.enabled ? 'success' : 'info');
    renderBillingEntitiesTab(document.getElementById('settings-content'));
  } else if (res !== null) showToast((res && res.error) || 'Could not change the flag', 'error');
}

// Read-only tenant-wide tagging health: fragmented client records (one org split into several)
// and per-client order/site tagging issues. Pairs with the per-client 🔎 Orders audit + re-tag.
async function renderTaggingReviewTab(el) {
  if (APP.user?.role !== 'super_admin') { el.innerHTML = `<div class="alert alert-warning">Data Health is restricted to super admins.</div>`; return; }
  el.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Scanning clients, sites & orders…</p></div>`;
  const r = await api('/admin/tagging-review').catch(() => null);
  if (!r || r.error) { el.innerHTML = `<div class="alert alert-warning">Could not load the review${r && r.error ? ': ' + h(r.error) : ''}.</div>`; return; }
  const t = r.totals || {};
  const tile = (label, val, bad) => `<div class="card" style="padding:14px 16px;border-top:3px solid ${bad ? 'var(--danger)' : 'var(--primary)'}"><div style="font-size:.66rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:var(--text-muted)">${label}</div><div style="font-size:1.7rem;font-weight:800;color:${bad && val ? 'var(--danger)' : 'var(--navy)'};line-height:1;margin-top:5px">${val}</div></div>`;
  const fragHtml = (r.fragments || []).length ? (r.fragments || []).map(f => `
    <div style="border:1px solid var(--danger);border-radius:10px;padding:12px 14px;margin-bottom:10px;background:var(--danger-bg,#fef2f2)">
      <div style="font-weight:800;color:var(--danger);font-size:.84rem">${f.members.length} client records look like one organisation</div>
      <div style="font-size:.72rem;color:var(--text-muted);margin:3px 0 8px">Linked by: ${h((f.signals || []).join(', ') || '—')}</div>
      <table style="width:100%;border-collapse:collapse;font-size:.82rem"><thead><tr style="text-align:left;color:var(--text-muted);font-size:.7rem"><th style="padding:4px 6px">Client record</th><th style="padding:4px 6px">GSTIN</th><th style="padding:4px 6px;text-align:right">Sites</th><th style="padding:4px 6px;text-align:right">Orders</th></tr></thead><tbody>
        ${f.members.map(m => `<tr><td style="padding:4px 6px"><b>${h(m.name || '')}</b>${m.legal_name && m.legal_name !== m.name ? `<div style="font-size:.7rem;color:var(--text-muted)">${h(m.legal_name)}</div>` : ''}</td><td style="padding:4px 6px;font-family:monospace;font-size:.76rem">${h(m.gstin || '—')}</td><td style="padding:4px 6px;text-align:right">${m.sites}</td><td style="padding:4px 6px;text-align:right;font-weight:700">${m.orders}</td></tr>`).join('')}
      </tbody></table>
      <div style="margin-top:8px"><button class="btn btn-primary btn-sm" ${dataAct('consolidateStart', f.members.map(m => m.id))}>Review &amp; consolidate →</button></div>
    </div>`).join('') : `<div style="font-size:.82rem;color:var(--success-strong,#0C8E6D)">✓ No fragmented client records detected.</div>`;
  const issueRows = (r.clients || []).filter(c => c.untagged > 0 || c.bad_site > 0 || c.dup_site_codes > 0);
  const clientTable = (rows) => `<div style="overflow:auto;max-height:360px;border:1px solid var(--border);border-radius:8px"><table style="width:100%;border-collapse:collapse;font-size:.82rem"><thead><tr style="text-align:left;color:var(--text-muted);font-size:.7rem;position:sticky;top:0;background:var(--surface)"><th style="padding:6px 8px">Client</th><th style="padding:6px 8px;text-align:right">Sites</th><th style="padding:6px 8px;text-align:right">Orders</th><th style="padding:6px 8px;text-align:right">Untagged</th><th style="padding:6px 8px;text-align:right">Bad site</th><th style="padding:6px 8px;text-align:right">0-order sites</th><th style="padding:6px 8px;text-align:right">Dup codes</th></tr></thead><tbody>
    ${rows.length ? rows.map(c => `<tr>
      <td style="padding:6px 8px"><b>${h(c.name || '')}</b></td>
      <td style="padding:6px 8px;text-align:right">${c.sites}</td>
      <td style="padding:6px 8px;text-align:right">${c.orders}</td>
      <td style="padding:6px 8px;text-align:right;${c.untagged ? 'color:var(--danger);font-weight:700' : 'color:var(--text-muted)'}">${c.untagged}</td>
      <td style="padding:6px 8px;text-align:right;${c.bad_site ? 'color:var(--danger);font-weight:700' : 'color:var(--text-muted)'}">${c.bad_site}</td>
      <td style="padding:6px 8px;text-align:right;${c.zero_order_sites ? 'color:#b45309' : 'color:var(--text-muted)'}">${c.zero_order_sites}</td>
      <td style="padding:6px 8px;text-align:right;${c.dup_site_codes ? 'color:#b45309;font-weight:700' : 'color:var(--text-muted)'}">${c.dup_site_codes}</td>
    </tr>`).join('') : `<tr><td colspan="7" style="padding:10px;text-align:center;color:var(--text-muted)">None.</td></tr>`}
  </tbody></table></div>`;
  el.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:12px">
      <div><div style="font-size:1.1rem;font-weight:800;color:var(--navy)">Data Health — tagging review</div><div style="font-size:.76rem;color:var(--text-muted)">${r.client_count} clients scanned · fix per client via Clients → Sites → 🔎 Orders audit</div></div>
      <button class="btn btn-secondary btn-sm" ${dataAct('refreshTaggingReview')}>↻ Rescan</button>
    </div>
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:16px">
      ${tile('Clients', t.clients || 0, false)}${tile('Fragmented groups', t.fragmented_groups || 0, true)}${tile('With untagged orders', t.clients_with_untagged || 0, true)}${tile('With bad-site orders', t.clients_with_bad_site || 0, true)}
    </div>
    <div style="font-weight:700;font-size:.9rem;color:var(--navy);margin-bottom:8px">Possible duplicate client records</div>
    ${fragHtml}
    <div style="font-weight:700;font-size:.9rem;color:var(--navy);margin:18px 0 8px">Clients with tagging issues <span class="badge badge-muted" style="font-size:.66rem">${issueRows.length}</span></div>
    ${clientTable(issueRows)}
    <div style="font-size:.72rem;color:var(--text-muted);margin-top:8px">“Untagged” = orders with no site. “Bad site” = orders pointing at a deleted / inactive / other-client site. Both show as 0 on the site tiles until re-tagged.</div>`;
}
function refreshTaggingReview() { renderTaggingReviewTab(document.getElementById('settings-content')); }

// ── Client consolidation (fragmented same-entity records → one client, many sites) ──────────
function consolidateStart(memberIds) { APP._conso = { members: memberIds, survivor: memberIds[0] }; consolidatePreview(); }
function consolidateSetSurvivor(id) { if (APP._conso) { APP._conso.survivor = id; consolidatePreview(); } }
async function consolidatePreview() {
  const c = APP._conso; if (!c) return;
  openModal('Consolidate — dry run', `<div class="loading-state"><div class="spinner"></div><p>Building plan…</p></div>`, `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`);
  const r = await api('/admin/consolidate-client/preview', { method: 'POST', body: JSON.stringify({ survivor_id: c.survivor, member_ids: c.members }) }).catch(() => null);
  if (!r || r.error) { openModal('Consolidate', `<div class="u-muted">${h((r && r.error) || 'Could not build the plan.')}</div>`, `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`); return; }
  APP._conso.plan = r;
  const survOpts = (r.members || []).map(m => `<option value="${h(m.id)}" ${m.is_survivor ? 'selected' : ''}>${h(m.name)}</option>`).join('');
  const siteRows = (r.members || []).map(m => `<tr>
      <td style="padding:5px 7px;vertical-align:top">${h(m.name)}${m.is_survivor ? ' <span class="badge badge-muted" style="font-size:.62rem">survivor</span>' : ''}</td>
      <td style="padding:5px 7px">${(m.keep_sites || []).map(k => `<div style="display:flex;gap:5px;align-items:center;margin:2px 0"><span style="color:var(--text-muted)">→</span><span style="font-family:monospace;font-size:.7rem;color:var(--text-muted);min-width:58px">${h(k.code || '')}</span><input type="text" data-conso-site="${h(k.id)}" value="${h(k.name || '')}" title="Site name" style="padding:4px 6px;border:1px solid var(--border);border-radius:5px;font-size:.8rem;width:150px"></div>`).join('') || '<span class="u-muted">— no site —</span>'}</td>
      <td style="padding:5px 7px;text-align:right;vertical-align:top">${m.orders}</td>
      <td style="padding:5px 7px;text-align:right;vertical-align:top">${m.untagged}</td>
      <td style="padding:5px 7px;text-align:right;color:var(--text-muted);vertical-align:top">${m.drop_sites.length}</td>
    </tr>`).join('');
  const t = r.totals || {};
  const warn = (r.warnings || []).length ? `<div class="alert alert-warning" style="font-size:.8rem;margin-top:10px">${(r.warnings || []).map(w => h(w)).join('<br>')}</div>` : '';
  const sv = (r.members || []).find(m => m.is_survivor) || {};
  openModal('Consolidate — dry run',
    `<div style="background:var(--amber-bg,#fef3c7);border:1px solid var(--amber,#b45309);color:var(--amber,#b45309);border-radius:8px;padding:9px 12px;font-size:.82rem;margin-bottom:12px"><b>Dry run.</b> Nothing changes until you press Execute.</div>
     <div style="display:flex;gap:8px;align-items:center;margin-bottom:10px;flex-wrap:wrap">
       <span style="font-weight:700;font-size:.82rem">Survivor (kept) record</span>
       <select ${dataChangeVal('consolidateSetSurvivor')} style="padding:6px 8px;border:1px solid var(--border);border-radius:6px">${survOpts}</select>
     </div>
     <div style="overflow:auto;border:1px solid var(--border);border-radius:8px;margin-bottom:10px"><table style="width:100%;border-collapse:collapse;font-size:.82rem"><thead><tr style="text-align:left;color:var(--text-muted);font-size:.68rem"><th style="padding:5px 7px">Record</th><th style="padding:5px 7px">Becomes site</th><th style="padding:5px 7px;text-align:right">Orders</th><th style="padding:5px 7px;text-align:right">Untagged→site</th><th style="padding:5px 7px;text-align:right">Stray dropped</th></tr></thead><tbody>${siteRows}</tbody></table></div>
     <div style="font-size:.82rem;color:var(--text-muted);margin-bottom:10px">Result: <b>${t.orders || 0}</b> orders under one client · <b>${t.sites_after || 0}</b> sites · <b>${t.untagged || 0}</b> untagged resolved · <b>${t.retired || 0}</b> records retired. Each site stays managed independently.</div>
     <div style="display:grid;gap:8px;margin-bottom:6px">
       <label style="font-size:.78rem;font-weight:600">Surviving client — legal name<input id="conso-legal" type="text" value="${h(sv.legal_name || sv.name || '')}" style="width:100%;padding:7px 9px;border:1px solid var(--border);border-radius:6px;margin-top:3px"></label>
       <label style="font-size:.78rem;font-weight:600">Display name<input id="conso-disp" type="text" value="${h(sv.display_name || sv.name || '')}" style="width:100%;padding:7px 9px;border:1px solid var(--border);border-radius:6px;margin-top:3px"></label>
       <label style="font-size:.78rem;font-weight:600">Reason (required)<textarea id="conso-reason" rows="2" style="width:100%;padding:7px 9px;border:1px solid var(--border);border-radius:6px;margin-top:3px" placeholder="e.g. same GSTIN — ServiceNow is one entity with 3 sites"></textarea></label>
     </div>
     ${warn}`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     ${r.ok ? `<button class="btn btn-primary" ${dataAct('consolidateExecute')}>Execute consolidation</button>` : `<span style="font-size:.78rem;color:var(--danger)">Resolve the warnings above to enable Execute.</span>`}`);
}
async function consolidateExecute() {
  const c = APP._conso; if (!c || !c.plan) return;
  const reason = (document.getElementById('conso-reason') || {}).value || '';
  if (!reason.trim()) { showToast('Enter a reason', 'error'); return; }
  if (!confirm('Execute the consolidation now? This re-points orders and retires the other records. It can be undone until a new order is placed under the surviving client.')) return;
  const site_names = {};
  document.querySelectorAll('[data-conso-site]').forEach(i => { const v = (i.value || '').trim(); if (v) site_names[i.getAttribute('data-conso-site')] = v; });
  const body = { survivor_id: c.survivor, member_ids: c.members, survivor_name: (document.getElementById('conso-legal') || {}).value || undefined, survivor_display: (document.getElementById('conso-disp') || {}).value || undefined, site_names, reason };
  const r = await api('/admin/consolidate-client/execute', { method: 'POST', body: JSON.stringify(body) }).catch(() => null);
  if (r && r.ok) {
    closeModal();
    showToast(`Consolidated — ${r.orders_moved} orders moved, ${r.retired.length} records retired`, 'success');
    renderTaggingReviewTab(document.getElementById('settings-content'));
  } else showToast((r && r.error) || (r && r.warnings && r.warnings[0]) || 'Consolidation failed', 'error');
}

// ── Document Branding (super-admin) — letterhead on PDFs & CSV exports ─────
async function renderBrandingTab(el) {
  if (APP.user?.role !== 'super_admin') {
    el.innerHTML = `<div class="alert alert-warning">Branding is restricted to super admins.</div>`;
    return;
  }
  el.innerHTML = `<div class="loading-state"><div class="spinner"></div></div>`;
  const b = await api('/branding') || {};
  if (b && !b.error) APP.branding = b;                       // keep live helpers in sync
  const v = k => h(b[k] || '');
  const inp = 'width:100%;padding:8px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box;font:inherit';
  const lbl = 'font-size:.72rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--text-muted);margin:8px 0 4px';
  el.innerHTML = `
  <div class="card">
    <div class="card-header"><span>🏢 Company Profile &amp; Branding</span>
      <span style="font-size:.82rem;color:var(--text-muted)">4SYZ statutory identity on every document</span>
    </div>
    <div class="card-body" style="padding:20px;display:grid;gap:12px;max-width:660px">
      <div class="alert alert-info" style="font-size:.82rem;margin:0">
        This is 4SYZ's single company record. It stamps the letterhead on downloadable PDFs (delivery breakdowns, finance statements &amp; ledgers) and the title block on CSV / Excel exports. Fill the <b>statutory fields</b> with your real registered values before go-live — they ship blank on purpose.
      </div>

      <div style="${lbl}">Identity</div>
      <div style="display:grid;grid-template-columns:1fr 1.4fr;gap:12px">
        <div class="form-group" style="margin:0"><label>Trade name (wordmark)</label><input id="br-company_name" value="${v('company_name')}" placeholder="4SYZ" style="${inp}"></div>
        <div class="form-group" style="margin:0"><label>Legal entity name</label><input id="br-legal_name" value="${v('legal_name')}" placeholder="4SYZ Workplace Solutions Pvt Ltd" style="${inp}"></div>
      </div>
      <div class="form-group" style="margin:0"><label>Tagline</label><input id="br-tagline" value="${v('tagline')}" placeholder="Corporate pantry & workplace supplies" style="${inp}"></div>

      <div style="${lbl}">Statutory registration</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <div class="form-group" style="margin:0"><label>GSTIN</label><input id="br-gstin" value="${v('gstin')}" placeholder="29ABCDE1234F1Z5" style="${inp}"></div>
        <div class="form-group" style="margin:0"><label>CIN</label><input id="br-cin" value="${v('cin')}" placeholder="U74999KA2020PTC000000" style="${inp}"></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <div class="form-group" style="margin:0"><label>PAN</label><input id="br-pan" value="${v('pan')}" placeholder="ABCDE1234F" style="${inp}"></div>
        <div class="form-group" style="margin:0"><label>GST state code</label><input id="br-state_code" value="${v('state_code')}" placeholder="29 (Karnataka)" style="${inp}"></div>
      </div>

      <div style="${lbl}">Registered office &amp; contact</div>
      <div class="form-group" style="margin:0"><label>Registered address</label><input id="br-address" value="${v('address')}" placeholder="Building, street, city, state, PIN" style="${inp}"></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <div class="form-group" style="margin:0"><label>Contact (phone · email)</label><input id="br-contact" value="${v('contact')}" placeholder="+91 … · accounts@4syz.com" style="${inp}"></div>
        <div class="form-group" style="margin:0"><label>Website</label><input id="br-website" value="${v('website')}" placeholder="www.4syz.com" style="${inp}"></div>
      </div>

      <div style="${lbl}">Document styling</div>
      <div style="display:grid;grid-template-columns:1fr 130px;gap:12px;align-items:end">
        <div class="form-group" style="margin:0"><label>Logo URL (optional)</label><input id="br-logo_url" value="${v('logo_url')}" placeholder="https://…/logo.png — blank = text wordmark" style="${inp}"></div>
        <div class="form-group" style="margin:0"><label>Accent colour</label><input id="br-accent" type="color" value="${b.accent || '#075B57'}" style="width:100%;height:38px;padding:2px;border:1px solid var(--border);border-radius:6px"></div>
      </div>

      <div style="margin-top:4px"><button class="btn btn-primary" ${dataAct('saveBranding')}>Save company profile</button></div>
      <div>
        <div style="font-size:.78rem;color:var(--text-muted);margin-bottom:6px">Letterhead preview (reflects last saved values)</div>
        <div style="border:1px solid var(--border);border-radius:8px;padding:16px;background:#fff">${typeof brandLetterheadHTML === 'function' ? brandLetterheadHTML() : ''}</div>
      </div>
    </div>
  </div>`;
}
async function saveBranding() {
  const get = id => { const e = document.getElementById(id); return e ? e.value.trim() : ''; };
  const payload = {
    company_name: get('br-company_name'), legal_name: get('br-legal_name'), tagline: get('br-tagline'),
    cin: get('br-cin'), gstin: get('br-gstin'), pan: get('br-pan'), state_code: get('br-state_code'),
    address: get('br-address'), contact: get('br-contact'), website: get('br-website'),
    logo_url: get('br-logo_url'), accent: get('br-accent'),
  };
  const res = await api('/branding', { method: 'POST', body: JSON.stringify(payload) });
  if (!res || res.error) { showToast((res && res.error) || 'Save failed', 'error'); return; }
  APP.branding = res;
  showToast('Branding saved');
  const host = document.getElementById('settings-content');
  if (host) renderBrandingTab(host);
}

// ── Order Cleanup (super-admin) — hard-delete test / old orders ────────────
// Backed by POST /api/orders/purge, which refuses any order that reached finance
// or procurement (billed challan, synced invoice, or linked PO).
async function renderOrderCleanupTab(el) {
  if (APP.user?.role !== 'super_admin') {
    el.innerHTML = `<div class="alert alert-warning">Order cleanup is restricted to super admins.</div>`;
    return;
  }
  APP._cleanupSel = APP._cleanupSel || new Set();
  el.innerHTML = `<div class="loading-state"><div class="spinner"></div></div>`;
  const orders = await api('/orders') || [];
  // Oldest first — the stale test orders you want to clear sit at the top.
  const rows = (Array.isArray(orders) ? orders : []).slice().sort((a,b)=>String(a.created_at||'').localeCompare(String(b.created_at||'')));
  APP._cleanupRows = rows;
  // Drop any stale selections no longer in the list.
  const ids = new Set(rows.map(o=>o.id));
  APP._cleanupSel.forEach(id=>{ if(!ids.has(id)) APP._cleanupSel.delete(id); });

  const rowHtml = o => {
    const sel = APP._cleanupSel.has(o.id);
    return `<tr data-cleanup-row="${h(o.id)}" data-search="${h(((o.id||'')+' '+(o.client_name||'')).toLowerCase())}">
      <td style="text-align:center"><input type="checkbox" ${sel?'checked':''} ${dataActEl('cleanupToggle', o.id)}></td>
      <td><b style="font-family:monospace">${h(o.id)}</b></td>
      <td>${h(o.client_name||'—')}</td>
      <td>${statusBadge ? statusBadge(o.status) : h(o.status||'')}</td>
      <td>${o.created_at?fmtDate(o.created_at):'—'}</td>
      <td class="u-right">${o.item_count||0}</td>
      <td class="u-right">${typeof fmt==='function'?fmt(o.grand_total||0):(o.grand_total||0)}</td>
    </tr>`;
  };

  el.innerHTML = `
  <div class="card">
    <div class="card-header"><span>🧹 Order Cleanup</span>
      <span style="font-size:.82rem;color:var(--text-muted)">Super-admin · permanently deletes selected orders</span>
    </div>
    <div class="card-body" style="padding:20px;display:grid;gap:14px">
      <div class="alert alert-warning" style="font-size:.82rem;margin:0">
        <b>This permanently deletes orders and their challans, items, history and comments.</b>
        Orders that reached finance or procurement are automatically protected — any order with a
        <b>billed challan</b>, a <b>synced Zoho invoice</b>, or a <b>linked purchase order</b> is refused.
        The inventory ledger is left untouched. Use this only to clear test or abandoned orders.
      </div>

      <div style="border:1px solid var(--border);border-radius:9px;padding:14px 16px;background:var(--bg,var(--surface-2))">
        <div style="font-weight:700;font-size:.9rem;margin-bottom:4px">🗓 Purge by date</div>
        <div style="font-size:.8rem;color:var(--text-muted);margin-bottom:10px">Permanently deletes every order <b>created on or before</b> the chosen date, along with the challans attached to those orders. Finance-protected orders are skipped and reported. Standalone/ad-hoc challans are not affected.</div>
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
          <label style="font-size:.82rem;color:var(--text-muted)">On or before
            <input type="date" id="cleanup-before" value="2026-09-05" style="margin-left:6px;padding:6px 9px;border:1px solid var(--border);border-radius:7px;font:inherit"></label>
          <button class="btn btn-primary btn-sm" style="background:var(--danger,#b3261e);border-color:var(--danger,#b3261e)" ${dataAct('cleanupPurgeByDate')}>🗑 Delete orders on/before date</button>
        </div>
      </div>

      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        <input type="text" id="cleanup-search" placeholder="🔍 Filter by order # or client…" ${dataInputVal('cleanupFilter')}
          style="flex:1;min-width:200px;max-width:340px;padding:7px 10px;border:1px solid var(--border);border-radius:7px;font:inherit">
        <button class="btn btn-secondary btn-sm" ${dataAct('cleanupSelectAll')}>Select all shown</button>
        <button class="btn btn-secondary btn-sm" ${dataAct('cleanupClearSel')}>Clear</button>
        <button class="btn btn-primary btn-sm" id="cleanup-del-btn" style="margin-left:auto;background:var(--danger,#b3261e);border-color:var(--danger,#b3261e)" ${dataAct('cleanupDeleteSelected')}>
          🗑 Delete selected (<span id="cleanup-sel-count">${APP._cleanupSel.size}</span>)
        </button>
      </div>
      <div class="table-wrap" style="max-height:62vh;overflow:auto">
        <table class="table" style="font-size:.84rem;margin:0">
          <thead><tr>
            <th style="width:38px"></th><th>Order #</th><th>Client</th><th>Status</th><th>Created</th><th class="u-right">Items</th><th class="u-right">Value</th>
          </tr></thead>
          <tbody id="cleanup-tbody">${rows.map(rowHtml).join('')||'<tr><td colspan="7" class="u-empty">No orders found.</td></tr>'}</tbody>
        </table>
      </div>
      <div style="font-size:.78rem;color:var(--text-muted)">Showing the ${rows.length} most recent orders (oldest first). Deletions are logged to the audit trail.</div>
    </div>
  </div>`;
}

function _cleanupUpdateCount() {
  const c = document.getElementById('cleanup-sel-count');
  if (c) c.textContent = String((APP._cleanupSel||new Set()).size);
}
function cleanupToggle(id, el) {
  APP._cleanupSel = APP._cleanupSel || new Set();
  if (el && el.checked) APP._cleanupSel.add(id); else APP._cleanupSel.delete(id);
  _cleanupUpdateCount();
}
function cleanupFilter(q) {
  const term = (q||'').toLowerCase().trim();
  document.querySelectorAll('#cleanup-tbody tr[data-search]').forEach(r=>{
    r.style.display = !term || (r.dataset.search||'').includes(term) ? '' : 'none';
  });
}
function cleanupSelectAll() {
  APP._cleanupSel = APP._cleanupSel || new Set();
  document.querySelectorAll('#cleanup-tbody tr[data-cleanup-row]').forEach(r=>{
    if (r.style.display === 'none') return;             // only rows currently visible
    const id = r.getAttribute('data-cleanup-row');
    APP._cleanupSel.add(id);
    const cb = r.querySelector('input[type=checkbox]'); if (cb) cb.checked = true;
  });
  _cleanupUpdateCount();
}
function cleanupClearSel() {
  APP._cleanupSel = new Set();
  document.querySelectorAll('#cleanup-tbody input[type=checkbox]').forEach(cb=>{ cb.checked = false; });
  _cleanupUpdateCount();
}
function cleanupDeleteSelected() {
  const ids = [...(APP._cleanupSel||new Set())];
  if (!ids.length) { showToast('Select at least one order first', 'error'); return; }
  openModal('Delete ' + ids.length + ' order' + (ids.length>1?'s':'') + '?',
    `<p style="margin-bottom:10px;font-size:.88rem">This <b>permanently deletes</b> the selected order${ids.length>1?'s':''} and all their challans, items, history and comments. Orders with a billed challan, synced invoice, or linked PO will be skipped and reported.</p>
     <p style="margin-bottom:6px;font-size:.84rem;color:var(--text-muted)">Type <b>DELETE</b> to confirm:</p>
     <input type="text" id="cleanup-confirm-input" placeholder="DELETE" autocomplete="off"
       style="width:100%;padding:8px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box">`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     <button class="btn btn-primary" style="background:var(--danger,#b3261e);border-color:var(--danger,#b3261e)" ${dataAct('cleanupConfirmDelete')}>Delete permanently</button>`);
}
async function cleanupConfirmDelete() {
  const input = document.getElementById('cleanup-confirm-input');
  if (!input || input.value.trim().toUpperCase() !== 'DELETE') { showToast('Type DELETE to confirm', 'error'); return; }
  const ids = [...(APP._cleanupSel||new Set())];
  const res = await api('/orders/purge', { method:'POST', body: JSON.stringify({ ids }) });
  closeModal();
  if (!res || res.error) { showToast((res && res.error) || 'Delete failed', 'error'); return; }
  APP._cleanupSel = new Set();
  const blocked = (res.results||[]).filter(r=>!r.deleted);
  showToast(`Deleted ${res.deleted} order${res.deleted===1?'':'s'}${res.blocked?` · ${res.blocked} skipped`:''}`, res.deleted?'success':'error');
  if (blocked.length) {
    openModal('Some orders were kept',
      `<p style="font-size:.86rem;margin-bottom:10px">${res.deleted} deleted. The following ${blocked.length} order${blocked.length>1?'s were':' was'} protected and left untouched:</p>
       <div class="table-wrap"><table class="table" style="font-size:.82rem;margin:0">
         <thead><tr><th>Order #</th><th>Reason</th></tr></thead>
         <tbody>${blocked.map(b=>`<tr><td style="font-family:monospace">${h(b.id)}</td><td>${h(b.reason||'—')}</td></tr>`).join('')}</tbody>
       </table></div>`,
      `<button class="btn btn-primary" ${dataAct('closeModal')}>Close</button>`);
  }
  const host = document.getElementById('settings-content');
  if (host) renderOrderCleanupTab(host);
}

// Date-cutoff purge: delete every order created on/before a date (+ their challans).
function cleanupPurgeByDate() {
  const el = document.getElementById('cleanup-before');
  const before = el ? el.value : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(before)) { showToast('Pick a valid date', 'error'); return; }
  APP._cleanupBefore = before;
  openModal('Delete all orders on or before ' + before + '?',
    `<p style="margin-bottom:10px;font-size:.88rem">This <b>permanently deletes every order created on or before ${h(before)}</b> and the challans attached to those orders. Orders with a billed challan, synced invoice, or linked PO are skipped and reported. This cannot be undone.</p>
     <p style="margin-bottom:6px;font-size:.84rem;color:var(--text-muted)">Type <b>DELETE</b> to confirm:</p>
     <input type="text" id="cleanup-date-confirm" placeholder="DELETE" autocomplete="off"
       style="width:100%;padding:8px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box">`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     <button class="btn btn-primary" style="background:var(--danger,#b3261e);border-color:var(--danger,#b3261e)" ${dataAct('cleanupConfirmPurgeByDate')}>Delete permanently</button>`);
}
async function cleanupConfirmPurgeByDate() {
  const input = document.getElementById('cleanup-date-confirm');
  if (!input || input.value.trim().toUpperCase() !== 'DELETE') { showToast('Type DELETE to confirm', 'error'); return; }
  const before = APP._cleanupBefore;
  closeModal();
  let totalDeleted = 0, lastBlocked = [];
  // The server deletes in bounded batches; loop while it keeps making progress.
  for (let guard = 0; guard < 40; guard++) {
    const res = await api('/orders/purge', { method: 'POST', body: JSON.stringify({ before }) });
    if (!res || res.error) { showToast((res && res.error) || 'Delete failed', 'error'); break; }
    totalDeleted += res.deleted || 0;
    lastBlocked = (res.results || []).filter(r => !r.deleted);
    showToast(`Deleted ${totalDeleted} so far${res.remaining ? ' · ' + res.remaining + ' remaining' : ''}`, 'success');
    // Stop when nothing left, or when a batch made no progress (only guarded orders remain).
    if (!res.remaining || !res.deleted) break;
  }
  openModal('Purge complete',
    `<p style="font-size:.9rem;margin-bottom:10px"><b>${totalDeleted}</b> order${totalDeleted === 1 ? '' : 's'} (and their challans) created on or before ${h(before)} were permanently deleted.</p>
     ${lastBlocked.length ? `<p style="font-size:.84rem;color:var(--text-muted);margin-bottom:8px">${lastBlocked.length} order${lastBlocked.length > 1 ? 's were' : ' was'} protected and kept (finance/procurement records):</p>
       <div class="table-wrap"><table class="table" style="font-size:.82rem;margin:0">
         <thead><tr><th>Order #</th><th>Reason</th></tr></thead>
         <tbody>${lastBlocked.map(b => `<tr><td style="font-family:monospace">${h(b.id)}</td><td>${h(b.reason || '—')}</td></tr>`).join('')}</tbody>
       </table></div>` : '<p style="font-size:.84rem;color:var(--success,#1f8a5b)">Nothing was skipped.</p>'}`,
    `<button class="btn btn-primary" ${dataAct('closeModal')}>Close</button>`);
  const host = document.getElementById('settings-content');
  if (host) renderOrderCleanupTab(host);
}

// Shared zones manager (form + table) used by the standalone page and the
// Settings tab.
function zonesManagerHTML(list) {
  return `
    <div class="card-body" style="padding:20px;display:grid;gap:16px">
      <div class="alert alert-info" style="font-size:.82rem;margin-bottom:0">
        A short code (e.g. <code>EGL</code>) plus an optional friendly name. It appears in the client's Location Zone dropdown. Removing a zone won't change clients already assigned to it.
      </div>
      <div style="display:grid;grid-template-columns:130px 1fr auto;gap:10px;align-items:end">
        <div class="form-group" style="margin:0"><label>Code</label><input type="text" id="zn-code" placeholder="e.g. WFD" maxlength="12"></div>
        <div class="form-group" style="margin:0"><label>Name (optional)</label><input type="text" id="zn-label" placeholder="e.g. Whitefield"></div>
        <button class="btn btn-primary" ${dataAct('saveZone')}>Add / Update</button>
      </div>
    </div>
    <div class="table-wrap">
      <table class="table">
        <thead><tr><th style="width:140px">Code</th><th>Name</th><th style="width:90px"></th></tr></thead>
        <tbody>${list.map(z=>`<tr>
          <td><b>${h(z.code)}</b></td>
          <td>${h(z.label||z.code)}</td>
          <td><button class="btn btn-sm btn-secondary" ${dataAct('deleteZone', z.code)}>Remove</button></td>
        </tr>`).join('')||'<tr><td colspan="3" class="u-empty">No zones yet — add one above</td></tr>'}
        </tbody>
      </table>
    </div>`;
}

// Standalone Admin page (sidebar + search), same manager as the Settings tab.
async function renderZonesPage(el) {
  const zones = await api('/zones') || [];
  el.innerHTML = pageHeader('Location Zones', 'Delivery / client zones offered when adding or editing a client') +
    `<div class="card">${zonesManagerHTML(Array.isArray(zones) ? zones : [])}</div>`;
}

// Re-render whichever view is showing the zones manager (page or Settings tab).
function refreshZonesView() {
  if (APP.page === 'zones') { const el = document.getElementById('main-content'); if (el) renderZonesPage(el); }
  else settingsTab('zones', document.querySelector('.settings-nav-btn.active'));
}

async function saveZone() {
  const code = (document.getElementById('zn-code')?.value || '').trim();
  const label = (document.getElementById('zn-label')?.value || '').trim();
  if (!code) { showToast('Zone code is required', 'error'); return; }
  const res = await api('/zones', { method:'POST', body: JSON.stringify({ code, label }) });
  if (res) {
    if (res.zones) APP._zones = res.zones; // refresh the cache used by client forms
    showToast(`Zone ${String(code).toUpperCase()} saved`);
    refreshZonesView();
  }
}

async function deleteZone(code) {
  if (!confirm(`Remove zone "${code}"? Clients already assigned to it keep their value.`)) return;
  const res = await api('/zones/' + encodeURIComponent(code), { method:'DELETE' });
  if (res) {
    if (res.zones) APP._zones = res.zones;
    showToast(`Zone ${code} removed`);
    refreshZonesView();
  }
}

async function savePipelineSla() {
  const keys = ['approval','inventory','vendor_po','dispatch','delivery','pod','billing'];
  const targets = {};
  for (const k of keys) { const v = +(document.getElementById('sla-'+k)?.value || 0); if (v > 0) targets[k] = v; }
  const risk_pace = (+(document.getElementById('sla-pace')?.value || 60)) / 100;
  const res = await api('/pipeline/sla', { method:'POST', body: JSON.stringify({ targets, risk_pace }) });
  if (res) showToast('SLA thresholds saved — cards re-flag on the next board load');
}

async function resetPipelineSla() {
  const res = await api('/pipeline/sla', { method:'POST', body: JSON.stringify({ targets:{}, risk_pace:0.6 }) });
  if (res) { showToast('SLA thresholds reset to defaults'); settingsTab('pipeline_sla', document.querySelector('.settings-nav-btn.active')); }
}

// Prefill the HSN→GST form from an existing row for editing.
function editHsnGstRate(hsn, rate, desc) {
  const h = document.getElementById('hg-hsn'), r = document.getElementById('hg-rate'), d = document.getElementById('hg-desc');
  if (h) h.value = hsn;
  if (r) r.value = String(rate);
  if (d) d.value = desc || '';
  h?.scrollIntoView({ behavior:'smooth', block:'center' });
  h?.focus();
}

async function saveHsnGstRate() {
  const hsn = (document.getElementById('hg-hsn')?.value || '').trim();
  const rate = +(document.getElementById('hg-rate')?.value || 0);
  const desc = document.getElementById('hg-desc')?.value || '';
  if (!hsn) { showToast('HSN code is required', 'error'); return; }
  const res = await api('/hsn-gst-rates', { method:'POST', body: JSON.stringify({ hsn, gst_rate: rate, description: desc }) });
  if (res) {
    showToast(`HSN ${hsn} mapped to ${rate}% GST`);
    document.getElementById('hg-hsn').value = '';
    document.getElementById('hg-desc').value = '';
    settingsTab('hsngst', document.querySelector('.settings-nav-btn.active'));
  }
}

async function saveSettings(section) {
  showToast('These settings are controlled by environment variables — update wrangler.jsonc and redeploy to change them.', 'warning');
}

async function saveClientBudgets() {
  const budgetInputs = document.querySelectorAll('.budget-input');
  const threshInputs = document.querySelectorAll('.threshold-input');
  const map = {};
  budgetInputs.forEach(inp => {
    const id = inp.dataset.id;
    if (!map[id]) map[id] = { id };
    map[id].monthly_budget = inp.value ? +inp.value : null;
  });
  threshInputs.forEach(inp => {
    const id = inp.dataset.id;
    if (!map[id]) map[id] = { id };
    map[id].approval_threshold = inp.value ? +inp.value : null;
  });
  const client_budgets = Object.values(map);
  const res = await api('/settings', { method:'POST', body: JSON.stringify({ client_budgets }) });
  if (res) showToast('Client budgets saved successfully');
}

async function testEmail() {
  showToast('Test email queued — check server logs for delivery status');
}

function _zohoReloadIntegrations() {
  settingsTab('integrations', document.querySelector('.settings-nav-btn.active'));
}

async function zohoInvToggle(enable) {
  const res = await api('/integrations/zoho-inventory/toggle', { method:'POST', body: JSON.stringify({ enabled: !!enable }) });
  if (!res) return;
  showToast(res.enabled ? 'Zoho Inventory sync enabled' : 'Zoho Inventory sync disabled');
  _zohoReloadIntegrations();
}

async function zohoInvSetMode(mode) {
  const res = await api('/integrations/zoho-inventory/toggle', { method:'POST', body: JSON.stringify({ mode }) });
  if (!res) return;
  showToast(res.mode === 'live' ? 'Zoho sync set to LIVE — writes stock' : 'Zoho sync set to dry-run — writes nothing');
  _zohoReloadIntegrations();
}

// Reports one Zoho→app pull run (delta or full) back to the operator.
function _zohoReport(res) {
  if (!res) return;
  if (res.status === 'skipped') { showToast('A sync is already in flight — skipped'); return; }
  if (res.status === 'disabled') { showToast('Sync is disabled — enable it first'); return; }
  if (res.status === 'not_configured') { showToast('Zoho secrets not configured'); return; }
  if (res.status === 'started') { showToast('Full reconcile started — check the run log shortly'); return; }
  if (res.status === 'error') { showToast(`Sync error: ${(res.errors && res.errors[0]) || 'see run log'}`); return; }
  const m = res.mode === 'dryrun' ? ' (dry-run, nothing written)' : '';
  showToast(`Pull ${res.scope}: ${res.written} written · ${res.deactivated||0} deactivated · ${res.failed||0} failed${m}`);
}

// Server-side authorization-code → refresh-token exchange. The operator pastes the
// short grant code; the Worker does the exchange with the configured client id/secret
// + ZOHO_DC and stores the refresh token, so no manual curl / DC juggling is needed.
async function zohoInvConnect() {
  const el = document.getElementById('zoho-code');
  const code = (el?.value || '').trim();
  if (!code) { showToast('Paste the Zoho authorization code first', 'error'); return; }
  const res = await api('/integrations/zoho-inventory/connect', { method: 'POST', body: JSON.stringify({ code }) });
  if (!res) return;
  if (res.ok) {
    if (el) el.value = '';
    showToast(`Zoho connected (dc=${res.dc}) — refresh token stored. Run a dry-run to verify.`);
    _zohoReloadIntegrations();
  } else {
    showToast(`Connect failed${res.dc ? ` (dc=${res.dc})` : ''}: ${res.error || 'unknown error'}`, 'error');
  }
}

// Read-only diagnostic: shows whether a Zoho item is in the app catalogue and why it
// may be hidden (inactive, or not assigned to any client catalogue).
async function zohoInvLookup() {
  const q = (document.getElementById('zoho-lookup')?.value || '').trim();
  const box = document.getElementById('zoho-lookup-result');
  if (!q) { showToast('Enter a SKU or name to look up', 'error'); return; }
  if (box) box.innerHTML = 'Searching…';
  const res = await api('/inventory/lookup?q=' + encodeURIComponent(q));
  if (!res) { if (box) box.innerHTML = ''; return; }
  if (!res.rows || !res.rows.length) {
    if (box) box.innerHTML = `<div style="color:var(--danger)">No match in the app catalogue for “${h(q)}”. It was not inserted — most likely the item has no <b>SKU</b> in Zoho (the sync keys on SKU), or wasn't returned by Zoho's items API.</div>`;
    return;
  }
  const rowsHtml = res.rows.map(r => `<tr>
    <td style="font-size:.78rem"><b>${h(String(r.sku ?? '—'))}</b></td>
    <td style="font-size:.78rem">${h(String(r.name ?? '—'))}</td>
    <td>${Number(r.active) === 1 ? '<span class="badge badge-success">Active</span>' : '<span class="badge badge-danger">Inactive</span>'}</td>
    <td style="font-size:.78rem">${h(String(r.category ?? '—'))}</td>
    <td style="text-align:center">${(r.client_catalog_count ?? 0) > 0 ? `<span class="badge badge-info">${r.client_catalog_count}</span>` : '<span style="color:var(--text-muted)">0</span>'}</td>
    <td style="font-size:.75rem;color:var(--text-muted)">${r.zoho_synced_at ? fmtDateTime(r.zoho_synced_at) : '—'}</td>
  </tr>`).join('');
  if (box) box.innerHTML = `
    <table class="table" style="margin:6px 0 0"><thead><tr>
      <th>SKU</th><th>Name</th><th>Status</th><th>Category</th><th>In client catalogues</th><th>Synced</th>
    </tr></thead><tbody>${rowsHtml}</tbody></table>
    <div style="margin-top:6px;color:var(--text-muted);font-size:.75rem">
      <b>Inactive</b> → hidden from listings (item is inactive in Zoho). <b>In client catalogues = 0</b> → present in master Inventory but not on any client's order screen until assigned to that client.
    </div>`;
}

// Step 1 — dry-run the client-assigned merge at the chosen confidence, show pairs.
async function zohoMergeApplyDry() {
  const minScore = parseFloat(document.getElementById('zoho-merge-score')?.value || '1');
  const box = document.getElementById('zoho-merge-result');
  if (box) box.innerHTML = 'Matching client-assigned items…';
  const r = await api('/integrations/zoho-inventory/merge-apply', { method: 'POST', body: JSON.stringify({ dryRun: true, scope: 'assigned', minScore }) });
  if (!r) { if (box) box.innerHTML = ''; return; }
  const pairs = (r.pairs || []).slice(0, 60).map(p => `<tr>
    <td style="font-size:.76rem">${h(String(p.seed_name))} <span style="color:var(--text-muted)">(${h(String(p.seed_sku))})</span></td>
    <td style="font-size:.76rem;color:var(--success)">→ ${h(String(p.zoho_sku))}</td>
    <td style="font-size:.76rem">${Math.round((p.score||0)*100)}%</td>
  </tr>`).join('');
  if (box) box.innerHTML = `
    <div style="background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:12px 14px;margin-top:6px">
      <div style="font-weight:600;margin-bottom:6px">Step 1 preview — client-assigned items (nothing changed)</div>
      <div style="display:flex;flex-wrap:wrap;gap:14px;font-size:.82rem">
        <span><b style="color:var(--success)">${r.to_map}</b> will map to a Zoho item</span>
        <span><b style="color:var(--warning)">${r.to_skip}</b> skipped (no confident match)</span>
        <span>confidence: <b>${Math.round((r.minScore||1)*100)}%</b></span>
      </div>
      ${pairs ? `<table class="table" style="margin:8px 0 0"><thead><tr><th>Client-assigned seed item</th><th>Maps to Zoho SKU</th><th>Score</th></tr></thead><tbody>${pairs}</tbody></table>` : '<div style="margin-top:6px;color:var(--text-muted)">No confident matches at this level — try a lower threshold or map the rest manually.</div>'}
      ${r.to_map > 0 ? `<div style="margin-top:10px"><button class="btn btn-primary" ${dataAct('zohoMergeApplyRun')}>✅ Apply ${r.to_map} mapping${r.to_map===1?'':'s'} (re-point client assignments)</button></div>` : ''}
      <div style="margin-top:8px;font-size:.75rem;color:var(--text-muted)">Apply re-points each client's assignment from the seed SKU to the matched Zoho SKU (price kept) and deactivates the seed duplicate. Skipped items stay untouched.</div>
    </div>`;
}

// Step 1 — actually apply (re-point assignments + deactivate seed dupes).
async function zohoMergeApplyRun() {
  const minScore = parseFloat(document.getElementById('zoho-merge-score')?.value || '1');
  if (!confirm(`Apply the client-assigned merge at ${Math.round(minScore*100)}% confidence?\n\nThis re-points client assignments to the matched Zoho SKUs (keeping prices) and deactivates the seed duplicates. Skipped items are left as-is. Reversible (seed rows are deactivated, not deleted).`)) return;
  const r = await api('/integrations/zoho-inventory/merge-apply', { method: 'POST', body: JSON.stringify({ dryRun: false, scope: 'assigned', minScore }) });
  if (!r) return;
  showToast(`Mapped ${r.mapped} item${r.mapped===1?'':'s'} · re-pointed ${r.repointed_assignments} assignment${r.repointed_assignments===1?'':'s'} · ${r.seed_deactivated} seed rows retired`, 'success');
  _zohoReloadIntegrations();
}

// Shared: turn an array of objects into a CSV string + trigger a download.
function _csvDownload(filename, header, rows) {
  const esc = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const body = rows.map(r => r.map(esc).join(',')).join('\n');
  const csv = header.map(esc).join(',') + '\n' + body;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
}

// Backup every client's assigned items + prices, grouped by client name.
async function zohoExportClientCatalog() {
  const res = await api('/reports/client-catalog-export');
  if (!res) return;
  const rows = (res.rows || []).map(r => [
    r.client_name || r.client_id || '', r.client_id || '', r.sku || '', r.item_name || '',
    r.client_price != null ? Number(r.client_price).toFixed(2) : '',
    r.list_price != null ? Number(r.list_price).toFixed(2) : '',
    r.category || '', Number(r.active) === 1 ? 'Active' : 'Inactive', Number(r.zoho_owned) === 1 ? 'Yes' : 'No',
  ]);
  _csvDownload(`client-catalogues-backup-${new Date().toISOString().slice(0,10)}.csv`,
    ['Client', 'Client ID', 'SKU', 'Item Name', 'Client Price', 'List Price', 'Category', 'Status', 'Zoho Owned'], rows);
  showToast(`Backed up ${res.count} client assignment${res.count===1?'':'s'}`, 'success');
}

// Download the proposed seed→Zoho name match (best candidate + score) for review.
async function zohoDownloadNameMatch() {
  showToast('Building name-match…', 'info');
  const res = await api('/integrations/zoho-inventory/name-match');
  if (!res) return;
  const rows = (res.rows || []).map(r => [
    r.seed_sku || '', r.seed_name || '', r.zoho_sku || '', r.zoho_item_id || '', r.zoho_name || '',
    Math.round((r.score || 0) * 100) + '%',
  ]);
  _csvDownload(`zoho-name-match-${new Date().toISOString().slice(0,10)}.csv`,
    ['Seed SKU', 'Seed Name', 'Proposed Zoho SKU', 'Zoho Item ID', 'Zoho Name', 'Match %'], rows);
  showToast(`Name-match for ${res.count} seed item${res.count===1?'':'s'} downloaded`, 'success');
}

// Read-only: preview how well seed items match Zoho items by name, so we can merge
// (re-point client assignments to the Zoho item) without breaking client catalogues.
async function zohoMergePreview() {
  const box = document.getElementById('zoho-merge-result');
  if (box) box.innerHTML = 'Matching seed items to Zoho items…';
  const r = await api('/integrations/zoho-inventory/merge-preview');
  if (!r) { if (box) box.innerHTML = ''; return; }
  const sample = (r.sample || []).map(s => `<tr>
    <td style="font-size:.76rem">${h(String(s.seed_name))}</td>
    <td style="font-size:.76rem;color:var(--text-muted)">${h(String(s.seed_sku))}</td>
    <td style="font-size:.76rem;color:var(--success)">→ ${h(String(s.zoho_sku))}</td>
  </tr>`).join('');
  if (box) box.innerHTML = `
    <div style="background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:12px 14px;margin-top:6px">
      <div style="font-weight:600;margin-bottom:6px">Merge preview (nothing changed)</div>
      <div style="display:flex;flex-wrap:wrap;gap:14px;font-size:.82rem">
        <span><b style="color:var(--success)">${r.matched_unique}</b> seed items uniquely match a Zoho item</span>
        <span><b style="color:var(--warning)">${r.ambiguous}</b> ambiguous (same name → several Zoho items)</span>
        <span><b>${r.unmatched_seed}</b> unmatched (no Zoho twin)</span>
        <span><b>${r.client_assignments_on_non_zoho}</b> client assignments on seed items</span>
      </div>
      ${sample ? `<table class="table" style="margin:8px 0 0"><thead><tr><th>Seed item</th><th>Seed SKU</th><th>Matches Zoho SKU</th></tr></thead><tbody>${sample}</tbody></table>` : ''}
      <div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border)">
        <div style="font-weight:600;margin-bottom:4px">Client-assigned items (the part that must be preserved)</div>
        <div style="display:flex;flex-wrap:wrap;gap:14px;font-size:.82rem">
          <span><b>${r.assigned_distinct ?? 0}</b> distinct items clients use</span>
          <span><b style="color:var(--success)">${r.assigned_matched ?? 0}</b> exist in Zoho (auto-mappable)</span>
          <span><b style="color:var(--warning)">${r.assigned_unmatched ?? 0}</b> not found in Zoho by name</span>
        </div>
        ${(r.assigned_sample || []).length ? `<table class="table" style="margin:8px 0 0"><thead><tr><th>Client-assigned seed item</th><th>Closest Zoho item</th><th>Match</th></tr></thead><tbody>${(r.assigned_sample||[]).map(a=>`<tr>
          <td style="font-size:.76rem">${h(String(a.seed_name))} <span style="color:var(--text-muted)">(${h(String(a.seed_sku))})</span></td>
          <td style="font-size:.76rem;color:var(--text-muted)">${a.candidate_name?`${h(String(a.candidate_name))} (${h(String(a.candidate_sku))})`:'—'}</td>
          <td style="font-size:.76rem;color:${a.score>=0.6?'var(--success)':a.score>=0.3?'var(--warning)':'var(--danger)'}">${Math.round((a.score||0)*100)}%</td>
        </tr>`).join('')}</tbody></table>` : ''}
      </div>
      <div style="margin-top:8px;font-size:.76rem;color:var(--text-muted)">Only exact-name matches auto-merge safely. The "closest Zoho item" column is a fuzzy suggestion for the ones that don't match — a high % likely means the same product under a different name; a low % likely means it isn't in Zoho. Send me these numbers and I'll recommend the right path.</div>
    </div>`;
}

// Retire (deactivate) every active item Zoho doesn't own, so the catalogue mirrors
// Zoho. Guarded server-side against wiping the catalogue when no Zoho items exist.
async function zohoPurgeNonZoho() {
  const includeAssigned = !!document.getElementById('zoho-purge-assigned')?.checked;
  const res0 = await api('/integrations/zoho-inventory/status');
  const n = res0?.non_zoho_active_count ?? 0;
  const owned = res0?.zoho_stamped_count ?? 0;
  if (n === 0) { showToast('No non-Zoho items to retire', 'info'); _zohoReloadIntegrations(); return; }
  if (owned === 0) { showToast('Run a LIVE full reconcile first — no Zoho-owned items yet', 'error'); return; }
  const extra = includeAssigned
    ? '\n\n⚠️ "incl. demo assignments" is ON — this also REMOVES the client-catalogue entries that point at these items (demo assignments). Re-assign clients from the Zoho catalogue afterwards.'
    : '\n\nItems still assigned to a client are KEPT (uncheck-safe).';
  if (!confirm(`Deactivate ${n} non-Zoho item${n===1?'':'s'} so the catalogue mirrors Zoho?${extra}\n\nItems are set inactive (not deleted) — reversible. Zoho-owned items (${owned}) are untouched.`)) return;
  const res = await api('/integrations/zoho-inventory/purge-non-zoho', { method: 'POST', body: JSON.stringify({ includeAssigned }) });
  if (!res) return;
  showToast(`Retired ${res.deactivated} non-Zoho item${res.deactivated===1?'':'s'}${res.cleared_demo_assignments?` · cleared ${res.cleared_demo_assignments} demo assignment${res.cleared_demo_assignments===1?'':'s'}`:''}${res.kept_still_assigned?` · kept ${res.kept_still_assigned} still-assigned`:''}.`);
  _zohoReloadIntegrations();
}

// Bulk-assign the whole Zoho catalogue to a client.
async function zohoAssignCatalog() {
  const clientId = document.getElementById('zoho-assign-client')?.value || '';
  const clientName = document.getElementById('zoho-assign-client')?.selectedOptions?.[0]?.textContent || clientId;
  if (!clientId) { showToast('Select a client first', 'error'); return; }
  if (!confirm(`Assign every active Zoho item to "${clientName}"? Items already on their list are skipped.`)) return;
  const res = await api(`/clients/${clientId}/assign-zoho-catalog`, { method: 'POST', body: JSON.stringify({}) });
  if (!res) return;
  showToast(`Assigned ${res.added} Zoho item${res.added===1?'':'s'} to ${clientName}`, 'success');
}

// Permanently delete inactive, non-Zoho items (the hidden legacy/demo catalogue).
async function zohoDeleteInactiveNonZoho() {
  if (!confirm('Permanently DELETE all inactive non-Zoho items?\n\nThese are hidden legacy/demo products (not synced from Zoho). This cannot be undone. Active items and Zoho-owned items are untouched.')) return;
  const r = await api('/integrations/zoho-inventory/delete-inactive-nonzoho', { method: 'POST', body: JSON.stringify({}) });
  if (!r) return;
  showToast(`Deleted ${r.deleted} inactive non-Zoho item${r.deleted===1?'':'s'}`, 'success');
  _zohoReloadIntegrations();
}

// Directly activate every Zoho-owned item (fixes rows left inactive by a prior cleanup).
async function zohoReactivateAll() {
  if (!confirm('Set every Zoho-synced item to Active? This makes the full Zoho catalogue visible again.')) return;
  const r = await api('/integrations/zoho-inventory/reactivate-all', { method: 'POST', body: JSON.stringify({}) });
  if (!r) return;
  showToast(`Re-activated ${r.reactivated} item${r.reactivated===1?'':'s'} · ${r.zoho_total} Zoho items now active`, 'success');
  _zohoReloadIntegrations();
}

// Report Zoho SKUs shared by >1 item (they collapse into one app row) + blank SKUs.
async function zohoDuplicateSkus() {
  const box = document.getElementById('zoho-merge-result');
  if (box) box.innerHTML = 'Scanning Zoho for duplicate SKUs…';
  const r = await api('/integrations/zoho-inventory/duplicate-skus');
  if (!r) { if (box) box.innerHTML = ''; return; }
  if (!r.ok) { if (box) box.innerHTML = `<div style="color:var(--danger)">Report failed: ${h(String(r.error||'unknown'))}</div>`; return; }
  const rows = (r.sample || []).map(d => `<tr>
    <td style="font-size:.78rem"><b>${h(String(d.sku))}</b></td>
    <td style="font-size:.78rem;color:var(--danger)">${d.count}×</td>
    <td style="font-size:.76rem;color:var(--text-muted)">${(d.names||[]).map(n=>h(String(n))).join(' · ')}</td>
  </tr>`).join('');
  if (box) box.innerHTML = `
    <div style="background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:12px 14px;margin-top:6px">
      <div style="font-weight:600;margin-bottom:6px">Zoho SKU report</div>
      <div style="display:flex;flex-wrap:wrap;gap:14px;font-size:.82rem">
        <span>Zoho items: <b>${r.total_items}</b></span>
        <span>Distinct SKUs: <b style="color:var(--success)">${r.distinct_skus}</b></span>
        <span>Duplicate SKU groups: <b style="color:var(--warning)">${r.duplicate_sku_groups}</b></span>
        <span>Items lost to duplicates: <b>${r.duplicate_extra_items}</b></span>
        <span>Blank SKUs: <b>${r.blank_sku_count}</b></span>
      </div>
      <div style="margin-top:6px;font-size:.76rem;color:var(--text-muted)">${r.total_items} items = ${r.distinct_skus} distinct SKUs + ${r.duplicate_extra_items} duplicate + ${r.blank_sku_count} blank. App holds one row per distinct SKU (≈ ${r.expected_app_rows}). Fix duplicates by giving each item a unique SKU in Zoho.</div>
      ${rows ? `<table class="table" style="margin:8px 0 0"><thead><tr><th>SKU</th><th>Count</th><th>Items sharing it</th></tr></thead><tbody>${rows}</tbody></table>` : '<div style="margin-top:6px;color:var(--success)">No duplicate SKUs — every Zoho item has a unique SKU.</div>'}
    </div>`;
}

// Diagnostic: show exactly what Zoho's items API returns right now.
async function zohoTestFetch() {
  const box = document.getElementById('zoho-merge-result');
  if (box) box.innerHTML = 'Calling Zoho items API…';
  const r = await api('/integrations/zoho-inventory/test-fetch');
  if (!r) { if (box) box.innerHTML = ''; return; }
  const okColor = r.ok ? 'var(--success)' : 'var(--danger)';
  const rows = (r.sample || []).map(s => `<tr><td style="font-size:.76rem">${h(String(s.name ?? '—'))}</td><td style="font-size:.76rem">${h(String(s.sku ?? '—'))}</td><td style="font-size:.76rem">${h(String(s.status ?? '—'))}</td></tr>`).join('');
  if (box) box.innerHTML = `
    <div style="background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:12px 14px;margin-top:6px">
      <div style="font-weight:600;margin-bottom:6px;color:${okColor}">Zoho items API — ${r.ok ? 'OK' : 'problem'}</div>
      <div style="display:flex;flex-wrap:wrap;gap:12px;font-size:.8rem">
        <span>HTTP <b>${r.http_status ?? r.stage ?? '—'}</b></span>
        <span>DC <b>${h(String(r.dc||'—'))}</b></span>
        <span>Org id set: <b>${r.org_id_set ? 'yes' : 'NO'}</b></span>
        <span>Zoho code: <b>${r.zoho_code ?? '—'}</b></span>
        <span>Pages fetched: <b>${r.pages_fetched ?? '—'}</b></span>
        <span>Total items fetched: <b style="color:${(r.total_items_fetched??0)>500?'var(--success)':'var(--warning)'}">${r.total_items_fetched ?? r.item_count ?? '—'}</b></span>
        <span>page_context.total: <b>${r.first_page_total_field ?? '—'}</b></span>
      </div>
      ${Array.isArray(r.page_counts) && r.page_counts.length ? `<div style="margin-top:4px;font-size:.74rem;color:var(--text-muted)">Per-page: ${r.page_counts.join(', ')}</div>` : ''}
      ${r.zoho_message ? `<div style="margin-top:6px;font-size:.8rem;color:var(--danger)">Zoho: ${h(String(r.zoho_message))}</div>` : ''}
      ${r.error ? `<div style="margin-top:6px;font-size:.8rem;color:var(--danger)">Error (${h(String(r.stage||''))}): ${h(String(r.error))}</div>` : ''}
      ${rows ? `<table class="table" style="margin:8px 0 0"><thead><tr><th>Name</th><th>SKU</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table>` : ''}
    </div>`;
}

async function zohoInvSyncNow() {
  const btn = document.querySelector('[data-act="zohoInvSyncNow"]');
  if (btn) { btn.disabled = true; btn.textContent = 'Syncing…'; }
  const res = await api('/integrations/zoho-inventory/sync', { method:'POST', body: JSON.stringify({}) });
  _zohoReport(res);
  _zohoReloadIntegrations();
}

async function zohoInvFullReconcile() {
  if (!confirm('Run a full reconcile now? In LIVE mode this overwrites stock from Zoho and soft-deactivates SKUs Zoho no longer lists.')) return;
  const btn = document.querySelector('[data-act="zohoInvFullReconcile"]');
  if (btn) { btn.disabled = true; btn.textContent = 'Reconciling…'; }
  const res = await api('/integrations/zoho-inventory/sync', { method:'POST', body: JSON.stringify({ full: true }) });
  _zohoReport(res);
  setTimeout(_zohoReloadIntegrations, 1500);
}

function addApprovalRuleModal() {
  openModal('Add Approval Rule',
    `<div class="form-group"><label>Client (leave blank for all)</label><input type="text" id="ar-client" placeholder="Client ID or leave blank"></div>
     <div class="form-group"><label>Category (leave blank for all)</label><input type="text" id="ar-cat" placeholder="e.g. Beverages or leave blank"></div>
     <div class="form-group"><label>Min Amount (₹)</label><input type="number" id="ar-min" value="0" min="0"></div>
     <div class="form-group"><label>Max Amount (₹, leave blank for no limit)</label><input type="number" id="ar-max" placeholder="e.g. 500000"></div>
     <div class="form-group"><label>Required Approver Role</label>
       <select id="ar-role">
         <option value="client_approver">Client Approver</option>
         <option value="client_admin">Client Admin</option>
         <option value="ops_admin">Ops Admin</option>
         <option value="finance_admin">Finance Admin</option>
       </select>
     </div>
     <div class="form-group"><label>Auto-Approve</label>
       <select id="ar-auto"><option value="0">No</option><option value="1">Yes</option></select>
     </div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     <button class="btn btn-primary" ${dataAct('saveApprovalRule')}>Save Rule</button>`);
}

async function saveApprovalRule() {
  const body = {
    client_id: document.getElementById('ar-client').value || null,
    category: document.getElementById('ar-cat').value || null,
    min_amount: +document.getElementById('ar-min').value,
    max_amount: document.getElementById('ar-max').value ? +document.getElementById('ar-max').value : null,
    approver_role: document.getElementById('ar-role').value,
    auto_approve: +document.getElementById('ar-auto').value,
  };
  const res = await api('/approval-rules', { method:'POST', body: JSON.stringify(body) });
  closeModal();
  if (res) { showToast('Approval rule added'); navigate('settings'); }
}

async function deactivateApprovalRule(id) {
  const res = await api('/approval-rules/' + id, { method:'PATCH', body: JSON.stringify({ active: 0 }) });
  if (res) { showToast('Rule deactivated'); navigate('settings'); }
}

