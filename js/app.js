(() => {
'use strict';

// ============ 狀態與儲存 ============
// shared：會同步給旅伴的資料；local：只存在這台裝置
const STORE_KEY = 'neon-trip-kyushu-v2';
const LOCAL_KEY = 'neon-trip-local-v2';
const AI_KEY = 'neon-trip-ai-key'; // API 金鑰只存在本機，不會同步也不會匯出
const SHARED_KEYS = ['title', 'startDate', 'customSpots', 'days', 'members', 'expenses', 'currency'];

const defaultShared = () => ({
  title: '九州',
  startDate: '',
  customSpots: [],
  days: [{ start: '09:00', title: '', stops: [] }],
  members: ['我', '旅伴A', '旅伴B'],
  expenses: [],
  currency: { rates: Object.assign({}, DEFAULT_RATES), updated: 0, settle: 'TWD' },
});
const defaultLocal = () => ({ activeDay: 0, sync: { dbUrl: '', room: '', on: false } });

const asArray = v => Array.isArray(v) ? v.filter(x => x != null) : (v && typeof v === 'object' ? Object.values(v) : []);
// Firebase 會把空陣列存成 null，讀回來時要補齊
function normalizeShared(d) {
  const s = Object.assign(defaultShared(), d || {});
  s.customSpots = asArray(s.customSpots);
  s.days = asArray(s.days).map(day => ({ start: day.start || '09:00', title: day.title || '', stops: asArray(day.stops) }));
  if (!s.days.length) s.days = defaultShared().days;
  s.members = asArray(s.members);
  s.expenses = asArray(s.expenses).map(e => {
    const ex = Object.assign({ cur: 'JPY', rate: 1, type: 'other', split: 'equal' }, e, { among: asArray(e.among) });
    if (ex.parts) ex.parts = asArray(ex.parts).map(p => ({ m: p.m, v: +p.v || 0 }));
    return ex;
  });
  s.currency = Object.assign(defaultShared().currency, s.currency || {});
  s.currency.rates = Object.assign({}, DEFAULT_RATES, s.currency.rates || {});
  return s;
}

let state = (() => {
  try { return normalizeShared(JSON.parse(localStorage.getItem(STORE_KEY))); } catch (e) { return defaultShared(); }
})();
let local = (() => {
  try { return Object.assign(defaultLocal(), JSON.parse(localStorage.getItem(LOCAL_KEY))); } catch (e) { return defaultLocal(); }
})();

const shared = () => Object.fromEntries(SHARED_KEYS.map(k => [k, state[k]]));
let pushTimer;
function save() {
  localStorage.setItem(STORE_KEY, JSON.stringify(shared()));
  saveLocal();
  if (Sync.isOn()) { clearTimeout(pushTimer); pushTimer = setTimeout(() => Sync.push(shared()), 400); }
}
function saveLocal() { localStorage.setItem(LOCAL_KEY, JSON.stringify(local)); }

const allSpots = () => DEFAULT_SPOTS.concat(state.customSpots);
const spotById = id => allSpots().find(s => s.id === id);
const activeDay = () => {
  if (local.activeDay >= state.days.length || local.activeDay < 0) local.activeDay = state.days.length - 1;
  return state.days[local.activeDay];
};

// ============ 小工具 ============
const $ = sel => document.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
function fmt(n, cur = 'JPY') {
  const c = CURRENCIES[cur] || CURRENCIES.JPY;
  return c.symbol + Number(n).toLocaleString('en-US', { minimumFractionDigits: c.digits, maximumFractionDigits: c.digits });
}
const rate = cur => state.currency.rates[cur] || DEFAULT_RATES[cur] || 1;
const exToJPY = ex => ex.amount / (ex.rate || rate(ex.cur));
const jpyTo = (jpy, cur) => jpy * rate(cur);

function distKm(a, b) {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
// 交通時間估算（九州版）：步行 / 市區交通 / 租車或一般列車 / 新幹線與特急
// 交通方式：est(km) 回傳估計分鐘（km 為直線距離，已含繞路係數）
const MODES = {
  walk:  { label: '🚶 步行',        tm: 'walking', est: km => Math.max(3, Math.round(km * 1.25 / 4.5 * 60)) },
  train: { label: '🚇 電車/地鐵',   tm: 'transit', est: km => Math.round(12 + km * 1.25 / 35 * 60) },
  bus:   { label: '🚌 巴士',        tm: 'transit', est: km => Math.round(10 + km * 1.3 / 25 * 60) },
  car:   { label: '🚗 開車/租車',   tm: 'driving', est: km => Math.round(5 + km * 1.3 / (km < 20 ? 30 : 60) * 60) },
  taxi:  { label: '🚕 計程車',      tm: 'driving', est: km => Math.round(5 + km * 1.3 / 30 * 60) },
  rail:  { label: '🚄 新幹線',      tm: 'transit', est: km => Math.round(15 + km * 1.1 / 170 * 60) },
  express: { label: '🚃 JR 特急',   tm: 'transit', est: km => Math.round(12 + km * 1.25 / 75 * 60) },
  ferry: { label: '⛴ 渡輪',        tm: 'transit', est: km => Math.round(20 + km * 1.1 / 30 * 60) },
};
// 九州新幹線、西九州新幹線、山陽新幹線（小倉）的車站
const SHINKANSEN = [[33.8866,130.8826],[33.5902,130.4207],[33.3720,130.5130],[33.3191,130.5098],[33.1966,130.4950],[33.0330,130.4610],
  [32.9530,130.5640],[32.7898,130.6886],[32.4850,130.6020],[32.2120,130.4070],[32.0950,130.3590],[31.8160,130.3080],[31.5838,130.5413],
  [33.1956,130.0193],[33.1104,130.0122],[32.9286,129.9585],[32.8434,130.0480],[32.7524,129.8696]];
const nearShinkansen = p => SHINKANSEN.some(([lat, lng]) => distKm(p, { lat, lng }) < 3);
const autoMode = (km, a, b) => km < 1 ? 'walk' : km < 15 ? 'train' : km < 40 ? 'car'
  : a && b && nearShinkansen(a) && nearShinkansen(b) ? 'rail' : km < 60 ? 'car' : 'express';
// st = 抵達這站的 stop 物件：st.mode 指定交通方式；st.min = { from: 上一站 id, v: 分鐘 } 是手動填的時間（換了上一站就不套用）
function travel(a, b, st = {}) {
  const km = distKm(a, b);
  const key = MODES[st.mode] ? st.mode : autoMode(km, a, b);
  const m = MODES[key];
  const manual = st.min && st.min.from === a.id && st.min.v > 0;
  return { km, key, auto: !MODES[st.mode], manual, min: manual ? st.min.v : m.est(km), mode: m.label, tm: m.tm };
}
const toMin = t => { const [h, m] = (t || '09:00').split(':').map(Number); return h * 60 + m; };
const fmtTime = m => { m = Math.round(m); const d = Math.floor(m / 1440); m %= 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0') + (d ? ` (+${d})` : ''); };
// gq：座標只是概略的地點，Google 地圖改用名稱搜尋
const gmapPlace = s => s.gq ? encodeURIComponent(s.gq) : `${s.lat.toFixed(5)},${s.lng.toFixed(5)}`;
const gmapLink = s => `https://www.google.com/maps/search/?api=1&query=${gmapPlace(s)}`;
const gmapDir = (a, b, tm) => `https://www.google.com/maps/dir/?api=1&origin=${gmapPlace(a)}&destination=${gmapPlace(b)}&travelmode=${tm}`;
function dayDate(i) {
  if (!state.startDate) return '';
  const d = new Date(state.startDate + 'T00:00:00');
  d.setDate(d.getDate() + i);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}
function nearestArea(lat, lng) {
  let best = DEFAULT_SPOTS[0], bd = Infinity;
  DEFAULT_SPOTS.forEach(s => { const d = distKm(s, { lat, lng }); if (d < bd) { bd = d; best = s; } });
  return best.area;
}

let splashTimer;
function splash(title, sub) {
  const el = $('#splash');
  $('#splashTitle').textContent = title;
  $('#splashSub').textContent = sub || '';
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  clearTimeout(splashTimer);
  splashTimer = setTimeout(() => el.classList.remove('show'), 1900);
}
let toastTimer;
function toast(msg, isErr) {
  const el = $('#toast');
  el.textContent = msg; el.className = 'toast show' + (isErr ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast'; }, 3500);
}

// ============ 對話框 ============
const modal = $('#modal');
function openModal(html, onBind) {
  $('#modalBody').innerHTML = html;
  if (!modal.open) modal.showModal();
  onBind && onBind($('#modalBody'));
}
const closeModal = () => modal.open && modal.close();
modal.addEventListener('click', e => {
  if (e.target === modal || e.target.closest('[data-close]')) closeModal();
});

// ============ 地圖（Leaflet + 深色圖磚） ============
const map = L.map('map', { zoomControl: true }).setView(REGION.center, REGION.zoom);
map.zoomControl.setPosition('bottomright');
// 底圖：預設用 OpenStreetMap 免金鑰圖磚，再用 CSS 濾鏡反轉成夜間霓虹風；
// 有 CARTO 金鑰（只存在本機）就改用 CARTO Dark Matter
const CARTO_KEY = 'neon-trip-carto-key';
const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
let baseLayer = null;
function setBaseLayer() {
  if (baseLayer) map.removeLayer(baseLayer);
  let key = '';
  try { key = localStorage.getItem(CARTO_KEY) || ''; } catch (e) { /* 無法使用 localStorage */ }
  const el = map.getContainer();
  el.classList.toggle('tiles-carto', !!key);
  el.classList.toggle('tiles-osm', !key);
  baseLayer = key
    ? L.tileLayer('https://basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}{r}.png?key=' + encodeURIComponent(key), {
        maxZoom: 19, attribution: OSM_ATTR + ' &copy; <a href="https://carto.com/attributions">CARTO</a>' })
    : L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: OSM_ATTR });
  baseLayer.addTo(map);
}
setBaseLayer();
const routeLayer = L.layerGroup().addTo(map);
const markerLayer = L.layerGroup().addTo(map);
const intelLayer = L.layerGroup().addTo(map);
let focusId = null;
let markMode = false;
let intel = { title: '', items: [] }; // 搜尋 / 掃描結果（暫存，不同步）

function markerIcon(s, opts) {
  const c = CATEGORIES[s.cat] || CATEGORIES.landmark;
  const label = opts.label ? `<div class="m-lbl">${esc(s.name)}</div>` : '';
  const badge = opts.num ? `<div class="m-num">${opts.num}</div>` : '';
  return L.divIcon({
    className: 'nt-marker' + (opts.planned ? ' planned' : '') + (opts.focus ? ' focus' : '') + (opts.intel ? ' intel' : ''),
    html: `<div class="m-pin" style="--c:${opts.intel ? '#9aa3b2' : c.color}">${c.icon}</div>${label}${badge}`,
    iconSize: [26, 26], iconAnchor: [13, 13],
  });
}

function drawMap() {
  routeLayer.clearLayers();
  markerLayer.clearLayers();
  intelLayer.clearLayers();
  const z = map.getZoom();
  const day = activeDay();
  const order = new Map(day.stops.map((st, i) => [st.id, i + 1]));

  const pts = day.stops.map(st => spotById(st.id)).filter(Boolean).map(s => [s.lat, s.lng]);
  if (pts.length >= 2) {
    L.polyline(pts, { color: '#c04dff', weight: 14, opacity: .3, className: 'route-glow', interactive: false }).addTo(routeLayer);
    L.polyline(pts, { color: '#c04dff', weight: 5, opacity: 1, interactive: false }).addTo(routeLayer);
    L.polyline(pts, { color: '#fff', weight: 1.5, opacity: .8, dashArray: '4 8', interactive: false }).addTo(routeLayer);
  }

  const visible = new Set(filteredSpots().map(s => s.id));
  allSpots().forEach(s => {
    const num = order.get(s.id);
    if (!visible.has(s.id) && !num) return;
    const focus = focusId === s.id;
    const m = L.marker([s.lat, s.lng], {
      icon: markerIcon(s, { planned: !!num, num, focus, label: focus || !!num || z >= 11 }),
      zIndexOffset: focus ? 1000 : num ? 500 : 0,
    });
    m.on('click', () => focusSpot(s.id, false));
    m.addTo(markerLayer);
  });

  intel.items.forEach((p, i) => {
    if (p.local) return; // 情報庫的地點本來就畫在地圖上
    const m = L.marker([p.lat, p.lng], { icon: markerIcon(p, { intel: true, label: z >= 13 }) });
    m.bindPopup(`<b>${esc(p.name)}</b><br><small>${esc(p.address || p.ja || '')}</small><br><div class="popup-btns"><button class="btn small ghost" data-intel-add="${i}">＋ 情報庫</button><button class="btn small" data-intel-day="${i}">＋ Day ${local.activeDay + 1}</button></div>`);
    m.addTo(intelLayer);
  });
}
map.on('zoomend', drawMap);
map.on('popupopen', e => {
  const el = e.popup.getElement();
  const b = el.querySelector('[data-intel-add]');
  if (b) b.onclick = () => { map.closePopup(); addIntel(+b.dataset.intelAdd); };
  const d = el.querySelector('[data-intel-day]');
  if (d) d.onclick = () => { map.closePopup(); addIntel(+d.dataset.intelDay, true); };
});

function fitView() {
  const pts = activeDay().stops.map(st => spotById(st.id)).filter(Boolean).map(s => [s.lat, s.lng]);
  if (pts.length >= 2) map.fitBounds(pts, { padding: [60, 60], maxZoom: 14 });
  else if (pts.length === 1) map.setView(pts[0], 13);
  else map.setView(REGION.center, REGION.zoom);
}

$('#zoomFit').onclick = fitView;
const MARK_HINT = '標記模式：點地圖新增自訂地點（再按 📍 取消）';
function setHint(text) { $('#mapHint').hidden = !text; $('#mapHint').textContent = text || ''; }
$('#markMode').onclick = () => {
  markMode = !markMode;
  $('#markMode').classList.toggle('on', markMode);
  $('#map').classList.toggle('marking', markMode);
  setHint(markMode ? MARK_HINT : '');
};
map.on('click', e => { if (markMode) customSpotDialog(e.latlng.lat, e.latlng.lng); });

$('#scanArea').onclick = async () => {
  if (map.getZoom() < 11) { toast('範圍太大了，請先放大到城市等級再掃描', true); return; }
  const btn = $('#scanArea'); btn.disabled = true; btn.classList.add('busy');
  setHint('📡 掃描中…');
  try {
    const items = await Services.scanArea(map.getBounds());
    intel = { title: `📡 掃描結果（${items.length}）`, items };
    renderIntel(); drawMap(); switchTab('spots');
    $('#tab-spots').scrollTop = 0;
    splash('區域掃描完成', `找到 ${items.length} 個地點`);
  } catch (e) { toast(e.message, true); }
  finally { btn.disabled = false; btn.classList.remove('busy'); setHint(markMode ? MARK_HINT : ''); }
};

$('#legend').innerHTML = Object.values(CATEGORIES).map(c =>
  `<span><i class="dot" style="background:${c.color}"></i>${c.label}</span>`).join('');

// ============ 新增地點 ============
function customSpotDialog(lat, lng) {
  openModal(`
    <h2>新據點</h2>
    <form id="csForm" class="form">
      <label>名稱 <input id="csName" required maxlength="30"></label>
      <label>類別 <select id="csCat">${Object.entries(CATEGORIES).map(([k, c]) => `<option value="${k}">${c.label}</option>`).join('')}</select></label>
      <div class="row">
        <label>停留（分） <input id="csStay" type="number" min="5" step="5" value="60"></label>
        <label>每人花費（¥） <input id="csCost" type="number" min="0" step="100" value="0"></label>
      </div>
      <p class="fineprint">座標 ${lat.toFixed(5)}, ${lng.toFixed(5)} · 鄰近 ${nearestArea(lat, lng)}</p>
      <div class="row end"><button type="button" class="btn ghost" data-close>取消</button><button class="btn" type="submit">標記</button></div>
    </form>`, body => {
    body.querySelector('#csName').focus();
    body.querySelector('#csForm').onsubmit = e => {
      e.preventDefault();
      const spot = {
        id: 'c' + uid(), name: body.querySelector('#csName').value.trim().slice(0, 30) || '自訂地點',
        cat: body.querySelector('#csCat').value, lat, lng, area: nearestArea(lat, lng),
        stay: Math.max(5, +body.querySelector('#csStay').value || 60), cost: Math.max(0, +body.querySelector('#csCost').value || 0),
        heat: 1, desc: '自訂地點', custom: true,
      };
      state.customSpots.push(spot);
      save(); closeModal();
      splash('新據點標記', spot.name);
      renderAll(); focusSpot(spot.id, true);
    };
  });
}
// toDay = true：存進情報庫的同時，直接排進目前這天
function addIntel(i, toDay = false) {
  const p = intel.items[i]; if (!p) return;
  if (p.local) { addStop(p.local); return; }
  const exists = allSpots().find(s => s.name === p.name || distKm(s, p) < 0.05);
  if (exists) {
    if (toDay) { addStop(exists.id); return; }
    toast(`「${exists.name}」已經在情報庫了`); focusSpot(exists.id, true); return;
  }
  const spot = { id: 'c' + uid(), name: p.name.slice(0, 30), ja: p.ja || '', cat: p.cat, lat: p.lat, lng: p.lng,
    area: nearestArea(p.lat, p.lng), stay: 60, cost: 0, heat: 1,
    desc: p.address ? p.address.split(',').slice(0, 3).join(',') : 'OpenStreetMap 地點', custom: true };
  state.customSpots.push(spot);
  intel.items.splice(i, 1);
  if (toDay) { renderIntel(); drawMap(); addStop(spot.id); toast(`已同時存進情報庫`); return; }
  save(); renderIntel(); renderAll();
  splash('情報入手', spot.name);
}

$('#placeSearchForm').onsubmit = async e => {
  e.preventDefault();
  const q = $('#placeSearch').value.trim(); if (!q) return;
  // 先找自己的情報庫（中文、日文名稱都比對）
  const keys = [...new Set([q, Services.toJapanese(q)].map(v => v.toLowerCase().replace(/\s+/g, '')))];
  const norm = v => (v || '').toLowerCase().replace(/\s+/g, '');
  // 名稱包含關鍵字，或關鍵字包含名稱（例如「一蘭之森糸島店」包含「一蘭の森」）
  const hit = (k, v) => { v = norm(v); return v && (v.includes(k) || (v.length >= 3 && k.includes(v))); };
  const found = allSpots().filter(s => keys.some(k => [s.name, s.ja, ...(s.alias || '').split(' ')].some(v => hit(k, v))))
    .map(s => ({ local: s.id, name: s.name, ja: s.ja, cat: s.cat, lat: s.lat, lng: s.lng, address: s.area }));
  intel = { title: `🔎「${q}」搜尋中…`, items: found };
  renderIntel();
  let remote = [], failed = '', aiNames = [];
  const apiKey = found.length ? '' : (localStorage.getItem(AI_KEY) || '');
  if (apiKey) { intel.title = `🔎「${q}」搜尋中…（找不到時會請 AI 翻成日文名稱）`; renderIntel(); }
  try { ({ items: remote, aiNames } = await Services.searchPlace(q, { apiKey })); } catch (err) { failed = err.message; }
  // 跟情報庫重複的地點不再列出
  remote = remote.filter(r => !allSpots().some(s => distKm(s, r) < 0.3 && (s.name === r.name || s.ja === r.name || distKm(s, r) < 0.08)));
  const items = found.concat(remote);
  const notes = [];
  if (failed) notes.push(`OpenStreetMap 搜尋失敗：${failed}`);
  if (aiNames.length) notes.push(`🤖 AI 翻成日文名稱：${aiNames.join('、')}`);
  if (!items.length && !failed && !apiKey && !localStorage.getItem(AI_KEY)) notes.push('💡 在設定填入 Claude API 金鑰後，搜不到時會自動請 AI 翻成日文正式名稱再找。');
  intel = { title: `🔎「${q}」${items.length} 筆結果`, items, q, note: notes.join('\n') };
  renderIntel(); drawMap();
  if (items.length) map.fitBounds(items.map(p => [p.lat, p.lng]), { padding: [60, 60], maxZoom: 14 });
};

function renderIntel() {
  if (!intel.title) { $('#intel').innerHTML = ''; return; }
  $('#intel').innerHTML = `<div class="intel-box">
    <div class="intel-head"><span>${esc(intel.title)}</span><button class="icon-btn" data-intel-clear title="清除">✕</button></div>
    ${intel.items.length ? intel.items.map((p, i) => `
      <div class="intel-item">
        <span class="dot" style="background:${(CATEGORIES[p.cat] || CATEGORIES.landmark).color}"></span>
        <div class="grow"><div>${esc(p.name)}${p.local ? ' <span class="lib-tag">情報庫</span>' : ''}</div>
          <div class="meta">${esc((CATEGORIES[p.cat] || CATEGORIES.landmark).label)}${p.ja && p.ja !== p.name ? ' · ' + esc(p.ja) : ''}${p.address ? ' · ' + esc(p.address.split(',').slice(0, 2).join(',')) : ''}</div></div>
        <button class="icon-btn" data-intel-go="${i}" title="在地圖上看">👁</button>
        ${p.local
          ? `<button class="btn small" data-intel-add="${i}" title="加入目前這天的行程">＋ Day ${local.activeDay + 1}</button>`
          : `<button class="btn small ghost" data-intel-add="${i}" title="只存進情報庫">＋ 庫</button><button class="btn small" data-intel-day="${i}" title="排進目前這天，並同時存進情報庫">＋ Day ${local.activeDay + 1}</button>`}
      </div>`).join('') : `<div class="empty">沒有找到結果。OpenStreetMap 只認日文名稱，可以試試日文名，或把地圖移到那一帶按 📡 掃描。<br>
        也可以 <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(intel.q || '')}" target="_blank" rel="noopener">在 Google 地圖查 ↗</a>，找到位置後用 📍 在地圖上點一下自己加。</div>`}
    ${intel.note ? `<div class="fineprint intel-note">${esc(intel.note)}</div>` : ''}
  </div>`;
}
$('#intel').onclick = e => {
  if (e.target.closest('[data-intel-clear]')) { intel = { title: '', items: [] }; renderIntel(); drawMap(); return; }
  const go = e.target.closest('[data-intel-go]');
  if (go) {
    const p = intel.items[+go.dataset.intelGo];
    if (p.local) { focusId = p.local; renderSpots(); drawMap(); }
    map.setView([p.lat, p.lng], Math.max(map.getZoom(), 15));
    return;
  }
  const add = e.target.closest('[data-intel-add]');
  if (add) { addIntel(+add.dataset.intelAdd); return; }
  const toDay = e.target.closest('[data-intel-day]');
  if (toDay) addIntel(+toDay.dataset.intelDay, true);
};

// ============ 情報庫清單 ============
const activeCats = new Set(Object.keys(CATEGORIES));
function filteredSpots() {
  const q = $('#spotSearch').value.trim().toLowerCase();
  const area = $('#areaFilter').value;
  return allSpots().filter(s => activeCats.has(s.cat) && (!area || s.area === area) &&
    (!q || [s.name, s.ja, s.desc, s.area].some(v => (v || '').toLowerCase().includes(q))));
}
$('#areaFilter').innerHTML = '<option value="">全部地區</option>' + AREAS.map(a => `<option>${a}</option>`).join('');
$('#areaFilter').onchange = () => {
  renderSpots(); drawMap();
  const list = filteredSpots();
  if (list.length) map.fitBounds(list.map(s => [s.lat, s.lng]), { padding: [40, 40], maxZoom: 13 });
};
function renderCatFilter() {
  $('#catFilter').innerHTML = Object.entries(CATEGORIES).map(([k, c]) =>
    `<button class="chip ${activeCats.has(k) ? 'on' : ''}" data-cat="${k}" style="color:${activeCats.has(k) ? c.color : ''}"><i class="dot" style="background:${c.color}"></i>${c.label}</button>`).join('');
}
$('#catFilter').onclick = e => {
  const b = e.target.closest('[data-cat]'); if (!b) return;
  const k = b.dataset.cat;
  activeCats.has(k) ? activeCats.delete(k) : activeCats.add(k);
  renderCatFilter(); renderSpots(); drawMap();
};
$('#spotSearch').oninput = () => { renderSpots(); drawMap(); };

function plannedDays(id) {
  return state.days.map((d, i) => d.stops.some(s => s.id === id) ? i + 1 : 0).filter(Boolean);
}

function renderSpots() {
  const list = filteredSpots();
  const dayN = local.activeDay + 1;
  $('#spotList').innerHTML = list.length ? list.map(s => {
    const c = CATEGORIES[s.cat] || CATEGORIES.landmark;
    const pd = plannedDays(s.id);
    const open = focusId === s.id;
    const heat = Math.min(5, Math.max(1, s.heat || 1));
    return `<div class="card ${open ? 'focus' : ''}" style="--c:${c.color}" data-id="${s.id}">
      <div class="title"><span>${esc(s.name)}</span><span class="stars">${'★'.repeat(heat)}${'☆'.repeat(5 - heat)}</span></div>
      <div class="meta"><span class="tag">${c.label}</span> ${esc(s.area || '')} · 約 ${s.stay} 分 · ${s.cost ? fmt(s.cost) + '/人' : '免費'}</div>
      ${open ? `<div class="desc">${esc(s.desc || '')}${s.ja ? `<div class="ja">🇯🇵 ${esc(s.ja)}</div>` : ''}</div>` : ''}
      <div class="actions">
        <button class="btn" data-act="add">＋ 加入 Day ${dayN}</button>
        ${pd.length ? `<span class="in-plan">✔ Day ${pd.join(', ')}</span>` : ''}
        ${open ? `<a class="icon-btn" href="${gmapLink(s)}" target="_blank" rel="noopener" title="在 Google 地圖開啟">🗺</a>` : ''}
        ${s.custom ? `<button class="icon-btn danger" data-act="del" title="刪除自訂地點">✕</button>` : ''}
      </div>
    </div>`;
  }).join('') : '<div class="empty">找不到符合的地點</div>';
}
$('#spotList').onclick = e => {
  if (e.target.closest('a')) return;
  const card = e.target.closest('.card'); if (!card) return;
  const id = card.dataset.id;
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'add') return addStop(id);
  if (act === 'del') {
    if (!confirm('刪除這個自訂地點？也會從行程中移除。')) return;
    state.customSpots = state.customSpots.filter(s => s.id !== id);
    state.days.forEach(d => { d.stops = d.stops.filter(s => s.id !== id); });
    save(); renderAll(); return;
  }
  focusSpot(id, true);
};

function focusSpot(id, pan) {
  focusId = id;
  const s = spotById(id);
  if (s && pan) map.setView([s.lat, s.lng], Math.max(map.getZoom(), 13));
  switchTab('spots');
  renderSpots(); drawMap();
  const card = document.querySelector(`#spotList .card[data-id="${id}"]`);
  if (card) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function addStop(id) {
  const day = activeDay();
  const s = spotById(id);
  if (day.stops.some(x => x.id === id)) { splash('重複任務', `${s.name} 已在 Day ${local.activeDay + 1}`); return; }
  day.stops.push({ id, stay: s.stay });
  save();
  splash('任務已接取', `${s.name} → Day ${local.activeDay + 1}`);
  renderAll();
}

// ============ 行程 ============
function schedule(day) {
  let t = toMin(day.start);
  let km = 0, cost = 0;
  const rows = [];
  day.stops.forEach((st, i) => {
    const s = spotById(st.id); if (!s) return;
    let leg = null, prev = null;
    if (i > 0) {
      prev = spotById(day.stops[i - 1].id);
      if (prev) { leg = travel(prev, s, st); t += leg.min; km += leg.km; }
    }
    rows.push({ st, s, prev, leg, arrive: t, leave: t + st.stay });
    t += st.stay; cost += s.cost || 0;
  });
  return { rows, end: t, km, cost };
}

function renderDays() {
  $('#dayTabs').innerHTML = state.days.map((d, i) =>
    `<button class="day-btn ${i === local.activeDay ? 'active' : ''}" data-day="${i}">DAY ${i + 1}${state.startDate ? `<small>${dayDate(i)}</small>` : ''}</button>`).join('') +
    '<button class="day-btn add" data-day="new" title="新增一天">＋</button>';
  $('#dayStart').value = activeDay().start;
  $('#dayTitle').value = activeDay().title || '';
  $('#tripStart').value = state.startDate || '';
}
$('#dayTabs').onclick = e => {
  const b = e.target.closest('[data-day]'); if (!b) return;
  if (b.dataset.day === 'new') {
    state.days.push({ start: '09:00', title: '', stops: [] });
    local.activeDay = state.days.length - 1;
    save();
  } else { local.activeDay = +b.dataset.day; saveLocal(); }
  renderAll(); fitView();
};
$('#dayStart').onchange = e => { if (e.target.value) { activeDay().start = e.target.value; save(); renderPlan(); } };
$('#dayTitle').onchange = e => { activeDay().title = e.target.value.trim().slice(0, 40); save(); };
$('#tripStart').onchange = e => { state.startDate = e.target.value; save(); renderPlan(); };
$('#delDay').onclick = () => {
  if (state.days.length === 1) {
    if (activeDay().stops.length && !confirm('清空這天的行程？')) return;
    activeDay().stops = []; activeDay().title = '';
  } else {
    if (!confirm(`確定刪除 Day ${local.activeDay + 1}？`)) return;
    state.days.splice(local.activeDay, 1);
    local.activeDay = Math.max(0, local.activeDay - 1);
  }
  save(); renderAll();
};
// 最近鄰居排序：固定第一站，其餘依距離貪婪排
$('#optimize').onclick = () => {
  const stops = activeDay().stops.filter(st => spotById(st.id));
  if (stops.length < 3) { splash('路線已最佳', '至少要 3 站才需要排序'); return; }
  const rest = stops.slice(1), out = [stops[0]];
  while (rest.length) {
    const cur = spotById(out[out.length - 1].id);
    let bi = 0, bd = Infinity;
    rest.forEach((st, i) => { const d = distKm(cur, spotById(st.id)); if (d < bd) { bd = d; bi = i; } });
    out.push(rest.splice(bi, 1)[0]);
  }
  activeDay().stops = out;
  save(); renderAll(); fitView();
  splash('路線規劃完成', 'GPS 已重新設定');
};

function renderPlan() {
  renderDays();
  const day = activeDay();
  const { rows, end, km, cost } = schedule(day);
  if (!rows.length) {
    $('#planList').innerHTML = '<div class="empty">今天還沒有任務。<br>到「情報」分頁加入景點，或讓 🤖 AI 幫你排。</div>';
  } else {
    $('#planList').innerHTML = rows.map((r, i) => {
      const c = CATEGORIES[r.s.cat] || CATEGORIES.landmark;
      return `${r.leg ? `<div class="leg"><button class="leg-mode ${r.leg.auto ? '' : 'set'}" data-leg="${i}" title="選擇交通方式">${r.leg.mode} ▾</button> ${r.leg.manual ? '✎ ' : '約 '}${r.leg.min} 分 · ${r.leg.km.toFixed(1)} km${r.leg.km > 400 ? ' <b class="warn">⚠ 距離異常，可能是九州以外的同名地點</b>' : ''} <a href="${gmapDir(r.prev, r.s, r.leg.tm)}" target="_blank" rel="noopener">導航 ↗</a></div>` : ''}
      <div class="stop" style="--c:${c.color}" data-i="${i}">
        <div class="handle" title="按住拖曳排序，拖到上方 DAY 可換天"><div class="num">${i + 1}</div><span class="grip">⋮⋮</span></div>
        <div>
          <div class="time">${fmtTime(r.arrive)} – ${fmtTime(r.leave)}</div>
          <div class="name">${esc(r.s.name)}</div>
          ${r.st.note ? `<div class="note">💬 ${esc(r.st.note)}</div>` : ''}
          <div class="sub">停留 <input type="number" min="5" step="5" value="${r.st.stay}" data-act="stay"> 分 · ${r.s.cost ? fmt(r.s.cost) + '/人' : '免費'}</div>
        </div>
        <div class="btns">
          <div><button class="icon-btn" data-act="up" title="上移">▲</button><button class="icon-btn" data-act="down" title="下移">▼</button><button class="icon-btn" data-act="move" title="移到其他天">⇄</button></div>
          <div><button class="icon-btn" data-act="pay" title="記一筆帳">💰</button><button class="icon-btn danger" data-act="rm" title="移除">✕</button></div>
        </div>
      </div>`;
    }).join('');
  }
  const n = state.members.length || 1;
  const sc = state.currency.settle;
  $('#planSummary').innerHTML = `
    <div>站數<br><b>${rows.length}</b></div>
    <div>預計結束<br><b>${rows.length ? fmtTime(end) : '--:--'}</b></div>
    <div>移動距離<br><b>${km.toFixed(1)} km</b></div>
    <div>預估花費<br><b>${fmt(cost)}</b>/人<br><small>全團 ${fmt(cost * n)} ≈ ${fmt(jpyTo(cost * n, sc), sc)}</small></div>`;
}
$('#planList').onclick = e => {
  const b = e.target.closest('[data-act]'); if (!b || b.dataset.act === 'stay') return;
  // 排程列表會略過已刪除的地點，這裡用 id 對回原始陣列
  const stops = activeDay().stops.filter(st => spotById(st.id));
  activeDay().stops = stops;
  const i = +b.closest('.stop').dataset.i;
  const act = b.dataset.act;
  if (act === 'up' && i > 0) [stops[i - 1], stops[i]] = [stops[i], stops[i - 1]];
  else if (act === 'down' && i < stops.length - 1) [stops[i + 1], stops[i]] = [stops[i], stops[i + 1]];
  else if (act === 'rm') stops.splice(i, 1);
  else if (act === 'move') { openMoveStop(i); return; }
  else if (act === 'pay') {
    const s = spotById(stops[i].id);
    switchTab('ledger');
    resetExpenseForm();
    $('#exTitle').value = `Day ${local.activeDay + 1} ${s.name}`;
    $('#exAmount').value = s.cost ? s.cost * state.members.length : '';
    $('#exCur').value = 'JPY';
    $('#exType').value = s.cat === 'food' ? 'food' : s.cat === 'shop' ? 'shopping' : 'ticket';
    updateSplitStatus();
    $('#exAmount').focus();
    return;
  } else return;
  save(); renderAll();
};
// ============ 拖曳排序（手機按住編號拖；滑鼠可拖整張卡片；拖到 DAY 分頁可換天）============
let drag = null;
$('#planList').addEventListener('pointerdown', e => {
  const card = e.target.closest('.stop'); if (!card || e.button > 0) return;
  const onHandle = e.target.closest('.handle');
  if (!onHandle && (e.pointerType !== 'mouse' || e.target.closest('button, input, a, select'))) return;
  e.preventDefault();
  drag = { card, from: +card.dataset.i, to: +card.dataset.i, day: null, x: e.clientX, y: e.clientY,
    sx: e.clientX, sy: e.clientY, started: false, offY: e.clientY - card.getBoundingClientRect().top };
  if (onHandle) beginDrag();
  window.addEventListener('pointermove', dragMove);
  window.addEventListener('pointerup', dragEnd);
  window.addEventListener('pointercancel', dragCancel);
});
function beginDrag() {
  const r = drag.card.getBoundingClientRect();
  const ghost = drag.card.cloneNode(true);
  ghost.classList.add('drag-ghost');
  Object.assign(ghost.style, { width: r.width + 'px', left: r.left + 'px', top: r.top + 'px' });
  document.body.appendChild(ghost);
  const line = document.createElement('div'); line.className = 'drop-line'; document.body.appendChild(line);
  drag.card.classList.add('drag-src');
  document.body.classList.add('dragging');
  Object.assign(drag, { ghost, line, started: true });
  if (navigator.vibrate) navigator.vibrate(15);
  const loop = () => {
    if (!drag || !drag.started) return;
    // 靠近畫面上下緣時自動捲動
    const edge = 80, h = window.innerHeight;
    const v = drag.y < edge ? -Math.ceil((edge - drag.y) / 6) : drag.y > h - edge ? Math.ceil((drag.y - h + edge) / 6) : 0;
    if (v) { $('#tab-plan').scrollTop += v; window.scrollBy(0, v); }
    dragTarget();
    drag.raf = requestAnimationFrame(loop);
  };
  drag.raf = requestAnimationFrame(loop);
}
function dragMove(e) {
  if (!drag) return;
  drag.x = e.clientX; drag.y = e.clientY;
  if (!drag.started) {
    if (Math.hypot(drag.x - drag.sx, drag.y - drag.sy) < 6) return;
    beginDrag();
  }
  e.preventDefault();
  drag.ghost.style.top = (drag.y - drag.offY) + 'px';
}
function dragTarget() {
  const { x, y, line } = drag;
  document.querySelectorAll('.day-btn.drop').forEach(b => b.classList.remove('drop'));
  const dayBtn = document.elementFromPoint(x, y)?.closest('.day-btn[data-day]');
  if (dayBtn && +dayBtn.dataset.day !== local.activeDay) {
    drag.day = +dayBtn.dataset.day; dayBtn.classList.add('drop'); line.style.display = 'none'; return;
  }
  drag.day = null;
  const cards = [...$('#planList').querySelectorAll('.stop')];
  let k = cards.findIndex(c => { const r = c.getBoundingClientRect(); return y < r.top + r.height / 2; });
  if (k < 0) k = cards.length;
  drag.to = k > drag.from ? k - 1 : k;
  if (drag.to === drag.from) { line.style.display = 'none'; return; }
  const lr = $('#planList').getBoundingClientRect();
  const ly = k < cards.length ? cards[k].getBoundingClientRect().top - 5 : cards[cards.length - 1].getBoundingClientRect().bottom + 3;
  Object.assign(line.style, { display: 'block', left: lr.left + 'px', width: lr.width + 'px', top: ly + 'px' });
}
function dragCleanup() {
  window.removeEventListener('pointermove', dragMove);
  window.removeEventListener('pointerup', dragEnd);
  window.removeEventListener('pointercancel', dragCancel);
  if (drag && drag.started) {
    cancelAnimationFrame(drag.raf);
    drag.ghost.remove(); drag.line.remove();
    drag.card.classList.remove('drag-src');
    document.body.classList.remove('dragging');
    document.querySelectorAll('.day-btn.drop').forEach(b => b.classList.remove('drop'));
  }
  const d = drag; drag = null; return d;
}
function dragCancel() { dragCleanup(); }
function dragEnd() {
  const d = dragCleanup(); if (!d || !d.started) return;
  const stops = activeDay().stops.filter(st => spotById(st.id));
  activeDay().stops = stops;
  const st = stops[d.from]; if (!st) return;
  if (d.day !== null) {
    const target = state.days[d.day];
    const s = spotById(st.id);
    if (target.stops.some(x => x.id === st.id)) { toast(`Day ${d.day + 1} 已經有「${s.name}」了`); return; }
    stops.splice(d.from, 1); target.stops.push(st);
    save(); renderAll();
    splash('任務轉移', `${s.name} → Day ${d.day + 1}`);
    return;
  }
  if (d.to === d.from) return;
  stops.splice(d.from, 1); stops.splice(d.to, 0, st);
  save(); renderAll();
}

$('#planList').addEventListener('click', e => {
  const b = e.target.closest('[data-leg]'); if (b) openLeg(+b.dataset.leg);
});
function openLeg(i) {
  const stops = activeDay().stops.filter(st => spotById(st.id));
  activeDay().stops = stops;
  const st = stops[i], prev = spotById(stops[i - 1].id), s = spotById(st.id);
  const km = distKm(prev, s);
  const cur = travel(prev, s, st);
  let pick = MODES[st.mode] ? st.mode : 'auto';
  openModal(`<h2>🚦 交通方式</h2>
    <p class="fineprint">${esc(prev.name)} → ${esc(s.name)} · 直線約 ${km.toFixed(1)} km</p>
    <div class="mode-grid">
      <button class="mode-btn" data-mode="auto">🤖 自動<small>${MODES[autoMode(km, prev, s)].label.replace(/^\S+ /, '')} · ${MODES[autoMode(km, prev, s)].est(km)} 分</small></button>
      ${Object.entries(MODES).map(([k, m]) => `<button class="mode-btn" data-mode="${k}">${m.label}<small>估 ${m.est(km)} 分</small></button>`).join('')}
    </div>
    <label>實際時間（分鐘，空白＝用估計值）
      <input type="number" id="legMin" min="1" step="1" inputmode="numeric" placeholder="例如查完 Google 地圖填 35" value="${cur.manual ? cur.min : ''}"></label>
    <label class="check"><input type="checkbox" id="legAll"> 這天所有路段都用這個交通方式</label>
    <div class="row end"><button class="btn ghost" data-close>取消</button><button class="btn" id="legSave">確定</button></div>`, body => {
    const mark = () => body.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === pick));
    mark();
    body.querySelector('.mode-grid').onclick = e => { const b = e.target.closest('[data-mode]'); if (b) { pick = b.dataset.mode; mark(); } };
    body.querySelector('#legSave').onclick = () => {
      const apply = x => { if (pick === 'auto') delete x.mode; else x.mode = pick; };
      if (body.querySelector('#legAll').checked) stops.slice(1).forEach(apply); else apply(st);
      const v = parseInt(body.querySelector('#legMin').value, 10);
      if (v > 0) st.min = { from: prev.id, v }; else delete st.min;
      closeModal(); save(); renderAll();
    };
  });
}

function openMoveStop(i) {
  const from = local.activeDay;
  const st = activeDay().stops[i]; const s = spotById(st.id);
  const label = (d, k) => `Day ${k + 1}${dayDate(k) ? ' · ' + dayDate(k) : ''}${d.title ? ' · ' + d.title : ''}`;
  openModal(`<h2>⇄ 移動「${esc(s.name)}」</h2>
    <p class="fineprint">移到哪一天？（會排在那天的最後，可以再用 ▲▼ 調整順序）</p>
    <div class="move-days">${state.days.map((d, k) => `
      <button class="btn ${k === from ? 'ghost' : ''}" data-to="${k}" ${k === from ? 'disabled' : ''}>
        ${esc(label(d, k))}<small>${k === from ? '目前這天' : `${d.stops.length} 站`}</small></button>`).join('')}
      <button class="btn ghost" data-to="new">＋ 新增一天並移過去</button>
    </div>
    <label class="check"><input type="checkbox" id="moveFollow"> 移動後切換到那一天</label>
    <div class="row end"><button class="btn ghost" data-close>取消</button></div>`, body => {
    body.querySelectorAll('[data-to]').forEach(b => b.onclick = () => {
      let to = b.dataset.to;
      if (to === 'new') { state.days.push({ start: '09:00', title: '', stops: [] }); to = state.days.length - 1; } else to = +to;
      const target = state.days[to];
      if (target.stops.some(x => x.id === st.id)) { toast(`Day ${to + 1} 已經有「${s.name}」了`); return; }
      state.days[from].stops.splice(state.days[from].stops.indexOf(st), 1);
      target.stops.push(st);
      if (body.querySelector('#moveFollow').checked) local.activeDay = to;
      closeModal(); save(); renderAll();
      splash('任務轉移', `${s.name} → Day ${to + 1}`);
    });
  });
}
$('#planList').onchange = e => {
  if (e.target.dataset.act !== 'stay') return;
  const stops = activeDay().stops.filter(st => spotById(st.id));
  activeDay().stops = stops;
  const i = +e.target.closest('.stop').dataset.i;
  stops[i].stay = Math.max(5, parseInt(e.target.value, 10) || 5);
  save(); renderPlan(); renderHud();
};

// ============ 帳本 / 分帳 / 多幣別 ============
// 分帳方式：equal 均分（among）、shares 按份數（parts 為權重）、exact 指定金額（parts 為該幣別金額）
// 「已轉帳」也記成一筆 type: 'settle'：payer = 轉出的人，among = [收款的人]，金額以日圓保存
const isSettle = ex => ex.type === 'settle';
const spendings = () => state.expenses.filter(ex => !isSettle(ex));
const roundCur = (v, cur) => { const d = CURRENCIES[cur].digits; return Math.round(v * 10 ** d) / 10 ** d; };
let among = new Set(state.members);
let splitMode = 'equal';
let parts = {};       // 表單中每位成員的份數或金額（字串）
let editingId = null;
let lastTransfers = [];

$('#exCur').innerHTML = Object.entries(CURRENCIES).map(([k, c]) => `<option value="${k}">${k} ${c.label}</option>`).join('');
$('#settleCur').innerHTML = Object.entries(CURRENCIES).filter(([k]) => k !== 'JPY').map(([k, c]) => `<option value="${k}">${k} ${c.label}</option>`).join('');
$('#exType').innerHTML = Object.entries(EXPENSE_TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');

function renderMembers() {
  $('#members').innerHTML = state.members.map(m =>
    `<span class="chip on" style="color:#fff">${esc(m)} <span class="x" data-rm="${esc(m)}" title="移除">✕</span></span>`).join('');
  const payer = $('#exPayer').value;
  $('#exPayer').innerHTML = state.members.map(m => `<option ${m === payer ? 'selected' : ''}>${esc(m)}</option>`).join('');
  among = new Set([...among].filter(m => state.members.includes(m)));
  if (!among.size && !editingId) among = new Set(state.members);
  renderSplit();
}

const SPLIT_HINT = { equal: '分給：', shares: '每人份數（0 = 不分攤，例如喝酒的 2 份、不喝的 1 份）：', exact: '每人應付金額：' };
function renderSplit() {
  document.querySelectorAll('#exSplitMode [data-split]').forEach(b => b.classList.toggle('on', b.dataset.split === splitMode));
  $('#exSplitHint').textContent = SPLIT_HINT[splitMode];
  $('#exAmong').hidden = splitMode !== 'equal';
  $('#exParts').hidden = splitMode === 'equal';
  $('#exAmong').innerHTML = state.members.map(m =>
    `<button type="button" class="chip ${among.has(m) ? 'on' : ''}" style="color:${among.has(m) ? 'var(--money)' : ''}" data-m="${esc(m)}">${among.has(m) ? '✔ ' : ''}${esc(m)}</button>`).join('');
  if (splitMode !== 'equal') {
    const def = splitMode === 'shares' ? '1' : '';
    $('#exParts').innerHTML = state.members.map(m => `
      <label class="part-row"><span>${esc(m)}</span>
        <input type="number" min="0" step="${splitMode === 'shares' ? '0.5' : 'any'}" inputmode="decimal" data-part="${esc(m)}" value="${esc(parts[m] ?? def)}" placeholder="0">
        <small data-calc="${esc(m)}"></small></label>`).join('');
  }
  updateSplitStatus();
}

// 依表單內容算出每人應付（該幣別），順便檢查
function formShares() {
  const amount = parseFloat($('#exAmount').value) || 0;
  const cur = $('#exCur').value;
  if (splitMode === 'equal') {
    const list = state.members.filter(m => among.has(m));
    return { amount, cur, list: list.map(m => ({ m, v: list.length ? amount / list.length : 0 })) };
  }
  const def = splitMode === 'shares' ? 1 : 0;
  const raw = state.members.map(m => ({ m, v: parseFloat(parts[m] ?? def) || 0 })).filter(p => p.v > 0);
  if (splitMode === 'shares') {
    const w = raw.reduce((a, p) => a + p.v, 0);
    return { amount, cur, raw, list: raw.map(p => ({ m: p.m, v: w ? amount * p.v / w : 0 })) };
  }
  return { amount, cur, raw, list: raw, sum: raw.reduce((a, p) => a + p.v, 0) };
}

function updateSplitStatus() {
  const f = formShares();
  const el = $('#exSplitStatus');
  document.querySelectorAll('#exParts [data-calc]').forEach(s => {
    const p = f.list.find(x => x.m === s.dataset.calc);
    s.textContent = splitMode === 'shares' && p && f.amount ? '= ' + fmt(p.v, f.cur) : '';
  });
  if (!f.amount) { el.innerHTML = ''; el.className = 'split-status'; return; }
  if (splitMode === 'exact') {
    const diff = roundCur(f.amount - f.sum, f.cur);
    const blanks = state.members.filter(m => !(parseFloat(parts[m]) > 0));
    if (diff === 0) { el.className = 'split-status ok'; el.textContent = '✔ 金額相符'; }
    else if (diff > 0) {
      el.className = 'split-status err';
      el.innerHTML = `還差 ${fmt(diff, f.cur)} ${blanks.length ? `<button type="button" class="btn small" data-fill>平均分給沒填的 ${blanks.length} 人</button>` : ''}`;
    } else { el.className = 'split-status err'; el.textContent = `超出 ${fmt(-diff, f.cur)}`; }
    return;
  }
  el.className = 'split-status';
  el.textContent = f.list.length
    ? (splitMode === 'equal' ? `${f.list.length} 人均分，每人 ${fmt(f.amount / f.list.length, f.cur)}` : `共 ${f.list.length} 人分攤`)
    : '';
}

$('#exSplitMode').onclick = e => {
  const b = e.target.closest('[data-split]'); if (!b) return;
  splitMode = b.dataset.split; parts = {};
  renderSplit();
};
$('#exParts').oninput = e => {
  const m = e.target.dataset.part; if (m == null) return;
  parts[m] = e.target.value;
  updateSplitStatus();
};
$('#exAmount').oninput = updateSplitStatus;
$('#exCur').addEventListener('change', updateSplitStatus);
$('#exSplitStatus').onclick = e => {
  if (!e.target.closest('[data-fill]')) return;
  const f = formShares();
  const blanks = state.members.filter(m => !(parseFloat(parts[m]) > 0));
  let left = roundCur(f.amount - f.sum, f.cur);
  blanks.forEach((m, i) => {
    const v = i === blanks.length - 1 ? left : roundCur(left / (blanks.length - i), f.cur);
    parts[m] = String(v); left = roundCur(left - v, f.cur);
  });
  renderSplit();
};

$('#members').onclick = e => {
  const x = e.target.closest('[data-rm]'); if (!x) return;
  const m = x.dataset.rm;
  if (state.expenses.some(ex => ex.payer === m || ex.among.includes(m))) { toast(`${m} 還有帳目，不能移除`, true); return; }
  state.members = state.members.filter(v => v !== m);
  save(); renderAll();
};
$('#addMember').onclick = () => {
  const v = $('#newMember').value.trim().slice(0, 12);
  if (!v || state.members.includes(v)) return;
  state.members.push(v); among.add(v);
  $('#newMember').value = '';
  save(); renderAll();
};
$('#newMember').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('#addMember').click(); } };
$('#exAmong').onclick = e => {
  const b = e.target.closest('[data-m]'); if (!b) return;
  const m = b.dataset.m;
  among.has(m) ? among.delete(m) : among.add(m);
  renderSplit();
};

