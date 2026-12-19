/* ============================================================
   PLACE ORDER — optimised: search + quick reorder + catalogue + cart
   ============================================================ */
async function renderPlaceOrder(el) {
  const [inventory, recentOrders] = await Promise.all([
    api('/inventory'),
    api('/orders').catch(()=>[])
  ]);
  if (!inventory) return;

  const cats = [...new Set(inventory.map(i => i.category))];
  APP._catalog = inventory;
  APP._catFilter = 'All';
  APP._catalogSearch = '';
  if (!APP._catalogView) APP._catalogView = 'tile';
  if (!APP._orderType) APP._orderType = 'Regular';
  APP._orderStep = 'catalogue';
  // Resume an in-progress draft edit across a refresh: rebind and land on Review.
  if (typeof restoreEditingDraft === 'function' && restoreEditingDraft() && !APP._postNavStep) APP._postNavStep = 'review';

  const last3 = (recentOrders||[]).slice(0,3);

  // Order context banner (all clients): who the order is for and — for a single-site client —
  // which site. A multi-site client chooses the site at checkout, so we say so here.
  const isClientRole = ['client_admin','client_user','client_approver','site_admin'].includes(APP.user?.role);
  let ctxLine = 'Browse the catalogue and add items to your cart';
  if (isClientRole && APP.user?.client_id) {
    const locs = await loadOrderLocations(APP.user.client_id);
    const client = orderClientLabel(APP.user.client_id);
    const site = locs.length === 1 ? orderSiteLabel(locs[0]) : '';
    const siteChip = (t) => `<span style="display:inline-block;background:var(--navy);color:#fff;font-weight:700;border-radius:999px;padding:2px 10px">📍 ${h(t)}</span>`;
    const chooseChip = `<span style="display:inline-block;background:var(--warning-bg,#fdefd4);color:#7a4a00;font-weight:600;border-radius:999px;padding:2px 10px">📍 choose site at checkout</span>`;
    ctxLine = `<span style="font-weight:700;color:var(--navy)">🏢 ${h(client)}</span>` + (site ? ` &nbsp;·&nbsp; ${siteChip(site)}` : (locs.length > 1 ? ` &nbsp;·&nbsp; ${chooseChip}` : ''));
  }

  el.innerHTML = `
  <!-- STEP 1: BROWSE CATALOGUE -->
  <div id="order-step-catalogue">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:10px">
      <div>
        <div style="font-size:1.2rem;font-weight:800;color:var(--navy)">Place Order</div>
        <div style="font-size:.82rem;color:var(--text-muted);margin-top:2px">${ctxLine}</div>
      </div>
      <div style="display:flex;gap:8px">
        <button class="btn btn-gold btn-sm" ${dataAct('showAdhocOrderModal')}>⚡ Quick / Ad-hoc Request</button>
        <button class="btn btn-secondary btn-sm" ${dataAct('showCSVUploadModal')}>📋 Order via Spreadsheet</button>
        ${canAccessPage('smart_paste') ? `<button class="btn btn-secondary btn-sm" ${dataAct('navigate', 'smart_paste')}>📋 Smart Paste</button>` : ''}
        <button class="btn btn-secondary btn-sm" ${dataAct('navigate', 'my_orders')}>My Orders</button>
      </div>
    </div>

    ${last3.length ? `
    <div style="background:var(--surface);border-radius:12px;padding:14px 18px;box-shadow:0 1px 4px rgba(0,0,0,.08);margin-bottom:14px">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px">
        <span style="font-size:.82rem;font-weight:700;color:var(--navy);text-transform:uppercase;letter-spacing:.05em">🔄 Quick Reorder</span>
        <span style="font-size:.75rem;color:var(--text-muted)">from recent history</span>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        ${last3.map(o=>`
        <div style="flex:1;min-width:200px;border:1px solid var(--border);border-radius:10px;padding:12px 14px;display:flex;justify-content:space-between;align-items:center;gap:10px">
          <div style="min-width:0">
            <div style="font-size:.82rem;font-weight:700;color:var(--navy)">${o.id}</div>
            <div class="u-subtiny">${fmtDate(o.created_at)} · ${fmt(o.grand_total)}</div>
            <div style="font-size:.72rem;color:var(--text-muted);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${(o.items||[]).slice(0,3).map(i=>i.name).join(', ')||'—'}${(o.items||[]).length>3?` +${o.items.length-3} more`:''}</div>
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;flex-shrink:0">
            <button class="btn btn-secondary btn-sm" style="white-space:nowrap" ${dataAct('previewReorder', o.id)}>👁 Preview</button>
            <button class="btn btn-gold btn-sm" style="white-space:nowrap" ${dataAct('reorderFromHistory', o.id)}>Reorder all</button>
          </div>
        </div>`).join('')}
      </div>
    </div>` : ''}

    <div style="background:var(--surface);border-radius:12px;padding:14px 18px;box-shadow:0 1px 4px rgba(0,0,0,.08);margin-bottom:14px">
      <input type="search" id="catalog-search" placeholder="🔍  Search items by name or SKU…"
        style="width:100%;padding:10px 14px;border:1.5px solid var(--border);border-radius:8px;font-size:.9rem;outline:none;transition:border .2s;box-sizing:border-box"
        ${dataInputVal('searchCatalog')} data-focus>
      <div class="tab-pills" style="margin-top:12px;margin-bottom:0;flex-wrap:wrap">
        ${['All',...cats].map(c=>`<button class="tab-pill${c==='All'?' active':''}" ${dataActEl('filterCatalog', c)}>${c}</button>`).join('')}
      </div>
    </div>

    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;gap:10px;flex-wrap:wrap">
      <div style="display:flex;align-items:center;gap:12px">
        <div id="catalog-results-info" style="font-size:.8rem;color:var(--text-muted)">${inventory.length} items in catalogue</div>
        <button class="btn btn-secondary btn-sm" ${dataAct('clearAllQty')} title="Reset every quantity to zero">Clear all</button>
      </div>
      <div style="display:flex;border:1.5px solid var(--border);border-radius:8px;overflow:hidden">
        <button id="view-tile-btn" ${dataAct('setCatalogView', 'tile')} title="Tile view"
          style="padding:5px 10px;border:none;cursor:pointer;background:${APP._catalogView==='tile'?'var(--navy)':'#fff'};color:${APP._catalogView==='tile'?'#fff':'var(--text-muted)'}">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><rect x="0" y="0" width="6" height="6" rx="1"/><rect x="10" y="0" width="6" height="6" rx="1"/><rect x="0" y="10" width="6" height="6" rx="1"/><rect x="10" y="10" width="6" height="6" rx="1"/></svg>
        </button>
        <button id="view-list-btn" ${dataAct('setCatalogView', 'list')} title="List view"
          style="padding:5px 10px;border:none;cursor:pointer;background:${APP._catalogView==='list'?'var(--navy)':'#fff'};color:${APP._catalogView==='list'?'#fff':'var(--text-muted)'}">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><rect x="0" y="1" width="16" height="2" rx="1"/><rect x="0" y="7" width="16" height="2" rx="1"/><rect x="0" y="13" width="16" height="2" rx="1"/></svg>
        </button>
      </div>
    </div>
    <div id="catalog-grid" class="${APP._catalogView==='list'?'catalog-list':'catalog-grid'}">${renderCatalogItems(inventory)}</div>
    <div style="height:72px"></div>
  </div>

  <!-- STEP 2: REVIEW & PLACE -->
  <div id="order-step-review" style="display:none"></div>

  <!-- FLOATING CART BAR (bottom of viewport) -->
  <div id="cart-bottom-bar" style="display:none;position:fixed;bottom:0;left:var(--sidebar-w);right:0;z-index:90;background:var(--navy);color:#fff;padding:12px 24px;align-items:center;justify-content:space-between;gap:16px;box-shadow:0 -2px 16px rgba(0,0,0,.18)">
    <div style="display:flex;align-items:center;gap:14px">
      <span style="font-size:1.4rem">🛒</span>
      <div>
        <span id="cbb-count" style="font-weight:700;font-size:.95rem">0 items</span>
        <span style="margin:0 10px;opacity:.35">|</span>
        <span id="cbb-total" style="font-weight:800;font-size:1.1rem">₹0</span>
        <span style="font-size:.75rem;opacity:.65;margin-left:4px">incl. GST</span>
      </div>
    </div>
    <button class="btn btn-gold" style="padding:9px 22px;font-size:.9rem;font-weight:700" ${dataAct('switchOrderStep', 'review')}>
      Review Order →
    </button>
  </div>

  <!-- CSV Export / Import Modal -->
  <div id="csv-upload-modal" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:2000;align-items:center;justify-content:center">
    <div style="background:var(--surface);border-radius:16px;padding:28px;width:520px;max-width:95vw;box-shadow:0 8px 40px rgba(0,0,0,.22)">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:20px">
        <div>
          <div style="font-weight:800;font-size:1rem;color:var(--navy)">Order via Spreadsheet</div>
          <div style="font-size:.8rem;color:var(--text-muted);margin-top:2px">Export your item list → fill quantities → upload</div>
        </div>
        <button ${dataAct('hideEl', 'csv-upload-modal')} style="background:none;border:none;font-size:1.3rem;cursor:pointer;color:var(--text-muted);line-height:1">×</button>
      </div>

      <!-- Steps -->
      <div style="display:flex;flex-direction:column;gap:14px;margin-bottom:20px">

        <!-- Step 1 -->
        <div style="display:flex;gap:14px;align-items:flex-start;padding:14px 16px;background:#eff6ff;border-radius:10px;border:1px solid #bfdbfe">
          <div style="min-width:28px;height:28px;border-radius:50%;background:#1e40af;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:.82rem">1</div>
          <div style="flex:1">
            <div style="font-weight:700;font-size:.88rem;color:#1e40af;margin-bottom:4px">Export your assigned item list</div>
            <div style="font-size:.78rem;color:#1e3a8a;margin-bottom:10px">Downloads a CSV with all your items (SKU, name, category, price). The <b>Quantity</b> column is blank — fill it in.</div>
            <button class="btn btn-primary btn-sm" ${dataAct('downloadOrderTemplate')}>⬇ Download Item List</button>
          </div>
        </div>

        <!-- Step 2 -->
        <div style="display:flex;gap:14px;align-items:flex-start;padding:14px 16px;background:var(--success-bg);border-radius:10px;border:1px solid #bbf7d0">
          <div style="min-width:28px;height:28px;border-radius:50%;background:#15803d;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:.82rem">2</div>
          <div>
            <div style="font-weight:700;font-size:.88rem;color:#15803d;margin-bottom:4px">Fill in quantities</div>
            <div style="font-size:.78rem;color:#14532d">Open in Excel / Google Sheets. Enter the quantity you need in the <b>Quantity</b> column for each item. Leave blank or 0 to skip an item. Save as CSV.</div>
          </div>
        </div>

        <!-- Step 3 -->
        <div style="display:flex;gap:14px;align-items:flex-start;padding:14px 16px;background:#fefce8;border-radius:10px;border:1px solid #fde68a">
          <div style="min-width:28px;height:28px;border-radius:50%;background:var(--warning);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:.82rem">3</div>
          <div style="flex:1">
            <div style="font-weight:700;font-size:.88rem;color:var(--amber-text);margin-bottom:4px">Upload the filled CSV</div>
            <div style="font-size:.78rem;color:#78350f;margin-bottom:10px">Items with a quantity will be added to your cart. Review and place the order.</div>
            <input type="file" id="csv-upload-input" accept=".csv" ${dataChange('csvResetImport')} style="display:block;padding:7px 10px;border:1.5px solid #fcd34d;border-radius:6px;width:100%;box-sizing:border-box;font-size:.82rem;background:var(--surface)">
          </div>
        </div>
      </div>

      <div id="csv-import-feedback" style="margin-bottom:14px"></div>

      <div style="display:flex;gap:8px">
        <button class="btn btn-primary" id="csv-import-btn" ${dataAct('processCSVUpload')} style="flex:1">Import to Cart</button>
        <button class="btn btn-secondary" ${dataAct('hideEl', 'csv-upload-modal')}>Cancel</button>
      </div>
    </div>
  </div>`;

  refreshCartUI();
  if (APP._postNavStep) {
    const step = APP._postNavStep;
    APP._postNavStep = null;
    setTimeout(() => switchOrderStep(step), 0);
  }
}

function switchOrderStep(step) {
  if (step === 'review' && !APP.cart.length) { showToast('Add items to your cart first', 'error'); return; }
  APP._orderStep = step;
  const cat = document.getElementById('order-step-catalogue');
  const rev = document.getElementById('order-step-review');
  const bar = document.getElementById('cart-bottom-bar');
  if (!cat || !rev) return;
  if (step === 'review') {
    cat.style.display = 'none';
    if (bar) bar.style.display = 'none';
    rev.style.display = '';
    renderCartReview(rev);
  } else {
    rev.style.display = 'none';
    cat.style.display = '';
    refreshCartUI();
  }
}

