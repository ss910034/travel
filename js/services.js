// 外部服務：地點搜尋（OpenStreetMap Nominatim）、附近景點掃描（Overpass）、匯率、AI 推薦（Claude）
// 這些都是從使用者自己的瀏覽器直接呼叫的
const Services = (() => {
'use strict';

const OSM_CAT = (tags) => {
  if (tags.natural === 'hot_spring' || tags.amenity === 'public_bath' || /温泉|溫泉/.test(tags.name || '')) return 'onsen';
  if (tags.amenity === 'restaurant' || tags.amenity === 'cafe' || tags.amenity === 'marketplace') return 'food';
  if (tags.shop) return 'shop';
  if (tags.tourism === 'museum' || tags.historic || tags.amenity === 'place_of_worship') return 'culture';
  if (tags.tourism === 'viewpoint' || tags.natural || tags.leisure === 'park' || tags.leisure === 'garden') return 'nature';
  return 'landmark';
};
const pickName = (tags) => tags['name:zh-Hant'] || tags['name:zh_hant'] || tags['name:zh'] || tags.name || tags['name:en'];

// ---- 任意地點搜尋 ----
async function searchPlace(q) {
  const b = REGION.bounds;
  const url = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({
    q, format: 'jsonv2', limit: '8', countrycodes: 'jp', 'accept-language': 'zh-TW,ja,en',
    viewbox: `${b.west},${b.north},${b.east},${b.south}`, extratags: '1', namedetails: '1',
  });
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error('地點搜尋失敗（' + res.status + '）');
  const rows = await res.json();
  return rows.map(r => {
    const tags = Object.assign({}, r.extratags || {}, r.namedetails || {}, { [r.category]: r.type });
    return {
      name: (r.namedetails && pickName(r.namedetails)) || r.name || r.display_name.split(',')[0],
      address: r.display_name,
      lat: +r.lat, lng: +r.lon,
      cat: OSM_CAT(tags),
    };
  });
}

// ---- 掃描目前地圖範圍內的景點 ----
async function scanArea(bounds) {
  const bbox = [bounds.getSouth(), bounds.getWest(), bounds.getNorth(), bounds.getEast()].map(v => v.toFixed(4)).join(',');
  const q = `[out:json][timeout:25];
(
  nwr["tourism"~"^(attraction|museum|viewpoint|theme_park|zoo|aquarium|gallery)$"]["name"](${bbox});
  nwr["historic"~"^(castle|monument|ruins)$"]["name"](${bbox});
  nwr["natural"="hot_spring"]["name"](${bbox});
  nwr["amenity"="public_bath"]["name"](${bbox});
);
out center 80;`;
  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST', body: 'data=' + encodeURIComponent(q),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  if (!res.ok) throw new Error('掃描失敗（' + res.status + '），伺服器可能忙碌，稍後再試');
  const data = await res.json();
  const seen = new Set();
  return (data.elements || []).map(e => {
    const tags = e.tags || {};
    const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon;
    return { osm: e.type + '/' + e.id, name: pickName(tags), ja: tags.name, lat, lng, cat: OSM_CAT(tags) };
  }).filter(p => p.name && p.lat != null && !seen.has(p.name) && seen.add(p.name));
}

// ---- 匯率（以日圓為基準） ----
async function fetchRates() {
  const res = await fetch('https://open.er-api.com/v6/latest/JPY');
  if (!res.ok) throw new Error('匯率服務無回應（' + res.status + '）');
  const data = await res.json();
  if (data.result !== 'success') throw new Error('匯率服務回傳錯誤');
  const rates = {};
  Object.keys(CURRENCIES).forEach(c => { if (data.rates[c]) rates[c] = data.rates[c]; });
  rates.JPY = 1;
  return { rates, updated: data.time_last_update_unix * 1000 };
}

// ---- AI 行程推薦（Claude） ----
const AI_MODEL = 'claude-opus-5-5';
const CAT_KEYS = Object.keys(CATEGORIES);
const PLAN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'days', 'new_spots'],
  properties: {
    summary: { type: 'string', description: '整趟行程的一兩句介紹（繁體中文）' },
    days: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'stops'],
        properties: {
          title: { type: 'string', description: '這天的主題，例如「福岡市區美食日」' },
          stops: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['ref', 'stay', 'note'],
              properties: {
                ref: { type: 'string', description: '景點清單裡的 id，或 new_spots 裡的 key' },
                stay: { type: 'integer', description: '停留分鐘數' },
                note: { type: 'string', description: '一句話的小提醒' },
              },
            },
          },
        },
      },
    },
    new_spots: {
      type: 'array',
      description: '景點清單沒有、但值得加入的地點',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['key', 'name', 'ja', 'area', 'cat', 'lat', 'lng', 'stay', 'cost', 'desc'],
        properties: {
          key: { type: 'string', description: '以 new- 開頭的唯一代號' },
          name: { type: 'string', description: '繁體中文名稱' },
          ja: { type: 'string', description: '日文原名（方便導航搜尋）' },
          area: { type: 'string', enum: AREAS },
          cat: { type: 'string', enum: CAT_KEYS },
          lat: { type: 'number' },
          lng: { type: 'number' },
          stay: { type: 'integer' },
          cost: { type: 'integer', description: '每人預估花費（日圓）' },
          desc: { type: 'string' },
        },
      },
    },
  },
};

