/* ============================================================
   DELIVERY EXECUTIVE — Personal dashboard
   ============================================================ */
async function renderDeliveryExecDashboard(el) {
  el.innerHTML = '<div class="loading-state"><div class="spinner"></div><p>Loading your deliveries…</p></div>';
  const dcs = await api('/delivery-challans');
  if (!dcs) { el.innerHTML = '<div class="card" style="padding:24px;text-align:center;color:var(--danger)">Failed to load.</div>'; return; }

  const today = new Date().toISOString().slice(0, 10);
  // Backend already scopes delivery_exec to only their assigned DCs
  const pool = dcs;

  const inTransit    = pool.filter(d => d.status === 'IN_TRANSIT');
  const scheduled    = pool.filter(d => d.status === 'SCHEDULED');
  const delivToday   = pool.filter(d => d.status === 'DELIVERED' && (d.delivered_at || '').startsWith(today));
  // scan counts as POD — only show as pending if dc_scan_uploaded is also missing
  const pendingPOD   = pool.filter(d => d.status === 'DELIVERED' && !d.dc_scan_uploaded);
  const totalItems  = inTransit.reduce((s, d) => s + (d.total_qty || 0), 0);
  const overdue     = inTransit.filter(d => d.expected_delivery_date && d.expected_delivery_date < today);

  el.innerHTML = `
  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;flex-wrap:wrap;gap:10px">
    <div>
      <div style="font-size:1.3rem;font-weight:800;color:var(--navy)">Good ${new Date().getHours()<12?'morning':'afternoon'}, ${(APP.user?.name||'').split(' ')[0]} 👋</div>
      <div style="font-size:.85rem;color:var(--text-muted);margin-top:2px">Delivery Executive · ${new Date().toLocaleDateString('en-IN',{weekday:'long',day:'numeric',month:'long'})}</div>
    </div>
    <button class="btn btn-secondary" ${dataAct('navigate', 'delivery')}>View All DCs</button>
  </div>

  <!-- KPI row -->
  <div class="tile-grid" style="grid-template-columns:repeat(4,1fr);margin-bottom:20px">
    ${tileHtml({label:'In Transit',value:inTransit.length,sub:`${totalItems} items to deliver`,accent:'var(--primary)'})}
    ${tileHtml({label:'Overdue',value:overdue.length,sub:overdue.length?'requires attention':'on track',accent:overdue.length?'var(--danger)':'var(--gray-light)'})}
    ${tileHtml({label:'Delivered Today',value:delivToday.length,sub:'completed runs',accent:'var(--success)'})}
    ${tileHtml({label:'Scheduled',value:scheduled.length,sub:'pending dispatch',accent:'var(--warning)'})}
  </div>

  <!-- In-transit delivery cards -->
  <div style="margin-bottom:8px;display:flex;align-items:center;justify-content:space-between">
    <div style="font-weight:700;font-size:.95rem;color:var(--navy)">Active Deliveries${inTransit.length?' ('+inTransit.length+')':''}</div>
    ${overdue.length ? '<span style="background:var(--danger-bg);color:var(--danger);font-size:.75rem;font-weight:700;padding:3px 10px;border-radius:20px">'+overdue.length+' overdue</span>' : ''}
  </div>

  ${inTransit.length === 0 ? `
    <div style="background:var(--surface);border-radius:12px;padding:40px;text-align:center;box-shadow:0 1px 4px rgba(0,0,0,.08);margin-bottom:16px">
      <div style="font-size:2.5rem;margin-bottom:8px">✅</div>
      <div style="font-weight:700;color:var(--navy);font-size:1rem">All deliveries complete!</div>
      <div style="color:var(--text-muted);font-size:.85rem;margin-top:4px">No active in-transit challans assigned to you.</div>
    </div>
  ` : `
    <div id="exec-dc-cards" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:14px;margin-bottom:20px">
      ${inTransit.map(dc => execDCCard(dc, today)).join('')}
    </div>
  `}

  <!-- Delivered DCs pending POD / scan -->
  ${pendingPOD.length > 0 ? `
  <div style="margin-bottom:8px;display:flex;align-items:center;gap:8px">
    <div style="font-weight:700;font-size:.95rem;color:var(--navy)">Pending POD / Scan (${pendingPOD.length})</div>
    <span style="background:#fef9c3;color:var(--amber-text);font-size:.72rem;font-weight:700;padding:2px 8px;border-radius:10px">Action needed</span>
  </div>
  <div style="background:var(--surface);border-radius:12px;box-shadow:0 1px 4px rgba(0,0,0,.08);overflow:hidden;margin-bottom:16px">
    ${pendingPOD.map(dc => `
    <div style="padding:12px 16px;border-bottom:1px solid var(--border)">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
        <div style="display:flex;align-items:center;gap:10px">
          <div style="width:32px;height:32px;border-radius:50%;background:var(--success-soft-bg);display:flex;align-items:center;justify-content:center;font-size:1rem">✅</div>
          <div>
            <div style="font-weight:700;font-size:.88rem;color:var(--navy)">DC ${dc.dc_number||dc.id}</div>
            <div style="font-size:.78rem;color:var(--text-muted)">${dc.client_name||'—'} · Order ${dc.order_id} · ${fmtDate(dc.delivered_at)}</div>
          </div>
        </div>
        <div style="text-align:right;font-size:.75rem;color:var(--text-muted)">
          ${!dc.pod_uploaded ? '<span style="color:var(--warning);font-weight:600">POD pending</span>' : ''}
          ${!dc.dc_scan_uploaded ? '<span style="color:var(--warning);font-weight:600;display:block">Scan pending</span>' : ''}
        </div>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <button class="btn btn-sm ${dc.pod_uploaded ? 'btn-secondary' : 'btn-primary'}" ${dataAct('markPOD', dc.id)} ${dc.pod_uploaded ? 'disabled style="opacity:.6;cursor:default"' : ''}>
          ${dc.pod_uploaded ? '✓ POD Uploaded' : '📄 Upload POD'}
        </button>
        <button class="btn btn-sm ${dc.dc_scan_uploaded ? 'btn-secondary' : 'btn-primary'}" ${dataAct('markScan', dc.id)} ${dc.dc_scan_uploaded ? 'disabled style="opacity:.6;cursor:default"' : ''}>
          ${dc.dc_scan_uploaded ? '✓ DC Scanned' : '🔍 Scan POD'}
        </button>
      </div>
    </div>`).join('')}
  </div>` : `
  ${delivToday.length > 0 ? `
  <div style="background:var(--success-bg);border-radius:12px;padding:16px 20px;margin-bottom:16px;display:flex;align-items:center;gap:12px">
    <span style="font-size:1.5rem">🎉</span>
    <div><div style="font-weight:700;color:var(--success)">All POD &amp; scans complete!</div><div style="font-size:.82rem;color:var(--text-muted)">${delivToday.length} delivery(ies) fully processed today.</div></div>
  </div>` : ''}`}`;
}

function execDCCard(dc, today) {
  const overdue = dc.expected_delivery_date && dc.expected_delivery_date < today;
  const eta = dc.expected_delivery_date ? new Date(dc.expected_delivery_date).toLocaleDateString('en-IN',{day:'numeric',month:'short'}) : '—';
  return `<div style="background:var(--surface);border-radius:12px;box-shadow:0 2px 8px rgba(0,0,0,.1);border:1px solid ${overdue?'var(--danger)':'var(--border)'};overflow:hidden">
    <!-- Card header -->
    <div style="padding:14px 16px;background:${overdue?'var(--danger-bg)':'var(--surface-2)'};border-bottom:1px solid ${overdue?'var(--red-soft-bg)':'var(--border)'};display:flex;justify-content:space-between;align-items:center">
      <div>
        <span style="font-weight:800;font-size:.92rem;color:var(--navy)">DC ${dc.dc_number||dc.id}</span>
        ${overdue ? '<span style="margin-left:8px;background:var(--danger);color:#fff;font-size:.65rem;font-weight:700;padding:2px 7px;border-radius:10px;text-transform:uppercase">Overdue</span>' : ''}
      </div>
      <span style="font-size:.8rem;font-weight:600;color:#0369a1;background:#e0f2fe;padding:3px 10px;border-radius:20px">In Transit</span>
    </div>
    <!-- Card body -->
    <div style="padding:14px 16px">
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px;font-size:.82rem">
        <div><span class="u-muted">Client</span><br><b>${dc.client_name||'—'}</b></div>
        <div><span class="u-muted">Order</span><br><b>${dc.order_id}</b></div>
        <div><span class="u-muted">Vehicle</span><br><b>${dc.vehicle_no||'—'}</b></div>
        <div><span class="u-muted">ETA</span><br><b style="color:${overdue?'var(--danger)':'inherit'}">${eta}</b></div>
      </div>
      ${_dcDestination(dc)}
      <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;background:var(--border-light,#f1f5f9);border-radius:8px;margin-bottom:12px;font-size:.82rem">
        <span class="u-muted">Items to deliver</span>
        <span style="font-weight:700;font-size:1rem;color:var(--navy)">${dc.total_qty||'?'}</span>
      </div>
      <!-- Action buttons -->
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-primary" style="flex:1;min-width:140px" ${dataAct('execMarkDelivered', dc.id)}>✓ Mark Delivered</button>
        <button class="btn btn-secondary" style="flex:0 0 auto" ${dataAct('viewDCItems', dc.id)} title="View items">📋</button>
        <button class="btn btn-secondary" style="flex:0 0 auto;color:var(--danger)" ${dataAct('returnDCModal', dc.id)} title="Return DC">↩</button>
      </div>
    </div>
  </div>`;
}

async function execMarkDelivered(dcId) {
  const items = await api('/delivery-challans/' + dcId + '/items');
  if (!items) return;
  if (!items.length) {
    const res = await api('/delivery-challans/' + dcId + '/deliver', { method:'POST', body: JSON.stringify({}) });
    if (res) { showToast('DC ' + dcId + ' marked as delivered'); navigate('dashboard'); }
    return;
  }
  APP._voiceNote = null;
  const capped = items.some(it => it.order_remaining != null && it.order_remaining < it.qty_ordered);
  openModal('Confirm Delivery — ' + dcId, `
    <p style="color:var(--text-muted);margin-bottom:12px">Enter actual qty delivered. You cannot deliver more than what is still outstanding on the order — if less, a follow-up DC is created for the balance.</p>
    <table class="table" style="margin-bottom:16px">
      <thead><tr><th>Item</th><th class="u-center">Dispatched</th><th class="u-center">Outstanding</th><th class="u-center">Delivered</th></tr></thead>
      <tbody>${items.map(it => {
        const maxDeliver = it.order_remaining != null ? it.order_remaining : it.qty_ordered;
        return `<tr>
        <td>${it.item_name||it.sku}</td>
        <td class="u-empty">${it.qty_ordered}</td>
        <td style="text-align:center;font-weight:600${maxDeliver<it.qty_ordered?';color:var(--warning)':''}">${maxDeliver}</td>
        <td class="u-center"><input type="number" data-sku="${it.sku}" value="${maxDeliver}" min="0" max="${maxDeliver}" ${dataInputEl('clampMax', maxDeliver)} style="width:70px;padding:4px 8px;border:1px solid var(--border);border-radius:6px;text-align:center"></td>
      </tr>`;}).join('')}
      </tbody>
    </table>
    ${capped?'<div style="font-size:.76rem;color:var(--amber-text);background:var(--warning-bg);border:1px solid #fde68a;border-radius:8px;padding:8px 12px;margin-bottom:12px">⚠️ Some items already had quantity delivered on earlier DCs — the deliverable amount is capped to the order balance.</div>':''}
    <div style="background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:12px 14px">
      <div style="font-weight:700;font-size:.82rem;color:var(--navy);margin-bottom:8px">🎙 Voice Message <span style="font-weight:400;color:var(--text-muted)">(optional — delivery note for the office)</span></div>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <button type="button" id="voice-rec-btn" class="btn btn-secondary btn-sm" ${dataAct('toggleVoiceRecording')}>● Record</button>
        <span id="voice-rec-status" style="font-size:.76rem;color:var(--text-muted)">Not recorded</span>
        <audio id="voice-preview" controls style="display:none;height:32px;max-width:220px"></audio>
        <button type="button" id="voice-del-btn" class="btn btn-secondary btn-sm" style="display:none;color:var(--danger)" ${dataAct('discardVoiceNote')}>✕</button>
      </div>
    </div>`,
    `<button class="btn btn-secondary" ${dataAct('stopVoiceAndClose')}>Cancel</button>
     <button class="btn btn-primary" ${dataAct('confirmExecDelivery', dcId)}>Confirm Delivery</button>`
  );
}

/* ── Voice note recording (MediaRecorder) ── */
async function toggleVoiceRecording() {
  const btn = document.getElementById('voice-rec-btn');
  const status = document.getElementById('voice-rec-status');
  if (APP._voiceRecorder && APP._voiceRecorder.state === 'recording') { APP._voiceRecorder.stop(); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const rec = new MediaRecorder(stream);
    const chunks = [];
    rec.ondataavailable = e => chunks.push(e.data);
    rec.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
      if (blob.size > 2 * 1024 * 1024) { showToast('Voice note too long — keep it under ~60 seconds', 'error'); discardVoiceNote(); return; }
      const reader = new FileReader();
      reader.onload = () => {
        APP._voiceNote = { content_b64: String(reader.result).split(',')[1], mime_type: blob.type, file_size: blob.size };
        const audio = document.getElementById('voice-preview');
        if (audio) { audio.src = URL.createObjectURL(blob); audio.style.display = ''; }
        const del = document.getElementById('voice-del-btn'); if (del) del.style.display = '';
        if (status) status.textContent = `Recorded (${Math.round(blob.size/1024)} KB)`;
        if (btn) { btn.textContent = '● Re-record'; btn.style.color = ''; }
      };
      reader.readAsDataURL(blob);
    };
    rec.start();
    APP._voiceRecorder = rec;
    if (btn) { btn.textContent = '⏹ Stop'; btn.style.color = 'var(--danger)'; }
    if (status) status.textContent = 'Recording… tap Stop when done';
  } catch (e) {
    showToast('Microphone access denied or unavailable', 'error');
  }
}

function stopVoiceIfRecording() {
  if (APP._voiceRecorder && APP._voiceRecorder.state === 'recording') { try { APP._voiceRecorder.stop(); } catch(_){} }
}

function discardVoiceNote() {
  APP._voiceNote = null;
  const audio = document.getElementById('voice-preview'); if (audio) { audio.src=''; audio.style.display='none'; }
  const del = document.getElementById('voice-del-btn'); if (del) del.style.display='none';
  const status = document.getElementById('voice-rec-status'); if (status) status.textContent = 'Not recorded';
  const btn = document.getElementById('voice-rec-btn'); if (btn) btn.textContent = '● Record';
}

async function confirmExecDelivery(dcId) {
  stopVoiceIfRecording();
  const inputs = document.querySelectorAll('#modal-body input[data-sku]');
  const items = Array.from(inputs).map(inp => ({ sku: inp.dataset.sku, qty_delivered: parseInt(inp.value)||0 }));
  const res = await api('/delivery-challans/' + dcId + '/deliver', { method:'POST', body: JSON.stringify({ items }) });
  if (res) {
    if (APP._voiceNote) {
      await api(`/delivery-challans/${dcId}/voice/upload`, { method:'POST', body: JSON.stringify({
        filename: `voice-note-${dcId}.webm`, ...APP._voiceNote,
      })}).catch(()=>null);
      APP._voiceNote = null;
    }
    closeModal();
    const msg = res.partial ? 'Partial delivery recorded — follow-up DC created' : 'DC ' + dcId + ' fully delivered' + (res.order_closed ? ' — order closed' : '');
    showToast(msg);
    navigate('dashboard');
  }
}

/* ============================================================
   CLIENTS
   ============================================================ */