function resetExpenseForm() {
  editingId = null;
  $('#exTitle').value = ''; $('#exAmount').value = '';
  splitMode = 'equal'; parts = {}; among = new Set(state.members);
  $('#exHeading').textContent = '記一筆';
  $('#exSubmit').textContent = '💵 入帳';
  $('#exCancel').hidden = true;
  renderSplit();
}
$('#exCancel').onclick = resetExpenseForm;

function startEdit(id) {
  const ex = state.expenses.find(x => x.id === id); if (!ex) return;
  editingId = id;
  $('#exTitle').value = ex.title; $('#exAmount').value = ex.amount;
  $('#exCur').value = ex.cur; $('#exType').value = ex.type; $('#exPayer').value = ex.payer;
  splitMode = ex.split || 'equal';
  among = new Set(ex.among);
  parts = Object.fromEntries((ex.parts || []).map(p => [p.m, String(p.v)]));
  if (splitMode === 'shares') state.members.forEach(m => { if (!(m in parts)) parts[m] = '0'; });
  $('#exHeading').textContent = '編輯帳目';
  $('#exSubmit').textContent = '💾 更新';
  $('#exCancel').hidden = false;
  renderSplit();
  $('#exHeading').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

$('#expenseForm').onsubmit = e => {
  e.preventDefault();
  const cur = $('#exCur').value;
  const amount = roundCur(parseFloat($('#exAmount').value), cur);
  const title = $('#exTitle').value.trim();
  if (!title || !(amount > 0)) return;
  if (!state.members.length) { toast('請先新增成員', true); return; }
  const f = formShares();
  if (!f.list.length) { toast(splitMode === 'equal' ? '至少選一個人分攤' : '至少要有一個人的份數或金額大於 0', true); return; }
  if (splitMode === 'exact' && roundCur(f.sum, cur) !== amount) {
    toast(`指定金額加總 ${fmt(f.sum, cur)}，跟總額 ${fmt(amount, cur)} 不同`, true); return;
  }
  const split = splitMode === 'equal'
    ? { split: 'equal', among: f.list.map(p => p.m), parts: null }
    : { split: splitMode, among: f.raw.map(p => p.m), parts: f.raw.map(p => ({ m: p.m, v: splitMode === 'exact' ? roundCur(p.v, cur) : p.v })) };
  const payer = $('#exPayer').value;
  const data = Object.assign({ title: title.slice(0, 40), amount, cur, type: $('#exType').value, payer }, split);
  if (editingId) {
    const ex = state.expenses.find(x => x.id === editingId);
    if (ex) {
      if (ex.cur !== cur) data.rate = rate(cur);
      Object.assign(ex, data);
      if (!ex.parts) delete ex.parts;
    }
    resetExpenseForm(); save(); renderAll();
    toast('帳目已更新');
    return;
  }
  const rec = Object.assign({ id: uid(), rate: rate(cur), day: local.activeDay + 1, ts: Date.now() }, data);
  if (!rec.parts) delete rec.parts;
  state.expenses.unshift(rec);
  resetExpenseForm(); save(); renderAll();
  splash('+' + fmt(amount, cur), `${payer} 付了「${title}」`);
  const el = $('#hudMoney'); el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
};
$('#expenseList').onclick = e => {
  const ed = e.target.closest('[data-edit]');
  if (ed) { startEdit(ed.dataset.edit); return; }
  const b = e.target.closest('[data-del]'); if (!b) return;
  const ex = state.expenses.find(x => x.id === b.dataset.del);
  if (!confirm(ex && isSettle(ex) ? '取消這筆轉帳紀錄？' : '刪除這筆帳？')) return;
  state.expenses = state.expenses.filter(x => x.id !== b.dataset.del);
  if (editingId === b.dataset.del) resetExpenseForm();
  save(); renderAll();
};
$('#settle').onclick = e => {
  const b = e.target.closest('[data-paid]'); if (!b) return;
  const t = lastTransfers[+b.dataset.paid]; if (!t) return;
  const sc = state.currency.settle;
  const shown = roundCur(jpyTo(t.amt, sc), sc);
  if (!confirm(`確認 ${t.from} 已經轉 ${fmt(shown, sc)} 給 ${t.to}？`)) return;
  state.expenses.unshift({ id: uid(), type: 'settle', title: `${t.from} ➜ ${t.to}`, amount: Math.round(t.amt * 100) / 100, cur: 'JPY', rate: 1,
    payer: t.from, among: [t.to], split: 'equal', shown: { amount: shown, cur: sc }, ts: Date.now() });
  save(); renderAll();
  splash('債務清償', `${t.from} ➜ ${t.to} ${fmt(shown, sc)}`);
};

$('#settleCur').onchange = e => { state.currency.settle = e.target.value; save(); renderAll(); };
$('#rateInput').onchange = e => {
  const v = parseFloat(e.target.value);
  if (!(v > 0)) { renderLedger(); return; }
  state.currency.rates[state.currency.settle] = v;
  state.currency.updated = Date.now();
  state.currency.manual = true;
  save(); renderAll();
};
async function refreshRates(silent) {
  try {
    const { rates, updated } = await Services.fetchRates();
    Object.assign(state.currency.rates, rates);
    state.currency.updated = updated; state.currency.manual = false;
    save(); renderAll();
    if (!silent) toast('匯率已更新');
  } catch (e) { if (!silent) toast(e.message, true); }
}
$('#refreshRates').onclick = () => refreshRates(false);

// 每人應分攤的日圓（依入帳時匯率換算）
function owedJPY(ex) {
  const jpy = exToJPY(ex);
  const ps = ex.parts && ex.parts.length ? ex.parts : null;
  if (ex.split === 'shares' && ps) {
    const w = ps.reduce((a, p) => a + p.v, 0) || 1;
    return ps.map(p => [p.m, jpy * p.v / w]);
  }
  if (ex.split === 'exact' && ps) {
    const sum = ps.reduce((a, p) => a + p.v, 0) || 1;
    return ps.map(p => [p.m, jpy * p.v / sum]);
  }
  const n = ex.among.length || 1;
  return ex.among.map(m => [m, jpy / n]);
}
function balances() {
  const bal = Object.fromEntries(state.members.map(m => [m, 0]));
  state.expenses.forEach(ex => {
    bal[ex.payer] = (bal[ex.payer] || 0) + exToJPY(ex);
    owedJPY(ex).forEach(([m, v]) => { bal[m] = (bal[m] || 0) - v; });
  });
  return bal;
}
// 最少轉帳次數（貪婪：欠最多的付給被欠最多的）
function settleUp(bal) {
  const debt = [], cred = [];
  Object.entries(bal).forEach(([m, v]) => {
    if (v < -1) debt.push({ m, v: -v }); else if (v > 1) cred.push({ m, v });
  });
  debt.sort((a, b) => b.v - a.v); cred.sort((a, b) => b.v - a.v);
  const out = [];
  let i = 0, j = 0;
  while (i < debt.length && j < cred.length) {
    const x = Math.min(debt[i].v, cred[j].v);
    out.push({ from: debt[i].m, to: cred[j].m, amt: x });
    debt[i].v -= x; cred[j].v -= x;
    if (debt[i].v < 1) i++;
    if (cred[j].v < 1) j++;
  }
  return out;
}
function splitDesc(ex) {
  if (ex.split === 'shares' && ex.parts) return '按份數：' + ex.parts.map(p => `${p.m}×${p.v}`).join('、');
  if (ex.split === 'exact' && ex.parts) return '指定：' + ex.parts.map(p => `${p.m} ${fmt(p.v, ex.cur)}`).join('、');
  const n = ex.among.length || 1;
  return `${n} 人均分，每人 ${fmt(ex.amount / n, ex.cur)}`;
}

function renderLedger() {
  renderMembers();
  const sc = state.currency.settle;
  $('#settleCur').value = sc;
  $('#rateInput').value = +rate(sc).toPrecision(4);
  const up = state.currency.updated;
  $('#rateInfo').textContent = up
    ? `${state.currency.manual ? '手動設定' : '網路匯率'} · ${new Date(up).toLocaleString('zh-TW', { dateStyle: 'short', timeStyle: 'short' })}。新入帳用目前匯率，舊帳維持入帳時的匯率。`
    : '目前是預設匯率，按 ↻ 抓最新匯率，或直接修改數字。';

  const bal = balances();
  const two = jpy => `${fmt(Math.abs(jpy))} <small>≈ ${fmt(Math.abs(jpyTo(jpy, sc)), sc)}</small>`;
  $('#balances').innerHTML = Object.entries(bal).map(([m, v]) =>
    `<div class="bal"><span>${esc(m)}</span><span class="${v > 1 ? 'pos' : v < -1 ? 'neg' : ''}">${v > 1 ? '應收 ' : v < -1 ? '應付 ' : ''}${two(v)}</span></div>`).join('');
  lastTransfers = settleUp(bal);
  $('#settle').innerHTML = lastTransfers.length
    ? lastTransfers.map((t, i) => `<div class="transfer"><span>${esc(t.from)} ➜ ${esc(t.to)}　<b>${fmt(jpyTo(t.amt, sc), sc)}</b> <small>（${fmt(t.amt)}）</small></span>
        <button class="btn small green" data-paid="${i}" title="記錄這筆轉帳已完成">✔ 已轉帳</button></div>`).join('')
    : `<div class="transfer">${spendings().length ? '帳目已平，沒人欠錢 👍' : '還沒有帳目'}</div>`;

  const byType = {};
  let total = 0;
  spendings().forEach(ex => { const j = exToJPY(ex); byType[ex.type] = (byType[ex.type] || 0) + j; total += j; });
  $('#byType').innerHTML = total ? Object.entries(byType).sort((a, b) => b[1] - a[1]).map(([k, v]) => `
    <div class="type-row"><span>${EXPENSE_TYPES[k] || k}</span><div class="bar"><i style="width:${(v / total * 100).toFixed(1)}%"></i></div><span>${fmt(v)}</span></div>`).join('')
    : '<div class="empty">還沒有任何花費</div>';

  $('#expenseList').innerHTML = state.expenses.map(ex => isSettle(ex) ? `
    <div class="ex-item settled">
      <div><div>💸 ${esc(ex.title)} 已轉帳</div><div class="meta">${new Date(ex.ts).toLocaleString('zh-TW', { dateStyle: 'short', timeStyle: 'short' })} · ${fmt(ex.amount)}</div></div>
      <div class="ex-right"><span class="amt">${ex.shown ? fmt(ex.shown.amount, ex.shown.cur) : fmt(ex.amount)}</span><button class="icon-btn danger" data-del="${ex.id}" title="取消這筆轉帳">✕</button></div>
    </div>` : `
    <div class="ex-item ${ex.id === editingId ? 'editing' : ''}">
      <div><div>${esc((EXPENSE_TYPES[ex.type] || '').split(' ')[0])} ${esc(ex.title)}</div>
        <div class="meta">${ex.day ? `Day ${ex.day} · ` : ''}${esc(ex.payer)} 付 · ${esc(splitDesc(ex))}${ex.cur !== 'JPY' ? ` · ≈ ${fmt(exToJPY(ex))}` : ''}</div></div>
      <div class="ex-right"><span class="amt">${fmt(ex.amount, ex.cur)}</span>
        <button class="icon-btn" data-edit="${ex.id}" title="編輯">✎</button><button class="icon-btn danger" data-del="${ex.id}" title="刪除">✕</button></div>
    </div>`).join('') || '<div class="empty">還沒有任何花費</div>';
}

// ============ 分享（LINE / 其他 App / 複製） ============
const KEYCAP = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];
function dayLabel(i) {
  if (!state.startDate) return '';
  const d = new Date(state.startDate + 'T00:00:00');
  d.setDate(d.getDate() + i);
  return `${d.getMonth() + 1}/${d.getDate()}（${'日一二三四五六'[d.getDay()]}）`;
}
const pageUrl = () => /^https?:/.test(location.href) ? location.href.split('#')[0] : '';
function dayText(i, withLinks) {
  const d = state.days[i];
  const { rows, end, cost } = schedule(d);
  const lines = [`📅 Day ${i + 1}${dayLabel(i) ? ' ' + dayLabel(i) : ''}${d.title ? '｜' + d.title : ''}`];
  if (!rows.length) lines.push('（還沒有安排）');
  rows.forEach((r, k) => {
    if (r.leg) lines.push(`　⬇ ${r.leg.mode} 約 ${r.leg.min} 分`);
    lines.push(`${KEYCAP[k] || (k + 1) + '.'} ${fmtTime(r.arrive)}–${fmtTime(r.leave)} ${r.s.name}${r.s.ja && r.s.ja !== r.s.name ? `（${r.s.ja}）` : ''}`);
    if (r.st.note) lines.push(`　💬 ${r.st.note}`);
    if (withLinks) lines.push(`　📍 ${gmapLink(r.s)}`);
  });
  if (rows.length) lines.push(`🏁 約 ${fmtTime(end)} 結束 · 預估 ${fmt(cost)}/人`);
  return lines.join('\n');
}
function tripText(withLinks) {
  const n = state.days.length;
  const range = state.startDate ? ` · ${dayLabel(0)}${n > 1 ? ' ~ ' + dayLabel(n - 1) : ''}` : '';
  const head = `🗾 ${state.title || '九州'}｜${n} 天行程${range}`;
  const url = pageUrl();
  return [head, ...state.days.map((_, i) => dayText(i, withLinks)), url ? `📲 一起編輯：${url}` : ''].filter(Boolean).join('\n\n');
}
function ledgerText(withDetail) {
  const sc = state.currency.settle;
  const sp = spendings();
  const total = sp.reduce((a, ex) => a + exToJPY(ex), 0);
  const bal = balances();
  const paid = {};
  sp.forEach(ex => { paid[ex.payer] = (paid[ex.payer] || 0) + exToJPY(ex); });
  const today = new Date();
  const lines = [`💰 ${state.title || '九州'} 帳本結算（${today.getFullYear()}/${today.getMonth() + 1}/${today.getDate()}）`,
    `總花費 ${fmt(total)} ≈ ${fmt(jpyTo(total, sc), sc)}（${state.members.length} 人）`, '', '👤 每人狀況'];
  Object.entries(bal).forEach(([m, v]) => {
    const st = v > 1 ? `應收 ${fmt(jpyTo(v, sc), sc)}` : v < -1 ? `應付 ${fmt(jpyTo(-v, sc), sc)}` : '已平';
    lines.push(`・${m}：付了 ${fmt(paid[m] || 0)}，${st}`);
  });
  lines.push('', '🔁 轉帳方式');
  const tr = settleUp(bal);
  if (tr.length) tr.forEach(t => lines.push(`・${t.from} ➜ ${t.to}　${fmt(jpyTo(t.amt, sc), sc)}`));
  else lines.push(sp.length ? '帳目已平，沒人欠錢 👍' : '還沒有帳目');
  const done = state.expenses.filter(isSettle);
  if (done.length) {
    lines.push('', '✅ 已轉帳');
    done.forEach(ex => lines.push(`・${ex.title}　${ex.shown ? fmt(ex.shown.amount, ex.shown.cur) : fmt(ex.amount)}`));
  }
  if (withDetail && sp.length) {
    lines.push('', '📋 明細');
    sp.slice().reverse().forEach(ex => lines.push(`・${ex.title} ${fmt(ex.amount, ex.cur)}（${ex.payer} 付，${splitDesc(ex)}）`));
  }
  lines.push('', `※ 以 1 日圓 = ${+rate(sc).toPrecision(4)} ${sc} 換算`);
  return lines.join('\n');
}
function openShare(title, make, optLabel, optDefault) {
  openModal(`<h2>📤 ${esc(title)}</h2>
    ${optLabel ? `<label class="check"><input type="checkbox" id="shOpt" ${optDefault ? 'checked' : ''}> ${esc(optLabel)}</label>` : ''}
    <textarea id="shText" rows="14"></textarea>
    <p class="fineprint">可以先修改文字再分享。在手機上按「LINE」會打開 LINE 選擇聊天室；在電腦上則會開啟 LINE 的分享頁面。</p>
    <div class="row end">
      <button class="btn ghost" data-close>關閉</button>
      <button class="btn ghost" id="shCopy">複製</button>
      ${navigator.share ? '<button class="btn ghost" id="shNative">其他 App</button>' : ''}
      <a class="btn line-btn" id="shLine" target="_blank" rel="noopener">LINE</a>
    </div>`, body => {
    const ta = body.querySelector('#shText');
    const opt = body.querySelector('#shOpt');
    const syncLink = () => { body.querySelector('#shLine').href = 'https://line.me/R/share?text=' + encodeURIComponent(ta.value); };
    const refresh = () => { ta.value = make(opt ? opt.checked : false); syncLink(); };
    ta.oninput = syncLink;
    if (opt) opt.onchange = refresh;
    refresh();
    body.querySelector('#shCopy').onclick = async () => {
      try { await navigator.clipboard.writeText(ta.value); toast('已複製，貼到 LINE 就可以了'); }
      catch (e) { ta.select(); document.execCommand('copy'); toast('已複製'); }
    };
    const nat = body.querySelector('#shNative');
    if (nat) nat.onclick = () => navigator.share({ text: ta.value }).catch(() => {});
  });
}
$('#shareDay').onclick = () => openShare(`分享 Day ${local.activeDay + 1} 行程`, links => dayText(local.activeDay, links) + (pageUrl() ? `\n\n📲 ${pageUrl()}` : ''), '附上每個景點的地圖連結', true);
$('#shareTrip').onclick = () => openShare('分享全部行程', tripText, '附上每個景點的地圖連結', false);
$('#shareLedger').onclick = () => openShare('分享結算', ledgerText, '附上每筆明細', true);