const SYSTEM_PROMPT = `你是熟悉九州的旅遊規劃師，替台灣旅客排自由行行程。
規則：
- 只用繁體中文回答。
- 優先從使用者提供的景點清單挑選（用 id 指定）。清單不夠時，可以在 new_spots 補充真實存在的地點，並給出準確的經緯度與日文原名；不確定的地點寧可不加。
- 每天的停留點要考慮移動距離與交通（九州城市之間多靠 JR 或租車），同一天不要跨太遠，排序要順路。
- 依使用者的節奏決定每天的站數：輕鬆 3–4 站、一般 4–5 站、緊湊 5–7 站。
- 已經在行程裡的景點，除非使用者要求，不要重複安排。`;

async function aiPlan({ apiKey, days, startCity, pace, prefs, existingIds, month }) {
  if (typeof Anthropic === 'undefined') throw new Error('AI 套件沒有載入');
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const catalog = DEFAULT_SPOTS.map(s => `${s.id}｜${s.name}｜${s.area}｜${CATEGORIES[s.cat].label}｜停留${s.stay}分｜¥${s.cost}`).join('\n');
  const userText = `景點清單（id｜名稱｜地區｜類別｜建議停留｜每人花費）：
${catalog}

需求：
- 天數：${days} 天
- 出發/住宿起點：${startCity}
- 旅行月份：${month || '未指定'}
- 節奏：${pace}
- 偏好與備註：${prefs || '無特別偏好'}
- 已在行程中的景點 id：${existingIds.length ? existingIds.join(', ') : '無'}`;

  let resp;
  try {
    resp = await client.beta.messages.create({
      model: AI_MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: PLAN_SCHEMA } },
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: userText }],
    });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new Error('API 金鑰無效，請到設定重新輸入');
    if (err instanceof Anthropic.PermissionDeniedError) throw new Error('這把 API 金鑰沒有使用權限');
    if (err instanceof Anthropic.RateLimitError) throw new Error('請求太頻繁，請稍等一下再試');
    if (err instanceof Anthropic.APIConnectionError) throw new Error('連不上 Claude API，請檢查網路');
    if (err instanceof Anthropic.APIError) throw new Error(`Claude API 錯誤（${err.status}）：${err.message}`);
    throw err;
  }
  if (resp.stop_reason === 'refusal') throw new Error('AI 這次無法回應，請換個描述再試一次');
  if (resp.stop_reason === 'max_tokens') throw new Error('行程太長被截斷，請減少天數再試');
  const text = resp.content.filter(b => b.type === 'text').map(b => b.text).join('');
  let plan;
  try { plan = JSON.parse(text); } catch (e) { throw new Error('AI 回傳格式無法解析，請再試一次'); }
  return validatePlan(plan);
}

// 檢查 AI 回傳內容：座標要在九州範圍、引用要存在
function validatePlan(plan) {
  const b = REGION.bounds;
  const known = new Set(DEFAULT_SPOTS.map(s => s.id));
  const newSpots = (plan.new_spots || []).filter(s =>
    s && s.name && CATEGORIES[s.cat] && s.lat >= b.south && s.lat <= b.north && s.lng >= b.west && s.lng <= b.east);
  const newKeys = new Set(newSpots.map(s => s.key));
  const days = (plan.days || []).map(d => ({
    title: String(d.title || ''),
    stops: (d.stops || []).filter(st => known.has(st.ref) || newKeys.has(st.ref))
      .map(st => ({ ref: st.ref, stay: Math.min(600, Math.max(10, st.stay | 0 || 60)), note: String(st.note || '') })),
  })).filter(d => d.stops.length);
  if (!days.length) throw new Error('AI 沒有排出可用的行程，請調整需求再試');
  return { summary: String(plan.summary || ''), days, newSpots };
}

return { searchPlace, scanArea, fetchRates, aiPlan, AI_MODEL };
})();