function renderCartReview(container) {
  const isUrgent = (APP._orderType||'Regular') === 'Urgent';
  const today = new Date().toISOString().slice(0,10);
  const ed = APP._editingDraft || null;
  const editBanner = ed ? `
    <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;background:var(--amber-bg,#fff8e1);border:1px solid #fcd34d;border-radius:10px;padding:12px 16px;margin-bottom:16px">
      <span style="font-size:1.35rem">✏️</span>
      <div style="flex:1;min-width:180px">
        <div style="font-weight:800;color:var(--navy);font-size:.92rem">Editing draft ${h(ed.id)}</div>
        <div style="font-size:.78rem;color:var(--text-muted)">Changes save back to this draft — this won't create a new order.${ed.priceChanged ? ` <span style="color:#b45309;font-weight:700">· ${ed.priceChanged} line${ed.priceChanged===1?'':'s'} repriced to the current catalogue.</span>` : ''}</div>
      </div>
      <button class="btn btn-secondary btn-sm" ${dataAct('cancelDraftEdit')}>Discard changes</button>
    </div>` : '';
  container.innerHTML = `
    ${editBanner}
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:20px;flex-wrap:wrap;gap:10px">
      <div>
        <button class="btn btn-secondary btn-sm" ${dataAct('switchOrderStep', 'catalogue')}>← ${ed ? 'Add / change items' : 'Back to Catalogue'}</button>
      </div>
      <div style="display:flex;align-items:center;gap:10px;font-size:.84rem">
        <span class="u-muted">① Browse</span>
        <div style="width:48px;height:2px;background:var(--navy);border-radius:1px"></div>
        <span style="font-weight:700;color:var(--navy)">② Review & Place</span>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 300px;gap:20px;align-items:flex-start">

      <!-- Left: items + options -->
      <div>
        <!-- Items card -->
        <div style="background:var(--surface);border-radius:12px;border:1px solid var(--border);overflow:hidden;margin-bottom:16px">
          <div style="padding:14px 18px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center">
            <b style="font-size:.95rem;color:var(--navy)">Cart Items</b>
            <button class="btn btn-secondary btn-sm" ${dataAct('switchOrderStep', 'catalogue')}>+ Add More Items</button>
          </div>
          <div id="review-cart-items"></div>
        </div>

        <!-- Order Type -->
        <div style="background:var(--surface);border-radius:12px;border:1px solid var(--border);padding:16px 18px;margin-bottom:16px">
          <label style="font-weight:700;font-size:.88rem;display:block;margin-bottom:10px;color:var(--navy)">Order Type</label>
          <div style="display:flex;gap:8px">
            ${['Regular','Urgent','Ad-Hoc'].map(t=>{
              const colors = {Regular:'var(--blue)',Urgent:'var(--danger)','Ad-Hoc':'#d97706'};
              const active = (APP._orderType||'Regular')===t;
              return `<button id="ot-btn-${t.replace('-','')}" ${dataActEl('setOrderType', t)}
                style="flex:1;padding:10px 0;border-radius:8px;border:1.5px solid ${colors[t]};
                background:${active?colors[t]:'#fff'};color:${active?'#fff':colors[t]};
                font-size:.82rem;font-weight:700;cursor:pointer;transition:all .15s">${t}</button>`;
            }).join('')}
          </div>
          <div id="need-by-wrap" style="display:${isUrgent?'block':'none'};margin-top:12px;padding:10px 12px;background:#fff8f8;border-radius:8px;border:1px solid var(--red-soft-bg)">
            <label style="font-size:.78rem;font-weight:700;color:var(--danger);display:block;margin-bottom:4px">🚨 Need By Date <span style="color:var(--text-muted);font-weight:400">(required)</span></label>
            <input type="date" id="cart-need-by" min="${today}"
              style="width:100%;padding:7px 10px;border:1.5px solid #fca5a5;border-radius:8px;font-size:.85rem;outline:none;box-sizing:border-box"
              data-focusdanger />
          </div>

          <div style="margin-top:12px;display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            <label style="font-size:.82rem;font-weight:700;color:var(--navy)">📅 Order for month</label>
            <input type="month" id="cart-order-period" value="${today.slice(0,7)}"
              style="padding:7px 10px;border:1.5px solid var(--border);border-radius:8px;font-size:.85rem;outline:none"
              data-focus />
            <span class="u-muted-xs">Defaults to this month — change only if ordering ahead</span>
          </div>
        </div>

        <!-- Notes -->
        <div style="background:var(--surface);border-radius:12px;border:1px solid var(--border);padding:16px 18px">
          <label style="font-weight:700;font-size:.88rem;display:block;margin-bottom:8px;color:var(--navy)">Delivery Notes <span style="font-weight:400;color:var(--text-muted)">(optional)</span></label>
          <textarea id="cart-notes" rows="3" placeholder="Special instructions, delivery address, contact person…"
            style="width:100%;padding:10px 12px;border:1.5px solid var(--border);border-radius:8px;font-size:.85rem;resize:vertical;box-sizing:border-box;outline:none;transition:border .2s"
            data-focus></textarea>

          <label style="font-weight:700;font-size:.88rem;display:block;margin:14px 0 6px;color:var(--navy)">📷 Attach Photo <span style="font-weight:400;color:var(--text-muted)">(optional — reference image, handwritten list, product photo)</span></label>
          <input type="file" id="cart-image" accept="image/*" ${dataChangeEl('attachOrderImage')}
            style="display:block;width:100%;padding:8px;border:1.5px dashed var(--border);border-radius:8px;font-size:.8rem;box-sizing:border-box;background:#fafbfc">
          <div id="cart-image-preview" style="margin-top:8px;display:none;align-items:center;gap:10px">
            <img id="cart-image-thumb" style="max-height:70px;border-radius:8px;border:1px solid var(--border)">
            <button class="btn btn-secondary btn-sm" style="color:var(--danger)" ${dataAct('removeOrderImage')}>✕ Remove</button>
          </div>
        </div>
      </div>

      <!-- Right: summary + actions -->
      <div style="position:sticky;top:16px">
        <div style="background:var(--surface);border-radius:12px;border:1px solid var(--border);overflow:hidden">
          <div style="padding:14px 18px;border-bottom:1px solid var(--border)"><b>Order Summary</b></div>
          <div style="padding:16px 18px" id="review-summary"></div>
          <div style="padding:0 18px 18px;display:flex;flex-direction:column;gap:8px">
            ${ed ? `
            <button class="btn btn-gold" style="width:100%;padding:11px;font-size:.95rem" ${dataAct('submitDraftEdits')}>
              ${iconCheck(14)} Submit Order
            </button>
            <button class="btn btn-secondary" style="width:100%;font-size:.83rem" ${dataAct('saveDraftEdits')}>💾 Save draft changes</button>
            <button class="btn btn-secondary" style="width:100%;font-size:.8rem;color:var(--danger);border-color:#fca5a5" ${dataAct('cancelDraftEdit')}>Discard changes</button>
            ` : `
            <button class="btn btn-gold" style="width:100%;padding:11px;font-size:.95rem" ${dataAct('submitOrder')}>
              ${iconCheck(14)} Place Order
            </button>
            <button class="btn btn-secondary" style="width:100%;font-size:.83rem" ${dataAct('saveDraft')}>Save as Draft</button>
            <button class="btn btn-secondary" style="width:100%;font-size:.8rem;color:var(--danger);border-color:#fca5a5" ${dataAct('clearCartToCatalogue')}>Clear Cart</button>
            `}
          </div>
        </div>
      </div>
    </div>`;

  refreshCartReviewUI();
  loadBudgetBar();
}

function refreshCartReviewUI() {
  // Safety net: repair any cart item whose name is missing or equal to its SKU
  APP.cart.forEach(ci => {
    if (!ci.name || ci.name === ci.sku) {
      const ct = (APP._catalog||[]).find(c => c.sku === ci.sku);
      if (ct?.name) ci.name = ct.name;
    }
  });

  const total = APP.cart.reduce((s,i) => s + i.qty * i.unit_price, 0);
  const gst   = cartGst();
  const grand = total + gst;
  const count = APP.cart.reduce((s,i) => s + i.qty, 0);

  const itemsEl = document.getElementById('review-cart-items');
  if (itemsEl) {
    itemsEl.innerHTML = APP.cart.length === 0
      ? `<div class="u-empty-lg">Cart is empty — <a href="#" ${dataAct('switchOrderStep', 'catalogue')} data-prevent>browse catalogue</a></div>`
      : `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 18px;background:var(--surface-2);border-bottom:1px solid var(--border);font-size:.68rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:var(--text-muted)">
          <span>Item</span>
          <span style="display:flex;align-items:center;gap:8px"><span style="min-width:96px;text-align:center">Qty</span><span style="min-width:64px;text-align:right">Amount</span><span style="width:22px"></span></span>
        </div>` + APP.cart.map(item => `
        <div style="padding:12px 18px;border-bottom:1px solid var(--border)">
          <div style="display:flex;align-items:center;gap:12px">
            <div style="width:38px;height:38px;border-radius:8px;background:var(--bg);display:flex;align-items:center;justify-content:center;font-size:1.2rem;flex-shrink:0">${item.emoji||'📦'}</div>
            <div class="u-flex1">
              <div style="font-weight:600;font-size:.88rem;color:var(--navy)">${h(item.name)}</div>
              <div style="font-size:.73rem;color:var(--text-muted);margin-top:1px">${item.sku} · ${fmt(item.unit_price)}/unit</div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
              <div class="catalog-qty" style="margin:0">
                <button class="qty-btn" ${dataActEl('changeQty', item.sku, -1, item.unit_price)}>−</button>
                <input type="number" class="qty-input" min="1" step="1" value="${item.qty}" inputmode="numeric"
                  data-name="${item.name.replace(/"/g,'&quot;')}" aria-label="Quantity for ${h(item.name)}"
                  ${dataChangeVal('setQty', item.sku)}
                  ${dataEnterEl('_blurEl')} data-selectall>
                <button class="qty-btn" ${dataActEl('changeQty', item.sku, 1, item.unit_price)}>+</button>
              </div>
              <span style="font-weight:700;min-width:64px;text-align:right;font-size:.9rem">${fmt(item.qty * item.unit_price)}</span>
              <button ${dataAct('removeCartItem', item.sku)}
                style="width:22px;height:22px;border-radius:50%;border:1px solid var(--border);background:var(--surface);cursor:pointer;color:var(--text-muted);font-size:.78rem;display:flex;align-items:center;justify-content:center;flex-shrink:0;transition:all .15s"
                data-hoverdanger>✕</button>
            </div>
          </div>
          <input type="text" maxlength="200" value="${h(item.note||'')}" placeholder="💬 Remark for this item — brand preference, size, urgency… (optional)"
            ${dataInputVal('setCartItemNote', item.sku)}
            style="width:100%;margin-top:8px;padding:6px 10px;border:1px dashed var(--border);border-radius:7px;font-size:.76rem;box-sizing:border-box;outline:none;background:#fafbfc;transition:border .15s"
            data-focussolid data-blurdashed>
        </div>`).join('');
  }

  const summaryEl = document.getElementById('review-summary');
  if (summaryEl) {
    summaryEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;margin-bottom:8px;font-size:.88rem"><span class="u-muted">${APP.cart.length} line${APP.cart.length!==1?'s':''} · ${count} unit${count!==1?'s':''}</span><span>${fmt(total)}</span></div>
      <div style="display:flex;justify-content:space-between;margin-bottom:14px;font-size:.88rem"><span class="u-muted">${cartGstLabel()}</span><span>${fmt(gst)}</span></div>
      <div style="display:flex;justify-content:space-between;padding-top:12px;border-top:2px solid var(--border);font-weight:800;font-size:1.05rem"><span>Total</span><span style="color:var(--navy)">${fmt(grand)}</span></div>
      ${grand > 100000 ? `<div class="alert alert-warning" style="margin-top:12px;font-size:.8rem">⚠️ Amount exceeds ₹1L — approval required</div>` : ''}
      <div id="budget-bar-wrap" style="margin-top:12px;display:none">
        <div style="font-size:.8rem;font-weight:600;margin-bottom:4px;color:var(--text-muted)">Monthly Budget Used</div>
        <div style="background:var(--border);height:8px;border-radius:4px;overflow:hidden"><div id="budget-bar-fill" style="height:100%;border-radius:4px;transition:width .3s"></div></div>
        <div id="budget-bar-label" style="font-size:.73rem;margin-top:3px;color:var(--text-muted)"></div>
      </div>`;
    loadBudgetBar();
  }
}

function removeCartItem(sku) {
  APP.cart = APP.cart.filter(i => i.sku !== sku);
  if (!APP.cart.length) { switchOrderStep('catalogue'); showToast('Cart is empty', 'info'); return; }
  refreshCartReviewUI();
}

function setCartItemNote(sku, note) {
  const item = APP.cart.find(i => i.sku === sku);
  if (item) item.note = note.trim() || undefined;
}

/* ── Order photo attachment: downscale to ≤900px JPEG, keep under ~1MB ── */
function attachOrderImage(input) {
  const file = input.files?.[0];
  if (!file) return;
  if (!file.type.startsWith('image/')) { showToast('Please select an image file', 'error'); input.value=''; return; }
  const img = new Image();
  img.onload = () => {
    const maxDim = 900;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width  = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    let dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    if (dataUrl.length > 1_400_000) dataUrl = canvas.toDataURL('image/jpeg', 0.5);
    if (dataUrl.length > 1_400_000) { showToast('Image too large even after compression — try a smaller photo', 'error'); input.value=''; return; }
    APP._orderImage = dataUrl;
    const prev = document.getElementById('cart-image-preview');
    const thumb = document.getElementById('cart-image-thumb');
    if (thumb) thumb.src = dataUrl;
    if (prev) prev.style.display = 'flex';
    URL.revokeObjectURL(img.src);
  };
  img.onerror = () => { showToast('Could not read image', 'error'); input.value=''; };
  img.src = URL.createObjectURL(file);
}

function removeOrderImage() {
  APP._orderImage = null;
  const inp = document.getElementById('cart-image'); if (inp) inp.value = '';
  const prev = document.getElementById('cart-image-preview'); if (prev) prev.style.display = 'none';
}

/* ============================================================
   AD-HOC / QUICK REQUEST — order without catalogue selection.
   The client types free-text lines (description + qty + unit); 4SYZ
   Ops prices them before the order enters the normal approval flow.
   ============================================================ */
function adhocRowInput(cls, ph, val, extra) {
  return `<input type="${cls==='adhoc-qty'?'number':'text'}" class="${cls}"${cls==='adhoc-qty'?' min="1"':''} placeholder="${ph}" value="${h(val==null?'':String(val))}"
    style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:.86rem;box-sizing:border-box;width:100%" ${extra||''}>`;
}

function adhocRowsHTML() {
  return (APP._adhocLines||[]).map((ln,idx)=>`
    <div class="adhoc-row" data-idx="${idx}" style="display:grid;grid-template-columns:1fr 72px 84px 34px;gap:8px;margin-bottom:8px;align-items:center">
      ${adhocRowInput('adhoc-desc','What do you need? e.g. 24 × 1L cold-pressed juice', ln.desc)}
      ${adhocRowInput('adhoc-qty','Qty', ln.qty)}
      ${adhocRowInput('adhoc-uom','unit / box', ln.uom)}
      <button class="btn btn-secondary btn-sm" style="padding:6px 0" ${dataAct('adhocRemoveLine', idx)} ${(APP._adhocLines||[]).length<=1?'disabled':''} title="Remove line">✕</button>
    </div>`).join('');
}

function syncAdhocFromDOM() {
  const rows = [...document.querySelectorAll('.adhoc-row')];
  if (!rows.length) return;
  APP._adhocLines = rows.map(r => ({
    desc: r.querySelector('.adhoc-desc')?.value || '',
    qty:  r.querySelector('.adhoc-qty')?.value || '',
    uom:  r.querySelector('.adhoc-uom')?.value || '',
  }));
}

function redrawAdhocRows() {
  const c = document.getElementById('adhoc-rows');
  if (c) c.innerHTML = adhocRowsHTML();
}

function adhocAddLine() {
  syncAdhocFromDOM();
  (APP._adhocLines = APP._adhocLines || []).push({ desc:'', qty:1, uom:'' });
  redrawAdhocRows();
}

function adhocRemoveLine(idx) {
  syncAdhocFromDOM();
  APP._adhocLines.splice(idx, 1);
  if (!APP._adhocLines.length) APP._adhocLines.push({ desc:'', qty:1, uom:'' });
  redrawAdhocRows();
}