// ---- Client account: ship-to locations + rename (super admin / ops) ----------
const _clSuper = () => APP.user?.role === 'super_admin';
async function clientLocations(id) {
  openModal('Sites', `<div class="loading-state"><div class="spinner"></div><p>Loading sites…</p></div>`, `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`);
  const [d, ov] = await Promise.all([
    api('/clients/' + id + '/locations').catch(() => null),
    api('/clients/' + id + '/sites-overview').catch(() => null),
  ]);
  if (!d || d.error) { openModal('Sites', `<div class="u-muted">${h((d && d.error) || 'Could not load sites.')}</div>`, `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`); return; }
  APP._clLoc = { id, data: d };
  // R3: per-site live metrics keyed by site id (open orders, awaiting approval, spend MTD, # users).
  const ovBy = {}; (ov && ov.sites || []).forEach(s => { ovBy[s.id] = s; });
  const money = (n) => '₹' + Math.round(Number(n || 0)).toLocaleString('en-IN');
  // R2 Slice 2: approver <select> options from the client's members (blank = none).
  const apOpts = (sel) => '<option value="">— none —</option>' + (d.members || []).map(m =>
    `<option value="${h(m.id)}" ${m.id === sel ? 'selected' : ''}>${h(m.name || m.id)}${m.role ? ' · ' + h((typeof ROLES !== 'undefined' && ROLES[m.role] && ROLES[m.role].label) || m.role) : ''}</option>`).join('');
  const rows = (d.locations || []).map(l => { const m = ovBy[l.id] || {}; return `<tr>
    <td><input type="text" id="cl-nm-${l.id}" value="${h(l.display_name || '')}" style="width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px"></td>
    <td><input type="text" id="cl-sc-${l.id}" value="${h(l.site_code || '')}" maxlength="12" placeholder="e.g. HYD" style="width:74px;padding:6px 8px;border:1px solid var(--border);border-radius:6px;text-transform:uppercase"></td>
    <td><input type="text" id="cl-ct-${l.id}" value="${h(l.city || '')}" placeholder="City" style="width:110px;padding:6px 8px;border:1px solid var(--border);border-radius:6px"></td>
    <td><input type="text" id="cl-ad-${l.id}" value="${h(l.shipping_address || '')}" style="width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px"></td>
    <td><select id="cl-ap-${l.id}" style="min-width:140px;padding:6px 8px;border:1px solid var(--border);border-radius:6px">${apOpts(l.approver_user_id || '')}</select></td>
    <td style="text-align:center;white-space:nowrap">
      <button class="btn btn-secondary btn-sm" ${dataAct('siteUsers', l.id, (l.display_name||''))} title="Assign which users may order to / see this site">${Number(m.users||0)} 👤</button>
      ${_clSuper() ? `<button class="btn btn-secondary btn-sm" ${dataAct('sitePrices', l.id, (l.display_name||''))} title="Set site-specific prices for this site" style="margin-left:4px">₹</button>` : ''}
      ${_clSuper() ? `<button class="btn btn-secondary btn-sm" ${dataAct('siteCatalog', l.id, (l.display_name||''))} title="Choose which catalogue items this site can order" style="margin-left:4px">🗂</button>` : ''}
      ${_clSuper() ? `<button class="btn btn-secondary btn-sm" ${dataAct('siteBilling', l.id, (l.display_name||''))} title="Billing entity & mode for this client / site" style="margin-left:4px">🧾</button>` : ''}
    </td>
    <td style="text-align:center"><input type="radio" name="cl-def" ${Number(l.is_default) === 1 ? 'checked' : ''} ${dataAct('clientLocDefault', id, l.id)}></td>
    <td><div style="display:flex;gap:5px;flex-wrap:wrap"><button class="btn btn-secondary btn-sm" ${dataAct('clientLocSave', id, l.id)}>Save</button>${_clSuper() && Number(l.is_default) !== 1 ? `<button class="btn btn-danger btn-sm" title="Remove this site (refused if any orders are tagged to it)" ${dataAct('clientLocRemove', id, l.id, (l.display_name||''))}>Remove</button>` : ''}</div></td>
  </tr>`; }).join('');
  const t = (ov && ov.totals) || {};
  const overviewStrip = ov && !ov.error ? `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;margin-bottom:12px">
      <div style="padding:8px 10px;background:var(--bg);border:1px solid var(--border);border-radius:8px"><div style="font-size:.7rem;color:var(--text-muted)">Sites</div><div style="font-weight:800;font-size:1.1rem">${Number(t.sites||0)}</div></div>
      <div style="padding:8px 10px;background:var(--bg);border:1px solid var(--border);border-radius:8px"><div style="font-size:.7rem;color:var(--text-muted)">Open orders</div><div style="font-weight:800;font-size:1.1rem">${Number(t.open_orders||0)}</div></div>
      <div style="padding:8px 10px;background:var(--bg);border:1px solid var(--border);border-radius:8px"><div style="font-size:.7rem;color:var(--text-muted)">Awaiting approval</div><div style="font-weight:800;font-size:1.1rem">${Number(t.awaiting_approval||0)}</div></div>
      <div style="padding:8px 10px;background:var(--bg);border:1px solid var(--border);border-radius:8px"><div style="font-size:.7rem;color:var(--text-muted)">Spend this month</div><div style="font-weight:800;font-size:1.1rem">${money(t.spend_mtd)}</div></div>
    </div>` : '';
  const body = `
    <div style="background:var(--surface-2,#f5f8fb);border:1px solid var(--border);border-radius:8px;padding:10px 12px;margin-bottom:12px">
      <div style="font-weight:800;color:var(--navy)">${h(d.display_name || d.name || d.account_label || '')}${d.display_name && d.name && d.display_name !== d.name ? ` <span class="u-muted" style="font-weight:600;font-size:.78rem">· ${h(d.name)}</span>` : ''}</div>
      <div style="font-size:.78rem;color:var(--text-muted);margin-top:3px">Billing (shared): ${h(d.billing_address || '—')}${d.gstin ? ' · GSTIN ' + h(d.gstin) : ''}</div>
      <div style="display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap">
        <label style="font-size:.76rem;color:var(--text-muted)">Display name</label>
        <input type="text" id="cl-display" value="${h(d.display_name || '')}" placeholder="${h(d.name || '')}" style="padding:6px 8px;border:1px solid var(--border);border-radius:6px">
        <button class="btn btn-secondary btn-sm" ${dataAct('clientSaveDisplay', id)}>Save</button>
        ${_clSuper() ? `<span style="flex:1"></span><button class="btn btn-secondary btn-sm" ${dataAct('clientOrdersAudit', id)} title="See where this client's orders are tagged vs its sites">🔎 Orders audit</button><button class="btn btn-secondary btn-sm" ${dataAct('siteAccessReview', id)} title="See which users can view which sites' orders">👁 Site access</button><button class="btn btn-secondary btn-sm" ${dataAct('accessConfig', id)} title="Set each user's role and the sites they're assigned to">⚙ Access config</button><button class="btn btn-sm" style="background:#fff7ed;color:#9a3412;border:1px solid #fed7aa" ${dataAct('clientRenameModal', id, (d.name||''))}>✎ Rename client</button>` : ''}
      </div>
    </div>
    ${overviewStrip}
    <div style="overflow-x:auto"><table class="table" style="font-size:.84rem;margin:0">
      <thead><tr><th>Site</th><th>Code</th><th>City</th><th>Shipping address</th><th>Approver</th><th style="text-align:center">Users / Prices</th><th style="text-align:center">Default</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    <div style="font-size:.72rem;color:var(--text-muted);margin-top:8px">Set each site's <b>Approver</b> in its row (then Save). Click a site's <b>Users</b> button to choose which client users may order to / see that site. These limits take effect when Multi-Site R2 is on.</div>
    <div style="border:1px dashed var(--border);border-radius:8px;padding:10px 12px;margin-top:12px">
      <div style="font-weight:700;font-size:.82rem;margin-bottom:6px">Add site</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <input type="text" id="cl-new-nm" placeholder="Site name (e.g. Manyata EGL)" style="flex:1;min-width:140px;padding:7px 9px;border:1px solid var(--border);border-radius:6px">
        <input type="text" id="cl-new-sc" placeholder="Code" maxlength="12" style="width:80px;padding:7px 9px;border:1px solid var(--border);border-radius:6px;text-transform:uppercase">
        <input type="text" id="cl-new-ct" placeholder="City" style="width:120px;padding:7px 9px;border:1px solid var(--border);border-radius:6px">
        <input type="text" id="cl-new-ad" placeholder="Shipping address" style="flex:2;min-width:160px;padding:7px 9px;border:1px solid var(--border);border-radius:6px">
        <button class="btn btn-primary btn-sm" ${dataAct('clientLocAdd', id)}>Add</button>
      </div>
      <div style="font-size:.72rem;color:var(--text-muted);margin-top:6px">A short code is auto-derived from the name if you leave it blank (e.g. “Manyata EGL” → MAN).</div>
    </div>`;
  openModal('Sites — ' + h(d.display_name || d.name || ''), body, `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`);
}
async function clientSaveDisplay(id) {
  const v = (document.getElementById('cl-display') || {}).value || '';
  const r = await api('/clients/' + id, { method: 'PATCH', body: JSON.stringify({ display_name: v }) }).catch(() => null);
  showToast(r && !r.error ? 'Display name saved' : 'Save failed', r && !r.error ? 'success' : 'error');
}
// Read-only diagnostic: where are this client's orders tagged (orders.location_id) vs its
// current sites? Explains a "0 orders" site — untagged, old/inactive location, or another client.
async function clientOrdersAudit(id) {
  openModal('Orders by site — audit', `<div class="loading-state"><div class="spinner"></div><p>Checking order tagging…</p></div>`, `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`);
  const r = await api('/clients/' + id + '/orders-site-audit').catch(() => null);
  if (!r || r.error) { openModal('Orders by site — audit', `<div class="u-muted">${h((r && r.error) || 'Could not load the audit.')}</div>`, `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`); return; }
  APP._ordAudit = { clientId: id, sites: r.current_sites || [] };
  const kindTag = (k) => ({ ok: '#0C8E6D', untagged: '#c23b3b', missing: '#c23b3b', other_client: '#b45309', inactive: '#b45309' }[k] || 'var(--text-muted)');
  const siteOpts = (r.current_sites || []).map(s => `<option value="${h(s.id)}">${h(s.display_name)}${s.site_code ? ' (' + h(s.site_code) + ')' : ''}</option>`).join('');
  const roll = (r.rollup || []).map((b, i) => {
    const fromKey = b.location_id ? b.location_id : '__untagged__';
    const retag = (b.kind !== 'ok' && b.kind !== 'other_client' && siteOpts)
      ? `<div style="display:flex;gap:6px;align-items:center;margin-top:5px">
           <select id="retag-sel-${i}" style="padding:4px 6px;border:1px solid var(--border);border-radius:6px;font-size:.78rem">${siteOpts}</select>
           <button class="btn btn-primary btn-sm" style="font-size:.7rem;padding:3px 8px" ${dataAct('retagOrdersBucket', h(fromKey), 'retag-sel-' + i)}>Re-tag these →</button>
         </div>` : '';
    return `<tr>
      <td style="padding:6px 8px"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${kindTag(b.kind)};margin-right:6px"></span>${h(b.label)}${retag}</td>
      <td style="padding:6px 8px;text-align:right;font-weight:700;vertical-align:top">${Number(b.count).toLocaleString('en-IN')}</td>
    </tr>`;
  }).join('') || `<tr><td colspan="2" style="padding:10px;text-align:center;color:var(--text-muted)">This client has no orders.</td></tr>`;
  const sites = (r.current_sites || []).map(s => `${h(s.display_name)}${s.site_code ? ' (' + h(s.site_code) + ')' : ''}`).join(' · ') || '—';
  const anyBad = (r.rollup || []).some(b => b.kind !== 'ok');
  openModal('Orders by site — audit · ' + h(r.client?.display_name || r.client?.name || ''),
    `<div style="font-size:.82rem;color:var(--text-muted);margin-bottom:10px">${r.order_count} order${r.order_count === 1 ? '' : 's'} for this client, grouped by the site each is tagged to (<code>orders.location_id</code>). A red/amber dot means the order won't appear under any current site tile. Pick a site and <b>Re-tag these →</b> to move a bucket's orders onto one of this client's sites.</div>
     <div style="overflow:auto;max-height:340px;border:1px solid var(--border);border-radius:8px;margin-bottom:10px"><table style="width:100%;border-collapse:collapse;font-size:.84rem"><thead><tr style="text-align:left;color:var(--text-muted);font-size:.72rem"><th style="padding:6px 8px">Tagged site</th><th style="padding:6px 8px;text-align:right">Orders</th></tr></thead><tbody>${roll}</tbody></table></div>
     <div style="font-size:.76rem;color:var(--text-muted)"><b>Current active sites:</b> ${sites}</div>
     ${anyBad ? `<div class="alert alert-warning" style="font-size:.8rem;margin-top:10px">Re-tagging only moves orders between <b>this client's</b> sites — it never changes which client an order belongs to. An “another client” bucket can't be re-tagged here.</div>` : `<div style="font-size:.8rem;color:var(--success-strong,#0C8E6D);margin-top:10px">✓ Every order is tagged to a current, active site of this client.</div>`}`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`);
}
// Read-only: who can see which sites' orders for this client. Shows each active user's role,
// whether it's site-restricted, their assigned sites, and effective visibility given the
// tenant-wide Multi-Site R2 flag — the picture to decide before isolating order visibility.
async function siteAccessReview(id) {
  openModal('Site access review', `<div class="loading-state"><div class="spinner"></div><p>Checking who sees what…</p></div>`, `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`);
  const r = await api('/clients/' + id + '/site-access-review').catch(() => null);
  if (!r || r.error) { openModal('Site access review', `<div class="u-muted">${h((r && r.error) || 'Could not load the review.')}</div>`, `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`); return; }
  const roleLabel = (role) => (typeof ROLES !== 'undefined' && ROLES[role] && ROLES[role].label) || role;
  const seesBadge = (s) => s === 'all'
    ? `<span class="badge" style="background:#eef2f6;color:#475569;font-size:.68rem">All sites</span>`
    : s === 'assigned'
      ? `<span class="badge" style="background:#e7f6ef;color:#0C8E6D;font-size:.68rem">Assigned only</span>`
      : `<span class="badge" style="background:#fdeaea;color:#c23b3b;font-size:.68rem">Nothing</span>`;
  const rows = (r.users || []).map(u => `<tr>
      <td style="padding:6px 8px"><b>${h(u.name || u.id)}</b></td>
      <td style="padding:6px 8px">${h(roleLabel(u.role))}${u.restricted ? '' : ' <span class="u-muted" style="font-size:.68rem">· sees all by role</span>'}</td>
      <td style="padding:6px 8px">${seesBadge(u.sees)}</td>
      <td style="padding:6px 8px;font-size:.78rem;color:var(--text-muted)">${(u.assigned_site_labels || []).map(h).join(', ') || (u.restricted ? '<span style="color:#c23b3b">— none assigned —</span>' : '—')}</td>
    </tr>`).join('') || `<tr><td colspan="4" style="padding:10px;text-align:center;color:var(--text-muted)">This client has no active users.</td></tr>`;
  const scopedList = (r.scoped_roles || []).map(roleLabel).join(', ') || 'none';
  const scopableList = (r.scopable_roles || []).map(roleLabel).join(', ');
  const flagLine = r.r2_enabled
    ? `<span style="color:var(--success-strong,#0C8E6D);font-weight:600">Site scoping is ON</span> — these roles are limited to their assigned site(s): <b>${h(scopedList)}</b>.`
    : `<span style="color:#b45309;font-weight:600">Site scoping is OFF</span> — every user currently sees all of this client's orders, whatever their site assignment.`;
  openModal('Site access review · ' + h(r.client?.display_name || r.client?.name || ''),
    `<div style="font-size:.82rem;color:var(--text-muted);margin-bottom:10px">${flagLine} Client Admins and internal roles always see every site. Roles that can be scoped: <b>${h(scopableList)}</b> — choose which, and turn scoping on, in <b>Settings → Site Visibility</b>.</div>
     <div style="overflow:auto;max-height:360px;border:1px solid var(--border);border-radius:8px"><table style="width:100%;border-collapse:collapse;font-size:.84rem"><thead><tr style="text-align:left;color:var(--text-muted);font-size:.72rem"><th style="padding:6px 8px">User</th><th style="padding:6px 8px">Role</th><th style="padding:6px 8px">Sees</th><th style="padding:6px 8px">Assigned sites</th></tr></thead><tbody>${rows}</tbody></table></div>
     <div style="font-size:.76rem;color:var(--text-muted);margin-top:10px">To scope a user to one site: (1) set their role to a scopable one, (2) assign the site via the 👤 button on the site's row, (3) in <b>Settings → Site Visibility</b> tick their role and turn scoping on. A scoped user with no assignment sees nothing, so assign first.</div>`,
    `<button class="btn btn-secondary" ${dataAct('clientLocations', id)}>← Back to sites</button><button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`);
}
// Per-client Access Configuration console: set each user's role + assigned sites in one place.
// Client Admin is always all-sites (sites disabled); a site-scoped role needs >=1 site; the
// client must keep >=1 Client Admin. Super admin only (the Save is step-up + audited server-side).
async function accessConfig(id) {
  openModal('Access configuration', `<div class="loading-state"><div class="spinner"></div><p>Loading users & sites…</p></div>`, `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`);
  const r = await api('/clients/' + id + '/access-config').catch(() => null);
  if (!r || r.error) { openModal('Access configuration', `<div class="u-muted">${h((r && r.error) || 'Could not load.')}</div>`, `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`); return; }
  APP._accessCfg = { clientId: id, sites: r.sites || [], scoped: r.scoped_roles || [], scopable: r.scopable_roles || [], users: r.users || [], roles: r.client_roles || [] };
  const roleLabel = (role) => (typeof ROLES !== 'undefined' && ROLES[role] && ROLES[role].label) || role;
  const sites = r.sites || [];
  const siteName = (s) => `${h(s.display_name || s.id)}${s.site_code ? ' (' + h(s.site_code) + ')' : ''}`;
  const rows = (r.users || []).map(u => {
    const scopable = (r.scopable_roles || []).includes(u.role);
    const roleOpts = (r.client_roles || []).map(role => `<option value="${h(role)}" ${role === u.role ? 'selected' : ''}>${h(roleLabel(role))}</option>`).join('');
    const checks = sites.map(s => `<label style="display:inline-flex;align-items:center;gap:4px;font-size:.78rem;margin:0 8px 4px 0;font-weight:400">
        <input type="checkbox" class="ac-site" data-uid="${h(u.id)}" value="${h(s.id)}" ${(u.site_ids || []).includes(s.id) ? 'checked' : ''} ${scopable ? '' : 'disabled'}> ${siteName(s)}</label>`).join('') || '<span class="u-muted" style="font-size:.76rem">No sites yet</span>';
    return `<tr style="border-top:1px solid var(--border)">
      <td style="padding:8px;vertical-align:top"><b>${h(u.name || u.id)}</b></td>
      <td style="padding:8px;vertical-align:top"><select id="ac-role-${h(u.id)}" onchange="window.accessCfgRoleChanged && window.accessCfgRoleChanged('${h(u.id)}')" style="padding:5px 7px;border:1px solid var(--border);border-radius:6px;font-size:.82rem">${roleOpts}</select></td>
      <td style="padding:8px;vertical-align:top">
        <div id="ac-sites-${h(u.id)}">${checks}</div>
        <div id="ac-note-${h(u.id)}" class="u-muted" style="font-size:.74rem;${scopable ? 'display:none' : ''}">✓ Sees all sites (role not site-scoped)</div>
      </td>
    </tr>`;
  }).join('') || '<tr><td colspan="3" style="padding:12px;text-align:center;color:var(--text-muted)">This client has no active users.</td></tr>';
  const policyLine = r.r2_enabled
    ? `<span style="color:var(--success-strong,#0C8E6D);font-weight:600">Scoping ON</span> — scoped roles: <b>${h((r.scoped_roles || []).map(roleLabel).join(', ') || 'none')}</b>.`
    : `<span style="color:#b45309;font-weight:600">Scoping OFF</span> — site limits are saved but not enforced until you turn scoping on (Settings → Site Visibility).`;
  openModal('Access configuration · ' + h(r.client?.display_name || r.client?.name || ''),
    `<div style="font-size:.82rem;color:var(--text-muted);margin-bottom:10px">${policyLine} <b>Client Admin</b> always sees every site. A site-scoped role needs at least one site. The client must keep at least one Client Admin.</div>
     <div style="overflow:auto;max-height:400px;border:1px solid var(--border);border-radius:8px"><table style="width:100%;border-collapse:collapse;font-size:.85rem"><thead><tr style="text-align:left;color:var(--text-muted);font-size:.72rem"><th style="padding:8px">User</th><th style="padding:8px">Role</th><th style="padding:8px">Assigned sites</th></tr></thead><tbody>${rows}</tbody></table></div>`,
    `<button class="btn btn-secondary" ${dataAct('clientLocations', id)}>← Back to sites</button><button class="btn btn-primary" ${dataAct('accessConfigSave', id)}>Save configuration</button>`);
}
// Enable/disable a row's site checkboxes when its role changes (scopable roles only).
function accessCfgRoleChanged(uid) {
  const cfg = APP._accessCfg; if (!cfg) return;
  const sel = document.getElementById('ac-role-' + uid); if (!sel) return;
  const scopable = (cfg.scopable || []).includes(sel.value);
  document.querySelectorAll('.ac-site[data-uid="' + uid + '"]').forEach(c => { c.disabled = !scopable; });
  const note = document.getElementById('ac-note-' + uid);
  if (note) note.style.display = scopable ? 'none' : '';
}
async function accessConfigSave(id) {
  const cfg = APP._accessCfg; if (!cfg) return;
  const users = (cfg.users || []).map(u => {
    const role = (document.getElementById('ac-role-' + u.id) || {}).value || u.role;
    const scopable = (cfg.scopable || []).includes(role);
    const site_ids = scopable ? Array.from(document.querySelectorAll('.ac-site[data-uid="' + u.id + '"]:checked')).map(c => c.value) : [];
    return { user_id: u.id, role, site_ids };
  });
  // Client-side mirrors of the server guards, for an instant, friendly message.
  if (!users.some(u => u.role === 'client_admin')) { showToast('Keep at least one Client Admin for this client.', 'error'); return; }
  const scoped = cfg.scoped || [];
  const missing = users.find(u => scoped.includes(u.role) && u.site_ids.length === 0);
  if (missing) { const nm = (cfg.users.find(x => x.id === missing.user_id) || {}).name || missing.user_id; showToast(`${nm} is a site-scoped role — assign at least one site.`, 'error'); return; }
  const res = await api('/clients/' + id + '/access-config', { method: 'PUT', body: JSON.stringify({ users }) }).catch(() => null);
  if (res && res.ok) { showToast(`Saved access for ${res.updated} user${res.updated === 1 ? '' : 's'}`, 'success'); accessConfig(id); }
  else if (res !== null) showToast((res && res.error) || 'Could not save', 'error');
}
async function retagOrdersBucket(fromKey, selId) {
  const a = APP._ordAudit; if (!a) return;
  const to = (document.getElementById(selId) || {}).value || '';
  if (!to) { showToast('Pick a destination site', 'error'); return; }
  const r = await api('/clients/' + a.clientId + '/retag-orders', { method: 'POST', body: JSON.stringify({ from: fromKey, to }) }).catch(() => null);
  if (r && r.ok) { showToast(`Re-tagged ${r.moved} order${r.moved === 1 ? '' : 's'}`); clientOrdersAudit(a.clientId); }
  else showToast((r && r.error) || 'Re-tag failed', 'error');
}
async function clientLocSave(id, locId) {
  const display_name = (document.getElementById('cl-nm-' + locId) || {}).value || '';
  const shipping_address = (document.getElementById('cl-ad-' + locId) || {}).value || '';
  const site_code = ((document.getElementById('cl-sc-' + locId) || {}).value || '').trim().toUpperCase();
  const city = ((document.getElementById('cl-ct-' + locId) || {}).value || '').trim();
  const r = await api('/clients/' + id + '/locations/' + locId, { method: 'PATCH', body: JSON.stringify({ display_name, shipping_address, site_code, city }) }).catch(() => null);
  // R2 Slice 2: sync this site's approver too (the picker lives on the same row).
  const apEl = document.getElementById('cl-ap-' + locId);
  let apOk = true;
  if (apEl) {
    const ar = await api('/sites/' + locId + '/approver', { method: 'PUT', body: JSON.stringify({ approver_user_id: apEl.value || '' }) }).catch(() => null);
    apOk = !!(ar && !ar.error);
  }
  const ok = r && !r.error && apOk;
  showToast(ok ? 'Site saved' : (r && r.error) || 'Save failed', ok ? 'success' : 'error');
}
async function clientLocDefault(id, locId) {
  const r = await api('/clients/' + id + '/locations/' + locId, { method: 'PATCH', body: JSON.stringify({ is_default: true }) }).catch(() => null);
  if (r && !r.error) showToast('Default updated'); else { showToast('Failed', 'error'); clientLocations(id); }
}
async function clientLocAdd(id) {
  const display_name = (document.getElementById('cl-new-nm') || {}).value || '';
  const shipping_address = (document.getElementById('cl-new-ad') || {}).value || '';
  const site_code = ((document.getElementById('cl-new-sc') || {}).value || '').trim().toUpperCase();
  const city = ((document.getElementById('cl-new-ct') || {}).value || '').trim();
  if (!display_name.trim()) { showToast('Site name required', 'error'); return; }
  const r = await api('/clients/' + id + '/locations', { method: 'POST', body: JSON.stringify({ display_name, shipping_address, site_code, city }) }).catch(() => null);
  if (r && !r.error) { showToast('Site added'); clientLocations(id); } else showToast((r && r.error) || 'Add failed', 'error');
}
// Remove (deactivate) a site. Refused server-side if ANY order is tagged to it (re-tag first
// via the Orders audit) or if it's the client's default. On success its user/approver links
// are cleared too.
async function clientLocRemove(id, locId, name) {
  if (!confirm(`Remove site "${name || locId}"? It's refused if any orders are still tagged to it. This also clears its user and approver assignments.`)) return;
  const r = await api('/clients/' + id + '/locations/' + locId + '/remove', { method: 'POST', body: '{}' }).catch(() => null);
  if (r && r.ok) { showToast('Site removed'); clientLocations(id); }
  else showToast((r && r.error) || 'Could not remove the site', 'error');
}

// R3: assign which client users may order to / see one site (the site→users inverse of the
// per-user Site access list). Only client users and site admins are assignable; admins/
// approvers always see all sites. Takes effect when Multi-Site R2 is on.
async function siteUsers(siteId, siteName) {
  const clientId = (APP._clLoc || {}).id;
  openModal('Site users — ' + h(siteName || ''), `<div class="loading-state"><div class="spinner"></div><p>Loading users…</p></div>`, `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`);
  const r = await api('/sites/' + siteId + '/users').catch(() => null);
  if (!r || r.error) { openModal('Site users', `<div class="u-muted">${h((r && r.error) || 'Could not load users.')}</div>`, `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`); return; }
  const assigned = new Set(r.assigned_user_ids || []);
  const members = r.members || [];
  const list = members.length ? members.map(m => `<label style="display:flex;gap:9px;align-items:center;padding:7px 9px;border:1px solid var(--border);border-radius:8px;font-size:.86rem">
      <input type="checkbox" class="su-pick" value="${h(m.id)}" ${assigned.has(m.id) ? 'checked' : ''}>
      <span>${h(m.name || m.id)}<span style="color:var(--text-muted);font-size:.76rem"> · ${h(m.email || '')}${m.role ? ' · ' + h((typeof ROLES !== 'undefined' && ROLES[m.role] && ROLES[m.role].label) || m.role) : ''}</span></span>
    </label>`).join('')
    : `<div class="u-muted" style="font-size:.84rem">This client has no client-user or site-admin accounts to assign yet. Create them in Settings → Users (admins and approvers always see all sites).</div>`;
  openModal('Site users — ' + h(siteName || ''),
    `<div style="font-size:.78rem;color:var(--text-muted);margin-bottom:10px">Tick the client users who may order to / see this site. (Client Admins and Approvers always see every site.)</div>
     <div style="display:grid;gap:7px;max-height:320px;overflow:auto">${list}</div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     ${members.length ? `<button class="btn btn-primary" ${dataAct('siteUsersSave', siteId, clientId)}>Save</button>` : ''}`);
}
async function siteUsersSave(siteId, clientId) {
  const user_ids = [...document.querySelectorAll('.su-pick:checked')].map(c => c.value);
  const r = await api('/sites/' + siteId + '/users', { method: 'PUT', body: JSON.stringify({ user_ids }) }).catch(() => null);
  if (r && !r.error) { showToast('Site users updated'); if (clientId) clientLocations(clientId); else closeModal(); }
  else showToast((r && r.error) || 'Save failed', 'error');
}

// R4: set site-specific prices. A site price overrides the client price (and the universal
// price) for orders placed to this site on/after its effective date; existing orders never change.
async function sitePrices(siteId, siteName) {
  const clientId = (APP._clLoc || {}).id;
  openModal('Site prices — ' + h(siteName || ''), `<div class="loading-state"><div class="spinner"></div><p>Loading prices…</p></div>`, `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`);
  const [sp, cat] = await Promise.all([
    api('/sites/' + siteId + '/prices').catch(() => null),
    clientId ? api('/clients/' + clientId + '/catalog').catch(() => []) : Promise.resolve([]),
  ]);
  if (!sp || sp.error) { openModal('Site prices', `<div class="u-muted">${h((sp && sp.error) || 'Could not load site prices.')}</div>`, `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`); return; }
  const money = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
  const items = (cat || []).filter(i => i && i.sku);
  const curBySku = {}; (sp.prices || []).forEach(p => { curBySku[p.sku] = p; });
  const skuOpts = items.map(i => `<option value="${h(i.sku)}">${h(i.name || i.sku)} — ${h(i.sku)} (std ${money(i.unit_price)})</option>`).join('');
  const rows = (sp.prices || []).length ? (sp.prices || []).map(p => `<tr>
      <td style="padding:5px 6px">${h(p.name || p.sku)}<div style="font-size:.7rem;color:var(--text-muted)">${h(p.sku)}</div></td>
      <td style="padding:5px 6px;text-align:right;font-weight:700">${money(p.price)}</td>
      <td style="padding:5px 6px;font-size:.76rem;color:var(--text-muted)">from ${h(p.effective_from)}</td>
    </tr>`).join('')
    : `<tr><td colspan="3" style="padding:10px;text-align:center;color:var(--text-muted)">No site prices yet — this site uses the client / universal price.</td></tr>`;
  openModal('Site prices — ' + h(siteName || ''),
    `<div style="font-size:.78rem;color:var(--text-muted);margin-bottom:10px">A site price wins over the client price and the universal price for orders placed to this site. Dated — an existing order keeps the price it was placed at.</div>
     <div style="overflow:auto;max-height:240px;margin-bottom:12px"><table style="width:100%;border-collapse:collapse;font-size:.84rem">
       <thead><tr style="text-align:left;color:var(--text-muted);font-size:.72rem"><th style="padding:5px 6px">Item</th><th style="padding:5px 6px;text-align:right">Site price</th><th style="padding:5px 6px">Effective</th></tr></thead>
       <tbody>${rows}</tbody></table></div>
     <div style="border:1px dashed var(--border);border-radius:8px;padding:10px 12px">
       <div style="font-weight:700;font-size:.82rem;margin-bottom:6px">Set a site price</div>
       <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
         <select id="sp-sku" style="flex:1;min-width:180px;padding:7px 9px;border:1px solid var(--border);border-radius:6px">${skuOpts || '<option value="">No catalogue items</option>'}</select>
         <input type="number" id="sp-price" min="0" step="0.01" placeholder="Price ₹" style="width:110px;padding:7px 9px;border:1px solid var(--border);border-radius:6px">
         <input type="date" id="sp-eff" value="${new Date().toISOString().slice(0,10)}" style="padding:7px 9px;border:1px solid var(--border);border-radius:6px">
         <button class="btn btn-primary btn-sm" ${dataAct('sitePriceSave', siteId, (siteName||''))}>Save</button>
       </div>
     </div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`);
}
async function sitePriceSave(siteId, siteName) {
  const sku = (document.getElementById('sp-sku') || {}).value || '';
  const price = Number((document.getElementById('sp-price') || {}).value);
  const effective_from = (document.getElementById('sp-eff') || {}).value || '';
  if (!sku) { showToast('Pick an item', 'error'); return; }
  if (!isFinite(price) || price < 0) { showToast('Enter a valid price', 'error'); return; }
  const r = await api('/sites/' + siteId + '/prices', { method: 'PUT', body: JSON.stringify({ sku, price, effective_from }) }).catch(() => null);
  if (r && !r.error) { showToast('Site price saved'); sitePrices(siteId, siteName); }
  else showToast((r && r.error) || 'Save failed', 'error');
}

// R4 (remainder): choose which of the client's catalogue items this site can order. Default
// is the whole catalogue; unticking an item excludes it at this site. Enforced server-side at
// browse (for single-site users) and at order time only when the site-catalogue flag is on.
async function siteCatalog(siteId, siteName) {
  openModal('Site catalogue — ' + h(siteName || ''), `<div class="loading-state"><div class="spinner"></div><p>Loading catalogue…</p></div>`, `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`);
  const r = await api('/sites/' + siteId + '/catalog').catch(() => null);
  if (!r || r.error) { openModal('Site catalogue', `<div class="u-muted">${h((r && r.error) || 'Could not load the site catalogue.')}</div>`, `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`); return; }
  const items = (r.catalog || []).filter(i => i && i.sku);
  const exSet = new Set(r.excluded || []);
  const rows = items.length ? items.map(i => `<tr>
      <td style="padding:5px 8px"><label style="display:flex;align-items:center;gap:8px;cursor:pointer"><input type="checkbox" class="sc-item" data-sku="${h(i.sku)}" ${exSet.has(i.sku) ? '' : 'checked'} onchange="window.scUpdateCount&&window.scUpdateCount()"><span>${h(i.name || i.sku)}<span style="font-size:.7rem;color:var(--text-muted)"> · ${h(i.sku)}${i.category ? ' · ' + h(i.category) : ''}</span></span></label></td>
    </tr>`).join('')
    : `<tr><td style="padding:10px;text-align:center;color:var(--text-muted)">This client has no catalogue items yet.</td></tr>`;
  openModal('Site catalogue — ' + h(siteName || ''),
    `<div style="font-size:.78rem;color:var(--text-muted);margin-bottom:8px">Tick the items this site can order. Unticked items are hidden from site-restricted users and refused on orders placed to this site. By default every catalogue item is available.</div>
     <div style="display:flex;gap:8px;margin-bottom:8px"><button class="btn btn-secondary btn-sm" ${dataAct('scToggleAll', '1')}>Select all</button><button class="btn btn-secondary btn-sm" ${dataAct('scToggleAll', '0')}>Clear all</button><span id="sc-count" style="margin-left:auto;font-size:.76rem;color:var(--text-muted)"></span></div>
     <div style="overflow:auto;max-height:320px;border:1px solid var(--border);border-radius:8px"><table style="width:100%;border-collapse:collapse;font-size:.84rem"><tbody>${rows}</tbody></table></div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     <button class="btn btn-primary" ${dataAct('siteCatalogSave', siteId, (siteName||''))}>Save</button>`);
  scUpdateCount();
}
function scToggleAll(on) { document.querySelectorAll('.sc-item').forEach(c => { c.checked = on === '1'; }); scUpdateCount(); }
function scUpdateCount() {
  const all = Array.from(document.querySelectorAll('.sc-item'));
  const on = all.filter(c => c.checked).length;
  const el = document.getElementById('sc-count'); if (el) el.textContent = `${on} of ${all.length} available`;
}
async function siteCatalogSave(siteId, siteName) {
  const excluded = Array.from(document.querySelectorAll('.sc-item')).filter(c => !c.checked).map(c => c.dataset.sku);
  const r = await api('/sites/' + siteId + '/catalog', { method: 'PUT', body: JSON.stringify({ excluded }) }).catch(() => null);
  if (r && !r.error) { showToast('Site catalogue saved'); closeModal(); }
  else showToast((r && r.error) || 'Save failed', 'error');
}

// R5: billing entities + mode for the client, and which entity bills THIS site. One modal,
// opened from a site row, covers the client-level setup and the per-site mapping.
async function siteBilling(siteId, siteName) {
  const clientId = (APP._clLoc || {}).id;
  if (!clientId) { showToast('Open a client first', 'error'); return; }
  openModal('Billing — ' + h(siteName || ''), `<div class="loading-state"><div class="spinner"></div><p>Loading billing setup…</p></div>`, `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`);
  const [be, loc] = await Promise.all([
    api('/clients/' + clientId + '/billing-entities').catch(() => null),
    api('/sites/' + siteId + '/catalog').catch(() => null), // reuse to confirm site + get its id/name
  ]);
  if (!be || be.error) { openModal('Billing', `<div class="u-muted">${h((be && be.error) || 'Could not load billing entities.')}</div>`, `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`); return; }
  APP._siteBilling = { siteId, siteName, clientId };
  const mode = be.billing_mode || 'central';
  const entities = be.entities || [];
  // Which entity this site currently maps to (from client_locations) — read via the sites-overview cache if present, else blank.
  const siteRow = ((APP._clLoc && APP._clLoc.locations) || []).find(l => l.id === siteId) || {};
  const mappedId = siteRow.billing_entity_id || '';
  const entOpts = `<option value="">— use default —</option>` + entities.map(e => `<option value="${h(e.id)}" ${mappedId === e.id ? 'selected' : ''}>${h(e.legal_name)}${Number(e.is_default) === 1 ? ' (default)' : ''}</option>`).join('');
  const entList = entities.length ? entities.map(e => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--border)">
      <div><b>${h(e.legal_name)}</b>${Number(e.is_default) === 1 ? ' <span class="badge badge-muted" style="font-size:.64rem">default</span>' : ''}<div style="font-size:.72rem;color:var(--text-muted)">${h(e.gstin || 'no GSTIN')}${e.zoho_contact_id ? ' · Zoho ' + h(e.zoho_contact_id) : ''}</div></div>
    </div>`).join('') : `<div class="u-muted" style="padding:8px 0">No billing entities yet — add the client's billing company below.</div>`;
  openModal('Billing — ' + h(siteName || ''),
    `<div style="font-size:.8rem;color:var(--text-muted);margin-bottom:10px">A billing entity is the legal company that invoices. <b>Central</b> = one entity bills every site; <b>Separate</b> = each site bills its own. The challan's Bill-To is frozen from here at dispatch.</div>
     <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px">
       <span style="font-weight:700;font-size:.82rem">Billing mode</span>
       <div style="display:inline-flex;border:1px solid var(--border);border-radius:8px;overflow:hidden">
         <button class="btn btn-sm ${mode === 'central' ? 'btn-primary' : 'btn-secondary'}" ${dataAct('setBillingMode', clientId, 'central')} style="border:none;border-radius:0">Central</button>
         <button class="btn btn-sm ${mode === 'separate' ? 'btn-primary' : 'btn-secondary'}" ${dataAct('setBillingMode', clientId, 'separate')} style="border:none;border-radius:0">Separate</button>
       </div>
     </div>
     <div style="border:1px solid var(--border);border-radius:8px;padding:10px 12px;margin-bottom:12px">
       <div style="font-weight:700;font-size:.82rem;margin-bottom:6px">Billing entities</div>
       ${entList}
       <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:10px">
         <input id="be-name" type="text" placeholder="Legal name" style="flex:1;min-width:160px;padding:7px 9px;border:1px solid var(--border);border-radius:6px">
         <input id="be-gstin" type="text" placeholder="GSTIN" style="width:150px;padding:7px 9px;border:1px solid var(--border);border-radius:6px">
         <input id="be-zoho" type="text" placeholder="Zoho contact id" style="width:150px;padding:7px 9px;border:1px solid var(--border);border-radius:6px">
         <button class="btn btn-primary btn-sm" ${dataAct('addBillingEntity', clientId)}>Add</button>
       </div>
       <input id="be-addr" type="text" placeholder="Billing address (optional)" style="width:100%;padding:7px 9px;border:1px solid var(--border);border-radius:6px;margin-top:6px">
     </div>
     <div style="border:1px dashed var(--border);border-radius:8px;padding:10px 12px">
       <div style="font-weight:700;font-size:.82rem;margin-bottom:6px">This site bills to ${mode === 'central' ? '<span class="u-muted">(central — always the default entity)</span>' : ''}</div>
       <div style="display:flex;gap:8px;align-items:center">
         <select id="be-site-map" ${mode === 'central' ? 'disabled' : ''} style="flex:1;padding:7px 9px;border:1px solid var(--border);border-radius:6px">${entOpts}</select>
         <button class="btn btn-primary btn-sm" ${mode === 'central' ? 'disabled' : ''} ${dataAct('saveSiteBillingEntity', siteId)}>Map</button>
       </div>
     </div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`);
}
async function setBillingMode(clientId, mode) {
  const r = await api('/clients/' + clientId + '/billing-mode', { method: 'PUT', body: JSON.stringify({ mode }) }).catch(() => null);
  if (r && !r.error) { showToast('Billing mode: ' + mode); const s = APP._siteBilling; if (s) siteBilling(s.siteId, s.siteName); }
  else showToast((r && r.error) || 'Could not change mode', 'error');
}
async function addBillingEntity(clientId) {
  const legal_name = (document.getElementById('be-name') || {}).value || '';
  const gstin = (document.getElementById('be-gstin') || {}).value || '';
  const zoho_contact_id = (document.getElementById('be-zoho') || {}).value || '';
  const address = (document.getElementById('be-addr') || {}).value || '';
  if (!legal_name.trim()) { showToast('Enter the legal name', 'error'); return; }
  const r = await api('/clients/' + clientId + '/billing-entities', { method: 'POST', body: JSON.stringify({ legal_name, gstin, zoho_contact_id, address }) }).catch(() => null);
  if (r && !r.error) { showToast('Billing entity added'); const s = APP._siteBilling; if (s) siteBilling(s.siteId, s.siteName); }
  else showToast((r && r.error) || 'Could not add entity', 'error');
}
async function saveSiteBillingEntity(siteId) {
  const billing_entity_id = (document.getElementById('be-site-map') || {}).value || '';
  const r = await api('/sites/' + siteId + '/billing-entity', { method: 'PUT', body: JSON.stringify({ billing_entity_id }) }).catch(() => null);
  if (r && !r.error) { showToast('Site billing entity mapped'); }
  else showToast((r && r.error) || 'Could not map', 'error');
}
function clientRenameModal(id, current) {
  openModal('Rename client', `
    <div class="u-muted" style="font-size:.82rem;margin-bottom:10px">Changes the client's <b>short name</b> — the one shown in the client list and on order rows. The previous name is preserved as the legal name (if none is set yet), every member's org label is updated to match, and the change is audited. The display name stays as-is.</div>
    <div class="form-group"><label>New client name (short name shown in lists)</label><input type="text" id="cl-rn-name" value="${h(current || '')}" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:6px"></div>
    <div class="form-group"><label>Reason (required)</label>
      <select id="cl-rn-reason" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:6px">
        <option>Short-name cleanup after consolidation</option><option>Legal name correction</option><option>Standardize to Zoho master</option><option>Merge duplicate records</option><option>Other</option></select></div>`,
    `<button class="btn btn-secondary" ${dataAct('clientLocations', id)}>← Back</button><button class="btn btn-primary" ${dataAct('clientRenameSubmit', id)}>Rename</button>`);
}
async function clientRenameSubmit(id) {
  const name = (document.getElementById('cl-rn-name') || {}).value || '';
  const reason = (document.getElementById('cl-rn-reason') || {}).value || '';
  if (!name.trim()) { showToast('New name required', 'error'); return; }
  const r = await api('/clients/' + id + '/rename', { method: 'POST', body: JSON.stringify({ name, reason }) }).catch(() => null);
  if (r && !r.error) { showToast('Renamed to ' + r.name); const main = document.getElementById('main-content'); if (main && typeof renderClients === 'function') renderClients(main); closeModal(); }
  else showToast((r && r.error) || 'Rename failed', 'error');
}

// ---- Client sync from Zoho (super admin): review proposals → apply ------------
async function clientSyncOpen() {
  openModal('Sync from Zoho', `<div class="loading-state"><div class="spinner"></div><p>Loading proposals…</p></div>`, `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`);
  const r = await api('/client-sync/review').catch(() => null);
  if (!r || r.error) { openModal('Sync from Zoho', `<div class="u-muted">${h((r && r.error) || 'Could not load.')}</div>`, `<button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`); return; }
  APP._csProposals = r.proposals || [];
  APP._csClients = ((await api('/clients').catch(() => [])) || []).map(c => ({ id: c.id, name: c.name, display_name: c.display_name }));
  renderClientSyncModal();
}
function renderClientSyncModal() {
  const ps = APP._csProposals || [];
  if (!ps.length) {
    openModal('Sync from Zoho', `<div class="u-muted" style="padding:8px 2px">No Zoho contacts mirrored yet. Click <b>Pull from Zoho</b> to fetch them.</div>`,
      `<button class="btn btn-secondary" ${dataAct('clientSyncRun')}>↻ Pull from Zoho</button><button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`);
    return;
  }
  const selCss = 'padding:5px 8px;border:1px solid var(--border);border-radius:6px';
  const clientOpts = (APP._csClients || []).map(c => `<option value="${h(c.id)}">${h(c.display_name && c.display_name !== c.name ? `${c.display_name} — ${c.name}` : c.name)}</option>`).join('');
  const reasonSel = (i) => `<select id="cs-reason-${i}" style="${selCss}"><option>Legal name correction</option><option>Standardize to Zoho master</option><option>Merge duplicate records</option></select>`;
  const rows = ps.map((p, i) => {
    const matched = p.status === 'matched';
    const nameHtml = (matched && p.name_differs)
      ? `<span style="text-decoration:line-through;color:var(--text-muted)">${h(p.current_name || '')}</span> → <b style="color:var(--navy)">${h(p.zoho_name)}</b>`
      : `<b style="color:var(--navy)">${h(p.zoho_name)}</b>`;
    const tag = matched
      ? (p.name_differs ? '<span class="badge" style="background:#fff7ed;color:#9a3412">Name change</span>' : '<span class="badge" style="background:#eef2f6;color:#475569">Matched</span>')
      : '<span class="badge" style="background:#e7f1fb;color:#2563eb">New</span>';
    const actCtl = matched
      ? `<select id="cs-act-${i}" style="${selCss}"><option value="replace" ${p.name_differs ? 'selected' : ''}>Replace name</option><option value="keep" ${p.name_differs ? '' : 'selected'}>Keep name</option></select>
         ${reasonSel(i)}`
      : `<select id="cs-map-${i}" style="${selCss}" ${dataChange('clientSyncMapToggle', i)}><option value="">➕ Create new client</option>${clientOpts}</select>
         <select id="cs-act-${i}" style="${selCss};display:none"><option value="keep" selected>Keep its name</option><option value="replace">Rename to Zoho</option></select>
         <span id="cs-reasonwrap-${i}" style="display:none">${reasonSel(i)}</span>`;
    const locs = (p.locations || []).map(l => `<div style="font-size:.76rem;color:var(--text-muted)">• ${h(l.display_name)} <span class="badge" style="font-size:.6rem;background:${l.state === 'new' ? '#e7f1fb;color:#2563eb' : '#eef2f6;color:#475569'}">${l.state}</span></div>`).join('') || '<div class="u-muted" style="font-size:.76rem">no addresses</div>';
    return `<div style="border:1px solid var(--border);border-radius:8px;padding:10px 12px;margin-bottom:8px">
      <label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" id="cs-inc-${i}" checked>
        <span style="min-width:0">${nameHtml} ${tag}
          <div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap">${actCtl}</div>
          <div style="margin-top:8px">${locs}</div></span></label>
    </div>`;
  }).join('');
  openModal(`Sync from Zoho — ${ps.length} contact${ps.length === 1 ? '' : 's'}`, rows,
    `<button class="btn btn-secondary" ${dataAct('clientSyncRun')}>↻ Pull</button><span style="flex:1"></span><button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button><button class="btn btn-primary" ${dataAct('clientSyncApply')}>Apply selected</button>`);
}
function clientSyncMapToggle(i) {
  const mapped = !!(document.getElementById('cs-map-' + i) || {}).value;
  const act = document.getElementById('cs-act-' + i);
  const rw = document.getElementById('cs-reasonwrap-' + i);
  if (act) act.style.display = mapped ? '' : 'none';
  if (rw) rw.style.display = (mapped && act && act.value === 'replace') ? '' : 'none';
  if (act) act.onchange = () => { if (rw) rw.style.display = act.value === 'replace' ? '' : 'none'; };
}
async function clientSyncRun() {
  showToast('Pulling from Zoho…');
  const r = await api('/client-sync/run', { method: 'POST', body: '{}' }).catch(() => null);
  if (!r || r.error) { showToast((r && r.error) || 'Sync failed', 'error'); return; }
  showToast(`Mirrored ${r.mirrored || 0} contacts`);
  clientSyncOpen();
}
async function clientSyncApply() {
  const ps = APP._csProposals || [];
  const decisions = ps.map((p, i) => {
    if (!(document.getElementById('cs-inc-' + i) || {}).checked) return null;
    const val = (id) => (document.getElementById(id) || {}).value || '';
    let action, client_id, reason = '';
    if (p.status === 'matched') {
      action = val('cs-act-' + i) || 'keep';
      client_id = p.client_id;
      reason = val('cs-reason-' + i);
    } else {
      const map = val('cs-map-' + i);
      if (map) { action = val('cs-act-' + i) || 'keep'; client_id = map; reason = val('cs-reason-' + i); }
      else { action = 'create'; client_id = null; }
    }
    return { zoho_contact_id: p.zoho_contact_id, action, client_id, name: p.zoho_name, display_name: p.zoho_name, reason, locations: (p.locations || []).map(l => ({ zoho_address_id: l.zoho_address_id, display_name: l.display_name, shipping_address: l.shipping_address })) };
  }).filter(Boolean);
  if (!decisions.length) { showToast('Nothing selected', 'error'); return; }
  const r = await api('/client-sync/apply', { method: 'POST', body: JSON.stringify({ decisions }) }).catch(() => null);
  if (!r || r.error) { showToast((r && r.error) || 'Apply failed', 'error'); return; }
  const n = (o) => r.results.filter((x) => x.outcome === o).length;
  showToast(`Applied — ${n('renamed')} renamed, ${n('created')} created, ${n('linked')} linked${n('skipped') ? `, ${n('skipped')} skipped` : ''}`);
  closeModal();
  const main = document.getElementById('main-content'); if (main && typeof renderClients === 'function') renderClients(main);
}

async function renderClients(el) {
  const clients = await api('/clients');
  if (!clients) return;

  const totalBudget  = clients.reduce((s,c)=>s+(c.monthly_budget||0),0);
  const totalSpent   = clients.reduce((s,c)=>s+(c.spent_this_month||0),0);
  const atRisk       = clients.filter(c=>c.health_score<70).length;
  const overBudget   = clients.filter(c=>c.spent_this_month/c.monthly_budget>0.9).length;

  function clientCard(c) {
    const budgetPct  = Math.min(100, Math.round((c.spent_this_month/(c.monthly_budget||1))*100));
    const creditPct  = c.credit_limit > 0 ? Math.min(100, Math.round(((c.credit_used||0)/c.credit_limit)*100)) : 0;
    const hColor     = c.health_score>=85?'var(--success)':c.health_score>=70?'#d97706':'var(--danger)';
    const budColor   = budgetPct>90?'var(--danger)':budgetPct>75?'#f59e0b':'var(--success)';
    const initials   = c.name.split(/\s+/).map(w=>w[0]||'').join('').toUpperCase().slice(0,2);
    const canBudget  = ['super_admin','ops_admin','ops_manager'].includes(APP.user?.role);
    return `
    <div style="background:var(--surface);border-radius:14px;box-shadow:0 1px 4px rgba(0,0,0,.08);padding:18px 20px;border-top:3px solid ${hColor}">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:14px">
        <div style="display:flex;align-items:center;gap:12px">
          <div style="width:40px;height:40px;border-radius:50%;background:var(--navy);color:#fff;display:flex;align-items:center;justify-content:center;font-size:.82rem;font-weight:700;flex-shrink:0">${initials}</div>
          <div>
            <div style="font-weight:800;font-size:.95rem;color:var(--navy)">${h(c.display_name || c.name)}</div>
            ${c.display_name && c.display_name !== c.name ? `<div style="font-size:.74rem;color:var(--text-muted);font-weight:600">${h(c.name)}</div>` : ''}
            <div style="display:flex;align-items:center;gap:6px;margin-top:3px">
              ${c.zone?`<span style="font-size:.68rem;font-weight:600;background:#e6f1fb;color:var(--blue);border-radius:4px;padding:1px 6px">${c.zone}</span>`:''}
              <span style="font-size:.72rem;color:${hColor};font-weight:700">★ ${c.health_score||0}/100</span>
            </div>
          </div>
        </div>
        <div style="text-align:right;flex-shrink:0">
          <div class="u-muted-xs">Monthly Budget</div>
          <div style="font-weight:700;font-size:.9rem">${fmt(c.monthly_budget)}</div>
        </div>
      </div>

      <!-- Budget bar -->
      <div style="margin-bottom:10px">
        <div style="display:flex;justify-content:space-between;font-size:.72rem;color:var(--text-muted);margin-bottom:4px">
          <span>Budget Used</span>
          <span style="font-weight:600;color:${budColor}">${budgetPct}% · ${fmt(c.spent_this_month)}</span>
        </div>
        <div style="background:var(--border);height:6px;border-radius:3px;overflow:hidden">
          <div style="height:100%;width:${budgetPct}%;background:${budColor};border-radius:3px;transition:width .4s"></div>
        </div>
      </div>

      ${c.credit_limit > 0 ? `
      <div style="margin-bottom:12px">
        <div style="display:flex;justify-content:space-between;font-size:.72rem;color:var(--text-muted);margin-bottom:4px">
          <span>Credit Used</span>
          <span style="font-weight:600;color:${creditPct>80?'var(--danger)':creditPct>60?'var(--warning)':'var(--text-muted)'}">${creditPct}% · ${fmt(c.credit_used||0)} / ${fmt(c.credit_limit)}</span>
        </div>
        <div style="background:var(--border);height:4px;border-radius:2px;overflow:hidden">
          <div style="height:100%;width:${creditPct}%;background:${creditPct>80?'var(--danger)':creditPct>60?'var(--amber)':'#94a3b8'};border-radius:2px"></div>
        </div>
      </div>` : ''}

      <!-- Contact -->
      ${c.contact_name ? `<div style="font-size:.74rem;color:var(--text-muted);margin-bottom:8px">
        👤 ${c.contact_name}${c.contact_email?` · <a href="mailto:${h(c.contact_email)}" style="color:var(--blue)">${h(c.contact_email)}</a>`:''}${c.contact_phone?` · <a href="tel:${h(c.contact_phone)}" style="color:var(--blue)">${h(c.contact_phone)}</a>`:''}
      </div>` : ''}
      ${(c.address||c.map_pin) ? `<div style="font-size:.72rem;color:var(--text-muted);margin-bottom:8px;display:flex;align-items:flex-start;gap:5px">
        <span>📍</span><span>${c.address||''}${(c.address&&c.map_pin)?' · ':''}${c.map_pin?`<a href="${mapsLink(c.map_pin,c.address)}" target="_blank" rel="noopener" style="color:var(--blue)">Map</a>`:''}</span>
      </div>` : ''}

      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-secondary btn-sm" ${dataAct('viewClientById', _regClient(c))}>View</button>
        <button class="btn btn-gold btn-sm" ${dataAct('editClientById', _regClient(c))}>Edit</button>
        ${['super_admin','ops_admin','ops_manager'].includes(APP.user?.role) ? `<button class="btn btn-sm" style="background:#ecfdf5;color:#047857;border:none;font-weight:600" ${dataAct('clientLocations', c.id)}>🏢 Sites</button>` : ''}
        <button class="btn btn-sm" style="background:#e0f2fe;color:#0369a1;border:none;font-weight:600" ${dataAct('manageClientCatalog', c.id, c.name)}>📦 Products</button>
        ${canBudget
          ? `<button class="btn btn-sm" style="background:#fef3c7;color:#92400e;border:none;font-weight:600;cursor:pointer" ${dataAct('clientBudgetById', _regClient(c))}>💰 Budget</button>`
          : `<button class="btn btn-sm" disabled title="You don't have permission to view budgets" style="background:#f1f5f9;color:#94a3b8;border:none;cursor:not-allowed">💰 Budget</button>`}
        <button class="btn btn-sm" style="background:${c.active===0?'var(--success)':'var(--danger-soft-bg)'};color:${c.active===0?'#fff':'var(--danger)'};border:none" ${dataAct('toggleClientActive', c.id, c.name, c.active===0?0:1)}>${c.active===0?'Enable':'Disable'}</button>
      </div>
    </div>`;
  }

  // Clicking a summary tile filters the grid to that segment; clicking the active
  // tile (or Total Clients) clears it. Segment predicates mirror the tile counts.
  const seg = APP._clientDirFilter || 'all';
  const inSeg = (c) => seg === 'near' ? c.spent_this_month / c.monthly_budget > 0.9
                     : seg === 'risk' ? c.health_score < 70
                     : seg === 'spending' ? (c.spent_this_month || 0) > 0
                     : true;
  const segLabel = { near: 'Near budget limit', risk: 'At risk', spending: 'With spend this month' };
  const shown = clients.filter(inSeg).sort((a,b)=>(a.health_score||0)-(b.health_score||0));

  el.innerHTML = `
  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:10px">
    <div>
      <div style="font-size:1.2rem;font-weight:800;color:var(--navy)">Client Directory</div>
      <div style="font-size:.82rem;color:var(--text-muted);margin-top:2px">${clients.length} clients · ${fmt(totalSpent)} spent of ${fmt(totalBudget)} total budget</div>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      ${APP.user?.role === 'super_admin' ? `<button class="btn btn-secondary" ${dataAct('clientSyncOpen')}>↻ Sync from Zoho</button>` : ''}
      <button class="btn btn-gold" ${dataAct('addClientModal')}>${iconPlus(14)} Add Client</button>
    </div>
  </div>

  <!-- Summary tiles (clickable: filter the grid below) -->
  <div class="tile-grid" style="grid-template-columns:repeat(4,1fr);margin-bottom:18px">
    ${tileHtml({label:'Total Clients',value:clients.length,accent:'var(--blue)',act:dataAct('clientDirFilter','all'),active:seg==='all'})}
    ${tileHtml({label:'Total Budget',value:fmt(totalBudget),sub:`${fmt(totalSpent)} spent this month`,accent:'var(--success)',act:dataAct('clientDirFilter','spending'),active:seg==='spending'})}
    ${tileHtml({label:'Near Budget Limit',value:overBudget,sub:'&gt;90% budget used',accent:overBudget?'var(--warning)':'var(--gray-light)',act:dataAct('clientDirFilter','near'),active:seg==='near'})}
    ${tileHtml({label:'At Risk',value:atRisk,sub:'health score &lt;70',accent:atRisk?'var(--danger)':'var(--gray-light)',act:dataAct('clientDirFilter','risk'),active:seg==='risk'})}
  </div>

  ${seg !== 'all' ? `<div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;font-size:.82rem;color:var(--text-muted)">
    Showing <b style="color:var(--navy)">${shown.length}</b> of ${clients.length} · ${h(segLabel[seg] || '')}
    <button class="btn btn-secondary btn-sm" ${dataAct('clientDirFilter','all')} style="padding:2px 10px">Clear filter</button>
  </div>` : ''}

  <!-- Client cards grid -->
  ${shown.length ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:14px">
    ${shown.map(c=>clientCard(c)).join('')}
  </div>` : `<div class="u-muted" style="padding:28px;text-align:center">No clients ${h(segLabel[seg] ? '('+segLabel[seg].toLowerCase()+')' : '')}.</div>`}
  `;
}

// Toggle the Client Directory summary-tile filter and re-render the grid.
function clientDirFilter(seg) {
  APP._clientDirFilter = (APP._clientDirFilter === seg && seg !== 'all') ? 'all' : seg;
  const el = document.getElementById('main-content');
  if (el) renderClients(el);
}

function mapsLink(pin, address) {
  if (!pin && !address) return null;
  if (pin && (pin.startsWith('http://') || pin.startsWith('https://'))) return pin;
  if (pin && /^-?\d+\.\d+,-?\d+\.\d+$/.test(pin.trim())) return `https://www.google.com/maps?q=${pin.trim()}`;
  const q = address || pin;
  return q ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : null;
}