// ============ HUD ============
function renderHud() {
  const spent = spendings().reduce((a, b) => a + exToJPY(b), 0);
  const est = state.days.reduce((a, d) => a + schedule(d).cost, 0);
  const sc = state.currency.settle;
  $('#hudMoney').textContent = fmt(spent);
  $('#hudSub').textContent = `≈ ${fmt(jpyTo(spent, sc), sc)} 已花費 · 行程預估 ${fmt(est)}/人`;
  const total = state.days.reduce((a, d) => a + d.stops.length, 0);
  const lvl = Math.min(5, Math.ceil(total / state.days.length));
  $('#wanted').innerHTML = [1, 2, 3, 4, 5].map(i => `<span class="${i <= lvl ? 'on' : 'off'}">★</span>`).join('');
  $('#tripTitle').textContent = state.title || '九州';
  document.title = `NEON TRIP · ${state.title || '九州'}`;
}

// ============ AI 推薦 ============
$('#openAi').onclick = () => {
  if (!localStorage.getItem(AI_KEY)) {
    openModal(`<h2>🤖 AI 排行程</h2>
      <p>AI 推薦會用你自己的 Claude API 金鑰，從這個瀏覽器直接呼叫 Claude。</p>
      <p class="fineprint">金鑰只存在這台裝置，不會同步給旅伴，也不會包含在匯出檔中。可以到 Claude Console（platform.claude.com）建立金鑰。</p>
      <form id="keyForm" class="form">
        <label>API 金鑰 <input id="keyInput" type="password" autocomplete="off" placeholder="sk-ant-..." required></label>
        <div class="row end"><button type="button" class="btn ghost" data-close>取消</button><button class="btn" type="submit">儲存並繼續</button></div>
      </form>`, body => {
      body.querySelector('#keyForm').onsubmit = e => {
        e.preventDefault();
        localStorage.setItem(AI_KEY, body.querySelector('#keyInput').value.trim());
        $('#openAi').click();
      };
    });
    return;
  }
  const month = state.startDate ? `${new Date(state.startDate + 'T00:00:00').getMonth() + 1} 月` : '';
  openModal(`<h2>🤖 AI 排行程</h2>
    <form id="aiForm" class="form">
      <div class="row">
        <label>天數 <input id="aiDays" type="number" min="1" max="10" value="${Math.max(3, state.days.length)}"></label>
        <label>起點 <select id="aiStart">${AREAS.map(a => `<option>${a}</option>`).join('')}</select></label>
      </div>
      <div class="row">
        <label>節奏 <select id="aiPace"><option>輕鬆</option><option selected>一般</option><option>緊湊</option></select></label>
        <label>月份 <input id="aiMonth" value="${esc(month)}" placeholder="例：4 月"></label>
      </div>
      <label>偏好 <textarea id="aiPrefs" rows="3" placeholder="例：想泡溫泉、吃拉麵和燒肉，有租車，不想太早起"></textarea></label>
      <label>套用方式 <select id="aiMode"><option value="replace">取代目前全部行程</option><option value="append">接在目前行程後面</option></select></label>
      <div class="row end"><button type="button" class="btn ghost" id="aiForget">清除金鑰</button><button type="button" class="btn ghost" data-close>取消</button><button class="btn" type="submit">開始規劃</button></div>
    </form>`, body => {
    body.querySelector('#aiForget').onclick = () => { localStorage.removeItem(AI_KEY); closeModal(); toast('已清除 API 金鑰'); };
    body.querySelector('#aiForm').onsubmit = async e => {
      e.preventDefault();
      const mode = body.querySelector('#aiMode').value;
      const req = {
        apiKey: localStorage.getItem(AI_KEY),
        days: Math.min(10, Math.max(1, +body.querySelector('#aiDays').value || 3)),
        startCity: body.querySelector('#aiStart').value,
        pace: body.querySelector('#aiPace').value,
        month: body.querySelector('#aiMonth').value.trim(),
        prefs: body.querySelector('#aiPrefs').value.trim().slice(0, 500),
        existingIds: mode === 'append'
          ? [...new Set(state.days.flatMap(d => d.stops.map(s => s.id)))].filter(id => DEFAULT_SPOTS.some(s => s.id === id))
          : [],
      };
      openModal(`<h2>🤖 規劃中…</h2><div class="loading"><div class="radar"></div><p>AI 正在研究九州地圖，大約需要半分鐘到一分鐘。</p></div>`);
      try {
        showAiResult(await Services.aiPlan(req), mode);
      } catch (err) {
        openModal(`<h2>任務失敗</h2><p class="err-text">${esc(err.message)}</p><div class="row end"><button class="btn" data-close>關閉</button></div>`);
      }
    };
  });
};