function attachAdhocImage(input) {
  const file = input.files?.[0];
  if (!file) return;
  if (!file.type.startsWith('image/')) { showToast('Please select an image file', 'error'); input.value=''; return; }
  const img = new Image();
  img.onload = () => {
    const scale = Math.min(1, 900 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width*scale); canvas.height = Math.round(img.height*scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    let dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    if (dataUrl.length > 1_400_000) dataUrl = canvas.toDataURL('image/jpeg', 0.5);
    if (dataUrl.length > 1_400_000) { showToast('Image too large even after compression — try a smaller photo', 'error'); input.value=''; return; }
    APP._adhocImage = dataUrl;
    const prev = document.getElementById('adhoc-image-preview');
    const thumb = document.getElementById('adhoc-image-thumb');
    if (thumb) thumb.src = dataUrl;
    if (prev) prev.style.display = 'flex';
    URL.revokeObjectURL(img.src);
  };
  img.onerror = () => { showToast('Could not read image', 'error'); input.value=''; };
  img.src = URL.createObjectURL(file);
}

function removeAdhocImage() {
  APP._adhocImage = null;
  const inp = document.getElementById('adhoc-image'); if (inp) inp.value = '';
  const prev = document.getElementById('adhoc-image-preview'); if (prev) prev.style.display = 'none';
}

async function showAdhocOrderModal() {
  APP._adhocLines = [{ desc:'', qty:1, uom:'' }];
  APP._adhocImage = null;
  const isClientRole = ['client_admin','client_user','client_approver','site_admin'].includes(APP.user?.role);

  // Ops roles pick which client the request is for; client roles order for themselves.
  let clientPicker = '';
  let locBlock = '';
  if (!isClientRole) {
    const clients = await api('/clients');
    const opts = (clients||[]).map(c => `<option value="${c.id}">${h(c.name)}</option>`).join('');
    clientPicker = `
      <div style="margin-bottom:14px">
        <label style="display:block;margin-bottom:6px;font-weight:600;font-size:.85rem">Client</label>
        <select id="adhoc-client" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:6px"
          ${dataChangeEl('onAdhocClientChange')}>
          <option value="">— Select a client —</option>${opts}
        </select>
      </div>`;
    locBlock = `<div id="adhoc-loc-wrap" style="margin-bottom:14px"></div>`;
  } else {
    // P2c: a multi-location client chooses the ship-to location for the request.
    const locs = await loadOrderLocations(APP.user.client_id);
    locBlock = orderLocationPickerHTML(locs, 'adhoc-location', 'onAdhocLocationChange');
  }

  openModal('⚡ Quick / Ad-hoc Request',
    `<div style="font-size:.84rem;color:var(--text-muted);margin-bottom:14px;line-height:1.5">
       Need something that isn't in the catalogue? Describe it here — no product selection needed.
       VistarOne will confirm pricing, then the request follows the usual approval &amp; delivery flow.
     </div>
     ${clientPicker}
     ${locBlock}
     <div id="po-wrap"></div>
     <div style="display:grid;grid-template-columns:1fr 72px 84px 34px;gap:8px;margin-bottom:6px;font-size:.72rem;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.04em">
       <div>Item / description</div><div>Qty</div><div>Unit</div><div></div>
     </div>
     <div id="adhoc-rows">${adhocRowsHTML()}</div>
     <button class="btn btn-secondary btn-sm" style="margin-top:2px" ${dataAct('adhocAddLine')}>+ Add another item</button>

     <div style="margin-top:16px">
       <label style="display:block;margin-bottom:6px;font-weight:600;font-size:.85rem">Notes for VistarOne <span style="color:var(--text-muted);font-weight:400">(optional)</span></label>
       <textarea id="adhoc-notes" rows="2" placeholder="Brand preference, specs, delivery address, contact person…"
         style="width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:.86rem;box-sizing:border-box;resize:vertical"></textarea>
     </div>

     <div style="margin-top:12px">
       <label class="btn btn-secondary btn-sm" style="cursor:pointer">📷 Attach photo
         <input type="file" id="adhoc-image" accept="image/*" ${dataChangeEl('attachAdhocImage')} style="display:none">
       </label>
       <div id="adhoc-image-preview" style="margin-top:8px;display:none;align-items:center;gap:10px">
         <img id="adhoc-image-thumb" style="max-height:70px;border-radius:8px;border:1px solid var(--border)">
         <button class="btn btn-secondary btn-sm" ${dataAct('removeAdhocImage')}>Remove</button>
       </div>
     </div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     <button class="btn btn-gold" ${dataAct('submitAdhocOrder')}>Submit Request</button>`
  );
  if (isClientRole) {
    const locs = (APP._orderLocCache && APP._orderLocCache[APP.user.client_id]) || [];
    const eff = (document.getElementById('adhoc-location')?.value) || ((locs.find(l => l.is_default) || locs[0] || {}).id) || '';
    loadPoCtx(eff, 'po-wrap', { adhoc: true });
  }
}

// Ad-hoc ops client picker changed → (re)load the ship-to location + PO pickers.
async function onAdhocClientChange(el) {
  const wrap = document.getElementById('adhoc-loc-wrap');
  if (!el.value) { if (wrap) wrap.innerHTML = ''; await loadPoCtx('', 'po-wrap', { adhoc: true }); return; }
  if (wrap) wrap.innerHTML = `<div class="u-muted" style="font-size:.8rem">Loading locations…</div>`;
  const locs = await loadOrderLocations(el.value);
  if (wrap) wrap.innerHTML = orderLocationPickerHTML(locs, 'adhoc-location', 'onAdhocLocationChange');
  const eff = (document.getElementById('adhoc-location')?.value) || ((locs.find(l => l.is_default) || locs[0] || {}).id) || '';
  await loadPoCtx(eff, 'po-wrap', { adhoc: true });
}

async function submitAdhocOrder() {
  syncAdhocFromDOM();
  const lines = (APP._adhocLines||[]).filter(l => (l.desc||'').trim() && Number(l.qty) > 0);
  if (!lines.length) { showToast('Add at least one item with a description and quantity', 'error'); return; }

  const isClientRole = ['client_admin','client_user','client_approver','site_admin'].includes(APP.user?.role);
  let clientId = APP.user?.client_id || '__self__';
  if (!isClientRole) {
    clientId = document.getElementById('adhoc-client')?.value || '';
    if (!clientId) { showToast('Select a client', 'error'); return; }
  }

  // Budget-PO: require a PO when the client mandates one (ad-hoc is unpriced, so the
  // amount-based warnings don't fire — the PO is just linked).
  const poPick = poCollect();
  if (!poPick.ok) return;

  const notes = document.getElementById('adhoc-notes')?.value?.trim() || '';
  const items = lines.map(l => {
    const desc = l.desc.trim();
    const uom = (l.uom||'').trim();
    return {
      sku: 'ADHOC-' + Math.random().toString(36).slice(2,8).toUpperCase(),
      name: uom ? `${desc} (${uom})` : desc,
      qty: Number(l.qty),
      unit_price: 0,
    };
  });

  const btn = document.querySelector('#modal-footer .btn-gold');
  if (btn) { btn.disabled = true; btn.textContent = 'Submitting…'; }

  const locationId = document.getElementById('adhoc-location')?.value || '';
  const result = await api('/orders', {
    method: 'POST',
    body: JSON.stringify({
      client_id: clientId,
      items,
      order_type: 'Ad-Hoc',
      ...(notes ? { notes } : {}),
      ...(locationId ? { location_id: locationId } : {}),
      ...(poPick.po_id ? { po_id: poPick.po_id } : {}),
      ...(poPick.override ? { po_override_reason: poPick.override } : {}),
      ...(APP._adhocImage ? { image: APP._adhocImage } : {}),
    }),
  });

  closeModal();
  if (result) {
    APP._adhocLines = null;
    APP._adhocImage = null;
    showToast(`Ad-hoc request ${result.id} submitted — VistarOne will confirm pricing`);
    navigate('my_orders');
  }
}

function showCSVUploadModal() {
  const m = document.getElementById('csv-upload-modal');
  if (m) m.style.display = 'flex';
  // Clear any file / result left over from a previous upload so reopening the
  // modal always starts blank (no stale filename showing in the picker).
  const input = document.getElementById('csv-upload-input');
  if (input) input.value = '';
  const fb = document.getElementById('csv-import-feedback');
  if (fb) fb.innerHTML = '';
  csvResetImport(); // clear any prior import lock so a new upload starts fresh
}

function searchCatalog(q) {
  APP._catalogSearch = q.trim().toLowerCase();
  const filtered = getFilteredCatalog();
  const info = document.getElementById('catalog-results-info');
  if (info) info.textContent = `${filtered.length} item${filtered.length!==1?'s':''} found`;
  const grid = document.getElementById('catalog-grid');
  if (grid) { grid.className = APP._catalogView==='list'?'catalog-list':'catalog-grid'; grid.innerHTML = renderCatalogItems(filtered); }
}

function setCatalogView(v) {
  APP._catalogView = v;
  ['tile','list'].forEach(x => {
    const btn = document.getElementById('view-'+x+'-btn');
    if (btn) { btn.style.background = v===x?'var(--navy)':'#fff'; btn.style.color = v===x?'#fff':'var(--text-muted)'; }
  });
  const grid = document.getElementById('catalog-grid');
  if (grid) { grid.className = v==='list'?'catalog-list':'catalog-grid'; grid.innerHTML = renderCatalogItems(getFilteredCatalog()); }
}

function getFilteredCatalog() {
  let items = APP._catalog || [];
  if (APP._catFilter && APP._catFilter !== 'All') items = items.filter(i => i.category === APP._catFilter);
  if (APP._catalogSearch) {
    items = items.filter(i => itemSearchMatch(APP._catalogSearch, i.name, i.sku, i.category));
  }
  return items;
}

async function switchOrderTab(tab) {
  // legacy stub — no longer used but kept to avoid JS errors if called
  if (tab === 'catalogue') { refreshCartUI(); loadBudgetBar(); }
  if (tab === 'quick_reorder') loadQuickReorder();
  if (tab === 'standing_orders') loadStandingOrders();
}

async function loadBudgetBar() {
  const wrap = document.getElementById('budget-bar-wrap');
  if (!wrap) return;
  try {
    const clientId = APP.user && APP.user.client_id;
    if (!clientId) return;
    const budget = await api('/clients/' + clientId + '/budget');
    if (!budget || budget.monthly_budget == null) return;
    const pct = Math.min(100, Math.round((budget.used / budget.monthly_budget) * 100));
    const color = pct >= 90 ? 'var(--danger)' : pct >= 70 ? 'var(--warning)' : 'var(--success)';
    wrap.style.display = '';
    document.getElementById('budget-bar-fill').style.cssText = `height:100%;border-radius:5px;transition:width .3s;width:${pct}%;background:${color}`;
    document.getElementById('budget-bar-label').textContent = `${pct}% used — ₹${budget.used?.toLocaleString('en-IN')||0} of ₹${budget.monthly_budget?.toLocaleString('en-IN')||0}`;
  } catch(e) { /* hide bar on error */ }
}

function downloadOrderTemplate() {
  const catalog = APP._catalog || [];
  const date = new Date().toISOString().slice(0,10);
  const header = 'SKU,Item Name,Category,UOM,Unit Price,Quantity';
  const body = catalog.map(i => [
    i.sku,
    `"${(i.name||'').replace(/"/g,'""')}"`,
    `"${(i.category||'').replace(/"/g,'""')}"`,
    i.uom || 'unit',
    (i.unit_price != null ? Number(i.unit_price).toFixed(2) : ''),
    ''   // blank — client fills this in
  ].join(',')).join('\n');
  const csv = header + '\n' + body;
  const blob = new Blob([csv], { type:'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `order-list-${date}.csv`;
  a.click();
  showToast(`Exported ${catalog.length} item${catalog.length!==1?'s':''}`, 'success');
}

async function processCSVUpload() {
  const input = document.getElementById('csv-upload-input');
  const fb = document.getElementById('csv-import-feedback');
  if (!input || !input.files.length) { if(fb) fb.innerHTML = '<div class="alert alert-warning">Please select a CSV file.</div>'; return; }
  const file = input.files[0];
  const btn = document.getElementById('csv-import-btn');
  // Guard against a double-click / re-click importing the same spreadsheet twice
  // (which would double every line's quantity). A given file imports exactly once;
  // choosing a different file clears this and allows a fresh import.
  const sig = `${file.name}:${file.size}:${file.lastModified}`;
  if (input.dataset.importedSig === sig) {
    if (fb) fb.innerHTML = '<div style="padding:10px 14px;border-radius:8px;background:var(--amber-bg);border:1px solid #fcd34d;font-size:.84rem;color:var(--amber-text)">This spreadsheet is already in your cart. Pick a different file to import again, or review your order.</div>';
    return;
  }
  const text = await file.text();
  const parsed = parseCSVText(text);
  if (parsed.length < 2) { if(fb) fb.innerHTML = '<div class="alert alert-danger">CSV must have a header row and at least one data row.</div>'; return; }
  const headers = parsed[0].map(h => h.toLowerCase().trim());
  // Accept common header spellings so a client's own sheet still imports.
  const findCol = (names) => { for (const n of names) { const i = headers.indexOf(n); if (i !== -1) return i; } return -1; };
  const skuIdx  = findCol(['sku', 'sku code', 'item code', 'code', 'product code']);
  const nameIdx = findCol(['item name', 'name', 'product name', 'product', 'description', 'item', 'particulars']);
  const qtyIdx  = findCol(['quantity', 'qty', 'order qty', 'order quantity', 'quantity required', 'qty required', 'req qty']);
  if (qtyIdx === -1 || (skuIdx === -1 && nameIdx === -1)) {
    if(fb) fb.innerHTML = '<div class="alert alert-danger">CSV must have a "quantity" column and either a "SKU" or an "Item Name" column.</div>'; return;
  }
  // Normalise for matching: lowercase, collapse whitespace. Lets a sheet with
  // only item names (blank SKU column) still match the catalog.
  const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const catalog = APP._catalog || [];
  let imported = 0, blankQty = 0, notFound = [];
  for (let i = 1; i < parsed.length; i++) {
    const cols = parsed[i];
    const sku  = skuIdx  !== -1 ? (cols[skuIdx]  || '').trim() : '';
    const name = nameIdx !== -1 ? (cols[nameIdx] || '').trim() : '';
    if (!sku && !name) continue; // truly empty row — ignore silently
    // Tolerate quotes, spaces, thousands separators and unit suffixes ("2 kg",
    // "1,000"); keep decimals so UOM items (kg / litre) can be ordered fractionally.
    const qty = parseFloat(String(cols[qtyIdx] || '').replace(/,/g, '').replace(/[^0-9.\-]/g, ''));
    if (!isFinite(qty) || qty <= 0) { blankQty++; continue; }
    // Match by SKU when one is given, otherwise fall back to the item name.
    let item = null;
    if (sku)  item = catalog.find(it => norm(it.sku) === norm(sku));
    if (!item && name) item = catalog.find(it => norm(it.name) === norm(name));
    if (!item) { notFound.push(sku || name); continue; }
    // Key by SKU when the item has one, otherwise by name — so a SKU-less
    // catalog doesn't merge different items onto one blank-SKU cart line.
    const keyOf = (o) => (o.sku && String(o.sku).trim()) ? 'sku:' + norm(o.sku) : 'name:' + norm(o.name);
    const itemKey = keyOf(item);
    const existing = APP.cart.find(c => keyOf(c) === itemKey);
    if (existing) existing.qty += qty;
    else APP.cart.push({ sku: item.sku, name: item.name, qty, unit_price: item.unit_price });
    imported++;
  }
  const notFoundNote = notFound.length ? `<div style="font-size:.78rem;margin-top:6px">Not found in your catalog: ${notFound.join(', ')}</div>` : '';
  if(fb) fb.innerHTML = `<div style="padding:10px 14px;border-radius:8px;background:${imported?'var(--success-soft-bg)':'var(--amber-bg)'};border:1px solid ${imported?'#6ee7b7':'#fcd34d'};font-size:.84rem;color:${imported?'#065f46':'var(--amber-text)'}">
    <b>${imported} item(s) added to cart</b>${blankQty?`, ${blankQty} row(s) skipped (blank or 0 qty)`:''}.${notFoundNote}
    ${imported?`<div style="margin-top:10px"><button class="btn btn-primary btn-sm" ${dataAct('hideCSVThenReview')}>Review &amp; Place Order →</button></div>`:''}
  </div>`;
  if (imported) {
    // Mark this file imported and lock the Import button so a second click can't
    // re-add the same items. A new file selection re-enables it (csvResetImport).
    input.dataset.importedSig = sig;
    if (btn) { btn.disabled = true; btn.textContent = 'Imported ✓'; }
    refreshCartUI();
  }
}

// Reset the import guard when a different file is chosen (or the modal reopened),
// so a fresh spreadsheet can be imported.
function csvResetImport() {
  const input = document.getElementById('csv-upload-input');
  const btn = document.getElementById('csv-import-btn');
  const fb = document.getElementById('csv-import-feedback');
  if (input) delete input.dataset.importedSig;
  if (btn) { btn.disabled = false; btn.textContent = 'Import to Cart'; }
  if (fb) fb.innerHTML = '';
}

async function loadQuickReorder() {
  const orders = await api('/orders');
  const el = document.getElementById('quick-reorder-content');
  if (!el) return;
  const recent = (orders || []).slice(0, 5);
  if (!recent.length) {
    el.innerHTML = `<div class="card"><div class="card-body" style="padding:32px;text-align:center">${emptyState('🛒','No recent orders','Place your first order to see it here.')}</div></div>`;
    return;
  }
  el.innerHTML = recent.map(o=>`
    <div class="card" style="margin-bottom:12px">
      <div class="card-header" style="display:flex;justify-content:space-between;align-items:center">
        <div><b>${o.id}</b> &nbsp;${statusBadge(o.status)} &nbsp;<span style="color:var(--text-muted);font-size:.84rem">${fmtDate(o.created_at)}</span></div>
        <div style="display:flex;gap:8px;align-items:center">
          <span class="u-b600">${fmt(o.grand_total)}</span>
          <button class="btn btn-secondary btn-sm" ${dataAct('previewReorder', o.id)}>👁 Preview</button>
          <button class="btn btn-gold btn-sm" ${dataAct('reorderFromHistory', o.id)}>Reorder all</button>
        </div>
      </div>
      <div class="card-body" style="padding:10px 16px;font-size:.84rem;color:var(--text-muted)">
        <div style="font-weight:600;color:var(--text);margin-bottom:4px">${o.item_count??(o.items||[]).length} items · ${o.total_qty??(o.items||[]).reduce((s,i)=>s+(Number(i.qty)||0),0)} qty</div>
        ${(o.items||[]).map(i=>`${h(i.name)} ×${i.qty}`).join(' · ')||'—'}
      </div>
    </div>`).join('');
}

async function reorderFromHistory(orderId) {
  const order = await api('/orders/' + orderId);
  if (!order || !order.items) return;
  order.items.forEach(i => {
    const item = APP._catalog && APP._catalog.find(it => it.sku === i.sku || it.name === i.name);
    const price = item ? item.unit_price : (i.unit_price || 0);
    const existing = APP.cart.find(c => c.sku === (i.sku || i.name));
    if (existing) existing.qty += i.qty;
    else APP.cart.push({ sku: i.sku || i.name, name: i.name, qty: i.qty, unit_price: price, emoji: item?.emoji || '📦' });
  });
  showToast('Items added to cart');
  refreshCartUI();
}

// Preview a past order's items so the client can pick exactly what to reorder.
async function previewReorder(orderId) {
  const order = await api('/orders/' + orderId);
  if (!order || !order.items || !order.items.length) { showToast('No items found for this order', 'error'); return; }
  // Resolve current catalogue price/emoji for each line; keep the row data for confirm.
  APP._reorderPreview = order.items.map(i => {
    const item = APP._catalog && APP._catalog.find(it => it.sku === i.sku || it.name === i.name);
    return { sku: i.sku || i.name, name: i.name, qty: i.qty || 1,
             price: item ? item.unit_price : (i.unit_price || 0), emoji: item?.emoji || '📦' };
  });
  const rows = APP._reorderPreview.map((r, idx) => `
    <tr>
      <td class="u-center"><input type="checkbox" class="pr-chk" data-idx="${idx}" checked
        ${dataChange('updateReorderPreview')} style="width:16px;height:16px;cursor:pointer;accent-color:var(--primary)"></td>
      <td><span style="font-size:1.05rem">${r.emoji}</span> <b style="font-size:.85rem">${h(r.name)}</b>
        <div class="u-muted-xs">${h(r.sku)} · ${fmt(r.price)}/unit</div></td>
      <td class="u-center">
        <input type="number" class="pr-qty" data-idx="${idx}" value="${r.qty}" min="1" step="1" inputmode="numeric"
          ${dataInputEl('maskDigits', 0)} ${dataChange('updateReorderPreview')}
          style="width:56px;text-align:center;border:1.5px solid var(--border-mid);border-radius:7px;padding:4px 2px;font-weight:700"></td>
      <td class="pr-line" data-idx="${idx}" style="text-align:right;font-weight:700;white-space:nowrap">${fmt(r.price * r.qty)}</td>
    </tr>`).join('');
  openModal(`Reorder from ${order.id}`, `
    <div style="font-size:.8rem;color:var(--text-muted);margin-bottom:10px">Placed ${fmtDate(order.created_at)} · pick the items and quantities to add to your cart.</div>
    <div class="table-wrap" style="max-height:52vh;overflow:auto">
      <table class="table" style="margin:0">
        <thead><tr>
          <th style="width:34px;text-align:center"><input type="checkbox" id="pr-all" checked ${dataChangeEl('toggleReorderAll')} style="width:16px;height:16px;cursor:pointer;accent-color:var(--primary)"></th>
          <th>Item</th><th class="u-center">Qty</th><th class="u-right">Line total</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     <button class="btn btn-primary" id="pr-add" ${dataAct('confirmReorderPreview')}>Add to cart</button>`);
  updateReorderPreview();
}

function toggleReorderAll(cb) {
  document.querySelectorAll('.pr-chk').forEach(c => { c.checked = cb.checked; });
  updateReorderPreview();
}

// Recompute per-line totals, the running total and the button label/state.
function updateReorderPreview() {
  const rows = APP._reorderPreview || [];
  let total = 0, count = 0;
  document.querySelectorAll('.pr-chk').forEach(chk => {
    const idx = +chk.dataset.idx;
    const qtyEl = document.querySelector(`.pr-qty[data-idx="${idx}"]`);
    const qty = Math.max(1, parseInt(qtyEl?.value) || 1);
    const line = (rows[idx]?.price || 0) * qty;
    const lineEl = document.querySelector(`.pr-line[data-idx="${idx}"]`);
    if (lineEl) { lineEl.textContent = fmt(line); lineEl.style.opacity = chk.checked ? '1' : '.35'; }
    if (chk.checked) { total += line; count++; }
  });
  const allEl = document.getElementById('pr-all');
  if (allEl) allEl.checked = count > 0 && count === document.querySelectorAll('.pr-chk').length;
  const btn = document.getElementById('pr-add');
  if (btn) { btn.disabled = count === 0; btn.textContent = count ? `Add ${count} item${count>1?'s':''} · ${fmt(total)}` : 'Select items'; }
}

function confirmReorderPreview() {
  const rows = APP._reorderPreview || [];
  let added = 0;
  document.querySelectorAll('.pr-chk').forEach(chk => {
    if (!chk.checked) return;
    const idx = +chk.dataset.idx;
    const r = rows[idx];
    if (!r) return;
    const qty = Math.max(1, parseInt(document.querySelector(`.pr-qty[data-idx="${idx}"]`)?.value) || 1);
    const existing = APP.cart.find(c => c.sku === r.sku);
    if (existing) existing.qty += qty;
    else APP.cart.push({ sku: r.sku, name: r.name, qty, unit_price: r.price, emoji: r.emoji });
    added++;
  });
  if (!added) { showToast('Select at least one item', 'error'); return; }
  closeModal();
  showToast(`${added} item${added>1?'s':''} added to cart`);
  refreshCartUI();
}

async function loadStandingOrders() {
  const el = document.getElementById('standing-orders-content');
  if (!el) return;
  let standing = null;
  try { standing = await api('/standing-orders'); } catch(e) {}
  if (!standing || !standing.length) {
    el.innerHTML = `<div class="card"><div class="card-body" style="padding:32px;text-align:center">${emptyState('🔄','No standing orders','Set up recurring orders to appear here.')}</div></div>`;
    return;
  }
  el.innerHTML = `<div class="card"><div class="table-wrap"><table class="table">
    <thead><tr><th>ID</th><th>Description</th><th>Frequency</th><th>Next Run</th><th>Status</th></tr></thead>
    <tbody>${standing.map(s=>`<tr>
      <td><b>${s.id}</b></td>
      <td>${s.description||'—'}</td>
      <td>${s.frequency||'—'}</td>
      <td>${fmtDate(s.next_run_at||s.next_run)}</td>
      <td>${statusBadge(s.status||'ACTIVE')}</td>
    </tr>`).join('')}
    </tbody></table></div></div>`;
}

// Case size & suggested minimum order quantity come straight from the item
// master (Units per Case, MOQ) — no new data entry. A case chip only shows when
// a real case size (>1) is set; MOQ falls back to the vendor MOQ when no PI MOQ
// is recorded.
function _caseQty(item) { const n = Number(item.units_per_case) || 0; return n > 1 ? n : 0; }
// MOQ of 1 (the default) is not a real minimum — only surface it when > 1.
function _moqOf(item)   { const n = Number(item.moq) || Number(item.vendor_moq) || 0; return n > 1 ? n : 0; }
// A soft nudge (never a hard block): flags a below-minimum quantity, celebrates
// full cases, and otherwise states the suggested minimum.
function _moqHintHtml(item, qty) {
  const moq = _moqOf(item), cq = _caseQty(item);
  if (moq && qty > 0 && qty < moq) return `<span class="moq-warn">Below minimum — add ${moq - qty} more</span>`;
  if (cq && qty > 0 && qty % cq === 0) { const n = qty / cq; return `<span class="moq-ok">✓ ${n} full case${n > 1 ? 's' : ''}</span>`; }
  if (moq && qty === 0) return `Suggested min ${moq}`;
  if (moq) return `Min ${moq} ✓`;
  return '&nbsp;';
}
// One tap adds exactly one case-worth of units to the line.
function addCase(sku) {
  const item = (APP._catalog || []).find(c => c.sku === sku);
  if (!item) return;
  changeQty(sku, _caseQty(item) || 1, item.unit_price ?? item.client_price ?? 0);
}
// Refresh the per-item MOQ hint in place after any quantity change (the qty
// handlers update the input value but don't re-render the card).
function updateMoqHint(sku) {
  const el = document.getElementById('moq-' + sku);
  if (!el) return;
  const item = (APP._catalog || []).find(c => c.sku === sku);
  if (!item) return;
  const qty = APP.cart.find(c => c.sku === sku)?.qty || 0;
  el.innerHTML = _moqHintHtml(item, qty);
}

function renderCatalogItems(items) {
  if (!items.length) return `<div style="padding:32px;text-align:center;color:var(--text-muted);grid-column:1/-1">No items match your search</div>`;
  const view = APP._catalogView || 'tile';
  const isClient = ['client_admin','client_user','client_approver','site_admin'].includes(APP.user?.role);

  if (view === 'list') {
    return `<div style="background:var(--surface);border-radius:12px;border:1px solid var(--border);overflow:hidden">
      <div style="display:grid;grid-template-columns:${isClient?'2fr 1fr 90px 132px':'2fr 1fr 80px 90px 132px'};gap:0;padding:8px 16px;background:var(--surface-2);border-bottom:1px solid var(--border);font-size:.72rem;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.05em">
        <div>Item</div><div>Category</div>${isClient?'':'<div>Stock</div>'}<div>Price</div><div class="u-center">Quantity</div>
      </div>
      ${items.map(item => {
        const inCart = APP.cart.find(c => c.sku === item.sku);
        const qty = inCart ? inCart.qty : 0;
        const lowStock = item.stock <= item.reorder_level;
        return `<div style="display:grid;grid-template-columns:${isClient?'2fr 1fr 90px 132px':'2fr 1fr 80px 90px 132px'};gap:0;padding:10px 16px;border-bottom:1px solid var(--border);align-items:center;transition:background .12s" data-hover>
          <div style="display:flex;align-items:center;gap:10px;min-width:0">
            <div style="font-size:1.4rem;flex-shrink:0">${item.emoji||'📦'}</div>
            <div style="min-width:0">
              <div style="font-weight:600;font-size:.88rem;color:var(--navy);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${h(item.name)}</div>
              <div class="u-muted-xs">${item.sku}${item.brand?' · '+item.brand:''}</div>
              ${(_caseQty(item)||_moqOf(item))?`<div class="pack-row" style="justify-content:flex-start;margin:4px 0 0">
                ${_caseQty(item)?`<span class="pack-chip pack-chip-case" title="Units per case">📦 Case ${_caseQty(item)}</span>`:''}
                ${_moqOf(item)?`<span class="pack-chip pack-chip-moq" title="Suggested minimum order quantity">⬇ Min ${_moqOf(item)}</span>`:''}
              </div>`:''}
            </div>
          </div>
          <div style="font-size:.8rem;color:var(--text-muted)">${item.category}${item.sub_category&&item.sub_category!=='Normal'?'<br><span style="font-size:.7rem;color:#10b981;font-weight:600">'+item.sub_category+'</span>':''}</div>
          ${isClient?'':`<div style="font-size:.82rem;font-weight:600;color:${lowStock?'var(--danger)':'var(--text-muted)'}">
            ${item.stock}${item.uom?' '+item.uom:''}${lowStock?' ⚠️':''}
          </div>`}
          <div style="font-weight:700;font-size:.9rem;color:var(--navy);display:flex;flex-direction:column;align-items:flex-start;gap:2px">
            <span>${fmt(item.unit_price)}</span>
            ${item.client_price!=null?`<span style="font-size:.6rem;background:var(--blue-light);color:#1d4ed8;padding:1px 6px;border-radius:8px;font-weight:600;white-space:nowrap">Your Price</span>`:''}
          </div>
          <div style="display:flex;flex-direction:column;align-items:center;gap:3px">
            <div style="display:flex;align-items:center;justify-content:center;gap:6px">
              <button class="qty-btn" ${dataActEl('changeQty', item.sku, -1, item.unit_price)} style="width:26px;height:26px;border-radius:50%">−</button>
              <input type="number" class="qty-input" id="qty-${item.sku}" min="0" step="1" value="${qty}" inputmode="numeric"
                data-name="${item.name.replace(/"/g,'&quot;')}" aria-label="Quantity for ${h(item.name)}"
                ${dataChangeVal('setQty', item.sku)} ${dataEnterEl('_blurEl')} data-selectall>
              <button class="qty-btn" ${dataActEl('changeQty', item.sku, 1, item.unit_price)} style="width:26px;height:26px;border-radius:50%">+</button>
            </div>
            ${_caseQty(item)?`<span class="case-link" ${dataAct('addCase', item.sku)}>＋ case (${_caseQty(item)})</span>`:''}
            ${(_caseQty(item)||_moqOf(item))?`<div class="moq-hint" id="moq-${item.sku}" style="text-align:center;margin:0">${_moqHintHtml(item, qty)}</div>`:''}
          </div>
        </div>`;
      }).join('')}
    </div>`;
  }

  // Tile view (default)
  return items.map(item => {
    const inCart = APP.cart.find(c => c.sku === item.sku);
    const qty = inCart ? inCart.qty : 0;
    const lowStock = item.stock <= item.reorder_level;
    return `<div class="catalog-card" style="${qty>0?'border-color:var(--navy);box-shadow:0 2px 8px rgba(0,0,0,.1)':''}">
      <div style="position:relative">
        <div class="catalog-emoji">${item.emoji||'📦'}</div>
        ${qty>0?`<div style="position:absolute;top:-8px;right:-8px;width:20px;height:20px;border-radius:50%;background:var(--navy);color:#fff;font-size:.7rem;font-weight:800;display:flex;align-items:center;justify-content:center">${qty}</div>`:''}
      </div>
      <div class="catalog-name">${h(item.name)}</div>
      <div class="catalog-cat">${item.category}${item.brand?' · '+item.brand:''}</div>
      <div style="display:flex;align-items:center;justify-content:center;gap:4px;margin-bottom:4px">
        <div class="catalog-price">${fmt(item.unit_price)}</div>
        ${item.uom?`<span style="font-size:.7rem;color:var(--text-muted)">/${item.uom}</span>`:''}
      </div>
      ${item.client_price!=null?`<div style="font-size:.67rem;background:var(--blue-light);color:#1d4ed8;padding:1px 7px;border-radius:10px;display:inline-block;margin-bottom:6px">Your Price</div>`:'<div style="margin-bottom:6px"></div>'}
      ${(_caseQty(item)||_moqOf(item))?`<div class="pack-row">
        ${_caseQty(item)?`<span class="pack-chip pack-chip-case" title="Units per case">📦 Case = ${_caseQty(item)}</span>`:''}
        ${_moqOf(item)?`<span class="pack-chip pack-chip-moq" title="Suggested minimum order quantity">⬇ Min ${_moqOf(item)}</span>`:''}
      </div>`:''}
      ${(_caseQty(item)||_moqOf(item))?`<div class="moq-hint" id="moq-${item.sku}">${_moqHintHtml(item, qty)}</div>`:''}
      ${isClient?'':`<div class="catalog-stock ${lowStock?'text-danger':''}" style="margin-bottom:10px">
        ${lowStock?'⚠️ ':''}Stock: ${item.stock}
      </div>`}
      <div class="catalog-qty">
        <button class="qty-btn" ${dataActEl('changeQty', item.sku, -1, item.unit_price)}>−</button>
        <input type="number" class="qty-input" id="qty-${item.sku}" min="0" step="1" value="${qty}" inputmode="numeric"
          data-name="${item.name.replace(/"/g,'&quot;')}" aria-label="Quantity for ${h(item.name)}"
          ${dataChangeVal('setQty', item.sku)} ${dataEnterEl('_blurEl')} data-selectall>
        <button class="qty-btn" ${dataActEl('changeQty', item.sku, 1, item.unit_price)}>+</button>
      </div>
      ${_caseQty(item)?`<button class="case-btn" ${dataAct('addCase', item.sku)}>＋ Add a case (${_caseQty(item)})</button>`:''}
    </div>`;
  }).join('');
}

function filterCatalog(cat, btn) {
  APP._catFilter = cat;
  document.querySelectorAll('.tab-pill').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  const filtered = getFilteredCatalog();
  const info = document.getElementById('catalog-results-info');
  if (info) info.textContent = `${filtered.length} item${filtered.length!==1?'s':''} found`;
  const grid = document.getElementById('catalog-grid');
  if (grid) { grid.className = APP._catalogView==='list'?'catalog-list':'catalog-grid'; grid.innerHTML = renderCatalogItems(filtered); }
}

function changeQty(sku, delta, price, btnOrName) {
  const catalogItem = (APP._catalog||[]).find(c => c.sku === sku);
  // Prefer the catalog's real item name; fall back to the qty-val label, never the SKU
  const name = catalogItem?.name
    || (typeof btnOrName === 'string' ? btnOrName : null)
    || (typeof btnOrName === 'object' ? document.getElementById('qty-' + sku)?.dataset.name : null)
    || sku;
  const existing = APP.cart.find(c => c.sku === sku);
  if (existing) {
    existing.qty = Math.max(0, existing.qty + delta);
    if (existing.qty === 0) APP.cart = APP.cart.filter(c => c.sku !== sku);
  } else if (delta > 0) {
    APP.cart.push({ sku, name, qty: 1, unit_price: price, emoji: catalogItem?.emoji || '📦' });
  }
  const qtyEl = document.getElementById('qty-' + sku);
  const newQty = APP.cart.find(c => c.sku === sku)?.qty || 0;
  if (qtyEl) { if (qtyEl.tagName === 'INPUT') qtyEl.value = newQty; else qtyEl.textContent = newQty; }
  updateMoqHint(sku);
  refreshCartUI();
}

// Set a line to a manually-typed quantity. Integer ≥ 1; clearing the field or
// entering 0 removes the line, matching the −/+ behaviour. Works from the catalog
// too — typing a quantity for an item not yet in the cart adds it.
function setQty(sku, value) {
  const n = Math.floor(Number(value));
  const existing = APP.cart.find(c => c.sku === sku);
  if (!Number.isFinite(n) || n <= 0) {
    if (existing) APP.cart = APP.cart.filter(c => c.sku !== sku);
  } else if (existing) {
    existing.qty = Math.min(n, 100000); // guard against absurd values
  } else {
    const ci = (APP._catalog || []).find(c => c.sku === sku);
    APP.cart.push({ sku, name: ci?.name || sku, qty: Math.min(n, 100000),
      unit_price: ci?.unit_price ?? ci?.client_price ?? 0, emoji: ci?.emoji || '📦' });
  }
  const el = document.getElementById('qty-' + sku);
  if (el && el.tagName === 'INPUT') el.value = APP.cart.find(c => c.sku === sku)?.qty || 0;
  updateMoqHint(sku);
  refreshCartUI();
}

// Reset every entered quantity to zero — a fast "start over" for bulk entry.
function clearAllQty() {
  if (!APP.cart.length) { showToast('No quantities to clear', 'info'); return; }
  if (!confirm('Clear all entered quantities to zero?')) return;
  APP.cart = [];
  const grid = document.getElementById('catalog-grid');
  if (grid) grid.innerHTML = renderCatalogItems(getFilteredCatalog());
  refreshCartUI();
  showToast('All quantities cleared');
}

async function orderMoreItem(sku, name) {
  const items = await api('/inventory?q=' + encodeURIComponent(sku));
  const item = Array.isArray(items) ? items.find(i => i.sku === sku) : null;
  const price = item?.unit_price || item?.client_price || 0;
  const emoji = item?.emoji || '📦';
  const existing = APP.cart.find(c => c.sku === sku);
  if (existing) {
    existing.qty += 1;
  } else {
    APP.cart.push({ sku, name: item?.name || name, qty: 1, unit_price: price, emoji });
  }
  showToast(`${item?.name || name} added to cart`);
  APP._postNavStep = 'review';
  navigate('place_order');
}

// GST is per-item — each product carries its own slab (0/5/12/18/28/40%).
// Look the rate up from the live catalogue by SKU (falling back to any rate on
// the cart line, then 18% only as a last resort) and sum the tax line by line,
// so the summary reflects the real mix instead of assuming a flat 18%.
function _gstRateForCartLine(line) {
  const ci = (APP._catalog || []).find(c => c.sku === line.sku);
  const r = ci && ci.gst_rate != null ? ci.gst_rate : line.gst_rate;
  return (r == null || isNaN(Number(r))) ? 18 : Number(r);
}
function cartGst() {
  return Math.round(APP.cart.reduce((s, i) => s + i.qty * i.unit_price * _gstRateForCartLine(i) / 100, 0));
}
// "GST (18%)" only when every line truly shares one rate; otherwise a plain
// "GST" label, since a single percentage would misrepresent a mixed cart.
function cartGstLabel() {
  const rates = [...new Set(APP.cart.map(_gstRateForCartLine))];
  return rates.length === 1 ? `GST (${rates[0]}%)` : 'GST';
}

function refreshCartUI() {
  persistCart();
  const total = APP.cart.reduce((s, i) => s + i.qty * i.unit_price, 0);
  const gst   = cartGst();
  const grand = total + gst;
  const count = APP.cart.reduce((s, i) => s + i.qty, 0);

  // Update floating bottom bar (step 1 — browse)
  const bar = document.getElementById('cart-bottom-bar');
  if (bar) {
    bar.style.display = APP.cart.length ? 'flex' : 'none';
    const cbbCount = document.getElementById('cbb-count');
    const cbbTotal = document.getElementById('cbb-total');
    if (cbbCount) cbbCount.textContent = count + ' item' + (count !== 1 ? 's' : '');
    if (cbbTotal) cbbTotal.textContent = fmt(grand);
  }

  // If review step is open, refresh it too
  if (APP._orderStep === 'review') refreshCartReviewUI();
}

function setOrderType(type, btn) {
  APP._orderType = type;
  const colors = {Regular:'var(--blue)',Urgent:'var(--danger)','Ad-Hoc':'#d97706'};
  ['Regular','Urgent','Ad-Hoc'].forEach(t => {
    const b = document.getElementById('ot-btn-' + t.replace('-',''));
    if (!b) return;
    const c = colors[t];
    b.style.background = t === type ? c : '#fff';
    b.style.color = t === type ? '#fff' : c;
  });
  const nbw = document.getElementById('need-by-wrap');
  if (nbw) nbw.style.display = type === 'Urgent' ? 'block' : 'none';
  if (type !== 'Urgent') { const nb = document.getElementById('cart-need-by'); if (nb) nb.value = ''; }
}

// P2c: active ship-to locations for a client (cached per client for the session).
async function loadOrderLocations(clientId) {
  if (!clientId || clientId === '__self__') return [];
  APP._orderLocCache = APP._orderLocCache || {};
  APP._orderLocMeta = APP._orderLocMeta || {};
  if (APP._orderLocCache[clientId]) return APP._orderLocCache[clientId];
  const r = await api(`/clients/${clientId}/order-locations`).catch(() => null);
  const locs = (r && r.locations) || [];
  APP._orderLocCache[clientId] = locs;
  // Stash the client's label so the order UI can show "<client> · <site>" for any client.
  APP._orderLocMeta[clientId] = { name: (r && r.client_name) || '', display_name: (r && r.client_display_name) || '' };
  return locs;
}
// The display label + site-label helpers used by the order-context banners (all clients).
function orderClientLabel(clientId) {
  const m = (APP._orderLocMeta || {})[clientId] || {};
  return (m.display_name || '').trim() || (m.name || '').trim() || (APP.user && APP.user.org) || 'your account';
}
function orderSiteLabel(loc) {
  if (!loc) return '';
  const nm = (loc.display_name || '').trim();
  const code = (loc.site_code || '').trim();
  return nm ? (code ? `${nm} (${code})` : nm) : (code || '');
}
// Render a "Deliver to" picker — only when the client has more than one location
// (a single-location client resolves server-side, so no choice is needed).
function orderLocationPickerHTML(locs, selectId, changeFn) {
  if (!locs || locs.length <= 1) return '';
  const opts = locs.map(l => `<option value="${h(l.id)}"${l.is_default ? ' selected' : ''}>${h(l.display_name)}${l.site_code ? ' (' + h(l.site_code) + ')' : ''}${l.shipping_address ? ' — ' + h(l.shipping_address) : ''}</option>`).join('');
  return `<div style="margin-bottom:16px">
    <label style="display:block;margin-bottom:6px;font-weight:600">📍 Deliver to</label>
    <select id="${selectId}" ${changeFn ? dataChangeEl(changeFn) : ''} style="width:100%;padding:8px;border:1px solid var(--border);border-radius:6px">${opts}</select>
  </div>`;
}
// The effective ship-to location id for the current order modal (the picker's value, or
// the client's default when there is no picker).
function effectiveOrderLoc(locs) { return (document.getElementById('order-location')?.value) || ((locs.find(l => l.is_default) || locs[0] || {}).id) || ''; }
// Ops client picker changed: enable the submit button + (re)load the location picker
// and the PO picker for the resolved ship-to location.
async function onOrderClientChange(btnId, el) {
  const b = document.getElementById(btnId); if (b) b.disabled = !el.value;
  const wrap = document.getElementById('order-loc-wrap');
  if (!el.value) { if (wrap) wrap.innerHTML = ''; await loadPoCtx('', 'po-wrap'); return; }
  if (wrap) wrap.innerHTML = `<div class="u-muted" style="font-size:.8rem;margin-bottom:12px">Loading locations…</div>`;
  const locs = await loadOrderLocations(el.value);
  if (wrap) wrap.innerHTML = orderLocationPickerHTML(locs, 'order-location', 'onOrderLocationChange');
  const effLoc = (document.getElementById('order-location')?.value) || ((locs.find(l => l.is_default) || locs[0] || {}).id) || '';
  await loadPoCtx(effLoc, 'po-wrap');
}

// ── Budget-PO: pick a PO for the order and show warn-only checks. Every check warns
//    and never blocks; proceeding past a warning needs a mandatory override reason.
const PO_OVERRIDES = ['Client approved over email', 'Urgent / stock-out', 'PO top-up in progress', 'One-off exception', 'Other'];
function _poCatMap() { const m = {}; (APP._catalog || []).forEach(c => { if (c && c.sku) m[c.sku] = c.category || ''; }); return m; }
function cartCategories() { const m = _poCatMap(), s = new Set(); (APP.cart || []).forEach(i => { const c = m[i.sku]; if (c) s.add(c); }); return [...s]; }
async function loadPoCtx(locId, wrapId, opts) {
  opts = opts || {}; const wrap = document.getElementById(wrapId); if (!wrap) return;
  if (!locId) { wrap.innerHTML = ''; APP._poCtx = null; return; }
  wrap.innerHTML = `<div class="u-muted" style="font-size:.8rem;margin:6px 0">Loading POs…</div>`;
  const [b, posR] = await Promise.all([api('/locations/' + locId + '/budget').catch(() => null), api('/locations/' + locId + '/pos').catch(() => null)]);
  const today = new Date().toISOString().slice(0, 10);
  const pos = ((posR && posR.pos) || []).filter(p => p.status === 'Active' && (!p.valid_to || p.valid_to >= today) && (!p.valid_from || p.valid_from <= today));
  APP._poCtx = { locId, poMandatory: !!(b && b.settings && b.settings.po_mandatory), remaining: b ? b.remaining : null, pos, adhoc: !!opts.adhoc };
  wrap.innerHTML = poPickerHTML();
  poRecompute();
}
function poPickerHTML() {
  const ctx = APP._poCtx; if (!ctx) return '';
  const req = ctx.poMandatory;
  return `<div style="margin-bottom:12px"><label style="display:block;margin-bottom:6px;font-weight:600">🧾 Purchase order ${req ? '<span style="color:var(--danger)">*</span>' : '<span style="color:var(--text-muted)">(optional)</span>'}</label>
    <select id="po-sel" ${dataChange('poRecompute')} style="width:100%;padding:8px;border:1px solid var(--border);border-radius:6px"><option value="">${req ? '— Select a PO —' : '— No PO —'}</option>
      ${ctx.pos.map(p => `<option value="${h(p.id)}">${h(p.po_number)} · bal ${fmt(p.balance)} · exp ${h(p.valid_to || '—')}</option>`).join('')}</select>
    <div style="font-size:.72rem;color:var(--text-muted);margin-top:4px">Only Active POs in date range for this location are shown.</div></div>
  <div id="po-warn"></div>
  <div id="po-ovf" style="display:none;margin-bottom:12px"><label style="display:block;margin-bottom:6px;font-weight:600">Override reason <span style="color:var(--danger)">*</span></label>
    <select id="po-ov" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:6px"><option value="">— Why proceed past the warning? —</option>${PO_OVERRIDES.map(r => `<option>${h(r)}</option>`).join('')}</select></div>`;
}
function poOrderValue() { const ctx = APP._poCtx; if (ctx && ctx.adhoc) return 0; return APP.cart.reduce((s, i) => s + i.qty * i.unit_price, 0) * 1.18; }
function poWarnings() {
  const ctx = APP._poCtx; if (!ctx) return [];
  const v = poOrderValue(), po = ctx.pos.find(p => p.id === (document.getElementById('po-sel') || {}).value) || null, w = [];
  if (po) {
    if (v > po.balance) w.push('Order exceeds PO balance by ' + fmt(v - po.balance) + '.');
    if (po.category_scope && po.category_scope.length) { const out = cartCategories().filter(c => po.category_scope.indexOf(c) < 0); if (out.length) w.push('Out of PO scope: ' + out.join(', ') + '.'); }
  }
  if (ctx.remaining != null && v > ctx.remaining) w.push('Order exceeds remaining budget by ' + fmt(v - ctx.remaining) + '.');
  return w;
}
function poRecompute() {
  const w = poWarnings(), wEl = document.getElementById('po-warn'), ovf = document.getElementById('po-ovf'); if (!wEl) return;
  if (w.length) { wEl.innerHTML = `<div style="background:var(--warning-bg,#fdefd4);color:#7a4a00;border-radius:8px;padding:9px 11px;font-size:.8rem;margin:0 0 10px"><b>Warns (won’t block):</b><ul style="margin:4px 0 0;padding-left:18px">${w.map(x => '<li>' + h(x) + '</li>').join('')}</ul></div>`; if (ovf) ovf.style.display = ''; }
  else { wEl.innerHTML = ''; if (ovf) { ovf.style.display = 'none'; const s = document.getElementById('po-ov'); if (s) s.value = ''; } }
}
function onOrderLocationChange(el) {
  // Keep the "Delivering to" banner in step with the picker.
  const lab = document.getElementById('order-site-label');
  if (lab) {
    const locs = (APP._orderLocCache || {})[APP.user && APP.user.client_id] || [];
    const loc = locs.find(l => String(l.id) === String(el.value));
    if (loc) lab.textContent = '📍 ' + orderSiteLabel(loc);
  }
  loadPoCtx(el.value, 'po-wrap');
}
function onAdhocLocationChange(el) { loadPoCtx(el.value, 'po-wrap', { adhoc: true }); }
// Collect the chosen PO + override for an order submit; returns {ok, po_id, override} or
// {ok:false} after showing the blocking-reason toast (mandatory PO / missing override).
function poCollect() {
  const ctx = APP._poCtx;
  const poId = (document.getElementById('po-sel') || {}).value || '';
  if (ctx && ctx.poMandatory && !poId) { showToast('A PO is required for this client', 'error'); return { ok: false }; }
  if (poId && poWarnings().length) {
    const ov = (document.getElementById('po-ov') || {}).value || '';
    if (!ov) { showToast('Choose an override reason to proceed past the warning', 'error'); return { ok: false }; }
    return { ok: true, po_id: poId, override: ov };
  }
  return { ok: true, po_id: poId || '', override: '' };
}

async function submitOrder() {
  if (!APP.cart.length) { showToast('Cart is empty', 'error'); return; }

  const isClientRole = ['client_admin','client_user','client_approver','site_admin'].includes(APP.user?.role);
  const grand = APP.cart.reduce((s,i)=>s+i.qty*i.unit_price,0)*1.18;
  const summary = `
    <div class="cart-row cart-total" style="margin-bottom:8px"><span>Grand Total</span><span>${fmt(grand)}</span></div>
    <p style="font-size:.85rem;color:var(--text-muted)">${APP.cart.length} item type(s) · ${APP.cart.reduce((s,i)=>s+i.qty,0)} units</p>`;

  if (isClientRole) {
    // Client users order for their own account — no client dropdown, but a
    // multi-location account still chooses the ship-to location.
    const locs = await loadOrderLocations(APP.user.client_id);
    const clientName = orderClientLabel(APP.user.client_id);
    const picker = orderLocationPickerHTML(locs, 'order-location', 'onOrderLocationChange');
    const effLoc = locs.find(l => String(l.id) === effectiveOrderLoc(locs)) || locs.find(l => l.is_default) || locs[0] || null;
    const siteLabel = orderSiteLabel(effLoc);
    // A clear "delivering to" line that is always shown (even for single-site clients, which
    // have no picker). It updates live when a multi-site client changes the picker.
    const siteBlock = siteLabel
      ? `<div style="font-size:.8rem;color:var(--text-muted);margin-top:8px">Delivering to</div>
         <div style="margin-top:3px"><span id="order-site-label" style="display:inline-block;background:var(--navy);color:#fff;font-weight:700;font-size:.9rem;border-radius:999px;padding:3px 12px">📍 ${h(siteLabel)}</span></div>`
      : '';
    openModal('Confirm Order',
      `<div style="margin-bottom:16px;padding:12px;background:var(--bg);border-radius:8px;border:1px solid var(--border)">
        <div style="font-size:.8rem;color:var(--text-muted);margin-bottom:2px">Ordering for</div>
        <div style="font-weight:700;font-size:1rem">🏢 ${h(clientName)}</div>
        ${siteBlock}
      </div>
      ${picker}
      <div id="po-wrap"></div>
      ${summary}`,
      `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
       <button class="btn btn-gold" ${dataAct('confirmOrder')}>Confirm & Submit</button>`
    );
    loadPoCtx(effectiveOrderLoc(locs), 'po-wrap');
  } else {
    // Ops / admin roles pick the client from the list; the location picker loads
    // into order-loc-wrap once a client is chosen.
    const clients = await api('/clients');
    const clientOpts = (clients||[]).map(c => `<option value="${c.id}">${h(c.name)}</option>`).join('');
    openModal('Confirm Order',
      `<div style="margin-bottom:16px">
        <label style="display:block;margin-bottom:6px;font-weight:600">Select Client</label>
        <select id="order-client" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:6px"
          ${dataChangeEl('onOrderClientChange', 'confirm-order-btn')}>
          <option value="">— Select a client —</option>
          ${clientOpts}
        </select>
      </div>
      <div id="order-loc-wrap"></div>
      <div id="po-wrap"></div>
      ${summary}`,
      `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
       <button id="confirm-order-btn" class="btn btn-gold" ${dataAct('confirmOrder')} disabled>Confirm & Submit</button>`
    );
  }
}

async function confirmOrder(saveAsDraft) {
  const isClientRole = ['client_admin','client_user','client_approver','site_admin'].includes(APP.user?.role);
  const clientId = isClientRole ? (APP.user.client_id || '__self__') : document.getElementById('order-client')?.value;
  if (!isClientRole && !clientId) { showToast('Select a client', 'error'); return; }

  // Budget-PO: on a real submit, require a PO when the client mandates one and an
  // override reason when a warn-only check fires. Drafts skip the PO (chosen at submit).
  let poPick = { ok: true, po_id: '', override: '' };
  if (!saveAsDraft) { poPick = poCollect(); if (!poPick.ok) return; }

  // The order reference is auto-generated server-side (defaults to the order
  // number), so nothing is collected here. An explicit value is still forwarded
  // if some caller sets the field.
  const orderRef = document.getElementById('order-reference')?.value?.trim() || '';

  const btn = document.querySelector('#modal-footer .btn-gold');
  if (btn) { btn.disabled = true; btn.textContent = saveAsDraft ? 'Saving…' : 'Submitting…'; }

  const notes = document.getElementById('cart-notes')?.value?.trim() || '';
  const orderType = APP._orderType || 'Regular';
  const needByDate = document.getElementById('cart-need-by')?.value || '';
  const orderPeriod = document.getElementById('cart-order-period')?.value || '';
  const locationId = document.getElementById('order-location')?.value || '';
  const result = await api('/orders', {
    method: 'POST',
    body: JSON.stringify({
      client_id: clientId,
      items: APP.cart,
      order_type: orderType,
      ...(notes ? { notes } : {}),
      ...(orderRef ? { order_reference: orderRef } : {}),
      ...(APP._orderImage ? { image: APP._orderImage } : {}),
      ...(needByDate ? { need_by_date: needByDate } : {}),
      ...(orderPeriod ? { order_period: orderPeriod } : {}),
      ...(locationId ? { location_id: locationId } : {}),
      ...(poPick.po_id ? { po_id: poPick.po_id } : {}),
      ...(poPick.override ? { po_override_reason: poPick.override } : {}),
      ...(saveAsDraft ? { save_as_draft: true } : {}),
    }),
  });

  closeModal();
  if (result) {
    APP._poCtx = null;
    APP.cart = [];
    persistCart();
    APP._orderImage = null;
    if (saveAsDraft) {
      showToast(`Draft ${result.id} saved — submit it from My Orders`);
    } else {
      showToast(`Order ${result.id} placed — ${result.status==='PENDING_APPROVAL'?'sent for approval':'submitted to VistarOne'}`);
    }
    navigate('my_orders');
  }
}

async function saveDraft() {
  if (!APP.cart.length) { showToast('Cart is empty', 'error'); return; }
  const isClientRole = ['client_admin','client_user','client_approver','site_admin'].includes(APP.user?.role);
  const grand = APP.cart.reduce((s,i)=>s+i.qty*i.unit_price,0)*1.18;
  const summary = `
    <div class="cart-row cart-total" style="margin-bottom:8px"><span>Grand Total</span><span>${fmt(grand)}</span></div>
    <p style="font-size:.85rem;color:var(--text-muted)">${APP.cart.length} item type(s) · ${APP.cart.reduce((s,i)=>s+i.qty,0)} units</p>`;
  if (isClientRole) {
    const locs = await loadOrderLocations(APP.user.client_id);
    const picker = orderLocationPickerHTML(locs, 'order-location');
    openModal('Save as Draft',
      `<p style="color:var(--text-muted);margin-bottom:12px">Draft will be saved to My Orders. You can submit it later.</p>${picker}${summary}`,
      `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
       <button class="btn btn-gold" ${dataAct('confirmOrder', true)}>Save Draft</button>`);
  } else {
    const clients = await api('/clients');
    const clientOpts = (clients||[]).map(c => `<option value="${c.id}">${h(c.name)}</option>`).join('');
    openModal('Save as Draft',
      `<div style="margin-bottom:16px">
        <label style="display:block;margin-bottom:6px;font-weight:600">Select Client</label>
        <select id="order-client" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:6px"
          ${dataChangeEl('onOrderClientChange', 'save-draft-btn')}>
          <option value="">— Select a client —</option>
          ${clientOpts}
        </select>
      </div>
      <div id="order-loc-wrap"></div>${summary}`,
      `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
       <button id="save-draft-btn" class="btn btn-gold" ${dataAct('confirmOrder', true)} disabled>Save Draft</button>`);
  }
}

/* ============================================================
   MY INVENTORY (CLIENT STORE TRACKING)
   ============================================================ */
function h(v) { return String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

// Item 2 feature flag (instant fallback = the old navigate-to-My-Orders behaviour).
// Set false and redeploy to revert, same pattern as DC_IDENTITY_V2.
const MYSITES_SITE_ORDERS_V2 = true;

// R3: read-only all-sites overview for a Client Admin / Site Admin's own organisation.
// Self-serve, no edit controls — the server scopes it to the caller's own client (and, for a
// Site Admin, to their assigned sites).
async function renderMySites(el) {
  el.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;padding:40px"><span class="u-muted">Loading sites…</span></div>`;
  const cid = APP.user && APP.user.client_id;
  if (!cid) { el.innerHTML = `<div style="padding:32px;text-align:center;color:var(--text-muted)">Your account isn't linked to a client yet.</div>`; return; }
  const r = await api('/clients/' + cid + '/sites-overview').catch(() => null);
  if (!r || r.error) { el.innerHTML = `<div style="padding:32px;text-align:center;color:var(--text-muted)">${h((r && r.error) || 'Could not load your sites.')}</div>`; return; }
  const money = (n) => '₹' + Math.round(Number(n || 0)).toLocaleString('en-IN');
  const t = r.totals || {};
  const siteAdmin = APP.user.role === 'site_admin';
  const header = (typeof pageHeader === 'function')
    ? pageHeader('My Sites', (siteAdmin ? 'Your assigned sites' : 'All sites for ' + (r.client.display_name || r.client.name || 'your organisation')) + ' — read-only')
    : `<h2 style="margin:0 0 4px">My Sites</h2>`;
  const tiles = `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin:14px 0">
    <div class="card" style="padding:12px"><div style="font-size:.72rem;color:var(--text-muted)">Sites</div><div style="font-weight:800;font-size:1.3rem">${Number(t.sites || 0)}</div></div>
    <div class="card" style="padding:12px"><div style="font-size:.72rem;color:var(--text-muted)">Open orders</div><div style="font-weight:800;font-size:1.3rem">${Number(t.open_orders || 0)}</div></div>
    <div class="card" style="padding:12px"><div style="font-size:.72rem;color:var(--text-muted)">Awaiting approval</div><div style="font-weight:800;font-size:1.3rem">${Number(t.awaiting_approval || 0)}</div></div>
    <div class="card" style="padding:12px"><div style="font-size:.72rem;color:var(--text-muted)">Spend this month</div><div style="font-weight:800;font-size:1.3rem">${money(t.spend_mtd)}</div></div>
  </div>`;
  const act = (s) => MYSITES_SITE_ORDERS_V2
    ? dataAct('mySitesToggleOrders', s.id, (s.display_name || ''))
    : dataAct('mySitesOpenOrders', s.id, (s.display_name || ''));
  const cards = (r.sites || []).length ? (r.sites || []).map(s => `<div class="card" data-site-card="${h(s.id)}" ${act(s)} style="padding:14px;display:flex;flex-direction:column;gap:8px;cursor:pointer" title="View this site's orders">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
        <div style="min-width:0">
          <div style="font-weight:700">${h(s.display_name || s.id)}${s.site_code ? ` <span style="color:var(--text-muted);font-weight:600;font-size:.8rem">(${h(s.site_code)})</span>` : ''}${Number(s.is_default) === 1 ? ` <span class="badge badge-muted" style="font-size:.66rem">default</span>` : ''}</div>
          <div style="font-size:.76rem;color:var(--text-muted)">${h(s.city || '')}</div>
        </div>
        <div style="text-align:right;font-size:.74rem;color:var(--text-muted);white-space:nowrap">${s.approver_name ? 'Approver: ' + h(s.approver_name) : 'No approver set'}</div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;font-size:.8rem">
        <div><div style="color:var(--text-muted);font-size:.68rem">Open</div><b>${Number(s.open_orders || 0)}</b></div>
        <div><div style="color:var(--text-muted);font-size:.68rem">Awaiting</div><b>${Number(s.awaiting_approval || 0)}</b></div>
        <div><div style="color:var(--text-muted);font-size:.68rem">Spend MTD</div><b>${money(s.spend_mtd)}</b></div>
        <div><div style="color:var(--text-muted);font-size:.68rem">Users</div><b>${Number(s.users || 0)}</b></div>
      </div>
      <div class="ms-view" data-site-view="${h(s.id)}" style="font-size:.74rem;color:var(--primary,#0a7);font-weight:600">View orders →</div>
    </div>`).join('')
    : `<div class="card" style="padding:24px;text-align:center;color:var(--text-muted)">No sites to show.</div>`;
  el.innerHTML = `${header}${tiles}
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px">${cards}</div>
    <div id="mysites-orders-panel" style="margin-top:14px"></div>
    <div style="font-size:.74rem;color:var(--text-muted);margin-top:12px">Click a site to see its orders here. This view is read-only — to change a site, its approver or who's assigned to it, contact your VistarOne account team.</div>`;
  APP._mySitesOpenSite = null;
}

// Fallback (flag off): the old navigate-to-My-Orders behaviour.
function mySitesOpenOrders(siteId, siteName) {
  try { APP._ordersSiteFilter = siteId ? { id: siteId, name: siteName } : null; } catch (_) { /* best-effort */ }
  navigate('my_orders');
}

// Item 2: expand THIS site's orders inline, below the sites, one open at a time.
function _mySitesHighlight() {
  document.querySelectorAll('[data-site-card]').forEach(c => {
    const on = c.getAttribute('data-site-card') === APP._mySitesOpenSite;
    c.style.outline = on ? '2px solid var(--primary,#0a7)' : '';
    const v = c.querySelector('[data-site-view]');
    if (v) v.textContent = on ? 'Hide orders ▲' : 'View orders →';
  });
}
async function mySitesToggleOrders(siteId, siteName) {
  const panel = document.getElementById('mysites-orders-panel');
  if (!panel) return;
  if (APP._mySitesOpenSite === siteId) { APP._mySitesOpenSite = null; panel.innerHTML = ''; _mySitesHighlight(); return; }
  APP._mySitesOpenSite = siteId; _mySitesHighlight();
  panel.innerHTML = `<div class="card" style="padding:18px"><div class="loading-state"><div class="spinner"></div></div></div>`;
  // Server scopes to the caller's own client and verifies site access for this id (§3).
  const orders = await api('/orders?location_id=' + encodeURIComponent(siteId)).catch(() => null);
  if (APP._mySitesOpenSite !== siteId) return;   // a newer toggle superseded this fetch
  APP._mySitesOrders = Array.isArray(orders) ? orders : [];
  APP._mySitesOrdersSearch = '';
  _mySitesRenderOrders(siteName);
  try { panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (_) {}
}
function _mySitesRenderOrders(siteName) {
  const panel = document.getElementById('mysites-orders-panel');
  if (!panel) return;
  const all = APP._mySitesOrders || [];
  const q = (APP._mySitesOrdersSearch || '').toLowerCase();
  const list = q ? all.filter(o => String(o.id).toLowerCase().includes(q) || String(o.order_reference || '').toLowerCase().includes(q) || String(o.item_names || '').toLowerCase().includes(q)) : all;
  const lc = (o) => (typeof moLifecycle === 'function') ? moLifecycle(o.status) : { label: o.status, color: 'var(--text-muted)' };
  const rowsHtml = list.length ? list.map(o => {
    const s = lc(o);
    return `<div ${dataAct('mySitesViewOrder', o.id)} role="button" tabindex="0" style="display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:10px 12px;border:1px solid var(--border);border-radius:8px;cursor:pointer;min-height:44px">
      <div style="min-width:0"><span style="font-weight:700">${h(o.id)}</span> <span style="color:var(--text-muted);font-size:.78rem">· ${fmtDate(o.created_at)}</span></div>
      <div style="display:flex;gap:10px;align-items:center">
        <span style="font-size:.74rem;color:${s.color};border:1px solid ${s.color};border-radius:10px;padding:2px 8px">${h(s.label)}</span>
        <span style="font-weight:700">${fmt(o.grand_total)}</span>
        <span style="color:var(--primary,#0a7);font-size:.78rem">View →</span>
      </div></div>`;
  }).join('') : `<div style="padding:18px;text-align:center;color:var(--text-muted)">No orders for this site${q ? ' match “' + h(q) + '”' : ' yet'}.</div>`;
  panel.innerHTML = `<div class="card" style="padding:14px 16px">
    <div style="display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-bottom:10px">
      <div style="font-weight:800;color:var(--navy,inherit)">Orders — ${h(siteName || '')} <span style="color:var(--text-muted);font-weight:600;font-size:.82rem">(${all.length})</span></div>
      <div style="display:flex;gap:8px;align-items:center">
        <input type="text" id="ms-ord-search" placeholder="Search orders…" value="${h(APP._mySitesOrdersSearch || '')}" oninput="window._mySitesSearch&&window._mySitesSearch(this.value,${JSON.stringify(siteName || '')})" style="height:34px;box-sizing:border-box;padding:0 10px;font-size:.84rem;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text)">
        <button type="button" class="btn btn-secondary btn-sm" ${dataAct('mySitesToggleOrders', APP._mySitesOpenSite, (siteName || ''))}>Collapse ▲</button>
      </div>
    </div>
    <div style="display:flex;flex-direction:column;gap:6px">${rowsHtml}</div>
  </div>`;
  // keep focus in the search box while typing
  const si = document.getElementById('ms-ord-search'); if (si && q) { si.focus(); si.setSelectionRange(si.value.length, si.value.length); }
}
window._mySitesSearch = function (v, siteName) { APP._mySitesOrdersSearch = v || ''; _mySitesRenderOrders(siteName); };

// Item 2: order detail in a drawer (popup) — reuses the client order view, WITHOUT leaving
// My Sites. clientBackToOrders is made drawer-aware so its "Back" just closes the drawer.
async function mySitesViewOrder(id) {
  APP._coDrawer = true;
  openModal('Order ' + id, `<div id="ms-order-detail"><div class="loading-state"><div class="spinner"></div></div></div>`,
    `<button class="btn btn-secondary" ${dataAct('closeMySitesOrder')}>Close</button>`);
  const body = document.getElementById('ms-order-detail');
  if (!body) return;
  APP._navTab = id;
  try { await renderClientOrder(body); } catch (e) { body.innerHTML = `<div style="padding:20px;color:var(--text-muted)">Could not load this order.</div>`; }
}
function closeMySitesOrder() { APP._coDrawer = false; try { closeModal(); } catch (_) {} }

async function renderMyInventory(el) {
  el.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;padding:40px"><span class="u-muted">Loading inventory…</span></div>`;
  const [items, consumption] = await Promise.all([
    api('/client-inventory'),
    api('/client-inventory/consumption').catch(()=>[]),
  ]);
  if (!items) { el.innerHTML = `<div style="padding:32px;text-align:center;color:var(--text-muted)">Could not load inventory.</div>`; return; }

  const totalItems   = items.length;
  const lowStock     = items.filter(i => i.stock_status === 'low').length;
  const outOfStock   = items.filter(i => i.stock_status === 'out').length;
  const reorderItems = items.filter(i => i.stock_status === 'low' || i.stock_status === 'out');
  const criticalItems= items.filter(i => i.is_critical);
  const criticalNeed = criticalItems.filter(i => i.stock_status === 'low' || i.stock_status === 'out').length;
  const consumedWeek = (consumption||[]).filter(c => c.consumed_at >= new Date(Date.now()-7*86400000).toISOString().slice(0,10));
  const totalUsedWeek= consumedWeek.reduce((s,c) => s + (c.qty||0), 0);
  APP._clientInvItems = items;
  if (UNIFIED_PERIOD_V2) _pcInit('msCons', 'reloadConsumptionLog');

  // Nudge: no usage logged in 14 days starves the reorder forecast — encourage it.
  const consumed14 = (consumption||[]).filter(c => c.consumed_at >= new Date(Date.now()-14*86400000).toISOString().slice(0,10)).length;
  const nudgeHtml = (items.length > 0 && consumed14 === 0) ? `
    <div style="background:var(--primary-light);border:1.5px solid var(--primary-border,#99f6e4);border-radius:12px;padding:13px 16px;margin-bottom:16px;display:flex;align-items:center;gap:14px;flex-wrap:wrap">
      <div style="font-size:1.5rem;flex-shrink:0">📉</div>
      <div style="flex:1;min-width:200px">
        <div style="font-weight:800;color:var(--primary-hover);font-size:.9rem">Log what you use — get smarter reorder alerts</div>
        <div style="font-size:.8rem;color:var(--text);margin-top:3px">No usage logged in the last 2 weeks. When you record consumption, we can predict run-outs and flag reorders before you run dry.</div>
      </div>
      <button class="btn btn-primary btn-sm" style="flex-shrink:0" ${dataAct('logFirstItemUse')}>Log usage</button>
    </div>` : '';

  const _msActions = `${reorderItems.length ? `<button class="btn btn-gold btn-sm" ${dataAct('orderAllLowStock')} title="Add every low & out-of-stock item to your order">🛒 Reorder all low/out (${reorderItems.length})</button>` : ''}<button class="btn btn-secondary btn-sm" ${dataActEl('syncClientInventory')}>🔄 Sync from Deliveries</button>`;
  el.innerHTML = `
  ${(typeof pageHeader === 'function')
    ? pageHeader('My Store', "Track items received, mark what's critical, log consumption, and reorder in one tap", _msActions)
    : `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:18px;flex-wrap:wrap;gap:10px"><div><div style="font-size:1.2rem;font-weight:800;color:var(--navy)">My Store</div><div style="font-size:.82rem;color:var(--text-muted);margin-top:2px">Track items received, mark what's critical, log consumption, and reorder in one tap</div></div><div style="display:flex;gap:8px;flex-wrap:wrap">${_msActions}</div></div>`}
  <div style="font-size:.74rem;color:var(--text-muted);margin:-6px 0 14px">Stock & consumption are tracked for your whole organisation — not split by site.</div>
  ${nudgeHtml}

  <!-- KPI Cards -->
  <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(145px,1fr));gap:14px;margin-bottom:18px">
    <div class="card" style="padding:16px 18px;border-top:3px solid var(--primary);margin-bottom:0">
      <div style="font-size:.68rem;font-weight:600;text-transform:uppercase;letter-spacing:.05em;color:var(--text-muted);margin-bottom:6px">Items Tracked</div>
      <div style="font-size:1.8rem;font-weight:700;color:var(--navy);line-height:1">${totalItems}</div>
    </div>
    <div class="card" style="padding:16px 18px;border-top:3px solid ${lowStock?'var(--amber)':'var(--border)'};margin-bottom:0;cursor:pointer" ${dataAct('invFilterStatus', 'low')}>
      <div style="font-size:.68rem;font-weight:600;text-transform:uppercase;letter-spacing:.05em;color:var(--text-muted);margin-bottom:6px">Low Stock</div>
      <div style="font-size:1.8rem;font-weight:700;color:${lowStock?'var(--warning)':'var(--navy)'};line-height:1">${lowStock}</div>
      <div style="font-size:.72rem;color:var(--text-muted);margin-top:4px">at or below reorder level</div>
    </div>
    <div class="card" style="padding:16px 18px;border-top:3px solid ${outOfStock?'var(--danger)':'var(--border)'};margin-bottom:0;cursor:pointer" ${dataAct('invFilterStatus', 'out')}>
      <div style="font-size:.68rem;font-weight:600;text-transform:uppercase;letter-spacing:.05em;color:var(--text-muted);margin-bottom:6px">Out of Stock</div>
      <div style="font-size:1.8rem;font-weight:700;color:${outOfStock?'var(--danger)':'var(--navy)'};line-height:1">${outOfStock}</div>
    </div>
    <div class="card" style="padding:16px 18px;border-top:3px solid ${criticalNeed?'var(--danger)':'var(--purple)'};margin-bottom:0;cursor:pointer" ${dataAct('invFilterStatus', 'critical', 'stock')} title="Items you've marked critical">
      <div style="font-size:.68rem;font-weight:600;text-transform:uppercase;letter-spacing:.05em;color:var(--text-muted);margin-bottom:6px">★ Critical Items</div>
      <div id="inv-kpi-critical" style="font-size:1.8rem;font-weight:700;color:var(--purple);line-height:1">${criticalItems.length}</div>
      <div id="inv-kpi-critical-sub" style="font-size:.72rem;color:${criticalNeed?'var(--danger)':'var(--text-muted)'};margin-top:4px">${criticalNeed?`${criticalNeed} need restock`:'tracked for availability'}</div>
    </div>
    <div class="card" style="padding:16px 18px;border-top:3px solid var(--success);margin-bottom:0">
      <div style="font-size:.68rem;font-weight:600;text-transform:uppercase;letter-spacing:.05em;color:var(--text-muted);margin-bottom:6px">Used This Week</div>
      <div style="font-size:1.8rem;font-weight:700;color:var(--navy);line-height:1">${Math.round(totalUsedWeek)}</div>
      <div style="font-size:.72rem;color:var(--text-muted);margin-top:4px">units consumed</div>
    </div>
  </div>

  <!-- Tabs -->
  <div style="display:flex;gap:0;border-bottom:2px solid var(--border);margin-bottom:16px">
    ${['stock','consumption'].map((t,i) => `<button id="inv-tab-${t}" ${dataAct('switchMyInvTab', t)} style="padding:9px 20px;font-size:.85rem;font-weight:600;border:none;background:none;cursor:pointer;border-bottom:${i===0?'2px solid var(--primary)':'2px solid transparent'};margin-bottom:-2px;color:${i===0?'var(--primary)':'var(--text-muted)'}">${['Current Stock','Consumption Log'][i]}</button>`).join('')}
  </div>

  <!-- Current Stock Tab -->
  <div id="inv-panel-stock">
    <div style="display:flex;gap:10px;margin-bottom:14px;flex-wrap:wrap">
      <input id="inv-search" type="text" placeholder="Search items…" class="form-control" style="max-width:240px" ${dataInput('filterMyInventoryTable')}>
      <select id="inv-filter-status" class="form-control" style="max-width:160px" ${dataChange('filterMyInventoryTable')}>
        <option value="">All Status</option>
        <option value="critical">★ Critical</option>
        <option value="ok">In Stock</option>
        <option value="low">Low Stock</option>
        <option value="out">Out of Stock</option>
      </select>
      <select id="inv-filter-cat" class="form-control" style="max-width:180px" ${dataChange('filterMyInventoryTable')}>
        <option value="">All Categories</option>
        ${[...new Set(items.map(i=>i.category).filter(Boolean))].sort().map(c=>`<option value="${h(c)}">${h(c)}</option>`).join('')}
      </select>
    </div>
    <div class="card" style="padding:0;overflow:hidden">
      <table class="table table-cards" style="margin:0">
        <thead>
          <tr>
            <th>Item</th>
            <th>Category</th>
            <th>UOM</th>
            <th class="u-right">In Store</th>
            <th class="u-right">Reorder At</th>
            <th>Status</th>
            <th>Last Received</th>
            <th>Last Used</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody id="my-inv-tbody">
          ${items.length === 0 ? `<tr><td colspan="9" style="text-align:center;padding:32px;color:var(--text-muted)">No inventory yet — items will appear here after deliveries are confirmed.</td></tr>` :
            items.map(i => myInvRow(i)).join('')}
        </tbody>
      </table>
    </div>
  </div>

  <!-- Consumption Log Tab -->
  <div id="inv-panel-consumption" style="display:none">
    <div style="display:flex;gap:10px;margin-bottom:14px;flex-wrap:wrap;align-items:center">
      ${UNIFIED_PERIOD_V2 ? periodControl('msCons') : `
      <input type="date" id="inv-cons-from" class="form-control" style="max-width:160px" value="${new Date(Date.now()-7*86400000).toISOString().slice(0,10)}" ${dataChange('reloadConsumptionLog')}>
      <span style="color:var(--text-muted);font-size:.85rem">to</span>
      <input type="date" id="inv-cons-to" class="form-control" style="max-width:160px" value="${new Date().toISOString().slice(0,10)}" ${dataChange('reloadConsumptionLog')}>`}
    </div>
    <div class="card" style="padding:0;overflow:hidden">
      <table class="table" style="margin:0">
        <thead>
          <tr><th>Date & Time</th><th>Item</th><th class="u-right">Qty Used</th><th>Notes</th><th>Recorded By</th></tr>
        </thead>
        <tbody id="cons-log-tbody">
          ${renderConsumptionRows(consumption||[])}
        </tbody>
      </table>
    </div>
  </div>`;
  // With the unified control, sync the log to its default period (this month) so the
  // table and the stepper agree from the first render.
  if (UNIFIED_PERIOD_V2) reloadConsumptionLog();
}

function myInvRow(i) {
  const statusColor = i.stock_status==='out' ? 'var(--danger)' : i.stock_status==='low' ? '#d97706' : 'var(--success)';
  const statusLabel = i.stock_status==='out' ? 'Out of Stock' : i.stock_status==='low' ? 'Low Stock' : 'In Stock';
  const statusBg    = i.stock_status==='out' ? '#fee2e2' : i.stock_status==='low' ? '#fef3c7' : '#d1fae5';
  const rowBg       = i.stock_status==='out' ? 'background:#fff5f5' : i.stock_status==='low' ? 'background:#fffdf0' : '';
  return `<tr data-sku="${h(i.sku)}" data-cat="${h(i.category||'')}" data-status="${i.stock_status}" data-critical="${i.is_critical?1:0}" style="${rowBg}">
    <td class="card-title-cell">
      <div class="inv-name" style="font-weight:600;font-size:.87rem;color:var(--navy)">${i.is_critical?'<span class="inv-star" title="Critical for you" style="color:var(--amber)">★</span> ':''}${h(i.item_name||i.sku)}</div>
      <div class="u-muted-xs">${h(i.sku)}</div>
    </td>
    <td data-label="Category" style="font-size:.82rem;color:var(--text-muted)">${h(i.category||'—')}</td>
    <td data-label="UOM" style="font-size:.82rem;color:var(--text-muted)">${h(i.uom||'unit')}</td>
    <td data-label="Qty on Hand" style="text-align:right;font-weight:700;font-size:.95rem;color:${i.qty_on_hand===0?'var(--danger)':i.qty_on_hand<=i.reorder_level&&i.reorder_level>0?'var(--warning)':'var(--navy)'}">${Math.round(i.qty_on_hand||0)}</td>
    <td data-label="Reorder Level" style="text-align:right;font-size:.82rem;color:var(--text-muted)">${i.reorder_level>0?Math.round(i.reorder_level):'—'}</td>
    <td data-label="Status"><span style="font-size:.72rem;font-weight:700;padding:3px 8px;border-radius:20px;background:${statusBg};color:${statusColor}">${statusLabel}</span></td>
    <td data-label="Last Received" style="font-size:.78rem;color:var(--text-muted)">${i.last_received_at ? fmtDate(i.last_received_at) : '—'}</td>
    <td data-label="Last Used" style="font-size:.78rem;color:var(--text-muted)">${i.last_consumed_at ? fmtDate(i.last_consumed_at) : '—'}</td>
    <td>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <button class="btn btn-secondary btn-sm inv-crit-btn" ${dataActEl('toggleClientCritical', i.sku)} title="${i.is_critical?'Unmark critical':'Mark as critical'}" style="${i.is_critical?'color:#b45309;border-color:#fcd34d;background:var(--warning-bg)':''}">${i.is_critical?'★':'☆'}</button>
        <button class="btn btn-secondary btn-sm" ${dataAct('logConsumptionModal', i.sku, i.item_name||i.sku, i.qty_on_hand||0, i.uom||'unit')}>Log Use</button>
        ${(i.stock_status==='low'||i.stock_status==='out') ? `<button class="btn btn-gold btn-sm" ${dataAct('orderMoreItem', h(i.sku), h(i.item_name||i.sku))}>Order More</button>` : ''}
        <button class="btn btn-secondary btn-sm" ${dataAct('editInvItemModal', i.sku, i.item_name||'', i.reorder_level||0)} title="Edit name / reorder level">✏️</button>
      </div>
    </td>
  </tr>`;
}

function renderConsumptionRows(rows) {
  if (!rows.length) return `<tr><td colspan="5" style="text-align:center;padding:32px;color:var(--text-muted)">No consumption recorded in this period.</td></tr>`;
  return rows.map(r => `<tr>
    <td style="font-size:.8rem;color:var(--text-muted);white-space:nowrap">${fmtDate(r.consumed_at)}</td>
    <td><div style="font-weight:600;font-size:.85rem">${h(r.item_name)}</div><div class="u-muted-xs">${h(r.sku)}</div></td>
    <td style="text-align:right;font-weight:700">${Math.round(r.qty)}</td>
    <td style="font-size:.8rem;color:var(--text-muted)">${r.notes ? h(r.notes) : '—'}</td>
    <td style="font-size:.8rem;color:var(--text-muted)">${h(r.recorded_by||'—')}</td>
  </tr>`).join('');
}

function switchMyInvTab(tab) {
  ['stock','consumption'].forEach(t => {
    document.getElementById(`inv-panel-${t}`).style.display = t===tab ? '' : 'none';
    const btn = document.getElementById(`inv-tab-${t}`);
    btn.style.borderBottom = t===tab ? '2px solid var(--primary)' : '2px solid transparent';
    btn.style.color = t===tab ? 'var(--primary)' : 'var(--text-muted)';
  });
}

function filterMyInventoryTable() {
  const q      = (document.getElementById('inv-search')?.value||'').toLowerCase();
  const status = document.getElementById('inv-filter-status')?.value || '';
  const cat    = document.getElementById('inv-filter-cat')?.value || '';
  document.querySelectorAll('#my-inv-tbody tr[data-sku]').forEach(row => {
    const text   = row.textContent.toLowerCase();
    const rowCat = row.dataset.cat || '';
    const rowSt  = row.dataset.status || '';
    const rowCrit= row.dataset.critical === '1';
    const statusMatch = !status ? true : status === 'critical' ? rowCrit : rowSt === status;
    const show   = (!q || text.includes(q)) && statusMatch && (!cat || rowCat===cat);
    row.style.display = show ? '' : 'none';
  });
}

// Mark / unmark an item as critical for this client (tracked for availability)
async function toggleClientCritical(sku, btn) {
  const row = btn.closest('tr');
  const next = !(row?.dataset.critical === '1');
  btn.disabled = true;
  const res = await api('/client-inventory/' + encodeURIComponent(sku), { method:'PATCH', body: JSON.stringify({ is_critical: next ? 1 : 0 }) });
  btn.disabled = false;
  if (!res) return; // api() already surfaced the error
  if (row) {
    row.dataset.critical = next ? '1' : '0';
    btn.textContent = next ? '★' : '☆';
    btn.title = next ? 'Unmark critical' : 'Mark as critical';
    btn.style.cssText = next ? 'color:#b45309;border-color:#fcd34d;background:var(--warning-bg)' : '';
    const nameEl = row.querySelector('.inv-name');
    if (nameEl) {
      const nm = nameEl.textContent.replace(/^★\s*/, '');
      nameEl.innerHTML = (next ? '<span class="inv-star" title="Critical for you" style="color:var(--amber)">★</span> ' : '') + h(nm);
    }
  }
  const it = (APP._clientInvItems||[]).find(x => x.sku === sku);
  if (it) it.is_critical = next ? 1 : 0;
  updateCriticalKpi();
  // if currently filtering by critical, hide de-selected rows
  if (document.getElementById('inv-filter-status')?.value) filterMyInventoryTable();
  showToast(next ? 'Marked as critical' : 'Removed from critical');
}

function updateCriticalKpi() {
  const items = APP._clientInvItems || [];
  const crit  = items.filter(i => i.is_critical);
  const need  = crit.filter(i => i.stock_status === 'low' || i.stock_status === 'out').length;
  const v = document.getElementById('inv-kpi-critical'); if (v) v.textContent = crit.length;
  const s = document.getElementById('inv-kpi-critical-sub');
  if (s) { s.textContent = need ? `${need} need restock` : 'tracked for availability'; s.style.color = need ? 'var(--danger)' : 'var(--text-muted)'; }
}

// Shared: add a list of inventory items to the cart, each with a suggested qty
// that clears its reorder gap (min 1). Resolves prices from the catalogue once.
async function bulkAddToCart(items) {
  if (!items || !items.length) return 0;
  const cat = await api('/inventory');
  const bySku = {}; (Array.isArray(cat) ? cat : []).forEach(c => { bySku[c.sku] = c; });
  items.forEach(i => {
    const c = bySku[i.sku];
    const price = c?.unit_price || c?.client_price || i.unit_price || 0;
    const qty = i.reorder_level > 0 ? Math.max(Math.round(i.reorder_level - (i.qty_on_hand||0)), 1) : 1;
    const existing = APP.cart.find(x => x.sku === i.sku);
    if (existing) existing.qty += qty;
    else APP.cart.push({ sku: i.sku, name: i.item_name || c?.name || i.sku, qty, unit_price: price, emoji: c?.emoji || '📦' });
  });
  return items.length;
}

// My Inventory: add every low & out-of-stock item to the cart, then jump to review
async function orderAllLowStock() {
  const items = (APP._clientInvItems || []).filter(i => i.stock_status === 'low' || i.stock_status === 'out');
  if (!items.length) { showToast('Nothing is low or out of stock', 'info'); return; }
  const n = await bulkAddToCart(items);
  showToast(`${n} item${n!==1?'s':''} added to your order`);
  APP._postNavStep = 'review';
  navigate('place_order');
}

// Dashboard "Needs attention": add all flagged items at once, then review
async function orderAllAttention() {
  const items = APP._attentionItems || [];
  if (!items.length) { showToast('Nothing needs attention', 'info'); return; }
  const n = await bulkAddToCart(items);
  showToast(`${n} item${n!==1?'s':''} added to your order`);
  APP._postNavStep = 'review';
  navigate('place_order');
}

// Dashboard "Needs attention": add a single item but STAY on the page so the
// user can add several before reviewing.
async function addAttentionItem(sku, name, btn) {
  const items = await api('/inventory?q=' + encodeURIComponent(sku));
  const item = Array.isArray(items) ? items.find(i => i.sku === sku) : null;
  const price = item?.unit_price || item?.client_price || 0;
  const existing = APP.cart.find(c => c.sku === sku);
  if (existing) existing.qty += 1;
  else APP.cart.push({ sku, name: item?.name || name, qty: 1, unit_price: price, emoji: item?.emoji || '📦' });
  if (btn) {
    btn.textContent = '✓ Added — Review';
    btn.className = 'btn btn-secondary btn-sm';
    btn.style.cssText = 'width:100%;background:#dcfce7;color:#15803d;border-color:#86efac';
    btn.onclick = () => { APP._postNavStep = 'review'; navigate('place_order'); };
  }
  const total = APP.cart.reduce((s, i) => s + i.qty, 0);
  showToast(`${item?.name || name} added — ${total} in cart`);
  updateAttnReviewBtn();
}

function updateAttnReviewBtn() {
  const btn = document.getElementById('attn-review-btn'); if (!btn) return;
  const count = (APP.cart || []).reduce((s, i) => s + (i.qty||0), 0);
  btn.style.display = count > 0 ? 'inline-flex' : 'none';
  const c = document.getElementById('attn-review-count'); if (c) c.textContent = count;
}

// Open the log-usage modal for the most relevant item (nudge CTA).
function logFirstItemUse() {
  const items = APP._clientInvItems || [];
  if (!items.length) return;
  const t = items.find(i => i.stock_status === 'low' || i.stock_status === 'out')
    || items.find(i => i.is_critical) || items[0];
  logConsumptionModal(t.sku, t.item_name || t.sku, t.qty_on_hand || 0, t.uom || 'unit');
}

function logConsumptionModal(sku, name, qty, uom) {
  const onHand = Math.round(qty) || 0;
  openModal(`Log Consumption — ${name}`, `
    <div style="margin-bottom:14px">
      <div style="font-size:.82rem;color:var(--text-muted);margin-bottom:4px">Currently in store: <strong>${onHand} ${uom}</strong></div>
    </div>
    <div class="form-group">
      <label class="form-label">Quantity Used <span class="u-danger">*</span></label>
      <input id="cons-qty" type="number" min="1" step="1" max="${onHand}" class="form-control" placeholder="e.g. 5" style="max-width:160px"
        ${dataInput('validateConsQty', onHand)}>
      <div id="cons-qty-warn" style="display:none;font-size:.76rem;color:var(--danger);margin-top:5px"></div>
    </div>
    <div class="form-group">
      <label class="form-label">Notes (optional)</label>
      <input id="cons-notes" type="text" class="form-control" placeholder="e.g. Used for lunch service">
    </div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     <button id="cons-save-btn" class="btn btn-primary" ${dataAct('submitConsumption', h(sku), onHand)}>Save</button>`);
}

function validateConsQty(onHand) {
  const input = document.getElementById('cons-qty');
  const warn  = document.getElementById('cons-qty-warn');
  const btn   = document.getElementById('cons-save-btn');
  const val   = parseInt(input?.value, 10);
  let msg = '';
  if (input?.value && (isNaN(val) || val <= 0)) msg = 'Enter a quantity of at least 1.';
  else if (val > onHand) msg = `Only ${onHand} in store — you cannot use more than that.`;
  if (warn) { warn.textContent = msg; warn.style.display = msg ? 'block' : 'none'; }
  if (input) input.style.borderColor = msg ? 'var(--danger)' : '';
  if (btn) btn.disabled = !!msg;
  return !msg;
}

async function submitConsumption(sku, onHand) {
  const qty   = parseInt(document.getElementById('cons-qty')?.value, 10);
  const notes = document.getElementById('cons-notes')?.value?.trim();
  if (!qty || qty <= 0) { showToast('Enter a valid quantity', 'error'); return; }
  if (typeof onHand === 'number' && qty > onHand) {
    showToast(`Only ${onHand} in store — cannot log ${qty}`, 'error');
    validateConsQty(onHand);
    return;
  }

  const res = await api('/client-inventory/consume', {method:'POST', body:JSON.stringify({sku, qty, notes})});
  if (res?.ok) {
    showToast(`Consumption logged — ${qty} units`);
    closeModal();
    navigate('my_inventory');
  } else {
    showToast(res?.error || 'Error logging consumption', 'error');
  }
}

function editInvItemModal(sku, currentName, currentLevel) {
  openModal(`Reorder Level — ${currentName||sku}`, `
    <div style="font-size:.82rem;color:var(--text-muted);margin-bottom:14px">
      Flag this item as <b>Low Stock</b> when quantity falls to or below this level.
    </div>
    <div class="form-group">
      <label class="form-label">Reorder Level</label>
      <input id="edit-inv-reorder" type="number" min="0" step="1" class="form-control" value="${currentLevel||0}" style="max-width:160px">
    </div>`,
    `<button class="btn btn-secondary" ${dataAct('closeModal')}>Cancel</button>
     <button class="btn btn-primary" ${dataAct('saveInvItemEdit', h(sku))}>Save</button>`);
}

async function saveInvItemEdit(sku) {
  const level = parseFloat(document.getElementById('edit-inv-reorder')?.value);
  if (isNaN(level) || level < 0) { showToast('Enter a valid reorder level', 'error'); return; }
  const res = await api(`/client-inventory/${encodeURIComponent(sku)}`, {method:'PATCH', body:JSON.stringify({reorder_level: level})});
  if (res?.ok) { showToast('Reorder level saved'); closeModal(); navigate('my_inventory'); }
  else showToast(res?.error || 'Error saving', 'error');
}

async function syncClientInventory(btn) {
  const orig = btn.textContent;
  btn.textContent = 'Syncing…'; btn.disabled = true;
  const res = await api('/client-inventory/sync', {method:'POST'});
  btn.textContent = orig; btn.disabled = false;
  if (res?.ok) { showToast('Inventory synced from deliveries'); navigate('my_inventory'); }
  else showToast(res?.error || 'Sync failed', 'error');
}

async function reloadConsumptionLog() {
  let from, to;
  if (UNIFIED_PERIOD_V2) { const r = periodRange('msCons'); from = r.from; to = r.to; }
  else { from = document.getElementById('inv-cons-from')?.value; to = document.getElementById('inv-cons-to')?.value; }
  const tbody = document.getElementById('cons-log-tbody');
  if (!tbody) return;
  tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:20px;color:var(--text-muted)">Loading…</td></tr>`;
  const rows = await api(`/client-inventory/consumption?from=${from}&to=${to}`).catch(()=>[]);
  tbody.innerHTML = renderConsumptionRows(rows||[]);
}