// Delivery-destination panel for a DC card: where to go (address + Open map) and
// who receives the goods (contact person + tap-to-call). Data comes from the
// client on the DC (client_address / client_map_pin / client_contact_* — served
// by handleListDCs & handleGetDC). Returns '' when nothing is known, so callers
// can drop it in unconditionally. Shared by the delivery-exec, warehouse, and
// order-detail DC cards.
function _dcDestination(dc) {
  if (!dc) return '';
  const addr = dc.client_address || dc.client_location || '';
  const pin = dc.client_map_pin || '';
  const map = mapsLink(pin, addr);
  const cname = dc.client_contact_name || '';
  const cphone = dc.client_contact_phone || '';
  if (!addr && !pin && !cname && !cphone) return '';
  const rows = [];
  if (addr || map) rows.push(`<div style="display:flex;align-items:flex-start;gap:6px"><span>📍</span><span>${h(addr || 'Location on map')}${map ? ` · <a href="${map}" target="_blank" rel="noopener" style="color:var(--blue);font-weight:600">Open map</a>` : ''}</span></div>`);
  if (cname || cphone) rows.push(`<div style="display:flex;align-items:center;gap:6px"><span>👤</span><span>${h(cname || 'Receiving contact')}${cphone ? ` · <a href="tel:${h(cphone)}" style="color:var(--blue);font-weight:600">${h(cphone)}</a>` : ''}</span></div>`);
  return `<div style="background:var(--surface-2,#f8fafc);border:1px solid var(--border);border-radius:8px;padding:10px 12px;margin-bottom:12px;font-size:.8rem;color:var(--text-muted);display:flex;flex-direction:column;gap:6px">
    <div style="font-weight:700;font-size:.68rem;text-transform:uppercase;letter-spacing:.04em;color:var(--navy)">Delivery destination</div>
    ${rows.join('')}</div>`;
}