function showAiResult(plan, mode) {
  const newMap = Object.fromEntries(plan.newSpots.map(s => [s.key, s]));
  const nameOf = ref => (spotById(ref) || newMap[ref] || {}).name || ref;
  const offset = mode === 'append' ? state.days.filter(x => x.stops.length).length : 0;
  openModal(`<h2>🤖 AI 建議行程</h2>
    <p>${esc(plan.summary)}</p>
    <div class="ai-days">${plan.days.map((d, i) => `
      <div class="ai-day"><b>Day ${offset + i + 1}</b> ${esc(d.title)}
        <ol>${d.stops.map(st => `<li>${esc(nameOf(st.ref))}${newMap[st.ref] ? ' <span class="new-tag">新地點</span>' : ''}<small>${esc(st.note)}</small></li>`).join('')}</ol>
      </div>`).join('')}</div>
    ${plan.newSpots.length ? `<p class="fineprint">標示「新地點」的是 AI 補充的地點，座標也是 AI 提供的，出發前請在地圖上確認位置。</p>` : ''}
    <div class="row end"><button class="btn ghost" data-close>不要</button><button class="btn green" id="aiApply">✔ 套用行程</button></div>`, body => {
    body.querySelector('#aiApply').onclick = () => {
      // 新地點加入自訂情報庫
      const idMap = {};
      plan.newSpots.forEach(s => {
        const exists = allSpots().find(x => x.name === s.name);
        if (exists) { idMap[s.key] = exists.id; return; }
        const id = 'c' + uid();
        idMap[s.key] = id;
        state.customSpots.push({ id, name: s.name.slice(0, 30), ja: s.ja, area: s.area, cat: s.cat, lat: s.lat, lng: s.lng,
          stay: s.stay || 60, cost: Math.max(0, s.cost || 0), heat: 2, desc: s.desc + '（AI 推薦）', custom: true, ai: true });
      });
      const days = plan.days.map(d => ({ start: '09:00', title: d.title,
        stops: d.stops.map(st => ({ id: idMap[st.ref] || st.ref, stay: st.stay, note: st.note })) }));
      if (mode === 'replace') { state.days = days; local.activeDay = 0; }
      else {
        state.days = state.days.filter(d => d.stops.length).concat(days);
        local.activeDay = state.days.length - days.length;
      }
      save(); closeModal(); renderAll(); switchTab('plan'); fitView();
      splash('任務清單更新', `AI 排好了 ${days.length} 天行程`);
    };
  });
}

