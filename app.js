(function () {
  'use strict';

  const STORAGE_KEY = 'inv_planner_state_v1';
  const GAS_URL_KEY = 'inv_planner_gas_url';
  const AUTO_SYNC_KEY = 'inv_planner_auto_sync';
  const MODE_KEY = 'inv_planner_mode';
  const SHEET_URL = 'https://docs.google.com/spreadsheets/d/19hY39rAesUo-fGJe5hpHYomrc68EdTEkTpCrDlwWEe8/edit';
  const APP_URL = 'https://prawitkeng-cmyk.github.io/my-investment-planner/';
  const DEFAULT_GAS_URL = 'https://script.google.com/macros/s/AKfycbwuNdrcHACzI7AB2OnPvan5A2l9AhLUyT7pLrHLXvxuQvBnLJ_bga7iaHtd8R9pddy6Iw/exec';

  const THAI_MONTHS = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
  ];

  // Initial state hydrated from My_Investment_Planner Google Sheet
  const DEFAULT_STATE = {
    title: 'แผนลงทุนรายเดือน',
    currentMonth: '2027-01',
    brokers: ['Dime', 'Webull'],
    categories: ['เงินฝาก', 'ทองคำ', 'กองทุน', 'หุ้น US', 'หุ้นไทย', 'หุ้นต่างประเทศ'],
    items: [
      { id: 2, name: 'ออมเงินบาท 3%', category: 'เงินฝาก', broker: 'Dime', taxType: 'none', target: 10000, actual: 10000, yieldPct: 3 },
      { id: 3, name: 'ออมเงินUS-FCD', category: 'เงินฝาก', broker: 'Dime', taxType: 'none', target: 5000, actual: 7000, yieldPct: 4.5 },
      { id: 4, name: 'ออมทองคำ 99.99%', category: 'ทองคำ', broker: 'Dime', taxType: 'none', target: 1000, actual: 500, yieldPct: 10 },
      { id: 5, name: 'K-US500X-A(A)', category: 'กองทุน', broker: 'Dime', taxType: 'none', target: 1500, actual: 1500, yieldPct: 10 },
      { id: 6, name: 'SCBSEMI(A)', category: 'กองทุน', broker: 'Dime', taxType: 'none', target: 1500, actual: 1500, yieldPct: 10 },
      { id: 1794832731147, name: 'หุ้น NVIDA', category: 'หุ้น US', broker: 'Dime', taxType: 'none', target: 1000, actual: 1000, yieldPct: 10 },
      { id: 1794834720039, name: 'MSFT', category: 'หุ้น US', broker: 'Dime', taxType: 'none', target: 0, actual: 0, yieldPct: 8 },
      { id: 1794834756095, name: 'META', category: 'หุ้น US', broker: 'Dime', taxType: 'none', target: 0, actual: 0, yieldPct: 8 }
    ],
    doneByMonth: {
      '2026-10': {},
      '2026-11': {},
      '2026-12': { '2': true, '3': true, '4': true },
      '2027-01': { '2': true, '3': true }
    },
    amountsByMonth: {}
  };

  let state = loadState();
  let deferredInstallPrompt = null;
  let toastTimer = null;

  // --- Helpers ---
  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function normalizeCategory(cat) {
    if (!cat) return 'อื่นๆ';
    const trimmed = String(cat).trim();
    if (trimmed === 'หุ่น US') return 'หุ้น US';
    return trimmed;
  }

  function normalizeState(raw) {
    const merged = Object.assign(clone(DEFAULT_STATE), raw || {});
    merged.items = (merged.items || []).map((it) => ({
      id: it.id,
      name: String(it.name || '').trim(),
      category: normalizeCategory(it.category),
      broker: String(it.broker || 'Dime').trim(),
      taxType: it.taxType || 'none',
      target: Number(it.target) || 0,
      actual: Number(it.actual) || 0,
      yieldPct: Number(it.yieldPct) || 0
    }));
    merged.categories = Array.from(new Set((merged.categories || []).map(normalizeCategory)));
    merged.brokers = Array.from(new Set((merged.brokers || []).map((b) => String(b).trim()).filter(Boolean)));
    merged.doneByMonth = merged.doneByMonth || {};
    merged.amountsByMonth = merged.amountsByMonth || {};
    if (!/^\d{4}-\d{2}$/.test(merged.currentMonth || '')) {
      merged.currentMonth = getTodayMonthKey();
    }
    return merged;
  }

  function loadState() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return normalizeState(JSON.parse(saved));
    } catch (e) {}
    return normalizeState(DEFAULT_STATE);
  }

  let autoSyncTimer = null;

  function isAutoSyncEnabled() {
    try {
      const v = localStorage.getItem(AUTO_SYNC_KEY);
      return v === null ? true : v === 'true';
    } catch (e) {
      return true;
    }
  }

  function saveState(skipAutoSync) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {}
    if (!skipAutoSync && getGasUrl() && isAutoSyncEnabled()) {
      clearTimeout(autoSyncTimer);
      autoSyncTimer = setTimeout(() => {
        pushToCloud(true);
      }, 900);
    }
  }

  function getTodayMonthKey() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  }

  function formatMonthThai(monthKey) {
    const [y, m] = monthKey.split('-').map(Number);
    if (!y || !m) return monthKey;
    return `${THAI_MONTHS[m - 1]} ${y}`;
  }

  function shiftMonth(monthKey, delta) {
    const [y, m] = monthKey.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  function formatMoney(num) {
    const n = Number(num) || 0;
    return n.toLocaleString('th-TH', { maximumFractionDigits: 2 });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getMonthDoneMap(monthKey) {
    return state.doneByMonth[monthKey] || {};
  }

  function getItemAmountForMonth(item, monthKey) {
    const customMap = state.amountsByMonth[monthKey];
    if (customMap && customMap[String(item.id)] !== undefined) {
      return Number(customMap[String(item.id)]) || 0;
    }
    return Number(item.actual || item.target || 0);
  }

  function getCategoryVisual(category) {
    const c = normalizeCategory(category);
    if (c.includes('เงินฝาก') || c.includes('ออม')) {
      return {
        cls: 'cat-deposit',
        svg: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M3 10h18"/><path d="M5 6l7-3 7 3"/><path d="M4 10v11M20 10v11M8 14v3M12 14v3M16 14v3"/></svg>'
      };
    }
    if (c.includes('ทอง')) {
      return {
        cls: 'cat-gold',
        svg: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12l4 6-10 13L2 9Z"/><path d="M11 3l1 19"/><path d="M2 9h20"/></svg>'
      };
    }
    if (c.includes('กองทุน')) {
      return {
        cls: 'cat-fund',
        svg: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/></svg>'
      };
    }
    if (c.includes('US') || c.includes('ต่างประเทศ')) {
      return {
        cls: 'cat-us',
        svg: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>'
      };
    }
    if (c.includes('หุ้นไทย')) {
      return {
        cls: 'cat-th',
        svg: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg>'
      };
    }
    return {
      cls: 'cat-other',
      svg: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 12h6M12 9v6"/></svg>'
    };
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  // --- Theme (Light / Dark) ---
  function getEffectiveMode() {
    const explicit = document.documentElement.dataset.mode;
    if (explicit === 'dark' || explicit === 'light') return explicit;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function syncThemeIcons() {
    const mode = getEffectiveMode();
    const sun = document.getElementById('iconSun');
    const moon = document.getElementById('iconMoon');
    if (sun && moon) {
      // In dark mode show sun (click to switch to light); in light mode show moon
      sun.hidden = mode !== 'dark';
      moon.hidden = mode === 'dark';
    }
  }

  function toggleTheme() {
    const next = getEffectiveMode() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.mode = next;
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch (e) {}
    syncThemeIcons();
    showToast(next === 'dark' ? 'เปลี่ยนเป็นโหมดมืด (Dark Mode)' : 'เปลี่ยนเป็นโหมดสว่าง (Light Mode)');
  }

  // --- Render: Monthly Tab ---
  function renderMonthly() {
    const mk = state.currentMonth;
    const doneMap = getMonthDoneMap(mk);

    document.getElementById('currentMonthDisplay').textContent = formatMonthThai(mk);
    document.getElementById('monthPickerInput').value = mk;

    const investedItems = [];
    const pendingItems = [];

    let totalPlanned = 0;
    let totalInvested = 0;

    state.items.forEach((item) => {
      const planAmt = Number(item.actual || 0);
      totalPlanned += planAmt;
      if (doneMap[String(item.id)]) {
        const amt = getItemAmountForMonth(item, mk);
        totalInvested += amt;
        investedItems.push({ item, amt });
      } else {
        pendingItems.push(item);
      }
    });

    const remaining = Math.max(0, totalPlanned - totalInvested);
    const pct = totalPlanned > 0 ? Math.min(100, Math.round((totalInvested / totalPlanned) * 100)) : (investedItems.length > 0 ? 100 : 0);

    document.getElementById('kpiPlanned').textContent = `${formatMoney(totalPlanned)} ฿`;
    document.getElementById('kpiInvested').textContent = `${formatMoney(totalInvested)} ฿`;
    document.getElementById('kpiRemaining').textContent = `${formatMoney(remaining)} ฿`;

    document.getElementById('progressCountText').textContent = `ลงทุนแล้ว ${investedItems.length} จาก ${state.items.length} รายการ`;
    document.getElementById('progressPctText').textContent = `${pct}%`;
    document.getElementById('progressBarFill').style.transform = `scaleX(${pct / 100})`;
    document.getElementById('progressBarTrack').setAttribute('aria-valuenow', String(pct));

    // Populate Dropdown ONLY with uninvested items
    const dropdown = document.getElementById('assetDropdown');
    const amountInput = document.getElementById('investAmountInput');
    const confirmBtn = document.getElementById('btnConfirmInvest');
    const quickRow = document.getElementById('quickCheckRow');
    const quickChk = document.getElementById('quickInvestCheckbox');
    const pickerContainer = document.getElementById('pickerContainer');
    const allDoneBanner = document.getElementById('allDoneBanner');
    const hint = document.getElementById('remainingDropdownHint');

    if (pendingItems.length === 0 && state.items.length > 0) {
      pickerContainer.hidden = true;
      allDoneBanner.hidden = false;
      hint.textContent = 'ครบทุกตัวแล้ว';
    } else {
      pickerContainer.hidden = false;
      allDoneBanner.hidden = true;
      hint.textContent = `เหลือให้เลือก ${pendingItems.length} รายการ`;

      const prevSelected = dropdown.value;
      dropdown.innerHTML = '<option value="">-- เลือกรายการที่จะลงทุน --</option>';
      pendingItems.forEach((item) => {
        const opt = document.createElement('option');
        opt.value = String(item.id);
        const planStr = item.actual > 0 ? ` — แผน ${formatMoney(item.actual)} ฿` : '';
        opt.textContent = `${item.name} (${item.broker})${planStr}`;
        dropdown.appendChild(opt);
      });
      const addNewOpt = document.createElement('option');
      addNewOpt.value = '__ADD_NEW__';
      addNewOpt.textContent = '+ เพิ่มสินทรัพย์ใหม่...';
      dropdown.appendChild(addNewOpt);

      if (pendingItems.some((i) => String(i.id) === prevSelected)) {
        dropdown.value = prevSelected;
      } else {
        dropdown.value = '';
        amountInput.value = '';
        confirmBtn.disabled = true;
        quickRow.hidden = true;
        quickChk.checked = false;
        const metaEl = document.getElementById('selectedAssetMeta');
        if (metaEl) metaEl.textContent = '';
      }
    }

    // Render Invested List (Icons appear ONLY for invested items)
    const listEl = document.getElementById('investedList');
    document.getElementById('investedSummaryCount').textContent = `${investedItems.length} รายการ`;

    if (investedItems.length === 0) {
      listEl.innerHTML = `
        <div class="empty-state">
          <strong>ยังไม่ได้เลือกลงทุนในเดือน${formatMonthThai(mk)}</strong>
          เลือกรายการจาก Dropdown ด้านบน แล้วติ๊กยืนยันเมื่อพร้อมลงทุน
        </div>
      `;
      return;
    }

    listEl.innerHTML = investedItems
      .map(({ item, amt }) => {
        const vis = getCategoryVisual(item.category);
        const planDiff = item.actual > 0 && amt !== item.actual
          ? `แผน ${formatMoney(item.actual)} ฿`
          : '';
        return `
          <div class="invested-row" data-item-id="${item.id}">
            <div class="cat-icon ${vis.cls}" aria-hidden="true">${vis.svg}</div>
            <div class="item-info">
              <div class="item-name">${escapeHtml(item.name)}</div>
              <div class="item-meta">
                <span class="tag">${escapeHtml(item.category)}</span>
                <span class="tag">${escapeHtml(item.broker)}</span>
              </div>
            </div>
            <div class="item-amount-col">
              <div class="item-amount tabular">${formatMoney(amt)} ฿</div>
              ${planDiff ? `<div class="item-plan-diff tabular">${planDiff}</div>` : ''}
            </div>
            <div class="item-actions">
              <button type="button" class="btn btn-icon btn-ghost btn-sm" data-action="edit-amt" data-id="${item.id}" title="แก้ไขยอดเงิน" aria-label="แก้ไขยอดเงิน ${escapeHtml(item.name)}">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>
                </svg>
              </button>
              <button type="button" class="btn btn-icon btn-danger-ghost btn-sm" data-action="undo-invest" data-id="${item.id}" title="นำกลับไปที่ Dropdown" aria-label="ยกเลิกลงทุน ${escapeHtml(item.name)}">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M18 6L6 18M6 6l12 12"/>
                </svg>
              </button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function handleDropdownChange() {
    const dropdown = document.getElementById('assetDropdown');
    const amountInput = document.getElementById('investAmountInput');
    const confirmBtn = document.getElementById('btnConfirmInvest');
    const quickRow = document.getElementById('quickCheckRow');
    const quickChk = document.getElementById('quickInvestCheckbox');
    const metaEl = document.getElementById('selectedAssetMeta');

    if (dropdown.value === '__ADD_NEW__') {
      dropdown.value = '';
      switchTab('assets');
      document.getElementById('assetName').focus();
      return;
    }

    const item = state.items.find((i) => String(i.id) === dropdown.value);
    if (!item) {
      amountInput.value = '';
      confirmBtn.disabled = true;
      quickRow.hidden = true;
      quickChk.checked = false;
      return;
    }

    const defaultAmt = getItemAmountForMonth(item, state.currentMonth);
    amountInput.value = defaultAmt > 0 ? String(defaultAmt) : '';
    confirmBtn.disabled = false;
    quickRow.hidden = false;
    quickChk.checked = false;
    metaEl.textContent = `${item.category} / ${item.broker} / คาดการณ์ ${item.yieldPct}% ต่อปี`;
  }

  function commitInvestment() {
    const dropdown = document.getElementById('assetDropdown');
    const amountInput = document.getElementById('investAmountInput');
    const itemId = dropdown.value;
    const item = state.items.find((i) => String(i.id) === itemId);
    if (!item) return;

    const amt = Math.max(0, Number(amountInput.value) || 0);
    const mk = state.currentMonth;

    if (!state.doneByMonth[mk]) state.doneByMonth[mk] = {};
    state.doneByMonth[mk][String(item.id)] = true;

    if (!state.amountsByMonth[mk]) state.amountsByMonth[mk] = {};
    state.amountsByMonth[mk][String(item.id)] = amt;

    saveState();
    renderAll();
    showToast(`บันทึกลงทุน ${item.name} (${formatMoney(amt)} ฿) แล้ว`);
  }

  function undoInvestment(itemId) {
    const mk = state.currentMonth;
    if (state.doneByMonth[mk]) {
      delete state.doneByMonth[mk][String(itemId)];
    }
    saveState();
    renderAll();
    showToast('นำรายการกลับเข้า Dropdown แล้ว');
  }

  function openEditAmountModal(itemId) {
    const item = state.items.find((i) => String(i.id) === String(itemId));
    if (!item) return;
    document.getElementById('editAmountItemId').value = String(item.id);
    document.getElementById('editAmountAssetLabel').textContent = `${item.name} — ${formatMonthThai(state.currentMonth)}`;
    document.getElementById('editAmountValue').value = String(getItemAmountForMonth(item, state.currentMonth));
    openModal('editAmountModal');
    document.getElementById('editAmountValue').focus();
  }

  // --- Render: Matrix & Summary Tab ---
  function renderMatrix() {
    const monthKeys = Array.from(
      new Set([...Object.keys(state.doneByMonth), state.currentMonth])
    ).sort();

    let cumTotal = 0;
    let activeMonths = 0;
    let weightedYieldSum = 0;
    const catTotals = {};

    monthKeys.forEach((mk) => {
      const dm = state.doneByMonth[mk] || {};
      let monthHasAny = false;
      state.items.forEach((item) => {
        if (dm[String(item.id)]) {
          const amt = getItemAmountForMonth(item, mk);
          cumTotal += amt;
          weightedYieldSum += amt * (Number(item.yieldPct) || 0);
          catTotals[item.category] = (catTotals[item.category] || 0) + amt;
          monthHasAny = true;
        }
      });
      if (monthHasAny) activeMonths++;
    });

    const avgYield = cumTotal > 0 ? (weightedYieldSum / cumTotal).toFixed(2) : '0.00';

    document.getElementById('cumTotalInvested').textContent = `${formatMoney(cumTotal)} ฿`;
    document.getElementById('cumMonthsCount').textContent = `${activeMonths} เดือน`;
    document.getElementById('cumAvgYield').textContent = `${avgYield}%`;

    // Category Allocation
    const allocEl = document.getElementById('categoryAllocList');
    const sortedCats = Object.entries(catTotals).sort((a, b) => b[1] - a[1]);
    if (sortedCats.length === 0) {
      allocEl.innerHTML = '<div class="empty-state">ยังไม่มียอดลงทุนสะสม</div>';
    } else {
      allocEl.innerHTML = sortedCats
        .map(([cat, total]) => {
          const pct = cumTotal > 0 ? Math.round((total / cumTotal) * 100) : 0;
          return `
            <div class="alloc-row">
              <div class="alloc-top">
                <span class="alloc-name">${escapeHtml(cat)}</span>
                <span class="alloc-val tabular">${formatMoney(total)} ฿ (${pct}%)</span>
              </div>
              <div class="progress-track">
                <div class="progress-fill" style="transform: scaleX(${pct / 100})"></div>
              </div>
            </div>
          `;
        })
        .join('');
    }

    // Matrix Table
    const headEl = document.getElementById('matrixHead');
    const bodyEl = document.getElementById('matrixBody');
    const footEl = document.getElementById('matrixFoot');

    headEl.innerHTML = `
      <tr>
        <th>สินทรัพย์</th>
        ${monthKeys.map((mk) => `<th class="tabular">${mk}</th>`).join('')}
        <th>รวมสะสม</th>
      </tr>
    `;

    const monthTotals = {};
    monthKeys.forEach((mk) => (monthTotals[mk] = 0));

    bodyEl.innerHTML = state.items
      .map((item) => {
        let rowSum = 0;
        const cells = monthKeys
          .map((mk) => {
            const done = !!(state.doneByMonth[mk] && state.doneByMonth[mk][String(item.id)]);
            const amt = done ? getItemAmountForMonth(item, mk) : 0;
            rowSum += amt;
            monthTotals[mk] += amt;
            return `<td class="tabular ${done ? 'cell-active' : 'cell-zero'}">${done ? formatMoney(amt) : '-'}</td>`;
          })
          .join('');
        return `
          <tr>
            <td><strong>${escapeHtml(item.name)}</strong></td>
            ${cells}
            <td class="tabular"><strong>${formatMoney(rowSum)}</strong></td>
          </tr>
        `;
      })
      .join('');

    footEl.innerHTML = `
      <tr>
        <td>รวมแต่ละเดือน (บาท)</td>
        ${monthKeys.map((mk) => `<td class="tabular">${formatMoney(monthTotals[mk])}</td>`).join('')}
        <td class="tabular">${formatMoney(cumTotal)}</td>
      </tr>
    `;
  }

  // --- Render: Manage Assets Tab ---
  function renderAssetsTab() {
    const catSelect = document.getElementById('assetCategory');
    const brokerSelect = document.getElementById('assetBroker');
    const prevCat = catSelect.value;
    const prevBroker = brokerSelect.value;

    catSelect.innerHTML = state.categories
      .map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`)
      .join('');
    brokerSelect.innerHTML = state.brokers
      .map((b) => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`)
      .join('');

    if (state.categories.includes(prevCat)) catSelect.value = prevCat;
    if (state.brokers.includes(prevBroker)) brokerSelect.value = prevBroker;

    document.getElementById('masterAssetCount').textContent = `${state.items.length} รายการ`;
    const listEl = document.getElementById('masterAssetList');

    if (state.items.length === 0) {
      listEl.innerHTML = '<div class="empty-state">ยังไม่มีรายการสินทรัพย์</div>';
    } else {
      listEl.innerHTML = state.items
        .map((item) => `
          <div class="master-row">
            <div class="item-info">
              <div class="item-name">${escapeHtml(item.name)}</div>
              <div class="item-meta">
                <span class="tag">${escapeHtml(item.category)}</span>
                <span class="tag">${escapeHtml(item.broker)}</span>
                <span class="tag tabular">${item.yieldPct}%/ปี</span>
              </div>
            </div>
            <div class="master-row-meta tabular" style="font-size: 0.85rem; color: var(--color-ink-2);">
              แผน <strong>${formatMoney(item.actual)} ฿</strong> / เป้า ${formatMoney(item.target)} ฿
            </div>
            <div class="item-actions">
              <button type="button" class="btn btn-sm btn-ghost" data-action="edit-master" data-id="${item.id}">แก้ไข</button>
              <button type="button" class="btn btn-sm btn-danger-ghost" data-action="delete-master" data-id="${item.id}">ลบ</button>
            </div>
          </div>
        `)
        .join('');
    }

    // Category chips
    document.getElementById('categoryChips').innerHTML = state.categories
      .map((c) => `
        <span class="chip">
          ${escapeHtml(c)}
          <button type="button" data-action="del-cat" data-val="${escapeHtml(c)}" aria-label="ลบหมวดหมู่ ${escapeHtml(c)}">&times;</button>
        </span>
      `)
      .join('');

    // Broker chips
    document.getElementById('brokerChips').innerHTML = state.brokers
      .map((b) => `
        <span class="chip">
          ${escapeHtml(b)}
          <button type="button" data-action="del-broker" data-val="${escapeHtml(b)}" aria-label="ลบโบรคเกอร์ ${escapeHtml(b)}">&times;</button>
        </span>
      `)
      .join('');
  }

  function resetAssetForm() {
    document.getElementById('editAssetId').value = '';
    document.getElementById('assetFormTitle').textContent = 'เพิ่มสินทรัพย์ใหม่';
    document.getElementById('btnSaveAsset').textContent = 'บันทึกสินทรัพย์';
    document.getElementById('btnCancelAssetEdit').hidden = true;
    document.getElementById('assetForm').reset();
  }

  function startEditMasterAsset(id) {
    const item = state.items.find((i) => String(i.id) === String(id));
    if (!item) return;
    document.getElementById('editAssetId').value = String(item.id);
    document.getElementById('assetName').value = item.name;
    document.getElementById('assetCategory').value = item.category;
    document.getElementById('assetBroker').value = item.broker;
    document.getElementById('assetTarget').value = String(item.target);
    document.getElementById('assetActual').value = String(item.actual);
    document.getElementById('assetYield').value = String(item.yieldPct);
    document.getElementById('assetFormTitle').textContent = `แก้ไข: ${item.name}`;
    document.getElementById('btnSaveAsset').textContent = 'อัปเดตสินทรัพย์';
    document.getElementById('btnCancelAssetEdit').hidden = false;
    document.getElementById('assetName').focus();
  }

  // --- Tabs & Modals ---
  function switchTab(tabName) {
    const tabs = [
      { name: 'monthly', btn: 'tabMonthly', panel: 'panelMonthly' },
      { name: 'matrix', btn: 'tabMatrix', panel: 'panelMatrix' },
      { name: 'assets', btn: 'tabAssets', panel: 'panelAssets' }
    ];
    tabs.forEach((t) => {
      const active = t.name === tabName;
      document.getElementById(t.btn).setAttribute('aria-selected', String(active));
      document.getElementById(t.panel).hidden = !active;
    });
  }

  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.hidden = false;
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.hidden = true;
  }

  // --- Cloud Sync (Google Apps Script) & Export/Import ---
  function getGasUrl() {
    try {
      const saved = localStorage.getItem(GAS_URL_KEY);
      if (
        !saved ||
        saved.includes('docs.google.com/spreadsheets') ||
        saved.includes('DuscYLnlZ') ||
        saved.includes('/macros/library/')
      ) {
        localStorage.setItem(GAS_URL_KEY, DEFAULT_GAS_URL);
        return DEFAULT_GAS_URL;
      }
      return saved;
    } catch (e) {
      return DEFAULT_GAS_URL;
    }
  }

  function updateSyncStatusLabel(text) {
    const el = document.getElementById('syncStatusText');
    if (el) el.textContent = text;
  }

  async function pullFromCloud(silent) {
    const url = getGasUrl();
    if (!url) {
      if (!silent) showToast('กรุณาบันทึก Google Apps Script URL ก่อน');
      return;
    }
    updateSyncStatusLabel('กำลังซิงก์ข้อมูลจาก Google Sheets...');
    try {
      const res = await fetch(`${url}${url.includes('?') ? '&' : '?'}action=get`);
      const data = await res.json();
      if (data && data.state) {
        state = normalizeState(data.state);
        saveState(true);
        renderAll();
        updateSyncStatusLabel('เชื่อมต่อ Google Sheets แล้ว');
        if (!silent) showToast('ดึงข้อมูลจาก Google Sheets สำเร็จ');
      } else {
        throw new Error('รูปแบบข้อมูลไม่ถูกต้อง');
      }
    } catch (err) {
      updateSyncStatusLabel('โหมดออฟไลน์ (ใช้ข้อมูลในเครื่อง)');
      if (!silent) showToast('เชื่อมต่อ Google Sheets ไม่สำเร็จ');
    }
  }

  async function pushToCloud(silent) {
    const url = getGasUrl();
    if (!url) {
      if (!silent) showToast('กรุณาบันทึก Google Apps Script URL ก่อน');
      return;
    }
    updateSyncStatusLabel('กำลังซิงก์ขึ้น Google Sheets...');
    try {
      await fetch(url, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'save', state })
      });
      updateSyncStatusLabel('ซิงก์ขึ้น Google Sheets แล้ว');
      if (!silent) showToast('ส่งข้อมูลขึ้น Google Sheets เรียบร้อย');
    } catch (err) {
      updateSyncStatusLabel('ซิงก์ไม่สำเร็จ (บันทึกในเครื่องแล้ว)');
      if (!silent) showToast('ส่งข้อมูลขึ้นชีตไม่สำเร็จ');
    }
  }

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function exportCsv() {
    const monthKeys = Array.from(new Set([...Object.keys(state.doneByMonth), state.currentMonth])).sort();
    const header = ['ชื่อสินทรัพย์', 'หมวดหมู่', 'โบรคเกอร์', 'แผน/เดือน', ...monthKeys, 'รวมสะสม'];
    const rows = state.items.map((item) => {
      let sum = 0;
      const vals = monthKeys.map((mk) => {
        const done = !!(state.doneByMonth[mk] && state.doneByMonth[mk][String(item.id)]);
        const amt = done ? getItemAmountForMonth(item, mk) : 0;
        sum += amt;
        return amt;
      });
      return [item.name, item.category, item.broker, item.actual, ...vals, sum];
    });
    const csv = '\uFEFF' + [header, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    downloadFile(`investment-planner-${state.currentMonth}.csv`, csv, 'text/csv;charset=utf-8;');
    showToast('ดาวน์โหลดไฟล์ CSV แล้ว');
  }

  // --- Render All ---
  function renderAll() {
    renderMonthly();
    renderMatrix();
    renderAssetsTab();
  }

  // --- Event Binding ---
  function bindEvents() {
    // Theme
    document.getElementById('btnThemeToggle').addEventListener('click', toggleTheme);
    if (window.matchMedia) {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncThemeIcons);
    }

    // Tabs
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Month Navigation
    document.getElementById('btnPrevMonth').addEventListener('click', () => {
      state.currentMonth = shiftMonth(state.currentMonth, -1);
      saveState();
      renderAll();
    });
    document.getElementById('btnNextMonth').addEventListener('click', () => {
      state.currentMonth = shiftMonth(state.currentMonth, 1);
      saveState();
      renderAll();
    });
    document.getElementById('monthPickerInput').addEventListener('change', (e) => {
      if (e.target.value) {
        state.currentMonth = e.target.value;
        saveState();
        renderAll();
      }
    });
    document.getElementById('btnTodayMonth').addEventListener('click', () => {
      state.currentMonth = getTodayMonthKey();
      saveState();
      renderAll();
    });

    // Dropdown Investment Picker
    document.getElementById('assetDropdown').addEventListener('change', handleDropdownChange);
    document.getElementById('investPickerForm').addEventListener('submit', (e) => {
      e.preventDefault();
      commitInvestment();
    });
    document.getElementById('quickInvestCheckbox').addEventListener('change', (e) => {
      if (e.target.checked) commitInvestment();
    });
    document.getElementById('btnAddMoreFromDone').addEventListener('click', () => {
      switchTab('assets');
      document.getElementById('assetName').focus();
    });

    // Invested List Actions
    document.getElementById('investedList').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const { action, id } = btn.dataset;
      if (action === 'undo-invest') undoInvestment(id);
      if (action === 'edit-amt') openEditAmountModal(id);
    });

    // Edit Amount Form
    document.getElementById('editAmountForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = document.getElementById('editAmountItemId').value;
      const val = Math.max(0, Number(document.getElementById('editAmountValue').value) || 0);
      const mk = state.currentMonth;
      if (!state.amountsByMonth[mk]) state.amountsByMonth[mk] = {};
      state.amountsByMonth[mk][String(id)] = val;
      saveState();
      closeModal('editAmountModal');
      renderAll();
      showToast('อัปเดตยอดลงทุนแล้ว');
    });

    // Master Asset Form
    document.getElementById('assetForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const editId = document.getElementById('editAssetId').value;
      const payload = {
        name: document.getElementById('assetName').value.trim(),
        category: document.getElementById('assetCategory').value,
        broker: document.getElementById('assetBroker').value,
        taxType: 'none',
        target: Math.max(0, Number(document.getElementById('assetTarget').value) || 0),
        actual: Math.max(0, Number(document.getElementById('assetActual').value) || 0),
        yieldPct: Math.max(0, Number(document.getElementById('assetYield').value) || 0)
      };
      if (!payload.name) return;

      if (editId) {
        const idx = state.items.findIndex((i) => String(i.id) === editId);
        if (idx !== -1) state.items[idx] = Object.assign({}, state.items[idx], payload);
        showToast(`อัปเดต ${payload.name} แล้ว`);
      } else {
        state.items.push(Object.assign({ id: Date.now() }, payload));
        showToast(`เพิ่ม ${payload.name} เข้า Dropdown แล้ว`);
      }
      saveState();
      resetAssetForm();
      renderAll();
    });

    document.getElementById('btnCancelAssetEdit').addEventListener('click', resetAssetForm);

    document.getElementById('masterAssetList').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const { action, id } = btn.dataset;
      if (action === 'edit-master') startEditMasterAsset(id);
      if (action === 'delete-master') {
        const item = state.items.find((i) => String(i.id) === id);
        if (!item) return;
        if (!confirm(`ต้องการลบ "${item.name}" ออกจากรายการหลักหรือไม่?`)) return;
        state.items = state.items.filter((i) => String(i.id) !== id);
        saveState();
        renderAll();
        showToast(`ลบ ${item.name} แล้ว`);
      }
    });

    // Categories & Brokers
    document.getElementById('btnAddCategory').addEventListener('click', () => {
      const inp = document.getElementById('newCategoryInput');
      const val = inp.value.trim();
      if (!val || state.categories.includes(val)) return;
      state.categories.push(val);
      inp.value = '';
      saveState();
      renderAssetsTab();
      showToast(`เพิ่มหมวดหมู่ ${val} แล้ว`);
    });

    document.getElementById('btnAddBroker').addEventListener('click', () => {
      const inp = document.getElementById('newBrokerInput');
      const val = inp.value.trim();
      if (!val || state.brokers.includes(val)) return;
      state.brokers.push(val);
      inp.value = '';
      saveState();
      renderAssetsTab();
      showToast(`เพิ่มโบรคเกอร์ ${val} แล้ว`);
    });

    document.getElementById('categoryChips').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action="del-cat"]');
      if (!btn || state.categories.length <= 1) return;
      state.categories = state.categories.filter((c) => c !== btn.dataset.val);
      saveState();
      renderAssetsTab();
    });

    document.getElementById('brokerChips').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action="del-broker"]');
      if (!btn || state.brokers.length <= 1) return;
      state.brokers = state.brokers.filter((b) => b !== btn.dataset.val);
      saveState();
      renderAssetsTab();
    });

    // Modals
    function openSyncModal() {
      document.getElementById('gasUrlInput').value = getGasUrl();
      const autoChk = document.getElementById('autoSyncCheckbox');
      if (autoChk) autoChk.checked = isAutoSyncEnabled();
      openModal('syncModal');
    }

    document.getElementById('btnOpenSync').addEventListener('click', openSyncModal);
    const footerSyncBtn = document.getElementById('btnOpenSyncFooter');
    if (footerSyncBtn) footerSyncBtn.addEventListener('click', openSyncModal);

    function copyText(text, label) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => showToast(`คัดลอก${label}แล้ว`)).catch(() => showToast('คัดลอกไม่สำเร็จ'));
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        showToast(`คัดลอก${label}แล้ว`);
      }
    }

    const copyAppBtn = document.getElementById('btnCopyAppUrl');
    if (copyAppBtn) copyAppBtn.addEventListener('click', () => copyText(APP_URL, 'ที่อยู่เว็บแอป'));
    const copySheetBtn = document.getElementById('btnCopySheetUrl');
    if (copySheetBtn) copySheetBtn.addEventListener('click', () => copyText(SHEET_URL, 'ลิงก์ Google Sheets'));

    const autoSyncChk = document.getElementById('autoSyncCheckbox');
    if (autoSyncChk) {
      autoSyncChk.addEventListener('change', (e) => {
        try {
          localStorage.setItem(AUTO_SYNC_KEY, String(e.target.checked));
        } catch (err) {}
        showToast(e.target.checked ? 'เปิดซิงก์อัตโนมัติแล้ว' : 'ปิดซิงก์อัตโนมัติแล้ว');
      });
    }

    document.getElementById('btnInstallApp').addEventListener('click', () => {
      document.getElementById('nativeInstallSection').hidden = !deferredInstallPrompt;
      openModal('installModal');
    });

    document.getElementById('btnTriggerNativeInstall').addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      document.getElementById('nativeInstallSection').hidden = true;
      closeModal('installModal');
    });

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });

    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.hidden = true;
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-backdrop').forEach((m) => (m.hidden = true));
      }
    });

    // Sync & Backup Actions
    document.getElementById('btnSaveGasUrl').addEventListener('click', () => {
      const url = document.getElementById('gasUrlInput').value.trim();
      try {
        localStorage.setItem(GAS_URL_KEY, url);
      } catch (e) {}
      updateSyncStatusLabel(url ? 'เชื่อมต่อ Google Sheets พร้อมใช้งาน' : 'บันทึกอัตโนมัติในเครื่อง');
      showToast('บันทึก URL แล้ว');
    });
    document.getElementById('btnPullCloud').addEventListener('click', () => pullFromCloud(false));
    document.getElementById('btnPushCloud').addEventListener('click', () => pushToCloud(false));

    document.getElementById('btnExportJson').addEventListener('click', () => {
      downloadFile(`investment-planner-backup-${state.currentMonth}.json`, JSON.stringify(state, null, 2), 'application/json');
      showToast('ดาวน์โหลดไฟล์สำรอง JSON แล้ว');
    });

    document.getElementById('importJsonInput').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          state = normalizeState(JSON.parse(String(reader.result)));
          saveState();
          renderAll();
          closeModal('syncModal');
          showToast('นำเข้าข้อมูลสำเร็จ');
        } catch (err) {
          showToast('ไฟล์ JSON ไม่ถูกต้อง');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    document.getElementById('btnExportCsv').addEventListener('click', exportCsv);

    document.getElementById('btnResetDefault').addEventListener('click', () => {
      if (!confirm('รีเซ็ตข้อมูลกลับไปเป็นค่าเริ่มต้นจากชีต My_Investment_Planner?')) return;
      state = normalizeState(DEFAULT_STATE);
      saveState();
      renderAll();
      closeModal('syncModal');
      showToast('รีเซ็ตข้อมูลเรียบร้อย');
    });
  }

  // --- PWA Registration ---
  function initPwa() {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
    });

    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  // --- Init ---
  syncThemeIcons();
  bindEvents();
  renderAll();
  initPwa();
  if (getGasUrl() && navigator.onLine !== false) {
    pullFromCloud(true);
  }
})();