// ── Client Catalog Management ─────────────────────────────────────
let _ccClientId = null;
let _ccAllInventory = [];
let _ccCsvMatched = null;

async function manageClientCatalog(clientId, clientName) {
  _ccClientId = clientId;
  const [assigned, allInv] = await Promise.all([
    api(`/clients/${clientId}/catalog`),
    api('/inventory'),
  ]);
  _ccAllInventory = allInv || [];
  const assignedSkus = new Set((assigned||[]).map(i=>i.sku));

  // Build category list from all inventory
  const categories = [...new Set(_ccAllInventory.map(i=>i.category).filter(Boolean))].sort();
  const catOpts = categories.map(c=>`<option value="${c}">${c}</option>`).join('');

  openModal(`📦 Product Catalog — ${clientName}`,
    `<!-- Search + filter bar -->
     <div style="display:flex;gap:8px;margin-bottom:8px;flex-wrap:wrap">
       <input id="cc-search" type="search" placeholder="Search by name or SKU…"
         style="flex:1;min-width:140px;padding:8px 12px;border:1.5px solid var(--border);border-radius:8px;font-size:.84rem"
         ${dataInput('renderCCSearchResults')} data-focusact="renderCCSearchResults">
       <select id="cc-cat-filter" style="padding:8px 10px;border:1.5px solid var(--border);border-radius:8px;font-size:.82rem;color:var(--navy);background:var(--surface)"
         ${dataChange('renderCCSearchResults')}>
         <option value="">All Categories</option>${catOpts}
       </select>
     </div>

     <!-- Import strip: category OR CSV -->
     <div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap">
       <!-- By category -->
       <div style="display:flex;align-items:center;gap:8px;flex:1;min-width:220px;padding:10px 12px;background:#f0f7ff;border-radius:8px;border:1px solid #bfdbfe;flex-wrap:wrap">
         <span style="font-size:.76rem;font-weight:700;color:#1e40af;white-space:nowrap">By Category:</span>
         <select id="cc-import-cat" style="padding:5px 8px;border:1.5px solid #bfdbfe;border-radius:6px;font-size:.8rem;flex:1;min-width:110px;background:var(--surface)">
           <option value="">— Select —</option>${catOpts}
         </select>
         <button class="btn btn-sm" style="background:#1d4ed8;color:#fff;border:none;padding:5px 12px;font-size:.78rem;white-space:nowrap" ${dataAct('importCCByCategory')}>Import</button>
       </div>
       <!-- By CSV -->
       <div style="display:flex;align-items:center;gap:8px;padding:10px 12px;background:var(--success-bg);border-radius:8px;border:1px solid #bbf7d0;flex-wrap:wrap">
         <span style="font-size:.76rem;font-weight:700;color:#166534;white-space:nowrap">By CSV:</span>
         <input type="file" id="cc-csv-input" accept=".csv,text/csv" style="display:none" ${dataChangeEl('handleCCCsvUpload')}>
         <button class="btn btn-sm" style="background:var(--success);color:#fff;border:none;padding:5px 12px;font-size:.78rem;white-space:nowrap" ${dataAct('clickEl', 'cc-csv-input')}>Upload CSV</button>
         <a id="cc-csv-template" href="#" style="font-size:.72rem;color:var(--success);text-decoration:underline;white-space:nowrap" ${dataAct('downloadCCTemplate')} data-prevent>Download template</a>
       </div>
     </div>
     <!-- CSV preview panel -->
     <div id="cc-csv-preview" style="display:none;margin-bottom:14px;border:1px solid #bbf7d0;border-radius:8px;background:var(--success-bg);padding:12px"></div>

     <!-- Search results (add) -->
     <div id="cc-search-results" style="display:none;max-height:190px;overflow-y:auto;border:1px solid var(--border);border-radius:8px;margin-bottom:14px;background:var(--surface)"></div>

     <!-- Assigned items -->
     <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
       <div style="font-size:.72rem;font-weight:800;color:var(--text-muted);text-transform:uppercase;letter-spacing:.08em">
         Assigned Products <span id="cc-count" style="font-weight:400">(${assignedSkus.size})</span>
       </div>
       <div style="display:flex;gap:6px">
         ${assignedSkus.size > 0 ? `<button class="btn btn-sm" style="font-size:.72rem;padding:2px 10px;background:#e0f2fe;color:#0369a1;border:none" ${dataAct('downloadCCAssigned')}>↓ Download CSV</button>` : ''}
         ${assignedSkus.size > 0 ? `<button class="btn btn-sm" style="font-size:.72rem;padding:2px 10px;background:var(--danger-soft-bg);color:var(--danger);border:none" ${dataAct('removeAllCCItems')}>Remove All</button>` : ''}
       </div>
     </div>
     ${assignedSkus.size > 0 ? `<div style="margin-bottom:8px">
       <input id="cc-assigned-search" type="search" placeholder="Search assigned products by name or SKU…"
         style="width:100%;padding:7px 12px;border:1.5px solid var(--border);border-radius:8px;font-size:.82rem;box-sizing:border-box"
         ${dataInput('filterCCAssigned')}>
       <div id="cc-assigned-nomatch" style="display:none;color:var(--text-muted);font-size:.8rem;padding:8px 2px">No assigned product matches your search.</div>
     </div>` : ''}
     <div id="cc-assigned-list" style="display:flex;flex-direction:column;gap:6px;max-height:300px;overflow-y:auto">
       ${(assigned||[]).length === 0
         ? `<div class="cc-empty" style="color:var(--text-muted);font-size:.82rem;padding:12px;text-align:center">No products assigned yet. Search above or import a category.</div>`
         : (assigned||[]).map(item => ccAssignedRow(item)).join('')}
     </div>`,
    `<div style="font-size:.76rem;color:var(--text-muted);flex:1">Clients see only assigned products when placing orders.</div>
     <button class="btn btn-secondary" ${dataAct('closeModal')}>Done</button>`);
}

// Filter the assigned-products list in place (by name / SKU). Hides rows rather
// than re-rendering, so any in-progress price edit and scroll position survive.
function filterCCAssigned() {
  const q = (document.getElementById('cc-assigned-search')?.value || '').trim().toLowerCase();
  const list = document.getElementById('cc-assigned-list');
  if (!list) return;
  let shown = 0;
  [...list.children].forEach(row => {
    if (row.classList && row.classList.contains('cc-empty')) return;
    const match = !q || (row.textContent || '').toLowerCase().includes(q);
    row.style.display = match ? '' : 'none';
    if (match) shown++;
  });
  const nomatch = document.getElementById('cc-assigned-nomatch');
  if (nomatch) nomatch.style.display = (q && shown === 0) ? 'block' : 'none';
}

// Per-unit price maths shared by render + live recompute.
function _cclCompute(mrp, list, cost, gst, eff) {
  return {
    discMrp:  mrp  > 0 ? (mrp - eff) / mrp * 100   : 0,
    discList: list > 0 ? (list - eff) / list * 100 : 0,
    gstAmt:   eff * gst / 100,
    landed:   eff * (1 + gst / 100),
    margin:   eff > 0 ? (eff - cost) / eff * 100    : 0,
  };
}
const _cclR2 = n => '₹' + (Number(n) || 0).toFixed(2);
const _cclP1 = n => (Number(n) || 0).toFixed(1) + '%';

// Super Admin gets the full ERP price ladder; everyone else keeps the compact row.
function ccAssignedRow(item) {
  return APP.user?.role === 'super_admin' ? ccLadderRow(item) : ccBasicRow(item);
}

function ccLadderRow(item) {
  const mrp  = Number(item.mrp) || 0;
  const list = Number(item.unit_price) || 0;
  const cost = Number(item.cost_excl_gst) || 0;
  const gst  = Number(item.gst_rate) || 0;
  const hasCustom = item.client_price != null;
  const clientVal = hasCustom ? Number(item.client_price) : '';
  const eff  = hasCustom ? Number(item.client_price) : list; // effective price for the maths
  const c = _cclCompute(mrp, list, cost, gst, eff);
  const belowCost = eff < cost;
  const aboveMrp  = mrp > 0 && eff > mrp;
  const sku = item.sku;
  return `<div id="cc-row-${sku}" class="ccl" data-mrp="${mrp}" data-list="${list}" data-cost="${cost}" data-gst="${gst}">
    <div class="ccl-id">
      <span class="emo">${item.emoji || '📦'}</span>
      <div class="ccl-nm">
        <div class="t">${h(item.name)}</div>
        <div class="m"><span class="num">${sku}</span> · ${h(item.category || '')}${item.hsn_code ? ` · HSN <span class="num">${h(item.hsn_code)}</span>` : ''}</div>
      </div>
      <span class="ccl-chip gst">GST ${gst}%</span>
      ${mrp > 0 ? `<span class="ccl-chip mrp">MRP <b>${_cclR2(mrp)}</b></span>` : ''}
      <button class="ccl-rm" ${dataAct('removeCCItem', sku)}>Remove</button>
    </div>
    <div class="ccl-grid">
      <div class="ccl-c mrp"><span class="k">MRP</span><span class="v">${_cclR2(mrp)}</span><span class="s">ceiling</span></div>
      <div class="ccl-c"><span class="k">List</span><span class="v">${_cclR2(list)}</span><span class="s">excl GST</span></div>
      <div class="ccl-c client">
        <span class="k">Client · excl GST</span>
        <span class="inw"><span class="rs">₹</span><input type="number" min="0" step="0.01" value="${clientVal}" placeholder="${list.toFixed(2)}"
          id="cc-price-${sku}" title="Leave blank to use the list price ${_cclR2(list)}"
          ${dataInput('ccRecalcLadder', sku)} ${dataBlur('saveCCPrice', sku)} data-el ${dataEnterEl('_blurEl')}></span>
        <span class="s">${hasCustom ? 'custom' : 'list'}</span>
      </div>
      <div class="ccl-c disc"><span class="k">Discount</span><span class="v" id="ccl-dm-${sku}">${_cclP1(c.discMrp)}</span><span class="s">off MRP · <span id="ccl-dl-${sku}">${_cclP1(c.discList)}</span> off list</span></div>
      <div class="ccl-c gst"><span class="k">GST</span><span class="v">${gst}%</span><span class="s" id="ccl-ga-${sku}">+${_cclR2(c.gstAmt)}</span></div>
      <div class="ccl-c landed"><span class="k">Landed</span><span class="v" id="ccl-ld-${sku}">${_cclR2(c.landed)}</span><span class="s">incl GST</span></div>
    </div>
    <div class="ccl-foot">
      <span class="ccl-pill ${belowCost ? 'bad' : 'ok'}" id="ccl-mp-${sku}"><span id="ccl-ml-${sku}">${belowCost ? 'Below cost ' : 'Margin '}</span><span class="num" id="ccl-mv-${sku}">${_cclP1(c.margin)}</span> · cost ${_cclR2(cost)}</span>
      <span class="ccl-pill ${aboveMrp ? 'bad' : 'ok'}" id="ccl-xp-${sku}">${aboveMrp ? '⚠ above MRP' : '✓ within MRP'}</span>
    </div>
  </div>`;
}

// Live recompute as the operator types a client price.
function ccRecalcLadder(sku) {
  const row = document.getElementById(`cc-row-${sku}`);
  const input = document.getElementById(`cc-price-${sku}`);
  if (!row || !input) return;
  const mrp = Number(row.dataset.mrp), list = Number(row.dataset.list), cost = Number(row.dataset.cost), gst = Number(row.dataset.gst);
  const raw = parseFloat(input.value);
  const eff = (isFinite(raw) && raw >= 0) ? raw : list; // blank/invalid → list price
  const c = _cclCompute(mrp, list, cost, gst, eff);
  const set = (id, txt) => { const e = document.getElementById(id); if (e) e.textContent = txt; };
  set(`ccl-dm-${sku}`, _cclP1(c.discMrp));
  set(`ccl-dl-${sku}`, _cclP1(c.discList));
  set(`ccl-ga-${sku}`, '+' + _cclR2(c.gstAmt));
  set(`ccl-ld-${sku}`, _cclR2(c.landed));
  set(`ccl-mv-${sku}`, _cclP1(c.margin));
  const mp = document.getElementById(`ccl-mp-${sku}`);
  if (mp) { mp.className = 'ccl-pill ' + (eff < cost ? 'bad' : 'ok'); set(`ccl-ml-${sku}`, eff < cost ? 'Below cost ' : 'Margin '); }
  const xp = document.getElementById(`ccl-xp-${sku}`);
  if (xp) { const over = mrp > 0 && eff > mrp; xp.className = 'ccl-pill ' + (over ? 'bad' : 'ok'); xp.textContent = over ? '⚠ above MRP' : '✓ within MRP'; }
}

function ccBasicRow(item) {
  const globalPrice = item.unit_price ?? 0;
  const clientPrice = item.client_price != null ? item.client_price : '';
  const hasCustom = item.client_price != null;
  return `<div id="cc-row-${item.sku}" style="background:var(--bg,var(--surface-2));border-radius:8px;border:1px solid var(--border);padding:8px 10px">
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
      <span style="font-size:1.1rem;flex-shrink:0">${item.emoji||'📦'}</span>
      <div class="u-flex1">
        <div style="font-weight:600;font-size:.84rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${h(item.name)}</div>
        <div class="u-muted-xs">${item.sku} · ${item.category||''}</div>
      </div>
      <button class="btn btn-sm" style="background:var(--danger-soft-bg);color:var(--danger);border:none;flex-shrink:0;padding:3px 10px" ${dataAct('removeCCItem', item.sku)}>Remove</button>
    </div>
    <div style="display:flex;align-items:center;gap:8px;padding:6px 8px;background:var(--surface);border:1px solid var(--border);border-radius:6px">
      <span style="font-size:.72rem;color:var(--text-muted);white-space:nowrap">Global ₹${globalPrice}</span>
      <span class="u-muted-xs">→</span>
      <label style="font-size:.72rem;font-weight:600;color:var(--navy);white-space:nowrap">Client Price ₹</label>
      <input type="number" min="0" step="0.01" placeholder="${globalPrice}"
        value="${clientPrice}"
        style="flex:1;min-width:70px;padding:4px 8px;border:1.5px solid ${hasCustom?'var(--navy)':'var(--border)'};border-radius:6px;font-size:.85rem;background:var(--surface)"
        id="cc-price-${item.sku}"
        ${dataBlur('saveCCPrice', item.sku)} data-el
        ${dataEnterEl('_blurEl')}
        title="Leave blank to use global price ₹${globalPrice}">
      ${hasCustom
        ? `<span id="cc-price-badge-${item.sku}" style="font-size:.68rem;background:var(--blue-light);color:#1d4ed8;padding:2px 7px;border-radius:4px;white-space:nowrap;font-weight:600">Custom</span>`
        : `<span id="cc-price-badge-${item.sku}" style="font-size:.68rem;color:var(--text-muted);white-space:nowrap">Global</span>`}
    </div>
  </div>`;
}

async function saveCCPrice(sku, input) {
  if (!_ccClientId) return;
  const raw = input.value.trim();
  const price = raw === '' ? null : parseFloat(raw);
  if (raw !== '' && (isNaN(price) || price < 0)) { showToast('Invalid price','error'); return; }
  const res = await api(`/clients/${_ccClientId}/catalog/${sku}`, {
    method:'PATCH', body: JSON.stringify({client_price: price})
  });
  if (!res) return;
  const badge = document.getElementById(`cc-price-badge-${sku}`);
  if (badge) {
    if (price != null) {
      badge.textContent = 'Custom'; badge.style.cssText = 'font-size:.68rem;background:var(--blue-light);color:#1d4ed8;padding:1px 6px;border-radius:4px;white-space:nowrap';
      input.style.borderColor = 'var(--navy)';
    } else {
      badge.textContent = 'Global'; badge.style.cssText = 'font-size:.68rem;color:var(--text-muted);white-space:nowrap';
      input.style.borderColor = 'var(--border)';
    }
  }
  showToast(price != null ? `Client price set to ₹${price}` : 'Reverted to global price');
}

function ccGetAssignedSkus() {
  return new Set(
    Array.from(document.querySelectorAll('[id^="cc-row-"]')).map(el => el.id.replace('cc-row-',''))
  );
}

function renderCCSearchResults() {
  const q = (document.getElementById('cc-search')?.value || '').toLowerCase().trim();
  const cat = document.getElementById('cc-cat-filter')?.value || '';
  const container = document.getElementById('cc-search-results');
  if (!container) return;
  const assignedSkus = ccGetAssignedSkus();
  const matches = _ccAllInventory.filter(i =>
    !assignedSkus.has(i.sku) &&
    (!cat || i.category === cat) &&
    itemSearchMatch(q, i.name, i.sku)
  ).slice(0, 25);

  if (!q && !cat) { container.style.display='none'; return; }
  container.style.display = '';
  if (!matches.length) {
    container.innerHTML = `<div style="padding:10px 14px;font-size:.82rem;color:var(--text-muted)">No unassigned items found${q?` for "${q}"`:''}${cat?` in ${cat}`:''}.</div>`;
    return;
  }
  container.innerHTML = matches.map(i => `
    <div style="display:flex;align-items:center;gap:10px;padding:8px 12px;cursor:pointer;border-bottom:1px solid var(--border-light,#edf0f4)"
      data-hover
      ${dataAct('addCCItem', i.sku)}>
      <span>${i.emoji||'📦'}</span>
      <div class="u-flex1">
        <div style="font-weight:600;font-size:.84rem">${h(i.name)}</div>
        <div class="u-muted-xs">${i.sku} · ${i.category||''} · ₹${i.unit_price}</div>
      </div>
      <span style="font-size:.72rem;color:var(--blue);font-weight:700;flex-shrink:0">+ Add</span>
    </div>`).join('');
}

async function addCCItem(sku) {
  const item = _ccAllInventory.find(i => i.sku === sku);
  if (!item || !_ccClientId) return;
  const res = await api(`/clients/${_ccClientId}/catalog`, { method:'POST', body: JSON.stringify({skus:[sku]}) });
  if (!res) return;
  const list = document.getElementById('cc-assigned-list');
  if (list) {
    list.querySelector('.cc-empty')?.remove();
    list.insertAdjacentHTML('afterbegin', ccAssignedRow(item));
  }
  updateCCCount(1);
  renderCCSearchResults();
  showToast(`"${item.name}" added to catalog`);
}

async function importCCByCategory() {
  const cat = document.getElementById('cc-import-cat')?.value;
  if (!cat) { showToast('Please select a category to import', 'error'); return; }
  const assignedSkus = ccGetAssignedSkus();
  const toAdd = _ccAllInventory.filter(i => i.category === cat && !assignedSkus.has(i.sku));
  if (!toAdd.length) { showToast(`All "${cat}" items are already assigned`); return; }
  const btn = document.querySelector('#cc-import-cat + button') ||
    document.querySelector('[data-act="importCCByCategory"]');
  if (btn) { btn.disabled = true; btn.textContent = 'Importing…'; }
  const res = await api(`/clients/${_ccClientId}/catalog`, {
    method:'POST', body: JSON.stringify({skus: toAdd.map(i=>i.sku)})
  });
  if (btn) { btn.disabled = false; btn.textContent = 'Import Category'; }
  if (!res) return;
  const list = document.getElementById('cc-assigned-list');
  if (list) {
    list.querySelector('.cc-empty')?.remove();
    toAdd.forEach(item => list.insertAdjacentHTML('afterbegin', ccAssignedRow(item)));
  }
  updateCCCount(toAdd.length);
  renderCCSearchResults();
  showToast(`${toAdd.length} "${cat}" items added to catalog`);
}