// ============ 設定：同步 / 匯出 ============
const SYNC_TEXT = { off: '未同步', connecting: '連線中…', online: '同步中', offline: '已離線', denied: '沒有權限（請檢查資料庫規則）', error: '寫入失敗，稍後重試' };
let syncStatus = 'off';
function setSyncStatus(s) {
  syncStatus = s;
  const dot = $('#syncDot');
  dot.className = 'sync-dot ' + s;
  dot.title = SYNC_TEXT[s];
  const el = document.getElementById('syncStatus');
  if (el) el.textContent = SYNC_TEXT[s];
  if (s === 'denied') toast('同步被拒絕：請檢查 Firebase 資料庫規則', true);
  // 第一次連上某個房間時，提醒把邀請連結存到 LINE（這是資料遺失時找回旅程的唯一鑰匙）
  if (s === 'online' && !linkSaved() && !reminderShown) {
    reminderShown = true;
    setTimeout(showLinkReminder, 600);
  }
}
let reminderShown = false;
const linkSaved = () => !!local.sync.room && local.sync.savedRoom === local.sync.room;
function markLinkSaved() { local.sync.savedRoom = local.sync.room; saveLocal(); }
function inviteText() {
  return `🗾 ${state.title || '九州'} 旅程共享連結（NEON TRIP）\n點這個連結就能一起編輯行程和帳本；手機資料不見時，也能用它把整份旅程找回來：\n${shareLink()}`;
}
function showLinkReminder() {
  if (!Sync.isOn()) return;
  const text = inviteText();
  openModal(`<h2>📌 先把邀請連結存起來</h2>
    <p>同步已經連上了！這個邀請連結就是旅程的<b>鑰匙</b>：</p>
    <ul class="tips">
      <li>旅伴點它就能一起編輯行程和帳本</li>
      <li>手機換新、瀏覽器資料被清掉時，點它就能把整份旅程找回來</li>
    </ul>
    <p>建議現在傳到旅伴的 LINE 群組，或傳給自己（LINE 的 Keep 筆記也可以）。</p>
    <textarea readonly rows="4">${esc(text)}</textarea>
    <div class="row end">
      <button class="btn ghost" id="lrLater">稍後提醒</button>
      <button class="btn ghost" id="lrCopy">複製</button>
      ${navigator.share ? '<button class="btn ghost" id="lrNative">其他 App</button>' : ''}
      <a class="btn line-btn" id="lrLine" target="_blank" rel="noopener" href="https://line.me/R/share?text=${encodeURIComponent(text)}">傳到 LINE</a>
    </div>
    <div class="row end"><button class="btn green" id="lrDone">✔ 我已經存好了</button></div>`, body => {
    body.querySelector('#lrLater').onclick = () => { closeModal(); toast('下次開啟時會再提醒你'); };
    body.querySelector('#lrLine').addEventListener('click', () => {
      setTimeout(() => { const d = body.querySelector('#lrDone'); if (d) d.classList.add('pulse'); }, 300);
    });
    body.querySelector('#lrCopy').onclick = async () => {
      try { await navigator.clipboard.writeText(text); } catch (e) { body.querySelector('textarea').select(); document.execCommand('copy'); }
      toast('已複製，記得貼到 LINE 或備忘錄');
    };
    const nat = body.querySelector('#lrNative');
    if (nat) nat.onclick = () => navigator.share({ text }).catch(() => {});
    body.querySelector('#lrDone').onclick = () => { markLinkSaved(); closeModal(); toast('👍 已記下，之後不會再提醒'); renderHud(); };
  });
}
function onRemote(data) {
  state = normalizeShared(data);
  localStorage.setItem(STORE_KEY, JSON.stringify(shared()));
  renderAll();
}
function startSync(dbUrl, room) {
  Sync.connect({ dbUrl, room, onRemote, onStatus: setSyncStatus, getLocal: shared });
  local.sync = { dbUrl: dbUrl.trim().replace(/\/+$/, ''), room: room.trim(), on: true, savedRoom: local.sync.savedRoom || '' };
  reminderShown = false;
  saveLocal();
}
const randomRoom = () => 'trip-' + Array.from(crypto.getRandomValues(new Uint8Array(10)), b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
function shareLink() {
  const { dbUrl, room } = local.sync;
  return location.href.split('#')[0] + '#join=' + encodeURIComponent(room) + '&db=' + encodeURIComponent(dbUrl);
}

function openSettings() {
  const s = local.sync;
  const on = Sync.isOn();
  const hasKey = !!localStorage.getItem(AI_KEY);
  openModal(`<h2>⚙ 設定</h2>
    <label>旅程名稱 <input id="stTitle" maxlength="20" value="${esc(state.title)}"></label>

    <h3>👥 多人同步</h3>
    <p class="fineprint">使用免費的 Firebase Realtime Database。輸入同一個房間代碼的人，會即時看到彼此的行程和帳本。設定方式請看 README。<br>
      連到空的房間時，會把你目前的行程上傳；房間裡已經有資料的話，則會以房間的內容為準。</p>
    <form id="syncForm" class="form">
      <label>資料庫網址 <input id="stDb" placeholder="https://xxxx-default-rtdb.firebaseio.com" value="${esc(s.dbUrl)}"></label>
      <label>房間代碼（等於通關密碼，越長越安全）
        <span class="row"><input id="stRoom" value="${esc(s.room || randomRoom())}"><button type="button" class="btn ghost" id="stNewRoom" title="產生新代碼">🎲</button></span></label>
      <div class="row">
        <span>狀態：<b id="syncStatus">${SYNC_TEXT[syncStatus]}</b></span>
        <span class="grow"></span>
        ${on ? '<button type="button" class="btn ghost" id="stOff">中斷</button>' : ''}
        <button class="btn" type="submit">${on ? '重新連線' : '連線'}</button>
      </div>
      ${on ? `<div class="row"><input readonly id="stLink" value="${esc(shareLink())}"><button type="button" class="btn" id="stCopy">複製邀請連結</button></div>
        <div class="row">${linkSaved() ? '<span class="ok-text">✔ 邀請連結已備份</span>' : '<span class="warn-text">⚠ 邀請連結還沒備份</span>'}<span class="grow"></span>
          <button type="button" class="btn line-btn" id="stLine">傳到 LINE 備份</button></div>` : ''}
    </form>

    <h3>💾 資料</h3>
    <div class="row">
      <button class="btn ghost" id="stExport">匯出 JSON</button>
      <button class="btn ghost" id="stImport">匯入 JSON</button>
      <button class="btn ghost danger-text" id="stReset">清空旅程</button>
    </div>

    <h3>🗺 地圖</h3>
    <form id="cartoForm" class="form">
      <label>CARTO 金鑰（選填，只存在本機）
        <span class="row"><input id="stCarto" type="password" autocomplete="off" placeholder="留空則使用 OpenStreetMap 夜間版" value="${esc(localStorage.getItem(CARTO_KEY) || '')}"><button class="btn ghost" type="submit">套用</button></span></label>
    </form>
    <p class="fineprint">預設底圖是 OpenStreetMap 調成夜間配色，不需要金鑰。想用 CARTO Dark Matter 的話，可以到 carto.com/basemaps/apikey 申請免費金鑰。</p>

    <h3>🤖 AI</h3>
    <div class="row"><span>API 金鑰：${hasKey ? '已設定（只存在本機）' : '未設定，第一次使用 AI 排行程時會詢問'}</span>
      ${hasKey ? '<button class="btn ghost" id="stForget">清除</button>' : ''}</div>

    <div class="row end"><button class="btn" data-close>完成</button></div>`, body => {
    body.querySelector('#stTitle').onchange = e => { state.title = e.target.value.trim().slice(0, 20) || '九州'; save(); renderHud(); };
    body.querySelector('#stNewRoom').onclick = () => { body.querySelector('#stRoom').value = randomRoom(); };
    body.querySelector('#syncForm').onsubmit = e => {
      e.preventDefault();
      try { startSync(body.querySelector('#stDb').value, body.querySelector('#stRoom').value); openSettings(); }
      catch (err) { toast(err.message, true); }
    };
    const off = body.querySelector('#stOff');
    if (off) off.onclick = () => { Sync.disconnect(); local.sync.on = false; saveLocal(); openSettings(); };
    const stLine = body.querySelector('#stLine');
    if (stLine) stLine.onclick = showLinkReminder;
    const copy = body.querySelector('#stCopy');
    if (copy) copy.onclick = async () => {
      try { await navigator.clipboard.writeText(shareLink()); toast('已複製邀請連結，傳給旅伴就能加入'); }
      catch (e) { body.querySelector('#stLink').select(); toast('請手動複製連結'); }
    };
    body.querySelector('#stExport').onclick = () => {
      const blob = new Blob([JSON.stringify(Object.assign({ app: 'neon-trip', version: 2 }, shared()), null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `neon-trip-${state.title || 'trip'}.json`;
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    body.querySelector('#stImport').onclick = () => $('#importFile').click();
    body.querySelector('#stReset').onclick = () => {
      if (!confirm('確定清空行程、帳本與自訂地點？' + (Sync.isOn() ? '\n（同步中的旅伴也會被清空）' : ''))) return;
      const keepMembers = state.members;
      state = defaultShared(); state.members = keepMembers; local.activeDay = 0;
      save(); renderAll(); closeModal();
    };
    body.querySelector('#cartoForm').onsubmit = e => {
      e.preventDefault();
      const v = body.querySelector('#stCarto').value.trim();
      if (v) localStorage.setItem(CARTO_KEY, v); else localStorage.removeItem(CARTO_KEY);
      setBaseLayer();
      toast(v ? '已改用 CARTO 底圖' : '已改用 OpenStreetMap 夜間底圖');
    };
    const forget = body.querySelector('#stForget');
    if (forget) forget.onclick = () => { localStorage.removeItem(AI_KEY); openSettings(); };
  });
}
$('#openSettings').onclick = openSettings;
$('#importFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!data || !Array.isArray(data.days)) throw new Error('不是 NEON TRIP 的匯出檔');
    if (!confirm('匯入會取代目前的行程與帳本，確定嗎？')) return;
    state = normalizeShared(data); local.activeDay = 0;
    save(); renderAll(); closeModal(); fitView();
    toast('匯入完成');
  } catch (err) { toast('匯入失敗：' + err.message, true); }
};

// ============ 分頁 ============
function switchTab(name) {
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('.tab-body').forEach(b => { b.hidden = b.id !== 'tab-' + name; });
}
document.querySelector('.tabs').onclick = e => {
  const t = e.target.closest('.tab'); if (t) switchTab(t.dataset.tab);
};

function renderAll() {
  renderSpots(); renderPlan(); renderLedger(); renderHud(); drawMap();
}

// ============ 啟動 ============
renderCatFilter();
renderAll();
setTimeout(() => { map.invalidateSize(); fitView(); }, 0);
window.addEventListener('resize', () => map.invalidateSize());

// 邀請連結：#join=房間&db=網址
(function handleJoin() {
  const h = new URLSearchParams(location.hash.slice(1));
  const room = h.get('join'), db = h.get('db');
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  if (room && db) {
    if (confirm(`加入共享旅程「${room}」？\n加入後，這台裝置上的行程會改成共享旅程的內容。`)) {
      // 用邀請連結加入的人手上已經有連結，不必再提醒
      try { startSync(db, room); markLinkSaved(); toast('正在加入旅程…'); } catch (e) { toast(e.message, true); }
    }
  } else if (local.sync.on && local.sync.dbUrl && local.sync.room) {
    try { startSync(local.sync.dbUrl, local.sync.room); } catch (e) { setSyncStatus('off'); }
  }
})();

// 匯率超過一天沒更新就自動抓一次（手動設定的不覆蓋）
if (!state.currency.manual && Date.now() - (state.currency.updated || 0) > 864e5) refreshRates(true);
})();
