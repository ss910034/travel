(() => {
'use strict';

// ============ 狀態與儲存 ============
const STORE_KEY = 'neon-trip-v1';
const defaultState = () => ({
  customSpots: [],
  days: [{ start: '09:00', stops: [] }],
  activeDay: 0,
  members: ['我', '阿明', '小美'],
  expenses: [],
});
let state = load();
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s && Array.isArray(s.days) && s.days.length) return Object.assign(defaultState(), s);
  } catch (e) { /* 資料壞掉就重來 */ }
  return defaultState();
}
function save() { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }

const allSpots = () => DEFAULT_SPOTS.concat(state.customSpots);
const spotById = id => allSpots().find(s => s.id === id);
const activeDay = () => state.days[state.activeDay];

// ============ 小工具 ============
const $ = sel => document.querySelector(sel);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '$' + Math.round(n).toLocaleString('en-US');
const uid = () => Math.random().toString(36).slice(2, 9);
const SVGNS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs = {}, parent) {
  const el = document.createElementNS(SVGNS, tag);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(el);
  return el;
}
function toXY(lat, lng) {
  const b = MAP_BOUNDS;
  return [(lng - b.lngMin) / (b.lngMax - b.lngMin) * MAP_W, (b.latMax - lat) / (b.latMax - b.latMin) * MAP_H];
}
function toLatLng(x, y) {
  const b = MAP_BOUNDS;
  return [b.latMax - y / MAP_H * (b.latMax - b.latMin), b.lngMin + x / MAP_W * (b.lngMax - b.lngMin)];
}
function distKm(a, b) {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
// 移動時間估算：1km 內走路，否則搭車（含等車 8 分）
function travel(a, b) {
  const km = distKm(a, b);
  if (km < 1) return { km, min: Math.max(3, Math.round(km / 4.5 * 60)), mode: '🚶 步行' };
  return { km, min: Math.round(8 + km / 22 * 60), mode: '🚇 交通' };
}
const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const fmtTime = m => { m = Math.round(m); const h = Math.floor(m / 60) % 24; return String(h).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
function seeded(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }

// 任務字幕
let splashTimer;
function splash(title, sub) {
  const el = $('#splash');
  $('#splashTitle').textContent = title;
  $('#splashSub').textContent = sub || '';
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  clearTimeout(splashTimer);
  splashTimer = setTimeout(() => el.classList.remove('show'), 1900);
}

// ============ 地圖 ============
const svg = $('#map');
const gBase = svgEl('g', {}, svg);
const gRoute = svgEl('g', {}, svg);
const gMarkers = svgEl('g', {}, svg);
let view = { x: 0, y: 0, w: 600, h: 600 };
let focusId = null;
let markMode = false;

function drawBase() {
  const rnd = seeded(20261214);
  const defs = svgEl('defs', {}, gBase);
  // 陸地噪點紋理
  const pat = svgEl('pattern', { id: 'grain', width: 40, height: 40, patternUnits: 'userSpaceOnUse' }, defs);
  svgEl('rect', { width: 40, height: 40, fill: '#262a30' }, pat);
  for (let i = 0; i < 12; i++) svgEl('rect', { x: rnd() * 40, y: rnd() * 40, width: 2, height: 2, fill: '#2d3138' }, pat);

  // 海/外圍
  svgEl('rect', { x: -2000, y: -2000, width: MAP_W + 4000, height: MAP_H + 4000, fill: '#14324a' }, gBase);
  svgEl('rect', { x: 0, y: 0, width: MAP_W, height: MAP_H, fill: 'url(#grain)' }, gBase);

  // 綠地（不規則多邊形）
  PARKS.forEach(p => {
    const [cx, cy] = toXY(p.lat, p.lng), r = p.r * 100;
    const pts = [];
    for (let a = 0; a < 18; a++) {
      const ang = a / 18 * Math.PI * 2, rr = r * (0.75 + rnd() * 0.4);
      pts.push((cx + Math.cos(ang) * rr).toFixed(1) + ',' + (cy + Math.sin(ang) * rr).toFixed(1));
    }
    svgEl('polygon', { points: pts.join(' '), fill: '#2f4a32', stroke: '#24392a', 'stroke-width': 6 }, gBase);
  });

  // 街道網格
  const streets = svgEl('g', { stroke: '#3b4049', 'stroke-width': 7, 'stroke-linecap': 'square' }, gBase);
  const majors = svgEl('g', { stroke: '#5a5f69', 'stroke-width': 14 }, gBase);
  const step = 70;
  for (let x = step / 2, i = 0; x < MAP_W; x += step, i++) {
    for (let y = 0; y < MAP_H; y += step) {
      if (i % 5 === 0) svgEl('line', { x1: x, y1: y, x2: x, y2: y + step }, majors);
      else if (rnd() > 0.22) svgEl('line', { x1: x, y1: y, x2: x, y2: y + step }, streets);
    }
  }
  for (let y = step / 2, j = 0; y < MAP_H; y += step, j++) {
    for (let x = 0; x < MAP_W; x += step) {
      if (j % 5 === 0) svgEl('line', { x1: x, y1: y, x2: x + step, y2: y }, majors);
      else if (rnd() > 0.22) svgEl('line', { x1: x, y1: y, x2: x + step, y2: y }, streets);
    }
  }

  // 高速公路（橘色曲線）
  const hw = svgEl('g', { fill: 'none', stroke: '#d98e2b', 'stroke-width': 16, 'stroke-linecap': 'round', opacity: .9 }, gBase);
  const hwLine = pts => 'M' + pts.map(([la, ln]) => toXY(la, ln).map(v => v.toFixed(0)).join(',')).join(' L');
  svgEl('path', { d: hwLine([[24.960, 121.560], [25.000, 121.553], [25.035, 121.552], [25.060, 121.548], [25.085, 121.545], [25.150, 121.535]]) }, hw);
  svgEl('path', { d: hwLine([[25.062, 121.470], [25.062, 121.520], [25.060, 121.560], [25.055, 121.610]]) }, hw);

  // 河流
  RIVERS.forEach(r => {
    const d = 'M' + r.pts.map(([la, ln]) => toXY(la, ln).map(v => v.toFixed(0)).join(',')).join(' L');
    svgEl('path', { d, fill: 'none', stroke: '#14324a', 'stroke-width': r.w, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, gBase);
  });

  // 區名
  const lbl = svgEl('g', { 'font-size': 60, 'font-style': 'italic', 'font-weight': 900, fill: 'rgba(255,255,255,.13)', 'text-anchor': 'middle', 'letter-spacing': 8 }, gBase);
  DISTRICTS.forEach(d => { const [x, y] = toXY(d.lat, d.lng); const t = svgEl('text', { x, y }, lbl); t.textContent = d.name; });
}

function scaleK() { return view.w / (svg.clientWidth || 1); }

function applyView() {
  const W = svg.clientWidth || 1, H = svg.clientHeight || 1;
  view.h = view.w * H / W;
  svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
  drawDynamic();
}

function setViewCenter(cx, cy, w) {
  view.w = Math.max(150, Math.min(MAP_W * 1.4, w || view.w));
  const H = svg.clientHeight || 1, W = svg.clientWidth || 1;
  view.h = view.w * H / W;
  view.x = cx - view.w / 2; view.y = cy - view.h / 2;
  applyView();
}

function fitView() {
  const stops = activeDay().stops.map(s => spotById(s.id)).filter(Boolean);
  if (stops.length >= 2) {
    const xy = stops.map(s => toXY(s.lat, s.lng));
    const xs = xy.map(p => p[0]), ys = xy.map(p => p[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const W = svg.clientWidth || 1, H = svg.clientHeight || 1;
    const w = Math.max((maxX - minX) * 1.5, (maxY - minY) * 1.5 * W / H, 400);
    setViewCenter((minX + maxX) / 2, (minY + maxY) / 2, w);
  } else {
    const [cx, cy] = toXY(25.045, 121.540);
    setViewCenter(cx, cy, 750);
  }
}

function zoomAt(factor, px, py) {
  const k = scaleK();
  const mx = view.x + px * k, my = view.y + py * k;
  const nw = Math.max(150, Math.min(MAP_W * 1.4, view.w * factor));
  const f = nw / view.w;
  view.x = mx - (mx - view.x) * f;
  view.y = my - (my - view.y) * f;
  view.w = nw;
  applyView();
}

function plannedDayOf(id) {
  const idx = state.days.findIndex(d => d.stops.some(s => s.id === id));
  return idx;
}

function drawDynamic() {
  const k = scaleK();
  gRoute.innerHTML = '';
  gMarkers.innerHTML = '';

  // 路線（GPS 紫線）
  const stops = activeDay().stops.map(s => spotById(s.id)).filter(Boolean);
  if (stops.length >= 2) {
    const d = 'M' + stops.map(s => toXY(s.lat, s.lng).map(v => v.toFixed(1)).join(',')).join(' L');
    svgEl('path', { d, class: 'route-glow', 'stroke-width': 18 * k }, gRoute);
    svgEl('path', { d, class: 'route-line', 'stroke-width': 7 * k }, gRoute);
    svgEl('path', { d, fill: 'none', stroke: '#fff', 'stroke-width': 1.5 * k, 'stroke-dasharray': `${6 * k} ${8 * k}`, opacity: .8 }, gRoute);
  }

  const visible = filteredSpots();
  const visibleIds = new Set(visible.map(s => s.id));
  const plannedToday = new Set(activeDay().stops.map(s => s.id));
  // 本日行程內的點永遠顯示
  allSpots().forEach(s => {
    if (!visibleIds.has(s.id) && !plannedToday.has(s.id)) return;
    const [x, y] = toXY(s.lat, s.lng);
    const c = CATEGORIES[s.cat] || CATEGORIES.landmark;
    const g = svgEl('g', { class: 'marker' + (plannedToday.has(s.id) ? ' planned' : '') + (focusId === s.id ? ' focus' : ''), transform: `translate(${x},${y}) scale(${k})`, 'data-id': s.id }, gMarkers);
    svgEl('circle', { r: 13, class: 'pin', fill: c.color }, g);
    const ico = svgEl('text', { class: 'ico', 'font-size': 14 }, g); ico.textContent = c.icon;
    const showLabel = focusId === s.id || plannedToday.has(s.id) || k < 1.4;
    if (showLabel) { const t = svgEl('text', { class: 'lbl', y: -22, 'font-size': 14 }, g); t.textContent = s.name; }
  });

  // 行程序號
  activeDay().stops.forEach((st, i) => {
    const s = spotById(st.id); if (!s) return;
    const [x, y] = toXY(s.lat, s.lng);
    const g = svgEl('g', { transform: `translate(${x + 13 * k},${y + 13 * k}) scale(${k})` }, gMarkers);
    svgEl('circle', { r: 10, fill: '#c04dff', stroke: '#000', 'stroke-width': 2 }, g);
    const t = svgEl('text', { class: 'route-num', 'font-size': 12 }, g); t.textContent = i + 1;
  });
}

// 拖曳 / 縮放 / 點擊
const pointers = new Map();
let drag = null, pinch = null;
svg.addEventListener('pointerdown', e => {
  svg.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) {
    drag = { sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false, target: e.target };
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), w: view.w };
    drag = null;
  }
});
svg.addEventListener('pointermove', e => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const rect = svg.getBoundingClientRect();
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    zoomAt((pinch.w * pinch.d / d) / view.w, (a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top);
    return;
  }
  if (!drag) return;
  const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
  if (!drag.moved && Math.hypot(dx, dy) > 5) { drag.moved = true; svg.classList.add('dragging'); }
  if (drag.moved) {
    const k = scaleK();
    view.x = drag.vx - dx * k; view.y = drag.vy - dy * k;
    applyView();
  }
});
function endPointer(e) {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = null;
  if (!drag) return;
  svg.classList.remove('dragging');
  if (!drag.moved && e.type === 'pointerup') {
    const m = drag.target.closest && drag.target.closest('.marker');
    if (m) focusSpot(m.dataset.id, true);
    else if (markMode) {
      const rect = svg.getBoundingClientRect(), k = scaleK();
      addCustomSpot(view.x + (e.clientX - rect.left) * k, view.y + (e.clientY - rect.top) * k);
    }
  }
  drag = null;
}
svg.addEventListener('pointerup', endPointer);
svg.addEventListener('pointercancel', endPointer);
svg.addEventListener('wheel', e => {
  e.preventDefault();
  const rect = svg.getBoundingClientRect();
  zoomAt(e.deltaY > 0 ? 1.15 : 1 / 1.15, e.clientX - rect.left, e.clientY - rect.top);
}, { passive: false });

$('#zoomIn').onclick = () => zoomAt(1 / 1.3, svg.clientWidth / 2, svg.clientHeight / 2);
$('#zoomOut').onclick = () => zoomAt(1.3, svg.clientWidth / 2, svg.clientHeight / 2);
$('#zoomFit').onclick = fitView;
$('#markMode').onclick = () => {
  markMode = !markMode;
  $('#markMode').classList.toggle('on', markMode);
  svg.classList.toggle('marking', markMode);
  $('#mapHint').hidden = !markMode;
};
window.addEventListener('resize', applyView);

$('#legend').innerHTML = Object.values(CATEGORIES).map(c =>
  `<span><i class="dot" style="background:${c.color};width:10px;height:10px;border-radius:50%;display:inline-block;border:1px solid #000"></i>${c.label}</span>`).join('');

function addCustomSpot(x, y) {
  if (x < 0 || y < 0 || x > MAP_W || y > MAP_H) return;
  const name = prompt('自訂地點名稱：');
  if (!name || !name.trim()) return;
  const keys = Object.keys(CATEGORIES);
  const pick = prompt('類別（輸入數字）：\n' + keys.map((k, i) => `${i + 1}. ${CATEGORIES[k].label}`).join('\n'), '1');
  const cat = keys[(parseInt(pick, 10) || 1) - 1] || 'landmark';
  const [lat, lng] = toLatLng(x, y);
  const spot = { id: 'c' + uid(), name: name.trim().slice(0, 30), cat, lat, lng, stay: 60, cost: 0, heat: 1, desc: '自訂地點', custom: true };
  state.customSpots.push(spot);
  save();
  splash('新據點標記', spot.name);
  renderSpots(); focusSpot(spot.id, true);
}

// ============ 情報（景點清單） ============
const activeCats = new Set(Object.keys(CATEGORIES));
function filteredSpots() {
  const q = $('#spotSearch').value.trim().toLowerCase();
  return allSpots().filter(s => activeCats.has(s.cat) && (!q || s.name.toLowerCase().includes(q) || (s.desc || '').toLowerCase().includes(q)));
}
function renderCatFilter() {
  $('#catFilter').innerHTML = Object.entries(CATEGORIES).map(([k, c]) =>
    `<button class="chip ${activeCats.has(k) ? 'on' : ''}" data-cat="${k}" style="color:${activeCats.has(k) ? c.color : ''}"><i class="dot" style="background:${c.color}"></i>${c.label}</button>`).join('');
}
$('#catFilter').onclick = e => {
  const b = e.target.closest('[data-cat]'); if (!b) return;
  const k = b.dataset.cat;
  activeCats.has(k) ? activeCats.delete(k) : activeCats.add(k);
  renderCatFilter(); renderSpots(); drawDynamic();
};
$('#spotSearch').oninput = () => { renderSpots(); drawDynamic(); };

function renderSpots() {
  const list = filteredSpots();
  const dayN = state.activeDay + 1;
  $('#spotList').innerHTML = list.length ? list.map(s => {
    const c = CATEGORIES[s.cat];
    const di = plannedDayOf(s.id);
    return `<div class="card ${focusId === s.id ? 'focus' : ''}" style="--c:${c.color}" data-id="${s.id}">
      <div class="title"><span>${esc(s.name)}</span><span class="stars">${'★'.repeat(s.heat)}${'☆'.repeat(5 - s.heat)}</span></div>
      <div class="meta"><span class="tag">${c.label}</span> · 停留約 ${s.stay} 分 · 每人約 ${money(s.cost)}</div>
      ${focusId === s.id ? `<div class="desc">${esc(s.desc || '')}</div>` : ''}
      <div class="actions">
        <button class="btn" data-act="add">＋ 加入 Day ${dayN}</button>
        ${di >= 0 ? `<span class="in-plan">✔ 已在 Day ${di + 1}</span>` : ''}
        ${s.custom ? `<button class="icon-btn danger" data-act="del" title="刪除自訂地點">✕</button>` : ''}
      </div>
    </div>`;
  }).join('') : '<div class="empty">找不到符合的地點</div>';
}
$('#spotList').onclick = e => {
  const card = e.target.closest('.card'); if (!card) return;
  const id = card.dataset.id;
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'add') return addStop(id);
  if (act === 'del') {
    state.customSpots = state.customSpots.filter(s => s.id !== id);
    state.days.forEach(d => d.stops = d.stops.filter(s => s.id !== id));
    save(); renderAll(); return;
  }
  focusSpot(id, true);
};