async function removeCCItem(sku) {
  if (!_ccClientId) return;
  const res = await api(`/clients/${_ccClientId}/catalog/${sku}`, { method:'DELETE' });
  if (res === null || res?.removed) {
    document.getElementById(`cc-row-${sku}`)?.remove();
    updateCCCount(-1);
    renderCCSearchResults();
    showToast('Item removed from catalog');
  }
}

async function removeAllCCItems() {
  const assignedSkus = [...ccGetAssignedSkus()];
  if (!assignedSkus.length) return;
  if (!confirm(`Remove all ${assignedSkus.length} assigned products from this client's catalog?`)) return;
  // batch deletions one by one but fire in parallel
  await Promise.all(assignedSkus.map(sku =>
    api(`/clients/${_ccClientId}/catalog/${sku}`, { method:'DELETE' })
  ));
  const list = document.getElementById('cc-assigned-list');
  if (list) {
    list.innerHTML = `<div class="cc-empty" style="color:var(--text-muted);font-size:.82rem;padding:12px;text-align:center">No products assigned yet. Search above or import a category.</div>`;
  }
  const countEl = document.getElementById('cc-count');
  if (countEl) countEl.textContent = '(0)';
  renderCCSearchResults();
  showToast('All products removed from catalog');
}

function updateCCCount(delta) {
  const el = document.getElementById('cc-count');
  if (!el) return;
  const cur = parseInt(el.textContent.replace(/\D/g,'')) || 0;
  const next = Math.max(0, cur + delta);
  el.textContent = `(${next})`;
  const list = document.getElementById('cc-assigned-list');
  if (next === 0 && list && !list.querySelector('.cc-empty')) {
    list.innerHTML = `<div class="cc-empty" style="color:var(--text-muted);font-size:.82rem;padding:12px;text-align:center">No products assigned yet. Search above or import a category.</div>`;
  }
}

function downloadCCTemplate(e) {
  if (e) e.preventDefault();
  // Template lists every product the app has, with name + global price for
  // reference and a blank client_price column for Ops to fill. Rows left blank
  // are added at the global price; delete the rows you don't want before upload.
  const esc = v => `"${String(v ?? '').replace(/"/g,'""')}"`;
  const header = 'sku,name,category,global_price,client_price';
  const rows = (_ccAllInventory || []).map(i =>
    [esc(i.sku), esc(i.name), esc(i.category), esc(i.unit_price ?? ''), ''].join(','));
  const csv = [header, ...rows].join('\n');
  const blob = new Blob([csv], {type:'text/csv'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `client_catalog_template_${_ccClientId || 'client'}.csv`;
  a.click();
  showToast('Template downloaded — fill client_price and upload');
}

function downloadCCAssigned() {
  const assignedSkus = ccGetAssignedSkus();
  const skuMap = new Map(_ccAllInventory.map(i=>[i.sku, i]));
  const rows = [...assignedSkus].map(sku => {
    const i = skuMap.get(sku) || {};
    const esc = v => `"${String(v??'').replace(/"/g,'""')}"`;
    const priceInput = document.getElementById(`cc-price-${sku}`);
    const clientPrice = priceInput?.value?.trim() || '';
    const effectivePrice = clientPrice !== '' ? clientPrice : (i.unit_price ?? '');
    return [esc(sku), esc(i.name), esc(i.category), esc(i.brand), esc(i.unit_price), esc(clientPrice||''), esc(effectivePrice), esc(i.mrp), esc(i.uom), esc(i.stock)].join(',');
  });
  const csv = ['sku,name,category,brand,global_price,client_price,effective_price,mrp,uom,stock', ...rows].join('\n');
  const blob = new Blob([csv], {type:'text/csv'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `catalog_${_ccClientId}_${new Date().toISOString().slice(0,10)}.csv`;
  a.click();
}

// Minimal RFC-4180 row parser (handles quoted fields). Delimiter is passed in so
// we can support comma, tab (spreadsheet exports) and semicolon files.
function ccParseCsvLine(line, delim) {
  const d = delim || ',';
  const out = [];
  let cur = '', inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"') { if (line[i+1] === '"') { cur += '"'; i++; } else inQ = false; }
      else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === d) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map(s => s.trim());
}

function ccNormName(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
function ccParsePrice(raw) {
  const s = String(raw ?? '').replace(/[₹,\s]/g, '').trim();
  if (s === '') return null;
  const n = parseFloat(s);
  return (isNaN(n) || n < 0) ? null : n;
}

function handleCCCsvUpload(input) {
  const file = input.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    const rawRows = String(e.target.result).split(/\r?\n/).filter(l => l.trim());
    if (!rawRows.length) { showToast('Empty file', 'error'); return; }

    // Auto-detect the delimiter from the first line (comma / tab / semicolon).
    const first = rawRows[0];
    const delim = [['\t', (first.match(/\t/g) || []).length], [';', (first.match(/;/g) || []).length], [',', (first.match(/,/g) || []).length]]
      .sort((a, b) => b[1] - a[1])[0][0];

    // Column detection from the header row (if present).
    const header = ccParseCsvLine(rawRows[0], delim).map(c => c.toLowerCase());
    const findCol = (...preds) => { for (const pred of preds) { const i = header.findIndex(pred); if (i >= 0) return i; } return -1; };
    const skuIdx   = findCol(c => c === 'sku', c => c.includes('sku') || c.includes('item id') || c.includes('code'));
    const nameIdx  = findCol(c => c === 'name', c => c.includes('name') || c.includes('product') || c.includes('item'));
    const cpIdx    = findCol(c => c === 'client_price' || c === 'client price', c => c.includes('client') && c.includes('price'));
    const gpIdx    = header.findIndex((c, i) => i !== cpIdx && (c === 'global_price' || c === 'price' || c === 'mrp' || c.includes('price') || c === 'rate' || c === 'amount'));
    const hasHeader = skuIdx >= 0 || nameIdx >= 0 || cpIdx >= 0;
    const dataRows = rawRows.slice(hasHeader ? 1 : 0);

    const assignedSkus = ccGetAssignedSkus();
    const skuMap  = new Map(_ccAllInventory.map(i => [i.sku, i]));
    const nameMap = new Map(_ccAllInventory.map(i => [ccNormName(i.name), i]));
    const matched = [], unmatched = [], alreadyIn = [];
    const seen = new Set();

    for (const line of dataRows) {
      const cols = ccParseCsvLine(line, delim);
      const skuVal  = (cols[skuIdx  >= 0 ? skuIdx  : 0] || '').trim();
      const nameVal = (cols[nameIdx >= 0 ? nameIdx : (skuIdx >= 0 ? 1 : -1)] || '').trim();
      if (!skuVal && !nameVal) continue; // blank row

      // Match by SKU first, then fall back to product name.
      const item = skuMap.get(skuVal) || nameMap.get(ccNormName(nameVal)) || (skuVal ? nameMap.get(ccNormName(skuVal)) : null);
      const label = skuVal || nameVal;
      if (!item) { unmatched.push(label); continue; }
      if (seen.has(item.sku)) continue;
      seen.add(item.sku);

      // Client price: explicit client_price column, else a price the user typed
      // in the price/global column that differs from the catalogue's own price.
      let clientPrice = cpIdx >= 0 ? ccParsePrice(cols[cpIdx]) : null;
      if (clientPrice == null && gpIdx >= 0) {
        const gp = ccParsePrice(cols[gpIdx]);
        if (gp != null && gp !== (item.unit_price ?? null)) clientPrice = gp;
      }

      if (assignedSkus.has(item.sku)) alreadyIn.push(item.sku);
      else matched.push({ item, clientPrice });
    }
    showCCCsvPreview(matched, unmatched, alreadyIn);
  };
  reader.readAsText(file);
  input.value = ''; // allow re-upload of same file
}

function showCCCsvPreview(matched, unmatched, alreadyIn) {
  const panel = document.getElementById('cc-csv-preview');
  if (!panel) return;
  // Stash the matched rows (item + parsed client price) for the approve step.
  _ccCsvMatched = matched;
  panel.style.display = '';
  panel.innerHTML = `
    <div style="font-size:.78rem;font-weight:800;color:#166534;margin-bottom:4px">
      Preview — ${matched.length} to add · ${alreadyIn.length} already assigned · ${unmatched.length} not found
    </div>
    <div style="font-size:.72rem;color:var(--text-muted);margin-bottom:10px">Review the products and client prices below, then approve. Only products that match this app's catalogue are imported.</div>
    ${matched.length ? `
      <div style="max-height:150px;overflow-y:auto;margin-bottom:10px;display:flex;flex-direction:column;gap:4px">
        ${matched.map(m=>{
          const gp = m.item.unit_price ?? 0;
          const custom = m.clientPrice != null;
          return `<div style="display:flex;align-items:center;gap:8px;font-size:.8rem;padding:4px 8px;background:var(--surface);border-radius:6px;border:1px solid #bbf7d0">
            <span>${m.item.emoji||'📦'}</span>
            <span style="font-weight:600;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${h(m.item.name)}</span>
            <span class="u-muted" style="flex-shrink:0">${m.item.sku}</span>
            <span style="flex-shrink:0;font-weight:700;color:${custom?'#1d4ed8':'var(--text-muted)'}">
              ₹${custom ? m.clientPrice : gp}${custom ? '' : ' <span style="font-weight:400">(global)</span>'}
            </span>
          </div>`;
        }).join('')}
      </div>` : ''}
    ${unmatched.length ? `
      <div style="font-size:.74rem;color:var(--danger);margin-bottom:10px">
        ⚠ Not in this app's catalogue (skipped): <strong>${unmatched.map(h).join(', ')}</strong>
      </div>` : ''}
    ${alreadyIn.length ? `
      <div style="font-size:.74rem;color:var(--text-muted);margin-bottom:10px">
        Already assigned (skipped): ${alreadyIn.map(h).join(', ')}
      </div>` : ''}
    <div style="display:flex;gap:8px">
      ${matched.length ? `<button class="btn btn-sm" style="background:var(--success);color:#fff;border:none;padding:5px 14px;font-size:.8rem"
        ${dataAct('confirmCCCsvImport')}>
        ✓ Approve &amp; Add ${matched.length} Item${matched.length!==1?'s':''}</button>` : ''}
      <button class="btn btn-sm btn-secondary" style="font-size:.8rem" ${dataAct('hideEl', 'cc-csv-preview')}>Cancel</button>
    </div>`;
}

async function confirmCCCsvImport() {
  const matched = _ccCsvMatched || [];
  if (!matched.length || !_ccClientId) return;
  const btn = document.querySelector('#cc-csv-preview .btn-sm');
  if (btn) { btn.disabled = true; btn.textContent = 'Adding…'; }
  const items = matched.map(m => ({ sku: m.item.sku, client_price: m.clientPrice }));
  const res = await api(`/clients/${_ccClientId}/catalog`, {
    method:'POST', body: JSON.stringify({ items })
  });
  if (!res) { if (btn) { btn.disabled=false; btn.textContent=`✓ Approve & Add ${matched.length} Items`; } return; }
  const list = document.getElementById('cc-assigned-list');
  if (list) {
    list.querySelector('.cc-empty')?.remove();
    matched.forEach(m => {
      // Insert the assigned row carrying the imported client price.
      list.insertAdjacentHTML('afterbegin', ccAssignedRow({ ...m.item, client_price: m.clientPrice }));
    });
  }
  updateCCCount(matched.length);
  document.getElementById('cc-csv-preview').style.display = 'none';
  _ccCsvMatched = null;
  renderCCSearchResults();
  showToast(`${matched.length} item${matched.length!==1?'s':''} imported${res.priced?` · ${res.priced} priced`:''}`);
}

const ZONE_DEFAULTS = ['EGL','BTP','BTM','PV','FW','Other'];
// Zones are admin-managed (Settings → Zones); cache after first load so the
// client form can render them synchronously.
async function loadZones(force) {
  if (APP._zones && !force) return APP._zones;
  const z = await api('/zones').catch(() => null);
  APP._zones = (Array.isArray(z) && z.length) ? z : ZONE_DEFAULTS.map(c => ({ code: c, label: c }));
  return APP._zones;
}
function zoneOptionsHTML(selected) {
  const list = (APP._zones && APP._zones.length) ? APP._zones : ZONE_DEFAULTS.map(c => ({ code: c, label: c }));
  const codes = list.map(z => z.code);
  const opts = ['<option value="">— Select Zone —</option>']
    .concat(list.map(z => `<option value="${h(z.code)}"${selected === z.code ? ' selected' : ''}>${h(z.label || z.code)}</option>`));
  // keep a since-removed zone visible so editing a client doesn't silently drop it
  if (selected && !codes.includes(selected)) opts.push(`<option value="${h(selected)}" selected>${h(selected)} (removed)</option>`);
  return opts.join('');
}

function clientFormFields(prefix, c={}) {
  return `
    <div class="grid-2">
      <div class="form-group"><label>Company Name *</label><input type="text" id="${prefix}-name" value="${c.name||''}"></div>
      <div class="form-group"><label>Location Zone</label>
        <select id="${prefix}-zone">${zoneOptionsHTML(c.zone)}</select>
      </div>
    </div>
    <div class="grid-2">
      <div class="form-group"><label>Contact Name</label><input type="text" id="${prefix}-cname" value="${c.contact_name||''}"></div>
      <div class="form-group"><label>Contact Phone</label><input type="tel" id="${prefix}-phone" value="${c.contact_phone||''}" placeholder="+91 98765 43210"></div>
    </div>
    <div class="form-group"><label>Contact Email</label><input type="email" id="${prefix}-email" value="${c.contact_email||''}"></div>
    <div class="form-group"><label>Full Address</label>
      <textarea id="${prefix}-address" rows="2" style="width:100%;border:1.5px solid var(--border);border-radius:8px;padding:8px 12px;font-size:.84rem;resize:vertical">${c.address||''}</textarea>
    </div>
    <div class="form-group">
      <label>Map Location <span style="font-size:.72rem;color:var(--text-muted);font-weight:400">(paste Google Maps link, or lat,lng e.g. 12.9716,77.5946)</span></label>
      <input type="text" id="${prefix}-mappin" value="${c.map_pin||''}" placeholder="https://maps.google.com/... or 12.9716,77.5946">
    </div>
    <div class="grid-2">
      <div class="form-group">
        <label>PAN <span style="font-size:.72rem;color:var(--text-muted);font-weight:400">(optional — 10 chars, e.g. ABCDE1234F)</span></label>
        <input type="text" id="${prefix}-pan" value="${c.pan||''}" placeholder="ABCDE1234F"
          maxlength="10" spellcheck="false" style="text-transform:uppercase;letter-spacing:.04em"
          ${dataInputEl('maskUpper', 10)}>
        <div id="${prefix}-pan-msg" style="font-size:.72rem;margin-top:4px;min-height:1em"></div>
      </div>
      <div class="form-group">
        <label>GST Number <span style="font-size:.72rem;color:var(--text-muted);font-weight:400">(optional — 15-char GSTIN)</span></label>
        <input type="text" id="${prefix}-gstin" value="${c.gstin||''}" placeholder="29ABCDE1234F1ZW"
          maxlength="15" autocapitalize="characters" spellcheck="false"
          style="text-transform:uppercase;letter-spacing:.04em"
          ${dataInputEl('onGstInput', prefix)}>
        <div id="${prefix}-gstin-msg" style="font-size:.72rem;margin-top:4px;min-height:1em"></div>
      </div>
    </div>
    <div class="grid-2">
      <div class="form-group"><label>Monthly Budget (₹)</label><input type="number" id="${prefix}-budget" value="${c.monthly_budget||500000}"></div>
      <div class="form-group"><label>Approval Threshold (₹)</label><input type="number" id="${prefix}-threshold" value="${c.approval_threshold||100000}"></div>
    </div>
    <div class="form-group">
      <label style="display:flex;align-items:center;gap:8px;cursor:pointer;text-transform:none;letter-spacing:0">
        <input type="checkbox" id="${prefix}-delaytrack" ${c.delay_tracking_enabled?'checked':''} style="width:16px;height:16px;flex-shrink:0">
        <span style="font-weight:600">Per-item delivery updates
          <span style="font-size:.72rem;color:var(--text-muted);font-weight:400">— when a line is delayed, show this client the per-item status, ETA &amp; reason</span></span>
      </label>
    </div>`;
}

// Canonical formats. PAN: 5 letters + 4 digits + 1 letter. GSTIN: 2-digit state
// code + PAN + entity digit + 'Z' + checksum. The GSTIN embeds the PAN at 3–12.
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

// GSTIN 15th-character checksum (GSTN mod-36 algorithm) — catches single-char typos.
const GSTIN_CP = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
function gstinChecksumOk(g) {
  let factor = 2, sum = 0; const m = GSTIN_CP.length;
  for (let i = 13; i >= 0; i--) {
    let d = factor * GSTIN_CP.indexOf(g[i]);
    factor = factor === 2 ? 1 : 2;
    d = Math.floor(d / m) + (d % m);
    sum += d;
  }
  return GSTIN_CP[(m - (sum % m)) % m] === g[14];
}

function taxMsg(prefix, field, text) {
  const el = document.getElementById(prefix + '-' + field);
  const msg = document.getElementById(prefix + '-' + field + '-msg');
  if (msg) { msg.textContent = text || ''; msg.style.color = text ? 'var(--danger)' : ''; }
  if (el) el.style.borderColor = text ? 'var(--danger)' : 'var(--border)';
}

// Live GST input: sanitise, and auto-fill PAN from the GSTIN when PAN is empty.
function onGstInput(prefix, el) {
  el.value = el.value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 15);
  if (GSTIN_RE.test(el.value)) {
    const panEl = document.getElementById(prefix + '-pan');
    if (panEl && !panEl.value.trim()) panEl.value = el.value.slice(2, 12);
  }
}

// Read + validate the client's PAN and GSTIN together. Both optional; when
// present each must match its format, and a present pair must agree.
// Returns { ok, gstin, pan } with normalised values.
function readTaxIds(prefix) {
  const pan = (document.getElementById(prefix + '-pan')?.value || '').trim().toUpperCase();
  const gstin = (document.getElementById(prefix + '-gstin')?.value || '').trim().toUpperCase();
  taxMsg(prefix, 'pan', ''); taxMsg(prefix, 'gstin', '');

  if (pan && !PAN_RE.test(pan)) {
    taxMsg(prefix, 'pan', 'PAN must be 5 letters, 4 digits, 1 letter (e.g. ABCDE1234F).');
    return { ok: false };
  }
  if (gstin && !GSTIN_RE.test(gstin)) {
    taxMsg(prefix, 'gstin', 'Enter a valid 15-character GSTIN (e.g. 29ABCDE1234F1ZW).');
    return { ok: false };
  }
  if (gstin && !gstinChecksumOk(gstin)) {
    taxMsg(prefix, 'gstin', 'GST number checksum is invalid — check for a typo.');
    return { ok: false };
  }
  let finalPan = pan;
  if (gstin) {
    const embedded = gstin.slice(2, 12);
    if (pan && pan !== embedded) {
      taxMsg(prefix, 'gstin', 'GST number does not match the PAN (PAN is chars 3–12 of the GSTIN).');
      return { ok: false };
    }
    finalPan = pan || embedded;
  }
  return { ok: true, gstin, pan: finalPan };
}

async function addClientModal() {
  await loadZones();
  // Zoho-synced contacts for the name dropdown (internal admins; needs the mirror filled).
  let picker = '';
  if (['super_admin', 'ops_admin', 'ops_manager'].includes(APP.user?.role)) {
    const z = await api('/zoho-contacts').catch(() => null);
    const avail = ((z && z.contacts) || []).filter(c => !c.already_client);
    APP._zohoContacts = avail;
    if (avail.length) {
      picker = `<div class="form-group"><label>Pull name from Zoho (optional)</label>
        <select id="cl-zoho" ${dataChange('clientSyncPrefill')} style="width:100%;padding:8px;border:1px solid var(--border);border-radius:6px">
          <option value="">— Select a Zoho contact —</option>
          ${avail.map((c, i) => `<option value="${i}">${h(c.name)}${c.gstin ? ' · ' + h(c.gstin) : ''}</option>`).join('')}
        </select></div>`;
    }
  }
  const display = `<div class="form-group"><label>Display name (short — shown in lists)</label>
    <input type="text" id="cl-display" placeholder="e.g. ServiceNow · EGL" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:6px"></div>
    <input type="hidden" id="cl-zohoid">`;
  openModal('Add Client', picker + display + clientFormFields('cl'),
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     <button class="btn btn-primary" ${dataAct('saveClient')}>Add Client</button>`);
}
function clientSyncPrefill() {
  const sel = document.getElementById('cl-zoho'); if (!sel || sel.value === '') return;
  const c = (APP._zohoContacts || [])[+sel.value]; if (!c) return;
  const set = (id, v) => { const e = document.getElementById(id); if (e && v != null) e.value = v; };
  set('cl-name', c.name);
  set('cl-address', c.billing_address || '');
  set('cl-gstin', c.gstin || '');
  set('cl-zohoid', c.zoho_contact_id || '');
  const dn = document.getElementById('cl-display');
  if (dn && !dn.value) dn.value = String(c.name || '').split(/\s+/).slice(0, 2).join(' ');
}

async function saveClient() {
  const body = {
    name: document.getElementById('cl-name').value.trim(),
    display_name: (document.getElementById('cl-display') || {}).value || '',
    zoho_contact_id: (document.getElementById('cl-zohoid') || {}).value || '',
    contact_name: document.getElementById('cl-cname').value,
    contact_email: document.getElementById('cl-email').value,
    contact_phone: document.getElementById('cl-phone').value,
    zone: document.getElementById('cl-zone').value,
    address: document.getElementById('cl-address').value,
    map_pin: document.getElementById('cl-mappin').value.trim(),
    monthly_budget: +document.getElementById('cl-budget').value,
    approval_threshold: +document.getElementById('cl-threshold').value,
  };
  if (!body.name) { showToast('Company name required','error'); return; }
  const tax = readTaxIds('cl');
  if (!tax.ok) { showToast('Check the PAN / GST number','error'); return; }
  body.gstin = tax.gstin; body.pan = tax.pan;
  const res = await api('/clients', { method:'POST', body: JSON.stringify(body) });
  if (!res) return;
  // Per-item delivery updates default off; opt in via a follow-up PATCH if ticked.
  if (document.getElementById('cl-delaytrack')?.checked && res.id) {
    await api('/clients/' + res.id, { method:'PATCH', body: JSON.stringify({ delay_tracking_enabled: 1 }) }).catch(()=>{});
  }
  closeModal();
  showToast('Client added'); navigate('clients');
}

/* Open client detail from anywhere (e.g. dashboard Top Clients) by id */
async function openClientDetail(id) {
  const clients = await api('/clients').catch(()=>null);
  const c = (clients||[]).find(x => x.id === id);
  if (!c) { showToast('Client not found', 'error'); return; }
  viewClientModal(c);
}

function viewClientModal(c) {
  const hColor = c.health_score>=85?'var(--success)':c.health_score>=70?'#d97706':'var(--danger)';
  const mapUrl = mapsLink(c.map_pin, c.address);
  openModal(`Client: ${c.name}`, `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px">
      <div><div class="u-muted-xs">Company Name</div><div class="u-b600">${h(c.name)}</div></div>
      <div><div class="u-muted-xs">Zone</div><div class="u-b600">${c.zone||'—'}</div></div>
      <div><div class="u-muted-xs">Contact Name</div><div class="u-b600">${c.contact_name||'—'}</div></div>
      <div><div class="u-muted-xs">Contact Email</div><div class="u-b600">${c.contact_email?`<a href="mailto:${h(c.contact_email)}" style="color:var(--blue)">${h(c.contact_email)}</a>`:'—'}</div></div>
      <div><div class="u-muted-xs">Contact Phone</div><div class="u-b600">${c.contact_phone||'—'}</div></div>
      <div><div class="u-muted-xs">GST Number</div><div style="font-weight:600;letter-spacing:.03em">${c.gstin||'—'}</div></div>
      <div><div class="u-muted-xs">PAN</div><div style="font-weight:600;letter-spacing:.03em">${c.pan||'—'}</div></div>
      <div><div class="u-muted-xs">Health Score</div><div style="font-weight:700;color:${hColor}">★ ${c.health_score||0}/100</div></div>
      <div><div class="u-muted-xs">Monthly Budget</div><div class="u-b600">${fmt(c.monthly_budget)}</div></div>
      <div><div class="u-muted-xs">Approval Threshold</div><div class="u-b600">${fmt(c.approval_threshold)}</div></div>
      <div><div class="u-muted-xs">Spent This Month</div><div class="u-b600">${fmt(c.spent_this_month)}</div></div>
      <div><div class="u-muted-xs">Status</div><div class="u-b600">${c.active===0?'<span class="u-danger">Disabled</span>':'<span style="color:var(--success)">Active</span>'}</div></div>
    </div>
    ${c.address?`<div style="margin-top:14px"><div style="font-size:.72rem;color:var(--text-muted);margin-bottom:4px">Address</div><div style="font-size:.85rem">📍 ${c.address}</div></div>`:''}
    ${mapUrl?`<div style="margin-top:12px"><a href="${mapUrl}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">🗺 View on Google Maps</a></div>`:''}`,
    `<button class="btn btn-primary" ${dataAct('editClientById', _regClient(c))}>Edit</button>
     <button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`);
}

// Budget tile → the per-client-location Budget & PO page (budget vs committed/actual,
// POs, revision history). Backed by /api/locations/:id/budget|pos|budget/history.
const BPO_CATS = ['Tea','Coffee','Milk','Packaging','Consumables'];
const BPO_REASONS = ['New outlet volume','Seasonal demand','New outlet opening','Price revision','Correction / true-up','Other'];
function bpoIsInternal() { return ['super_admin','ops_admin','ops_manager'].includes(APP.user?.role); }
function bpoUsedColor(p) { return p > 100 ? 'var(--danger)' : p >= 80 ? '#d97706' : 'var(--success)'; }

async function clientBudgetById(id) {
  const c = APP._clientById && APP._clientById[id];
  const main = document.getElementById('main-content'); if (!main) return;
  main.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading budget…</p></div>`;
  const r = await api('/clients/' + encodeURIComponent(id) + '/order-locations').catch(() => null);
  const locsAll = (r && r.locations) || [];
  if (!locsAll.length) { main.innerHTML = `<div class="u-muted" style="padding:24px">No locations for ${h((c && c.name) || 'this client')} yet. Add one via 🏢 Locations.</div>`; return; }
  APP._bpo = { clientId: id, clientName: (c && c.name) || '', locId: (locsAll.find(l => l.is_default) || locsAll[0]).id, locs: locsAll, period: '', tab: 'budget' };
  bpoLoad();
}

async function bpoLoad() {
  const s = APP._bpo; const main = document.getElementById('main-content'); if (!main || !s) return;
  main.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading budget…</p></div>`;
  const q = s.period ? ('?period=' + encodeURIComponent(s.period)) : '';
  const [b, posR, hist] = await Promise.all([
    api('/locations/' + s.locId + '/budget' + q).catch(() => null),
    api('/locations/' + s.locId + '/pos').catch(() => null),
    api('/locations/' + s.locId + '/budget/history').catch(() => null),
  ]);
  if (!b || b.error) { main.innerHTML = `<div class="u-muted" style="padding:24px">${h((b && b.error) || 'Could not load the budget.')}</div>`; return; }
  s.data = { b, pos: (posR && posR.pos) || [], hist: (hist && hist.revisions) || [], canDecide: !!(hist && hist.can_decide) };
  bpoRender();
}

function bpoRender() {
  const s = APP._bpo, b = s.data.b, main = document.getElementById('main-content'); if (!main) return;
  const used = b.budget.amount ? Math.round((b.committed + b.actual) / b.budget.amount * 100) : 0;
  const col = bpoUsedColor(used);
  const sp = b.budget.amount ? Math.min(100, b.actual / b.budget.amount * 100) : 0;
  const cm = b.budget.amount ? Math.min(100 - sp, b.committed / b.budget.amount * 100) : 0;
  const locSwitch = s.locs.length > 1
    ? `<select ${dataChangeEl('bpoSetLoc')} style="padding:7px 10px;border:1px solid var(--border);border-radius:8px;font-weight:600">${s.locs.map(l => `<option value="${h(l.id)}"${l.id === s.locId ? ' selected' : ''}>${h(l.display_name)}</option>`).join('')}</select>`
    : `<b>${h(b.display_name)}</b>`;
  const periodSeg = ['Monthly','Quarterly','Yearly'].map(p => `<button class="btn btn-sm" ${dataAct('bpoSetPeriod', p)} style="${b.view.period_type === p ? 'background:var(--navy);color:#fff' : ''}">${p}</button>`).join('');
  const kpis = `<div class="tile-grid" style="grid-template-columns:repeat(4,1fr);margin:14px 0">
    ${tileHtml({ label:'Budget', value:fmt(b.budget.amount), sub:b.budget.period_type, accent:'var(--navy)' })}
    ${tileHtml({ label:'Committed', value:fmt(b.committed), sub:'open orders', accent:'#d97706' })}
    ${tileHtml({ label:'Actual', value:fmt(b.actual), sub:'delivered / invoiced', accent:'var(--danger)' })}
    ${tileHtml({ label:'Remaining', value:fmt(b.remaining), sub:used + '% used', accent:b.remaining < 0 ? 'var(--danger)' : 'var(--success)' })}
  </div>`;
  const bar = `<div style="display:flex;height:11px;border-radius:7px;overflow:hidden;border:1px solid var(--border);background:var(--bg)">
      <div style="width:${sp}%;background:var(--danger)"></div><div style="width:${cm}%;background:#d97706"></div></div>
    <div style="display:flex;justify-content:space-between;margin-top:8px;font-size:.78rem"><span class="u-muted">Remaining = Budget − Committed − Actual · floor ${fmt(b.floor)}</span><span style="font-weight:700;color:${col}">${used}% used</span></div>`;
  const actions = `<div style="display:flex;gap:8px;flex-wrap:wrap;margin:14px 0 4px">
    ${b.can_edit ? `<button class="btn btn-primary" ${dataAct('bpoEdit')}>✎ Edit budget</button>` : '<span class="u-muted" style="font-size:.8rem;align-self:center">🔒 Read-only</span>'}
    ${b.can_new_po ? `<button class="btn btn-secondary" ${dataAct('bpoNewPo')}>＋ New PO</button>` : ''}
    ${b.can_approval ? `<button class="btn btn-secondary" ${dataAct('bpoApproval')}>⚙ Approval</button>` : ''}
    <button class="btn btn-secondary" ${dataAct('bpoReports')}>📊 Reports</button>
  </div>`;
  const tabs = `<div style="display:flex;gap:4px;border-bottom:1px solid var(--border);margin:16px 0">${['budget','pos','history'].map(t => `<button ${dataAct('bpoSetTab', t)} style="font-weight:600;font-size:.85rem;background:none;border:0;border-bottom:2px solid ${s.tab === t ? 'var(--primary)' : 'transparent'};color:${s.tab === t ? 'var(--primary)' : 'var(--text-muted)'};padding:9px 13px;cursor:pointer;margin-bottom:-1px">${({ budget:'Budget', pos:'POs', history:'History' }[t])}</button>`).join('')}</div>`;
  main.innerHTML =
    `<div style="font-size:.84rem;color:var(--text-muted);margin-bottom:10px"><span style="cursor:pointer;font-weight:600;color:var(--primary)" ${dataAct('bpoBack')}>← Client Directory</span> › Budget &amp; PO</div>
     <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
       <div style="font-size:1.2rem;font-weight:800;color:var(--navy)">${locSwitch}</div>
       <div style="display:flex;gap:6px;align-items:center"><span class="u-muted" style="font-size:.72rem;text-transform:uppercase;letter-spacing:.06em;font-weight:600">Period</span>${periodSeg}</div>
     </div>
     <div class="u-muted" style="font-size:.8rem;margin-top:4px">Showing <b>${h(b.view.label)}</b> · ${h(s.clientName)} · ${b.settings.po_mandatory ? 'PO required' : 'PO optional'}</div>
     ${kpis}<div style="padding:16px;background:var(--surface);border:1px solid var(--border);border-radius:14px;box-shadow:0 1px 4px rgba(0,0,0,.08)">${bar}</div>${actions}${tabs}
     <div id="bpo-panel"></div>`;
  bpoPanel();
}

function bpoPanel() {
  const el = document.getElementById('bpo-panel'); if (!el) return;
  const s = APP._bpo;
  if (s.tab === 'pos') el.innerHTML = bpoPosPanel();
  else if (s.tab === 'history') el.innerHTML = bpoHistPanel();
  else el.innerHTML = bpoBudgetPanel();
}
function bpoBudgetPanel() {
  const b = APP._bpo.data.b, ap = b.settings, active = ap.approval_required && ap.approver_user_id;
  return `<div style="display:flex;gap:14px;flex-wrap:wrap;align-items:stretch">
    <div style="flex:2 1 320px;min-width:0;padding:16px;background:var(--surface);border:1px solid var(--border);border-radius:14px;box-shadow:0 1px 4px rgba(0,0,0,.08)">
      <h3 style="margin:0 0 10px;font-size:1rem;color:var(--navy)">This period</h3>
      ${bpoKV('Budget', fmt(b.budget.amount))}${bpoKV('Committed + Actual (floor)', fmt(b.floor))}${bpoKV('Remaining', fmt(b.remaining))}
      ${bpoKV('Alert thresholds', '80% and 100%')}${bpoKV('Set by', b.budget.created_by_type === 'internal' ? 'Our Admin (on behalf)' : 'Client')}
      <div style="margin-top:12px;background:var(--warning-bg,#fdefd4);border-radius:10px;padding:10px 12px;font-size:.8rem">⚠️ Over-budget is <b>warn-only</b> — orders above budget warn and are never blocked.</div>
    </div>
    <div style="flex:1 1 230px;min-width:0;padding:16px;display:flex;flex-direction:column;gap:10px;background:var(--surface);border:1px solid var(--border);border-radius:14px;box-shadow:0 1px 4px rgba(0,0,0,.08)">
      <h3 style="margin:0;font-size:1rem;color:var(--navy)">Approval</h3>
      <div class="u-muted" style="font-size:.82rem">${active ? `On — changes over <b>${ap.threshold_pct}%</b> need an approver.` : (ap.approval_required ? 'Switched on but no approver — stays off.' : 'Off — edits apply immediately.')}</div>
      ${b.can_approval ? `<button class="btn btn-secondary btn-sm" ${dataAct('bpoApproval')}>Approval settings</button>` : '<span class="u-muted" style="font-size:.78rem">Only the Client Admin can change this.</span>'}
      <div class="u-muted" style="font-size:.76rem;margin-top:auto">🔗 PO amount changes are separate amendments (Our Admin / Finance), linked by PO reference.</div>
    </div></div>`;
}
function bpoKV(k, v) { return `<div style="display:flex;gap:12px;padding:5px 0;font-size:.85rem"><div class="u-muted" style="width:150px;flex-shrink:0">${k}</div><div style="font-weight:600">${v}</div></div>`; }

function bpoPosPanel() {
  const s = APP._bpo, pos = s.data.pos;
  const rows = pos.length ? pos.map(p => {
    const up = p.amount ? Math.round((p.committed + p.actual) / p.amount * 100) : 0;
    return `<tr>
      <td><b>${h(p.po_number)}</b><div class="u-muted" style="font-size:.72rem">v${p.version} · 📎 ${h(p.document_name || '')}</div></td>
      <td style="font-size:.8rem">${h(p.type)}</td>
      <td style="font-size:.8rem">${(p.category_scope && p.category_scope.length) ? p.category_scope.map(h).join(', ') : '<span class="u-muted">All</span>'}</td>
      <td style="text-align:right">${fmt(p.amount)}</td><td style="text-align:right">${fmt(p.committed)}</td><td style="text-align:right">${fmt(p.actual)}</td>
      <td style="text-align:right"><b>${fmt(p.balance)}</b></td>
      <td style="font-size:.8rem">${h(p.valid_to || '—')}</td>
      <td style="min-width:90px"><div style="height:6px;border-radius:4px;background:var(--bg);overflow:hidden"><div style="height:100%;width:${Math.min(100, up)}%;background:${bpoUsedColor(up)}"></div></div><div class="u-muted" style="font-size:.72rem">${up}%</div></td>
      <td><span class="badge" style="background:var(--bg);border:1px solid var(--border);font-size:.68rem">${h(p.status)}</span>${s.data.b.can_new_po && p.status === 'Active' ? ` <button class="btn btn-sm" ${dataAct('bpoAmend', p.id, p.po_number, p.amount)} style="font-size:.66rem;padding:2px 7px">Amend</button>` : ''}</td>
    </tr>`;
  }).join('') : `<tr><td colspan="10" class="u-muted" style="text-align:center;padding:22px">No POs for this location.</td></tr>`;
  return `${s.data.b.can_new_po ? `<div style="margin-bottom:10px"><button class="btn btn-sm btn-primary" ${dataAct('bpoNewPo')}>＋ New PO</button></div>` : ''}
    <div style="overflow-x:auto;border:1px solid var(--border);border-radius:12px"><table style="width:100%;min-width:900px;border-collapse:collapse;font-size:.82rem">
    <thead><tr>${['PO no.','Type','Scope','Total','Committed','Actual','Balance','Valid to','Utilisation','Status'].map(c => `<th style="text-align:left;padding:9px 11px;background:var(--bg);font-size:.66rem;text-transform:uppercase;letter-spacing:.04em;color:var(--text-muted)">${c}</th>`).join('')}</tr></thead>
    <tbody>${rows}</tbody></table></div>
    <div class="u-muted" style="font-size:.78rem;margin-top:10px">🔔 Alerts fire at 80% and 100% PO use and 30 days before expiry.</div>`;
}

function bpoHistPanel() {
  const h2 = APP._bpo.data.hist;
  const rows = h2.length ? h2.map(r => {
    const d = (r.new_amount || 0) - (r.old_amount || 0), pct = r.old_amount ? Math.round(d / r.old_amount * 100) : 0;
    const chg = !r.old_amount ? '<span class="badge" style="background:var(--info-bg,#e7f1fb);color:#2563eb;font-size:.66rem">New</span>'
      : d === 0 ? '<span class="u-muted">—</span>' : `<span style="color:${d > 0 ? 'var(--success)' : 'var(--danger)'};font-weight:600">${d > 0 ? '▲ +' : '▼ '}${fmt(Math.abs(d))} (${d > 0 ? '+' : ''}${pct}%)</span>`;
    const src = r.source === 'behalf' ? '<span class="badge" style="background:#efe6fb;color:#7a4bd0;font-size:.66rem">On behalf</span>' : '<span class="badge" style="background:var(--info-bg,#e9ebff);color:var(--primary);font-size:.66rem">Direct</span>';
    const st = r.status === 'pending' ? '<span class="badge" style="background:var(--warning-bg,#fdefd4);color:#9a5b00;font-size:.66rem">⏳ Pending</span>'
      : r.status === 'rejected' ? `<span class="badge" style="background:var(--danger-soft-bg,#fbe4e7);color:var(--danger);font-size:.66rem">✕ Rejected</span>${r.reject_reason ? `<div class="u-muted" style="font-size:.68rem">${h(r.reject_reason)}</div>` : ''}`
      : `<span class="badge" style="background:var(--success-soft-bg,#e3f5ec);color:var(--success);font-size:.66rem">✓ Applied</span>${r.decided_by_name ? `<div class="u-muted" style="font-size:.68rem">by ${h(r.decided_by_name)}</div>` : ''}`;
    const canAct = APP._bpo.data.canDecide && r.status === 'pending' && r.changed_by !== APP.user?.sub;
    const acts = canAct ? `<div style="margin-top:5px;display:flex;gap:6px"><button class="btn btn-sm" style="padding:2px 9px;background:var(--success,#17724b);color:#fff;border:none" ${dataAct('bpoApproveRev', r.id)}>Approve</button><button class="btn btn-sm" style="padding:2px 9px" ${dataAct('bpoRejectRev', r.id)}>Reject</button></div>` : '';
    return `<tr>
      <td class="u-muted" style="font-size:.76rem;white-space:nowrap">${h(bpoDT(r.created_at))}<div style="font-size:.7rem">eff. ${h(r.effective_from || '')}</div></td>
      <td style="font-size:.8rem">${h(r.changed_by_name || '')}<div class="u-muted" style="font-size:.7rem">${h(r.changed_role || '')}</div></td>
      <td>${src}</td><td style="font-size:.8rem">${h(r.period_label || '')}</td>
      <td style="white-space:nowrap">${r.old_amount ? fmt(r.old_amount) : '—'} → <b>${fmt(r.new_amount)}</b></td>
      <td>${chg}</td>
      <td style="font-size:.8rem">${r.po_ref ? '<b>' + h(r.po_ref) + '</b>' : '<span class="u-muted">—</span>'}</td>
      <td style="font-size:.8rem">${h(r.reason || '')}${r.note ? `<div class="u-muted" style="font-size:.7rem">${h(r.note)}</div>` : ''}${r.attachment_name ? `<div class="u-muted" style="font-size:.7rem">📎 ${h(r.attachment_name)}</div>` : ''}</td>
      <td>${st}${acts}</td></tr>`;
  }).join('') : `<tr><td colspan="9" class="u-muted" style="text-align:center;padding:22px">No revisions yet.</td></tr>`;
  return `<div class="u-muted" style="font-size:.8rem;margin-bottom:10px">Append-only — revisions can't be edited or deleted.</div>
    <div style="overflow-x:auto;border:1px solid var(--border);border-radius:12px"><table style="width:100%;min-width:860px;border-collapse:collapse;font-size:.82rem">
    <thead><tr>${['When','Changed by','Source','Period','Old → New','Change','PO ref','Reason','Status'].map(c => `<th style="text-align:left;padding:9px 11px;background:var(--bg);font-size:.66rem;text-transform:uppercase;letter-spacing:.04em;color:var(--text-muted)">${c}</th>`).join('')}</tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}
function bpoDT(s) { if (!s) return ''; const d = new Date(String(s).replace(' ', 'T') + (String(s).endsWith('Z') ? '' : 'Z')); return isNaN(d) ? String(s) : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) + ', ' + d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }); }

async function bpoApproveRev(id) {
  const r = await api('/budget-revisions/' + id + '/approve', { method: 'POST', body: '{}' });
  if (!r) return; // api() already surfaced the error
  showToast('Revision approved — budget updated.'); bpoLoad();
}
function bpoRejectRev(id) {
  openModal('Reject budget change',
    `<div class="form-group"><label>Reason for rejection <span style="color:var(--danger)">*</span></label><textarea id="rej-c" rows="3" placeholder="The requester will see this"></textarea></div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button><button class="btn btn-danger" ${dataAct('bpoRejectSubmit', id)}>Reject change</button>`);
}
async function bpoRejectSubmit(id) {
  const comment = (document.getElementById('rej-c')?.value || '').trim();
  if (!comment) { showToast('A reason is required', 'error'); return; }
  const r = await api('/budget-revisions/' + id + '/reject', { method: 'POST', body: JSON.stringify({ comment }) });
  if (!r) return; // api() already surfaced the error
  closeModal(); showToast('Revision rejected — requester notified.'); bpoLoad();
}

function bpoBack() { navigate('clients'); }
function bpoSetTab(t) { APP._bpo.tab = t; bpoRender(); }
function bpoSetPeriod(p) { APP._bpo.period = p; bpoLoad(); }
function bpoSetLoc(el) { APP._bpo.locId = el.value; APP._bpo.period = ''; APP._bpo.tab = 'budget'; bpoLoad(); }

function bpoEdit() {
  const b = APP._bpo.data.b, onBehalf = bpoIsInternal(), cur = b.budget.amount;
  openModal('Edit budget' + (onBehalf ? ' · <span class="badge" style="background:#efe6fb;color:#7a4bd0">On behalf of client</span>' : ''),
    `<div class="u-muted" style="font-size:.8rem;margin-bottom:10px">${h(b.display_name)} · current <b>${fmt(cur)}</b> · ${h(b.budget.period_type)} · floor ${fmt(b.floor)}</div>
     <div class="form-group"><label>New amount</label><input type="number" id="bp-amt" value="${cur}"><div id="bp-amt-err" style="color:var(--danger);font-size:.74rem;font-weight:600;margin-top:4px"></div></div>
     <div id="bp-change" style="font-size:.84rem;margin-bottom:8px"></div>
     <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
       <div class="form-group"><label>Period type</label><select id="bp-pt">${['Monthly','Quarterly','Yearly'].map(p => `<option${p === b.budget.period_type ? ' selected' : ''}>${p}</option>`).join('')}</select></div>
       <div class="form-group"><label>PO reference ${onBehalf ? '<span style="color:var(--danger)">*</span>' : '<span class="u-muted">(optional)</span>'}</label><input type="text" id="bp-po" placeholder="PO-26-0142"></div>
     </div>
     <div class="form-group"><label>Effective from</label><select id="bp-eff"><option value="now">Immediately</option><option value="next">Start of next period</option></select></div>
     <div class="form-group"><label>Reason <span style="color:var(--danger)">*</span></label><select id="bp-reason"><option value="">— Select —</option>${BPO_REASONS.map(r => `<option>${r}</option>`).join('')}</select></div>
     <div class="form-group"><label>Note</label><textarea id="bp-note" rows="2"></textarea></div>
     <div class="form-group"><label>Attachment</label><input type="file" id="bp-file"></div>
     <div id="bp-appr" class="u-muted" style="font-size:.8rem"></div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button><button class="btn btn-primary" ${dataAct('bpoSaveEdit')}>Save revision</button>`);
  const upd = () => {
    const n = parseFloat(document.getElementById('bp-amt').value) || 0, d = n - cur, pct = cur ? Math.round(d / cur * 100) : 0;
    document.getElementById('bp-change').innerHTML = d === 0 ? '<span class="u-muted">No change</span>' : `<span style="color:${d > 0 ? 'var(--success)' : 'var(--danger)'};font-weight:600">${d > 0 ? '+' : ''}${fmt(d)} (${d > 0 ? '+' : ''}${pct}%)</span>`;
    document.getElementById('bp-amt-err').textContent = n < b.floor ? `Minimum allowed is ${fmt(b.floor)} (committed + actual).` : '';
    const ap = b.settings, act = ap.approval_required && ap.approver_user_id, needs = act && Math.abs(pct) >= ap.threshold_pct && d !== 0;
    document.getElementById('bp-appr').innerHTML = act ? (needs ? `⏳ Over the ${ap.threshold_pct}% threshold — saves as <b>Pending approval</b>.` : `Within the ${ap.threshold_pct}% threshold — applies immediately.`) : '';
  };
  const amt = document.getElementById('bp-amt'); amt.oninput = upd; document.getElementById('bp-eff').onchange = upd; upd();
}
async function bpoSaveEdit() {
  const b = APP._bpo.data.b, onBehalf = bpoIsInternal();
  const n = parseFloat(document.getElementById('bp-amt').value) || 0;
  const reason = document.getElementById('bp-reason').value, po = document.getElementById('bp-po').value.trim();
  if (n < b.floor) { showToast(`Minimum allowed is ${fmt(b.floor)}`, 'error'); return; }
  if (!reason) { showToast('A reason is required', 'error'); return; }
  if (onBehalf && !po) { showToast('A PO reference is required (on behalf of client)', 'error'); return; }
  const f = document.getElementById('bp-file'); const fname = (f.files && f.files[0]) ? f.files[0].name : '';
  const body = { new_amount: n, period_type: document.getElementById('bp-pt').value, po_ref: po, reason, note: document.getElementById('bp-note').value.trim(), attachment_name: fname, effective_kind: document.getElementById('bp-eff').value };
  const r = await api('/locations/' + APP._bpo.locId + '/budget/revise', { method: 'POST', body: JSON.stringify(body) }).catch(() => null);
  if (!r || r.error) { showToast((r && r.error) || 'Could not save', 'error'); return; }
  closeModal(); showToast(r.status === 'pending' ? 'Saved as Pending approval — Client Admin notified.' : 'Revision applied — Client Admin notified' + (onBehalf ? ' · Account Manager copied.' : '.'));
  APP._bpo.tab = 'history'; bpoLoad();
}