function focusSpot(id, pan) {
  focusId = id;
  const s = spotById(id);
  if (s && pan) { const [x, y] = toXY(s.lat, s.lng); setViewCenter(x, y, Math.min(view.w, 900)); }
  renderSpots(); drawDynamic();
  const card = document.querySelector(`#spotList .card[data-id="${id}"]`);
  if (card && !$('#tab-spots').hidden) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function addStop(id) {
  const day = activeDay();
  const s = spotById(id);
  if (day.stops.some(x => x.id === id)) { splash('重複任務', `${s.name} 已在 Day ${state.activeDay + 1}`); return; }
  day.stops.push({ id, stay: s.stay });
  save();
  splash('任務已接取', `${s.name} → Day ${state.activeDay + 1}`);
  renderAll();
}

// ============ 行程 ============
function schedule(day) {
  let t = toMin(day.start);
  let km = 0, cost = 0;
  const rows = [];
  day.stops.forEach((st, i) => {
    const s = spotById(st.id); if (!s) return;
    let leg = null;
    if (i > 0) {
      const prev = spotById(day.stops[i - 1].id);
      if (prev) { leg = travel(prev, s); t += leg.min; km += leg.km; }
    }
    rows.push({ st, s, leg, arrive: t, leave: t + st.stay });
    t += st.stay; cost += s.cost;
  });
  return { rows, end: t, km, cost };
}

function renderDays() {
  $('#dayTabs').innerHTML = state.days.map((d, i) =>
    `<button class="day-btn ${i === state.activeDay ? 'active' : ''}" data-day="${i}">DAY ${i + 1}</button>`).join('') +
    '<button class="day-btn add" data-day="new">＋</button>';
  $('#dayStart').value = activeDay().start;
}
$('#dayTabs').onclick = e => {
  const b = e.target.closest('[data-day]'); if (!b) return;
  if (b.dataset.day === 'new') {
    state.days.push({ start: '09:00', stops: [] });
    state.activeDay = state.days.length - 1;
  } else state.activeDay = +b.dataset.day;
  save(); renderAll(); fitView();
};
$('#dayStart').onchange = e => { if (e.target.value) { activeDay().start = e.target.value; save(); renderPlan(); } };
$('#delDay').onclick = () => {
  if (state.days.length === 1) { activeDay().stops = []; }
  else {
    if (!confirm(`確定刪除 Day ${state.activeDay + 1}？`)) return;
    state.days.splice(state.activeDay, 1);
    state.activeDay = Math.max(0, state.activeDay - 1);
  }
  save(); renderAll();
};
// 最近鄰居排序：固定第一站，其餘依距離貪婪排
$('#optimize').onclick = () => {
  const stops = activeDay().stops;
  if (stops.length < 3) { splash('路線已最佳', '至少要 3 站才需要排序'); return; }
  const rest = stops.slice(1), out = [stops[0]];
  while (rest.length) {
    const cur = spotById(out[out.length - 1].id);
    let bi = 0, bd = Infinity;
    rest.forEach((st, i) => { const d = distKm(cur, spotById(st.id)); if (d < bd) { bd = d; bi = i; } });
    out.push(rest.splice(bi, 1)[0]);
  }
  activeDay().stops = out;
  save(); renderAll();
  splash('路線規劃完成', 'GPS 已重新設定');
};

function renderPlan() {
  renderDays();
  const day = activeDay();
  const { rows, end, km, cost } = schedule(day);
  if (!rows.length) {
    $('#planList').innerHTML = '<div class="empty">今天還沒有任務。<br>到「情報」分頁或點地圖上的地點加入吧！</div>';
  } else {
    $('#planList').innerHTML = rows.map((r, i) => {
      const c = CATEGORIES[r.s.cat];
      return `${r.leg ? `<div class="leg">${r.leg.mode} ${r.leg.min} 分 · ${r.leg.km.toFixed(1)} km</div>` : ''}
      <div class="stop" style="--c:${c.color}" data-i="${i}">
        <div class="num">${i + 1}</div>
        <div>
          <div class="time">${fmtTime(r.arrive)} – ${fmtTime(r.leave)}</div>
          <div class="name">${esc(r.s.name)}</div>
          <div class="sub">停留 <input type="number" min="5" step="5" value="${r.st.stay}" data-act="stay"> 分 · ${money(r.s.cost)}/人</div>
        </div>
        <div class="btns">
          <div><button class="icon-btn" data-act="up" title="上移">▲</button><button class="icon-btn" data-act="down" title="下移">▼</button></div>
          <div><button class="icon-btn" data-act="pay" title="記一筆帳">💰</button><button class="icon-btn danger" data-act="rm" title="移除">✕</button></div>
        </div>
      </div>`;
    }).join('');
  }
  const n = state.members.length || 1;
  $('#planSummary').innerHTML = `
    <div>站數<br><b>${rows.length}</b></div>
    <div>預計結束<br><b>${rows.length ? fmtTime(end) : '--:--'}</b></div>
    <div>移動距離<br><b>${km.toFixed(1)} km</b></div>
    <div>預估花費<br><b>${money(cost)}</b>/人 · 全團 ${money(cost * n)}</div>`;
}
$('#planList').onclick = e => {
  const b = e.target.closest('[data-act]'); if (!b || b.dataset.act === 'stay') return;
  const i = +b.closest('.stop').dataset.i;
  const stops = activeDay().stops;
  const act = b.dataset.act;
  if (act === 'up' && i > 0) [stops[i - 1], stops[i]] = [stops[i], stops[i - 1]];
  else if (act === 'down' && i < stops.length - 1) [stops[i + 1], stops[i]] = [stops[i], stops[i + 1]];
  else if (act === 'rm') stops.splice(i, 1);
  else if (act === 'pay') {
    const s = spotById(stops[i].id);
    switchTab('ledger');
    $('#exTitle').value = `Day ${state.activeDay + 1} ${s.name}`;
    $('#exAmount').value = s.cost ? s.cost * state.members.length : '';
    $('#exAmount').focus();
    return;
  }
  save(); renderAll();
};
$('#planList').onchange = e => {
  if (e.target.dataset.act !== 'stay') return;
  const i = +e.target.closest('.stop').dataset.i;
  activeDay().stops[i].stay = Math.max(5, parseInt(e.target.value, 10) || 5);
  save(); renderPlan();
};

// ============ 帳本 / 分帳 ============
let among = new Set(state.members);
function renderMembers() {
  $('#members').innerHTML = state.members.map(m =>
    `<span class="chip on" style="color:#fff">${esc(m)} <span class="x" data-rm="${esc(m)}" title="移除">✕</span></span>`).join('');
  $('#exPayer').innerHTML = state.members.map(m => `<option>${esc(m)}</option>`).join('');
  among = new Set([...among].filter(m => state.members.includes(m)));
  if (!among.size) among = new Set(state.members);
  $('#exAmong').innerHTML = state.members.map(m =>
    `<button type="button" class="chip ${among.has(m) ? 'on' : ''}" style="color:${among.has(m) ? 'var(--money)' : ''}" data-m="${esc(m)}">${among.has(m) ? '✔ ' : ''}${esc(m)}</button>`).join('');
}
$('#members').onclick = e => {
  const x = e.target.closest('[data-rm]'); if (!x) return;
  const m = x.dataset.rm;
  if (state.expenses.some(ex => ex.payer === m || ex.among.includes(m))) { alert(`${m} 還有帳目，不能移除`); return; }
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
$('#newMember').onkeydown = e => { if (e.key === 'Enter') $('#addMember').click(); };
$('#exAmong').onclick = e => {
  const b = e.target.closest('[data-m]'); if (!b) return;
  const m = b.dataset.m;
  among.has(m) ? among.delete(m) : among.add(m);
  renderMembers();
};
$('#expenseForm').onsubmit = e => {
  e.preventDefault();
  const amount = Math.round(parseFloat($('#exAmount').value));
  const title = $('#exTitle').value.trim();
  if (!title || !(amount > 0)) return;
  if (!among.size) { alert('至少選一個人分攤'); return; }
  const payer = $('#exPayer').value;
  state.expenses.unshift({ id: uid(), title: title.slice(0, 40), amount, payer, among: [...among], ts: Date.now() });
  $('#exTitle').value = ''; $('#exAmount').value = '';
  save(); renderAll();
  splash('+' + money(amount), `${payer} 付了「${title}」`);
  $('#exPayer').value = payer;
  const el = $('#hudMoney'); el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
};
$('#expenseList').onclick = e => {
  const b = e.target.closest('[data-del]'); if (!b) return;
  state.expenses = state.expenses.filter(x => x.id !== b.dataset.del);
  save(); renderAll();
};

function balances() {
  const bal = Object.fromEntries(state.members.map(m => [m, 0]));
  state.expenses.forEach(ex => {
    bal[ex.payer] = (bal[ex.payer] || 0) + ex.amount;
    const share = ex.amount / ex.among.length;
    ex.among.forEach(m => { bal[m] = (bal[m] || 0) - share; });
  });
  return bal;
}
// 最少轉帳次數（貪婪：欠最多的付給被欠最多的）
function settle(bal) {
  const debt = [], cred = [];
  Object.entries(bal).forEach(([m, v]) => {
    if (v < -0.5) debt.push({ m, v: -v }); else if (v > 0.5) cred.push({ m, v });
  });
  debt.sort((a, b) => b.v - a.v); cred.sort((a, b) => b.v - a.v);
  const out = [];
  let i = 0, j = 0;
  while (i < debt.length && j < cred.length) {
    const x = Math.min(debt[i].v, cred[j].v);
    out.push({ from: debt[i].m, to: cred[j].m, amt: x });
    debt[i].v -= x; cred[j].v -= x;
    if (debt[i].v < 0.5) i++;
    if (cred[j].v < 0.5) j++;
  }
  return out;
}

function renderLedger() {
  renderMembers();
  const bal = balances();
  $('#balances').innerHTML = Object.entries(bal).map(([m, v]) =>
    `<div class="bal"><span>${esc(m)}</span><span class="${v > 0.5 ? 'pos' : v < -0.5 ? 'neg' : ''}">${v > 0.5 ? '應收 ' : v < -0.5 ? '應付 ' : ''}${money(Math.abs(v))}</span></div>`).join('');
  const tr = settle(bal);
  $('#settle').innerHTML = tr.length
    ? tr.map(t => `<div class="transfer">${esc(t.from)} ➜ ${esc(t.to)}　<b>${money(t.amt)}</b></div>`).join('')
    : `<div class="transfer">${state.expenses.length ? '帳目已平，沒人欠錢 👍' : '還沒有帳目'}</div>`;
  $('#expenseList').innerHTML = state.expenses.map(ex => `
    <div class="ex-item">
      <div><div>${esc(ex.title)}</div><div class="meta">${esc(ex.payer)} 付 · ${ex.among.length} 人分（每人 ${money(ex.amount / ex.among.length)}）</div></div>
      <div style="display:flex;gap:8px;align-items:center"><span class="amt">${money(ex.amount)}</span><button class="icon-btn danger" data-del="${ex.id}">✕</button></div>
    </div>`).join('') || '<div class="empty">還沒有任何花費</div>';
}

// ============ HUD ============
function renderHud() {
  const spent = state.expenses.reduce((a, b) => a + b.amount, 0);
  const est = state.days.reduce((a, d) => a + schedule(d).cost, 0);
  $('#hudMoney').textContent = money(spent);
  $('#hudSub').textContent = `已花費 · 行程預估 ${money(est)}/人`;
  const total = state.days.reduce((a, d) => a + d.stops.length, 0);
  const lvl = Math.min(5, Math.ceil(total / state.days.length));
  $('#wanted').innerHTML = [1, 2, 3, 4, 5].map(i => `<span class="${i <= lvl ? 'on' : 'off'}">★</span>`).join('');
}

// ============ 分頁 ============
function switchTab(name) {
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('.tab-body').forEach(b => b.hidden = b.id !== 'tab-' + name);
}
document.querySelector('.tabs').onclick = e => {
  const t = e.target.closest('.tab'); if (t) switchTab(t.dataset.tab);
};

function renderAll() {
  renderSpots(); renderPlan(); renderLedger(); renderHud(); drawDynamic();
}

// ============ 啟動 ============
drawBase();
renderCatFilter();
renderAll();
requestAnimationFrame(fitView);
})();