function bpoNewPo() {
  openModal('New purchase order',
    `<div class="u-muted" style="font-size:.8rem;margin-bottom:8px">For ${h(APP._bpo.data.b.display_name)}</div>
     <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
       <div class="form-group"><label>PO number <span style="color:var(--danger)">*</span></label><input id="np-no" placeholder="PO-26-0160"></div>
       <div class="form-group"><label>Type</label><select id="np-type"><option>Blanket</option><option>Standard</option></select></div>
       <div class="form-group"><label>Valid from</label><input type="date" id="np-from"></div>
       <div class="form-group"><label>Valid to</label><input type="date" id="np-to"></div>
     </div>
     <div class="form-group"><label>Total amount <span style="color:var(--danger)">*</span></label><input type="number" id="np-amt" placeholder="0"></div>
     <div class="form-group"><label>Category scope <span class="u-muted">(none = all)</span></label><div style="display:flex;flex-wrap:wrap;gap:8px">${BPO_CATS.map(c => `<label style="display:inline-flex;gap:5px;align-items:center;font-size:.82rem;border:1px solid var(--border);border-radius:999px;padding:5px 10px"><input type="checkbox" class="np-cat" value="${c}">${c}</label>`).join('')}</div></div>
     <div class="form-group"><label>PO document (PDF)</label><input type="file" id="np-doc" accept="application/pdf"></div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button><button class="btn btn-primary" ${dataAct('bpoSaveNewPo')}>Create PO</button>`);
}
async function bpoSaveNewPo() {
  const no = document.getElementById('np-no').value.trim(), amt = parseFloat(document.getElementById('np-amt').value) || 0;
  if (!no) { showToast('PO number is required', 'error'); return; }
  if (!(amt > 0)) { showToast('Enter a PO amount', 'error'); return; }
  const scope = [].slice.call(document.querySelectorAll('.np-cat:checked')).map(c => c.value);
  const f = document.getElementById('np-doc'); const fname = (f.files && f.files[0]) ? f.files[0].name : '';
  const body = { po_number: no, type: document.getElementById('np-type').value, valid_from: document.getElementById('np-from').value, valid_to: document.getElementById('np-to').value, amount: amt, category_scope: scope, document_name: fname };
  const r = await api('/locations/' + APP._bpo.locId + '/pos', { method: 'POST', body: JSON.stringify(body) }).catch(() => null);
  if (!r || r.error) { showToast((r && r.error) || 'Could not create PO', 'error'); return; }
  closeModal(); showToast(no + ' created — Active.'); APP._bpo.tab = 'pos'; bpoLoad();
}
function bpoAmend(poId, poNo, cur) {
  openModal('Amend ' + h(poNo),
    `<div class="u-muted" style="font-size:.8rem;margin-bottom:8px">Current amount <b>${fmt(cur)}</b>. An amendment keeps its own version history.</div>
     <div class="form-group"><label>New amount <span style="color:var(--danger)">*</span></label><input type="number" id="am-amt" value="${cur}"></div>
     <div class="form-group"><label>Reason <span style="color:var(--danger)">*</span></label><input id="am-reason" placeholder="e.g. Client PO top-up"></div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button><button class="btn btn-primary" ${dataAct('bpoSaveAmend', poId)}>Save amendment</button>`);
}
async function bpoSaveAmend(poId) {
  const amt = parseFloat(document.getElementById('am-amt').value) || 0, reason = document.getElementById('am-reason').value.trim();
  if (!(amt > 0) || !reason) { showToast('Enter the new amount and a reason', 'error'); return; }
  const r = await api('/client-pos/' + poId + '/amend', { method: 'POST', body: JSON.stringify({ new_amount: amt, reason }) }).catch(() => null);
  if (!r || r.error) { showToast((r && r.error) || 'Could not amend', 'error'); return; }
  closeModal(); showToast('PO amended.'); bpoLoad();
}
async function bpoApproval() {
  const b = APP._bpo.data.b, ap = b.settings;
  const users = ((await api('/users').catch(() => [])) || []).filter(u => u.role === 'client_approver' && u.client_id === APP._bpo.clientId);
  const opts = users.length ? users.map(u => `<option value="${h(u.id)}"${ap.approver_user_id === u.id ? ' selected' : ''}>${h(u.name)} (Client Approver)</option>`).join('') : '';
  openModal('Approval settings',
    `<div class="u-muted" style="font-size:.8rem;margin-bottom:8px">${h(APP._bpo.clientName)} · applies to all its locations</div>
     <label style="display:flex;gap:8px;align-items:center;margin-bottom:12px"><input type="checkbox" id="ap-en"${ap.approval_required ? ' checked' : ''}> <b>Approval required</b></label>
     <div class="form-group"><label>Approve changes greater than (%)</label><input type="number" id="ap-thr" value="${ap.threshold_pct}" min="1" max="100" style="max-width:120px"></div>
     <div class="form-group"><label>Second approver <span style="color:var(--danger)">*</span></label><select id="ap-appr"><option value="">— Nominate a Client Approver —</option>${opts}</select>
       <div class="u-muted" style="font-size:.74rem;margin-top:4px">${users.length ? "The requester can't approve their own change — nominate someone, or approval stays off." : 'No Client Approver exists for this client yet. Add one in Users, then nominate here; until then approval stays off.'}</div></div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button><button class="btn btn-primary" ${dataAct('bpoSaveApproval')}>Save</button>`);
}
async function bpoSaveApproval() {
  const body = { approval_required: document.getElementById('ap-en').checked, threshold_pct: parseInt(document.getElementById('ap-thr').value, 10) || 20, approver_user_id: document.getElementById('ap-appr').value || '' };
  const r = await api('/clients/' + APP._bpo.clientId + '/budget-settings', { method: 'PUT', body: JSON.stringify(body) }).catch(() => null);
  if (!r || r.error) { showToast((r && r.error) || 'Could not save', 'error'); return; }
  closeModal(); showToast(r.approval_required ? 'Approval turned on.' : (body.approval_required ? 'Saved — add an approver to activate.' : 'Approval turned off.')); bpoLoad();
}

// Budget & PO reports (scoped server-side to the locations the caller can see).
async function bpoReports() {
  const main = document.getElementById('main-content'); if (!main) return;
  main.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading reports…</p></div>`;
  const r = await api('/budget-po/reports').catch(() => null);
  if (!r || r.error) { main.innerHTML = `<div class="u-muted" style="padding:24px">Could not load reports.</div>`; return; }
  const money = (n) => fmt(n || 0);
  const tbl = (cols, rows) => `<div style="overflow-x:auto;border:1px solid var(--border);border-radius:12px"><table style="width:100%;min-width:560px;border-collapse:collapse;font-size:.82rem"><thead><tr>${cols.map(c => `<th style="text-align:left;padding:9px 11px;background:var(--bg);font-size:.66rem;text-transform:uppercase;letter-spacing:.04em;color:var(--text-muted)">${c}</th>`).join('')}</tr></thead><tbody>${rows || `<tr><td colspan="${cols.length}" class="u-muted" style="text-align:center;padding:18px">Nothing to show.</td></tr>`}</tbody></table></div>`;
  const sec = (title, sub, inner) => `<div style="margin-bottom:18px"><div style="font-weight:700;color:var(--navy);margin-bottom:3px">${title}</div><div class="u-muted" style="font-size:.78rem;margin-bottom:8px">${sub}</div>${inner}</div>`;
  const util = tbl(['PO no.', 'Location', 'Total', 'Used', 'Utilisation', 'Status'], (r.po_utilisation || []).map(p => `<tr><td><b>${h(p.po_number)}</b></td><td style="font-size:.8rem">${h(p.location)}</td><td style="text-align:right">${money(p.amount)}</td><td style="text-align:right">${money(p.used)}</td><td style="text-align:right">${p.used_pct}%</td><td>${h(p.status)}</td></tr>`).join(''));
  const exp = tbl(['PO no.', 'Location', 'Valid to', 'Days left', 'Balance'], (r.expiring || []).map(p => `<tr><td><b>${h(p.po_number)}</b></td><td style="font-size:.8rem">${h(p.location)}</td><td style="font-size:.8rem">${h(p.valid_to)}</td><td><span class="badge" style="background:var(--warning-bg,#fdefd4);color:#9a5b00;font-size:.68rem">${p.days_left}d</span></td><td style="text-align:right">${money(p.balance)}</td></tr>`).join(''));
  const nop = tbl(['Order', 'Location', 'Value', 'When'], (r.orders_no_po || []).map(o => `<tr><td><b>${h(o.id)}</b></td><td style="font-size:.8rem">${h(o.location)}</td><td style="text-align:right">${money(o.value)}</td><td class="u-muted" style="font-size:.78rem">${h(bpoDT(o.when))}</td></tr>`).join(''));
  const ovl = tbl(['Order', 'Location', 'Value', 'Override reason', 'When'], (r.override_log || []).map(o => `<tr><td><b>${h(o.id)}</b></td><td style="font-size:.8rem">${h(o.location)}</td><td style="text-align:right">${money(o.value)}</td><td style="font-size:.8rem">${h(o.reason)}</td><td class="u-muted" style="font-size:.78rem">${h(bpoDT(o.when))}</td></tr>`).join(''));
  const bvc = tbl(['Location', 'Period', 'Budget', 'Committed', 'Actual', 'Variance'], (r.budget_vs || []).map(b => `<tr><td style="font-size:.8rem">${h(b.location)}</td><td style="font-size:.8rem">${h(b.period)}</td><td style="text-align:right">${money(b.budget)}</td><td style="text-align:right">${money(b.committed)}</td><td style="text-align:right">${money(b.actual)}</td><td style="text-align:right;color:${b.variance < 0 ? 'var(--danger)' : 'var(--success)'}">${b.variance < 0 ? '−' : '+'}${money(Math.abs(b.variance))}</td></tr>`).join(''));
  main.innerHTML =
    `<div style="font-size:.84rem;color:var(--text-muted);margin-bottom:12px"><span style="cursor:pointer;font-weight:600;color:var(--primary)" ${dataAct('bpoBack')}>← Client Directory</span> › <span style="cursor:pointer;font-weight:600;color:var(--primary)" ${dataAct('bpoLoad')}>Budget &amp; PO</span> › Reports</div>
     <div style="font-size:1.2rem;font-weight:800;color:var(--navy);margin-bottom:14px">Budget &amp; PO reports</div>
     ${sec('PO utilisation', 'committed + actual against each PO', util)}
     ${sec('POs expiring soon', 'Active POs within 30 days of expiry', exp)}
     ${sec('Orders with no PO', 'placed without a PO reference', nop)}
     ${sec('Override log', 'orders that proceeded past a warning (who / why)', ovl)}
     ${sec('Budget vs committed vs actual', 'by location and current period', bvc)}`;
}

async function editClientModal(c) {
  await loadZones();
  openModal(`Edit Client: ${c.name}`, clientFormFields('ecl', c),
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     <button class="btn btn-primary" ${dataAct('saveEditClient', c.id)}>Save Changes</button>`);
}

async function saveEditClient(id) {
  const body = {
    name: document.getElementById('ecl-name').value.trim(),
    contact_name: document.getElementById('ecl-cname').value,
    contact_email: document.getElementById('ecl-email').value,
    contact_phone: document.getElementById('ecl-phone').value,
    zone: document.getElementById('ecl-zone').value,
    address: document.getElementById('ecl-address').value,
    map_pin: document.getElementById('ecl-mappin').value.trim(),
    monthly_budget: +document.getElementById('ecl-budget').value,
    approval_threshold: +document.getElementById('ecl-threshold').value,
    delay_tracking_enabled: document.getElementById('ecl-delaytrack')?.checked ? 1 : 0,
  };
  if (!body.name) { showToast('Company name required','error'); return; }
  const tax = readTaxIds('ecl');
  if (!tax.ok) { showToast('Check the PAN / GST number','error'); return; }
  body.gstin = tax.gstin; body.pan = tax.pan;
  const res = await api('/clients/' + id, { method:'PATCH', body: JSON.stringify(body) });
  if (res) {
    // If the logged-in user belongs to this client, reflect the new name in the
    // chrome (sidebar org, profile menu, "Ordering for") without a re-login.
    if (APP.user && APP.user.client_id === id && body.name) {
      APP.user.org = body.name;
      setText('user-role', body.name);
      setText('pm-role', body.name);
      setText('topbar-profile-org', body.name);
    }
    closeModal(); showToast('Client updated'); navigate('clients');
  }
}

async function toggleClientActive(id, name, active) {
  const newState = active ? 0 : 1;
  const label = newState ? 'enable' : 'disable';
  if (!confirm(`${newState?'Enable':'Disable'} client "${name}"?`)) return;
  const res = await api('/clients/' + id, { method:'PATCH', body: JSON.stringify({ active: newState }) });
  if (res) { showToast(`Client ${label}d`); navigate('clients'); }
}

/* ============================================================
   SERVICE DESK
   ============================================================ */
// ── Service-desk helpers: unread tracking + 48h reopen window ──
const TK_RAISER_ROLES = ['client_admin','client_user','client_approver','site_admin','vendor_admin','vendor_user'];
// Parse a SQLite 'YYYY-MM-DD HH:MM:SS' (UTC) or ISO timestamp to epoch ms.
function tkParseTs(s){ const ms = Date.parse(String(s||'').replace(' ','T').replace(/Z?$/,'Z')); return isNaN(ms)?0:ms; }
// Per-viewer "last seen" map, kept in localStorage (a convenience only).
function tkSeenMap(){ try { return JSON.parse(localStorage.getItem('sp_ticket_seen')||'{}')||{}; } catch { return {}; } }
function tkMarkSeen(id){ try { const m=tkSeenMap(); m[id]=Date.now(); localStorage.setItem('sp_ticket_seen', JSON.stringify(m)); } catch { /* private mode */ } }
// Unread when the latest comment is from the OTHER party and newer than last seen.
function tkUnread(t){
  if (!t || !t.last_comment_at) return false;
  const amRaiser = TK_RAISER_ROLES.includes(APP.user?.role);
  const lastFromOther = amRaiser ? !TK_RAISER_ROLES.includes(t.last_comment_role)
                                 : TK_RAISER_ROLES.includes(t.last_comment_role);
  if (!lastFromOther) return false;
  return tkParseTs(t.last_comment_at) > (tkSeenMap()[t.id] || 0);
}
// Hours a CLOSED ticket stays reopenable (48h from closed_at).
const TK_REOPEN_MS = 48*3600*1000;
function tkReopenable(t){ return !!(t && t.closed_at) && (Date.now() - tkParseTs(t.closed_at)) <= TK_REOPEN_MS; }
function tkReopenHoursLeft(t){ if (!t || !t.closed_at) return 0; return Math.max(0, Math.ceil((TK_REOPEN_MS - (Date.now()-tkParseTs(t.closed_at)))/3600000)); }

async function renderServiceDesk(el) {
  const allTickets = await api('/tickets');
  if (!allTickets) return;
  APP._sdTicketsById = Object.fromEntries(allTickets.map(t=>[t.id,t]));

  const isClientRole = ['client_admin','client_user','client_approver','site_admin'].includes(APP.user?.role);

  // Client filter (platform/admin users only)
  const clientOptions = isClientRole ? [] :
    [...new Map(allTickets.filter(t=>t.client_id).map(t=>[t.client_id,{id:t.client_id,name:t.client_name||t.client_id}])).values()]
      .sort((a,b)=>a.name.localeCompare(b.name));
  const cf = APP._sdClientFilter || '';
  const tickets = cf ? allTickets.filter(t=>t.client_id===cf) : allTickets;

  const openT     = tickets.filter(t=>t.status==='OPEN');
  const inProgT   = tickets.filter(t=>t.status==='IN_PROGRESS');
  const resolvedT = tickets.filter(t=>t.status==='RESOLVED'||t.status==='CLOSED');

  const PRIORITY_META = {
    HIGH:   { color:'var(--danger)',  bg:'#fef2f2', label:'High' },
    MEDIUM: { color:'#d97706',        bg:'#fef3c7', label:'Medium' },
    LOW:    { color:'#2563eb',        bg:'#dbeafe', label:'Low' },
  };
  const STATUS_META = {
    OPEN:        { color:'#d97706', bg:'#fef3c7', dot:'🟡' },
    IN_PROGRESS: { color:'#2563eb', bg:'#dbeafe', dot:'🔵' },
    RESOLVED:    { color:'#059669', bg:'#d1fae5', dot:'🟢' },
    CLOSED:      { color:'#6b7280', bg:'#e5e7eb', dot:'⚫' },
  };

  function ticketCard(t) {
    const pm = PRIORITY_META[t.priority] || PRIORITY_META.MEDIUM;
    const sm = STATUS_META[t.status] || STATUS_META.OPEN;
    const isClient = ['client_admin','client_user','client_approver','site_admin'].includes(APP.user?.role);
    const isRaiserRole = isClient || ['vendor_admin','vendor_user'].includes(APP.user?.role);
    return `
    <div style="background:var(--surface);border-radius:12px;box-shadow:0 1px 4px rgba(0,0,0,.08);padding:16px 20px;margin-bottom:10px;border-left:4px solid ${pm.color}">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px">
        <div style="min-width:0;cursor:pointer" ${dataAct('viewTicketModal', t.id)} title="View ticket details">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <span style="font-weight:700;font-size:.88rem;color:var(--blue)">${t.id}</span>
            <span style="font-size:.68rem;font-weight:700;background:${pm.bg};color:${pm.color};border-radius:4px;padding:1px 7px">${pm.label}</span>
            <span style="font-size:.68rem;font-weight:700;background:${sm.bg};color:${sm.color};border-radius:4px;padding:1px 7px">${sm.dot} ${t.status.replace('_',' ')}</span>
            ${tkUnread(t)?`<span title="New reply" style="display:inline-flex;align-items:center;gap:4px;font-size:.64rem;font-weight:800;background:var(--danger,#dc2626);color:#fff;border-radius:20px;padding:1px 8px">● New reply</span>`:''}
          </div>
          <div style="font-size:.88rem;font-weight:600;color:var(--navy);margin-top:6px">${h(t.subject)}</div>
          <div style="font-size:.74rem;color:var(--text-muted);margin-top:3px">
            ${fmtDate(t.created_at)}${t.client_name&&!isClient?' · '+t.client_name:''}
          </div>
          ${t.description?`<div style="font-size:.76rem;color:var(--text-muted);margin-top:6px;background:#f8f9fa;padding:8px 10px;border-radius:6px;line-height:1.5">${t.description.length>120?t.description.slice(0,120)+'…':t.description}</div>`:''}
        </div>
        ${!isRaiserRole ? `
        <div style="display:flex;flex-direction:column;gap:6px;flex-shrink:0">
          <button class="btn btn-primary btn-sm" ${dataAct('viewTicketModal', t.id)}>💬 Open${tkUnread(t)?' <span style="background:#fff;color:var(--danger,#dc2626);border-radius:10px;padding:0 5px;font-size:.6rem;font-weight:800">new</span>':''}</button>
          ${t.status==='OPEN'||t.status==='IN_PROGRESS'?`<button class="btn btn-secondary btn-sm" ${dataAct('resolveTicket', t.id)}>✓ Resolve</button>`:''}
          ${t.status==='OPEN'?`<button class="btn btn-secondary btn-sm" ${dataAct('startTicket', t.id)}>▶ Start</button>`:''}
          ${t.status!=='CLOSED'?`<button class="btn btn-secondary btn-sm" ${dataAct('retriageTicketModal', t.id, t.priority||'MEDIUM')}>⚑ Priority</button>`:''}
        </div>` : t.status==='RESOLVED' ? `
        <div style="display:flex;flex-direction:column;gap:6px;flex-shrink:0">
          <button class="btn btn-primary btn-sm" ${dataAct('confirmCloseTicket', t.id)}>✓ Confirm &amp; Close</button>
          <button class="btn btn-secondary btn-sm" ${dataAct('reopenTicket', t.id)}>↩ Reopen</button>
        </div>` : t.status==='CLOSED' ? `
        <div style="display:flex;flex-direction:column;gap:6px;flex-shrink:0;align-items:flex-end">
          ${tkReopenable(t)
            ? `<button class="btn btn-secondary btn-sm" ${dataAct('reopenTicket', t.id)}>↩ Reopen</button>
               <div style="font-size:.64rem;color:var(--text-muted);text-align:right">${tkReopenHoursLeft(t)}h left to reopen</div>`
            : `<button class="btn btn-secondary btn-sm" ${dataAct('raiseFollowUpTicket', t.id)}>+ New ticket</button>
               <div style="font-size:.64rem;color:var(--text-muted);text-align:right;max-width:130px">Closed &gt; 48h ago</div>`}
        </div>` : `
        <div style="flex-shrink:0;font-size:.72rem;color:var(--text-muted);text-align:right;max-width:120px">
          Being handled by support team
        </div>`}
      </div>
    </div>`;
  }

  const isClient = ['client_admin','client_user','client_approver','site_admin'].includes(APP.user?.role);

  el.innerHTML = `
  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:10px">
    <div>
      <div style="font-size:1.2rem;font-weight:800;color:var(--navy)">Service Desk</div>
      <div style="font-size:.82rem;color:var(--text-muted);margin-top:2px">${openT.length+inProgT.length} open · ${resolvedT.length} resolved${cf?` · filtered by client`:''}</div>
    </div>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
      ${!isClientRole && clientOptions.length ? `
      <select id="sd-client-filter" class="form-control" style="max-width:220px;font-size:.84rem"
        ${dataChangeEl('sdSetClientFilter')}>
        <option value="">All Clients (${allTickets.length})</option>
        ${clientOptions.map(c=>{
          const n = allTickets.filter(t=>t.client_id===c.id).length;
          return `<option value="${c.id}" ${cf===c.id?'selected':''}>${h(c.name)} (${n})</option>`;
        }).join('')}
      </select>
      ${cf?`<button class="btn btn-secondary btn-sm" ${dataAct('sdClearClientFilter')}>✕ Clear</button>`:''}` : ''}
      <button class="btn btn-gold" ${dataAct('newTicketModal')}>${iconPlus(14)} New Ticket</button>
    </div>
  </div>

  <div class="tile-grid" style="grid-template-columns:repeat(auto-fill,minmax(170px,1fr));margin-bottom:20px">
    ${(()=>{
      const openHigh = openT.filter(t=>t.priority==='HIGH').length;
      const activeHigh = tickets.filter(t=>t.priority==='HIGH'&&t.status!=='RESOLVED').length;
      const resolveRate = tickets.length ? Math.round(resolvedT.length/tickets.length*100) : 0;
      return `
      ${tileHtml({label:'Open',value:openT.length,sub:`${openHigh} high priority`,accent:openT.length>0?'var(--warning)':'var(--success)'})}
      ${tileHtml({label:'In Progress',value:inProgT.length,sub:'being handled',accent:'var(--blue-bright)'})}
      ${tileHtml({label:'Resolved',value:resolvedT.length,sub:`${resolveRate}% resolution rate`,accent:'var(--success)'})}
      ${tileHtml({label:'High Priority',value:activeHigh,sub:activeHigh>0?'needs immediate attention':'all clear',accent:activeHigh>0?'var(--danger)':'var(--success)'})}`;
    })()}
  </div>

  ${openT.length ? `
  <div style="font-size:.82rem;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px">Open</div>
  ${openT.sort((a,b)=>{const p={HIGH:0,MEDIUM:1,LOW:2}; return (p[a.priority]||1)-(p[b.priority]||1);}).map(t=>ticketCard(t)).join('')}` : ''}

  ${inProgT.length ? `
  <div style="font-size:.82rem;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px;${openT.length?'margin-top:20px':''}">In Progress</div>
  ${inProgT.map(t=>ticketCard(t)).join('')}` : ''}

  ${openT.length===0&&inProgT.length===0?`
  <div style="background:var(--surface);border-radius:14px;box-shadow:0 1px 4px rgba(0,0,0,.08);padding:48px;text-align:center;color:var(--text-muted);margin-bottom:20px">
    <div style="font-size:2.5rem;margin-bottom:12px">✅</div>
    <div style="font-weight:700;font-size:1rem;color:var(--navy)">All tickets resolved!</div>
    <div style="font-size:.84rem;margin-top:6px">No open issues right now.</div>
  </div>`:''}

  ${resolvedT.length ? `
  <div style="font-size:.82rem;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px;${openT.length||inProgT.length?'margin-top:20px':''}">Recently Resolved</div>
  ${resolvedT.slice(0,5).map(t=>ticketCard(t)).join('')}
  ${resolvedT.length>5?`<div style="text-align:center;font-size:.76rem;color:var(--text-muted);margin-top:8px">+${resolvedT.length-5} more resolved tickets</div>`:''}`:''}
  `;
}

function newTicketModal() {
  openModal('New Support Ticket',
    `<div class="form-group"><label>Subject</label><input type="text" id="tk-subject" placeholder="Brief summary of issue"></div>
     <div class="form-group"><label>Priority</label>
       <select id="tk-priority"><option value="LOW">Low</option><option value="MEDIUM" selected>Medium</option><option value="HIGH">High</option></select>
     </div>
     <div class="form-group"><label>Description</label>
       <textarea id="tk-desc" rows="4" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:6px" placeholder="Describe the issue…"></textarea>
     </div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     <button class="btn btn-primary" ${dataAct('saveTicket')}>Submit Ticket</button>`);
}

async function saveTicket() {
  const body = {
    subject: document.getElementById('tk-subject').value,
    priority: document.getElementById('tk-priority').value,
    description: document.getElementById('tk-desc').value,
  };
  if (!body.subject) { showToast('Subject required','error'); return; }
  const res = await api('/tickets', { method:'POST', body: JSON.stringify(body) });
  closeModal();
  if (res) { showToast(`Ticket ${res.id} created`); navigate('service_desk'); }
}

// Staff re-triage: priority is the only ticket field this edits. Status is
// driven by the Resolve/Start/close workflow buttons, and the subject /
// description are the raiser's own words (the backend never persisted staff
// edits to them), so neither belongs here.
function retriageTicketModal(id, priority) {
  const opt = (v, label) => `<option value="${v}"${priority===v?' selected':''}>${label}</option>`;
  openModal(`Set priority · ${id}`,
    `<div class="form-group"><label>Priority</label>
       <select id="rtk-priority">${opt('LOW','Low')}${opt('MEDIUM','Medium')}${opt('HIGH','High')}</select>
     </div>
     <div style="font-size:.78rem;color:var(--text-muted)">Re-triage this ticket. To change its status, use Start / Resolve on the card.</div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     <button class="btn btn-primary" ${dataAct('saveTicketPriority', id)}>Save priority</button>`);
}

async function saveTicketPriority(id) {
  const priority = document.getElementById('rtk-priority')?.value;
  if (!priority) return;
  const res = await api(`/tickets/${id}`, { method:'PATCH', body: JSON.stringify({ priority }) });
  closeModal();
  if (res) { showToast(`Ticket ${id} set to ${priority.toLowerCase()} priority`); navigate('service_desk'); }
}

async function resolveTicket(id) {
  const res = await api(`/tickets/${id}`, { method:'PATCH', body: JSON.stringify({ status:'RESOLVED' }) });
  if (res) { showToast(`Ticket ${id} resolved`); navigate('service_desk'); }
}

async function startTicket(id) {
  const res = await api(`/tickets/${id}`, { method:'PATCH', body: JSON.stringify({ status:'IN_PROGRESS' }) });
  if (res) { showToast(`Ticket ${id} in progress`); navigate('service_desk'); }
}

/* Full ticket detail with chat-style comment thread — all roles */
async function viewTicketModal(id) {
  let t = APP._sdTicketsById?.[id];
  if (!t) {
    // Opened from somewhere other than the Service Desk list (e.g. the client
    // order view) — fetch the ticket set so the modal has the full record.
    const all = await api('/tickets').catch(()=>null);
    if (all) { APP._sdTicketsById = Object.fromEntries(all.map(x=>[x.id,x])); t = APP._sdTicketsById[id]; }
  }
  if (!t) { showToast('Ticket not found', 'error'); return; }
  const isRaiserRole = ['client_admin','client_user','client_approver','site_admin','vendor_admin','vendor_user'].includes(APP.user?.role);
  const pmColor = t.priority==='HIGH' ? '#dc2626' : t.priority==='MEDIUM' ? '#d97706' : '#2563eb';
  const smColor = t.status==='RESOLVED' ? '#059669' : t.status==='CLOSED' ? '#6b7280' : t.status==='IN_PROGRESS' ? '#2563eb' : '#d97706';
  openModal(`Ticket ${t.id}`, `
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">
      <span style="font-size:.72rem;font-weight:700;background:${pmColor}1a;color:${pmColor};border-radius:20px;padding:3px 10px">${t.priority||'MEDIUM'} PRIORITY</span>
      <span style="font-size:.72rem;font-weight:700;background:${smColor}1a;color:${smColor};border-radius:20px;padding:3px 10px">${(t.status||'OPEN').replace('_',' ')}</span>
    </div>
    <div style="font-weight:700;font-size:1rem;color:var(--navy);margin-bottom:10px">${h(t.subject||'')}</div>
    ${t.description?`<div style="font-size:.84rem;color:var(--text);background:#f8f9fa;padding:12px 14px;border-radius:8px;line-height:1.6;margin-bottom:14px;white-space:pre-wrap">${h(t.description)}</div>`:'<div style="font-size:.8rem;color:var(--text-muted);margin-bottom:14px">No description provided.</div>'}
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px">
      <div><div style="font-size:.7rem;color:var(--text-muted)">Raised By</div><div style="font-weight:600;font-size:.84rem">${h(t.raiser_name||'—')}</div></div>
      ${!isRaiserRole?`<div><div style="font-size:.7rem;color:var(--text-muted)">Client</div><div style="font-weight:600;font-size:.84rem">${h(t.client_name||'—')}</div></div>`:''}
      <div><div style="font-size:.7rem;color:var(--text-muted)">Created</div><div style="font-weight:600;font-size:.84rem">${fmtDate(t.created_at)}</div></div>
      <div><div style="font-size:.7rem;color:var(--text-muted)">${t.status==='RESOLVED'||t.status==='CLOSED'?'Resolved':'Resolution'}</div><div style="font-weight:600;font-size:.84rem">${t.resolved_at?fmtDate(t.resolved_at):'Pending'}</div></div>
    </div>

    <div style="font-weight:700;font-size:.85rem;color:var(--navy);margin-bottom:8px;border-top:1px solid var(--border);padding-top:14px">💬 Conversation</div>
    <div id="ticket-chat" style="max-height:260px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;padding:4px 2px;margin-bottom:10px">
      <div style="text-align:center;color:var(--text-muted);font-size:.78rem;padding:12px">Loading…</div>
    </div>
    ${t.status!=='CLOSED'?`
    <div id="ticket-att-chip" style="margin-bottom:6px"></div>
    <div style="display:flex;gap:8px;align-items:center">
      <input type="file" id="ticket-file" style="display:none"
        accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt"
        ${dataChangeEl('ticketFilePicked')}>
      <button class="btn btn-secondary" title="Attach a file (max 1.5 MB)" ${dataAct('ticketAttachClick')} style="padding:9px 12px">📎</button>
      <input type="text" id="ticket-chat-input" maxlength="2000" placeholder="Write a message…"
        style="flex:1;padding:9px 12px;border:1.5px solid var(--border);border-radius:8px;font-size:.85rem;outline:none"
        ${dataEnter('postTicketComment', t.id)}>
      <button class="btn btn-primary" ${dataAct('postTicketComment', t.id)}>Send</button>
    </div>`:`<div style="font-size:.76rem;color:var(--text-muted);text-align:center;padding:6px">
      Ticket closed — conversation is read-only${tkReopenable(t)?` · you can reopen it for ${tkReopenHoursLeft(t)}h more`:''}
    </div>`}`,
    `${isRaiserRole && t.status==='RESOLVED' ? `
      <button class="btn btn-primary" ${dataActClose('confirmCloseTicket', t.id)}>✓ Confirm &amp; Close</button>
      <button class="btn btn-secondary" ${dataActClose('reopenTicket', t.id)}>↩ Reopen</button>` : ''}
     ${isRaiserRole && t.status==='CLOSED' ? (tkReopenable(t)
       ? `<button class="btn btn-secondary" ${dataActClose('reopenTicket', t.id)}>↩ Reopen</button>`
       : `<button class="btn btn-primary" ${dataActClose('raiseFollowUpTicket', t.id)}>+ Raise a new ticket</button>`) : ''}
     <button class="btn btn-secondary" ${dataAct('closeModal')}>Close</button>`);

  APP._tkAtt = null;
  loadTicketChat(id);
}

const RAISER_ROLES_SET = ['client_admin','client_user','client_approver','site_admin','vendor_admin','vendor_user'];

// Render one comment's attachment (image inline, everything else as a download chip).
function tkAttachmentHtml(c, onDark) {
  if (!c.attachment_name || !c.attachment_data) return '';
  const type = c.attachment_type || 'application/octet-stream';
  const url  = `data:${type};base64,${c.attachment_data}`;
  const name = h(c.attachment_name);
  if (type.indexOf('image/') === 0) {
    return `<a href="${url}" target="_blank" rel="noopener" title="${name}" style="display:block;margin-top:6px">
      <img src="${url}" alt="${name}" style="max-width:220px;max-height:180px;border-radius:8px;display:block"></a>`;
  }
  const chipCol = onDark ? 'rgba(255,255,255,.18)' : 'var(--surface-2,#eef2f7)';
  const txtCol  = onDark ? '#fff' : 'var(--blue,#2563eb)';
  return `<a href="${url}" download="${name}" style="display:inline-flex;align-items:center;gap:6px;margin-top:6px;background:${chipCol};color:${txtCol};border-radius:8px;padding:6px 10px;font-size:.78rem;font-weight:600;text-decoration:none;max-width:220px">
    📎 <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${name}</span></a>`;
}

async function loadTicketChat(ticketId) {
  const wrap = document.getElementById('ticket-chat');
  if (!wrap) return;
  const comments = await api(`/tickets/${ticketId}/comments`).catch(()=>[]) || [];
  const t = APP._sdTicketsById?.[ticketId] || {};
  const fmtDT = s => { const d = new Date(tkParseTs(s)); return tkParseTs(s) ? d.toLocaleString('en-IN',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}) : (s||''); };

  // Weave the message bubbles with synthesized lifecycle events, ordered by time.
  const items = [];
  if (t.created_at)  items.push({ kind:'evt', ic:'🎫', text:`Ticket raised${t.raiser_name?` by ${h(t.raiser_name)}`:''}`, at:tkParseTs(t.created_at), time:fmtDT(t.created_at) });
  comments.forEach(c => items.push({ kind:'msg', c, at:tkParseTs(c.created_at), time:fmtDT(c.created_at) }));
  if (t.resolved_at) items.push({ kind:'evt', ic:'🟢', text:'Marked resolved by VistarOne Support', at:tkParseTs(t.resolved_at), time:fmtDT(t.resolved_at) });
  if (t.closed_at)   items.push({ kind:'evt', ic:'⚫', text:'Ticket closed', at:tkParseTs(t.closed_at), time:fmtDT(t.closed_at) });
  items.sort((a,b)=> a.at - b.at);

  wrap.innerHTML = items.map(it => {
    if (it.kind === 'evt') {
      return `<div style="align-self:center;display:flex;align-items:center;gap:6px;font-size:.7rem;color:var(--text-muted);background:var(--surface-2,#f1f3f6);border-radius:20px;padding:3px 12px;margin:2px 0">
        <span>${it.ic}</span><b style="font-weight:600">${it.text}</b><span style="opacity:.7">· ${it.time}</span></div>`;
    }
    const c = it.c;
    const mine = c.author_id === APP.user?.sub;
    const isSupportAuthor = !RAISER_ROLES_SET.includes(c.author_role);
    const who = mine
      ? 'You'
      : (isSupportAuthor
          ? (c.author_name ? `${h(c.author_name)} · VistarOne Support` : 'VistarOne Support')
          : h(c.author_name || 'Requester'));
    const bubbleBg = mine ? 'var(--primary)' : (isSupportAuthor ? '#eef2ff' : '#f3f4f6');
    const textCol  = mine ? '#fff' : 'var(--text)';
    const att = tkAttachmentHtml(c, mine);
    const msg = c.message ? `<div style="white-space:pre-wrap;word-break:break-word">${h(c.message)}</div>` : '';
    return `
    <div style="display:flex;flex-direction:column;align-items:${mine?'flex-end':'flex-start'}">
      <div style="font-size:.68rem;color:var(--text-muted);margin-bottom:2px;padding:0 4px">
        <b style="color:${mine?'var(--primary)':(isSupportAuthor?'#4f46e5':'#b45309')}">${who}</b> · ${it.time}
      </div>
      <div style="max-width:82%;background:${bubbleBg};color:${textCol};border-radius:${mine?'12px 12px 3px 12px':'12px 12px 12px 3px'};padding:8px 12px;font-size:.83rem;line-height:1.5">${msg}${att}</div>
    </div>`;
  }).join('') || '<div style="text-align:center;color:var(--text-muted);font-size:.78rem;padding:12px">No messages yet — start the conversation below.</div>';
  wrap.scrollTop = wrap.scrollHeight;
  tkMarkSeen(ticketId);
}

// ── Attachment picker (composer) ──
const TK_ATT_MAX = 1.5 * 1024 * 1024; // 1.5 MB raw file
function ticketAttachClick() { document.getElementById('ticket-file')?.click(); }
function clearTicketAtt() {
  APP._tkAtt = null;
  const f = document.getElementById('ticket-file'); if (f) f.value = '';
  const chip = document.getElementById('ticket-att-chip'); if (chip) chip.innerHTML = '';
}
function ticketFilePicked(el) {
  const file = el?.files?.[0];
  if (!file) return;
  if (file.size > TK_ATT_MAX) {
    showToast('That file is too large — please keep attachments under 1.5 MB.', 'error');
    el.value = ''; return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const data = String(reader.result || '').split(',')[1] || ''; // strip data:...;base64,
    APP._tkAtt = { name: file.name, type: file.type || 'application/octet-stream', data };
    const chip = document.getElementById('ticket-att-chip');
    if (chip) chip.innerHTML = `<span style="display:inline-flex;align-items:center;gap:6px;background:var(--surface-2,#eef2f7);border-radius:8px;padding:4px 8px;font-size:.76rem;max-width:100%">
      📎 <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:200px">${h(file.name)}</span>
      <button class="link-btn" ${dataAct('clearTicketAtt')} title="Remove" style="border:none;background:none;cursor:pointer;color:var(--danger,#dc2626);font-weight:700">✕</button></span>`;
  };
  reader.onerror = () => showToast('Could not read that file.', 'error');
  reader.readAsDataURL(file);
}

async function postTicketComment(ticketId) {
  const input = document.getElementById('ticket-chat-input');
  const message = input?.value?.trim() || '';
  const att = APP._tkAtt || null;
  if (!message && !att) return;
  if (input) input.disabled = true;
  const res = await api(`/tickets/${ticketId}/comments`, { method:'POST', body: JSON.stringify({ message, attachment: att || undefined }) });
  if (input) input.disabled = false;
  if (res) { if (input) input.value = ''; clearTicketAtt(); loadTicketChat(ticketId); }
  input?.focus();
}

// Closed > 48h ago: open a fresh ticket pre-filled with a reference to the old one.
function raiseFollowUpTicket(oldId) {
  const prev = APP._sdTicketsById?.[oldId] || {};
  closeModal();
  newTicketModal();
  const subj = document.getElementById('tk-subject');
  const desc = document.getElementById('tk-desc');
  const pri  = document.getElementById('tk-priority');
  if (subj) subj.value = prev.subject ? (/^re:/i.test(prev.subject) ? prev.subject : `Re: ${prev.subject}`) : '';
  if (desc) desc.value = `Follow-up to ${oldId} (closed more than 48 hours ago).\n\n`;
  if (pri && prev.priority) pri.value = prev.priority;
  if (desc) { desc.focus(); desc.setSelectionRange(desc.value.length, desc.value.length); }
}

/* Raiser-only actions on a RESOLVED ticket */
async function confirmCloseTicket(id) {
  const res = await api(`/tickets/${id}`, { method:'PATCH', body: JSON.stringify({ status:'CLOSED' }) });
  if (res) { showToast(`Ticket ${id} closed — thank you for confirming`); navigate('service_desk'); }
}

async function reopenTicket(id) {
  const t = APP._sdTicketsById?.[id] || {};
  const window = (t.status==='CLOSED' && t.closed_at)
    ? `<p style="margin:8px 0 0;font-size:.8rem;color:var(--text-muted)">This ticket was closed ${fmtDate(t.closed_at)}. Closed tickets can be reopened within 48 hours — about ${tkReopenHoursLeft(t)}h left.</p>`
    : '';
  openModal(`Reopen Ticket ${id}`,
    `<p style="margin:0;color:var(--text-muted)">The support team will be notified that the issue is not fully resolved. Reopen this ticket?</p>${window}`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     <button class="btn btn-primary" ${dataAct('confirmReopenTicket', id)}>↩ Reopen Ticket</button>`);
}

async function confirmReopenTicket(id) {
  // Direct fetch so we can read the 48h-window 409 (the shared api() helper swallows it).
  let res, data = {};
  try {
    res = await fetch(`/api/tickets/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type':'application/json', ...(APP.token?{Authorization:`Bearer ${APP.token}`}:{}) },
      body: JSON.stringify({ status:'OPEN' }),
    });
    data = await res.json().catch(()=>({}));
  } catch {
    closeModal(); showToast('Network error — please try again.', 'error'); return;
  }
  if (res.status === 401) { doLogout(); return; }
  if (res.ok) { closeModal(); showToast(`Ticket ${id} reopened — support team notified`); navigate('service_desk'); return; }
  if (data.code === 'E_REOPEN_WINDOW') {
    // Past the 48h window — offer to raise a new, linked ticket instead.
    openModal('Reopen window has passed',
      `<p style="margin:0 0 10px;color:var(--text)">${h(data.error||'This ticket was closed more than 48 hours ago.')}</p>
       <p style="margin:0;font-size:.82rem;color:var(--text-muted)">You can raise a new ticket — we'll pre-fill it with a reference to ${id}.</p>`,
      `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
       <button class="btn btn-primary" ${dataAct('raiseFollowUpTicket', id)}>+ Raise a new ticket</button>`);
    return;
  }
  closeModal();
  showToast('Error: ' + (data.error || res.statusText), 'error');
}

/* ============================================================
   APPROVALS
   ============================================================ */
async function renderApprovals(el) {
  const orders = await api('/orders');
  if (!orders) return;
  const pending  = orders.filter(o=>o.status==='PENDING_APPROVAL');
  const approved = orders.filter(o=>['APPROVED','ACKNOWLEDGED','PICKED','IN_SHIPMENT'].includes(o.status));
  const isApprover = APP.user?.role === 'client_approver';

  el.innerHTML = `
  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:10px">
    <div>
      <div style="font-size:1.2rem;font-weight:800;color:var(--navy)">Approvals</div>
      <div style="font-size:.82rem;color:var(--text-muted);margin-top:2px">${pending.length} awaiting your approval</div>
    </div>
  </div>

  <!-- Summary tiles -->
  <div class="tile-grid" style="grid-template-columns:repeat(3,1fr);margin-bottom:16px">
    ${tileHtml({label:'Pending Approval',value:pending.length,sub:'awaiting decision',accent:pending.length?'var(--amber)':'var(--gray-light)'})}
    ${tileHtml({label:'In Progress',value:approved.length,sub:'approved & processing',accent:'var(--primary)'})}
    ${tileHtml({label:'Pending Value',value:fmt(pending.reduce((s,o)=>s+(o.grand_total||0),0)),sub:'total value pending',accent:'var(--success)'})}
  </div>

  <!-- Pending approvals -->
  ${pending.length===0 ?
    `<div style="background:var(--surface);border-radius:14px;box-shadow:0 1px 4px rgba(0,0,0,.08);padding:48px;text-align:center;color:var(--text-muted)">
      <div style="font-size:2.5rem;margin-bottom:12px">✅</div>
      <div style="font-weight:700;font-size:1rem;color:var(--navy)">All caught up!</div>
      <div style="font-size:.84rem;margin-top:6px">No orders are waiting for your approval.</div>
    </div>` :
  pending.map(o=>`
  <div style="background:var(--surface);border-radius:14px;box-shadow:0 1px 4px rgba(0,0,0,.08);padding:20px;margin-bottom:14px;border-left:4px solid var(--amber)">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:14px">
      <div>
        <div style="font-weight:800;font-size:1rem;color:var(--navy)">${o.id}
          ${(o.revision||1)>1?`<span style="background:#fff7ed;color:#9a3412;border:1px solid #fed7aa;border-radius:5px;padding:2px 7px;font-size:.68rem;font-weight:700;margin-left:6px">✏️ Amended · rev ${o.revision}</span>`:''}
        </div>
        <div style="font-size:.76rem;color:var(--text-muted);margin-top:3px">
          Submitted ${fmtDate(o.created_at)}
          ${o.creator_name?' · by '+o.creator_name:''}
          ${!isApprover&&o.client_name?' · '+o.client_name:''}
        </div>
        ${(o.revision||1)>1?`<div style="font-size:.76rem;color:#9a3412;margin-top:4px">This order was changed — <span ${dataAct('viewOrder', o.id)} style="color:#9a3412;font-weight:700;text-decoration:underline;cursor:pointer">review the changes &amp; budget impact</span> before approving.</div>`:''}
      </div>
      <div class="u-right">
        <div style="font-weight:800;font-size:1.2rem;color:var(--navy)">${fmt(o.grand_total)}</div>
        ${o.grand_total>100000?`<div style="font-size:.72rem;color:var(--warning);background:var(--amber-bg);border-radius:4px;padding:2px 6px;margin-top:4px">⚠️ High value — review carefully</div>`:''}
      </div>
    </div>
    ${o.notes?`<div style="font-size:.78rem;color:var(--text-muted);background:#f8f9fa;padding:10px 12px;border-radius:8px;margin-bottom:14px">📝 ${o.notes}</div>`:''}
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      ${(o.revision||1)>1
        ? `<button class="btn btn-primary" ${dataAct('viewOrder', o.id)}>🔍 Review changes &amp; approve</button>`
        : `<button class="btn btn-primary" ${dataAct('approveOrder', o.id)}>✓ Approve & Submit</button>
           <button class="btn btn-danger" ${dataAct('rejectOrder', o.id)}>✕ Reject</button>
           <button class="btn btn-secondary" ${dataAct('viewOrder', o.id)}>View Details</button>`}
    </div>
  </div>`).join('')}

  <!-- Recently approved -->
  ${approved.length?`
  <div style="margin-top:20px">
    <div style="font-size:.84rem;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px">Recently Approved — In Progress</div>
    ${approved.slice(0,4).map(o=>`
    <div style="background:var(--surface);border-radius:10px;box-shadow:0 1px 3px rgba(0,0,0,.06);padding:14px 18px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;cursor:pointer" ${dataAct('viewOrder', o.id)}>
      <div>
        <div style="font-weight:700;font-size:.88rem">${o.id}</div>
        <div class="u-subtiny">${fmtDate(o.created_at)}</div>
      </div>
      <div style="display:flex;align-items:center;gap:12px">
        <div style="font-weight:700">${fmt(o.grand_total)}</div>
        ${statusBadge(o.status)}
      </div>
    </div>`).join('')}
  </div>`:''}`
  ;
}

async function approveOrder(id) {
  const res = await api(`/orders/${id}/transition`, { method:'POST', body: JSON.stringify({ to:'APPROVED', note:'Approved by approver' }) });
  if (res) { showToast(`Order ${id} approved`); afterOrderAction(id, 'approvals'); }
}

// Reject a pending amendment — the order reverts to the version before the
// change (it is NOT cancelled).
function rejectAmendment(id) {
  openModal(`Reject change on ${id}`,
    `<div style="font-size:.88rem;color:var(--text-muted)">Rejecting the change reverts this order to the version approved before it was amended. The order is <b>not</b> cancelled.</div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Keep reviewing</button>
     <button class="btn btn-danger" ${dataAct('confirmRejectAmendment', id)}>Reject change &amp; revert</button>`);
}
async function confirmRejectAmendment(id) {
  const res = await api(`/orders/${id}/amend-reject`, { method:'POST', body: JSON.stringify({}) });
  closeModal();
  if (res && !res.error) { showToast(`Change rejected — order ${id} reverted to its previous version`); afterOrderAction(id, 'approvals'); }
}

function rejectOrder(id) {
  openModal(`Reject Order ${id}`,
    `<div style="margin-bottom:16px;color:var(--text-muted);font-size:.88rem">This will cancel the order and notify the requester.</div>
     <div class="form-group">
       <label style="font-weight:600;display:block;margin-bottom:6px">Reason for Rejection <span class="u-danger">*</span></label>
       <textarea id="reject-reason" rows="4" placeholder="Explain why this order is being rejected…" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:6px;resize:vertical;box-sizing:border-box"></textarea>
     </div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     <button class="btn btn-danger" ${dataAct('confirmRejectOrder', id)}>Reject Order</button>`);
}

async function confirmRejectOrder(id) {
  const reason = (document.getElementById('reject-reason')?.value||'').trim();
  if (!reason) { showToast('Please provide a rejection reason','error'); return; }
  const res = await api(`/orders/${id}/transition`, { method:'POST', body: JSON.stringify({ to:'CANCELLED', note: reason }) });
  closeModal();
  if (res) { showToast(`Order ${id} rejected`); afterOrderAction(id, 'approvals'); }
}
