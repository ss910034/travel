// 外部服務：地點搜尋（OpenStreetMap Nominatim）、附近景點掃描（Overpass）、匯率、AI 推薦（Claude）
// 這些都是從使用者自己的瀏覽器直接呼叫的
const Services = (() => {
'use strict';

const OSM_CAT = (tags) => {
  if (tags.aeroway || tags.railway || tags.public_transport === 'station' || /空港|駅$/.test(tags.name || '')) return 'transport';
  if (tags.natural === 'hot_spring' || tags.amenity === 'public_bath' || /温泉|溫泉/.test(tags.name || '')) return 'onsen';
  if (tags.amenity === 'restaurant' || tags.amenity === 'cafe' || tags.amenity === 'marketplace') return 'food';
  if (tags.shop) return 'shop';
  if (tags.tourism === 'museum' || tags.historic || tags.amenity === 'place_of_worship') return 'culture';
  if (tags.tourism === 'viewpoint' || tags.natural || tags.leisure === 'park' || tags.leisure === 'garden') return 'nature';
  return 'landmark';
};
const pickName = (tags) => tags['name:zh-Hant'] || tags['name:zh_hant'] || tags['name:zh'] || tags.name || tags['name:en'];

// ---- 繁體中文 → 日文用字 ----
// OpenStreetMap 上的九州地名大多是日文（福岡空港、鹿児島中央駅），用中文寫法常常搜不到
const KANJI = Object.fromEntries(('兒児 櫻桜 縣県 廣広 澤沢 濱浜 邊辺 鐵鉄 驛駅 圖図 學学 樂楽 區区 發発 會会 國国 藝芸 豐豊 齋斎 實実 寶宝 舊旧 氣気 戰戦 廳庁 總総 營営 鄉郷 獨独 歷歴 號号 灣湾 觀観 歐欧 雙双 亞亜 圍囲 醫医 榮栄 鹽塩 價価 嶽岳 對対 帶帯 瀧滝 單単 團団 晝昼 傳伝 燈灯 當当 德徳 讀読 賣売 佛仏 變変 萬万 滿満 藥薬 譯訳 餘余 與与 樣様 來来 覽覧 戀恋 勞労 檢検 處処 稱称 淺浅 錢銭 專専 續続 點点 轉転 證証 溫温 繩縄 黑黒 莊荘 參参 惠恵 雜雑 壽寿 收収 從従 澀渋 燒焼 乘乗 淨浄 狀状 讓譲 觸触 圓円 緣縁 驗験 險険 劍剣 黃黄 稻稲 麥麦 步歩 樓楼 齡齢 歲歳 爐炉 戶戸 硏研 舍舎 莖茎 晉晋 祕秘 擇択 澤沢 礦鉱 嶋島 邊辺 揚揚 濕湿 顯顕 寫写 鬪闘 曉暁 廢廃 據拠 鄰隣 隸隷 冰氷 賴頼 歡歓 權権 勸勧 齊斉 劑剤 濟済 碼碼').split(' ').map(p => [p[0], p[1]]));
// 中文俗稱 → 日文正式名稱（OSM 只有日文名，這些名字差太多，字面轉換不出來）
const ALIASES = [
  [/熊本熊(廣場|広場|辦公室|部長室)/g, 'くまモンスクエア'], [/熊本熊(公園|港八代|港)|港八代/g, 'くまモンポート八代'],
  [/熊本熊/g, 'くまモン'], [/豪斯登堡/g, 'ハウステンボス'], [/海洋巨蛋|福岡巨蛋/g, 'みずほPayPayドーム'],
  [/運河城/g, 'キャナルシティ博多'], [/福岡(火)?車?站/g, '博多駅'],
  [/北九州\s*(outlet|outlets|暢貨中心|奧特萊斯|アウトレット)/gi, 'ジアウトレット北九州'], [/鳥栖\s*(outlet|outlets|暢貨中心|奧特萊斯)/gi, '鳥栖プレミアム・アウトレット'],
  [/outlets?|暢貨中心|奧特萊斯/gi, 'アウトレット'], [/一蘭之森/g, '一蘭の森'], [/天空之城/g, '竹田城'], [/海地獄/g, '海地獄'], [/九重夢大吊橋/g, '九重夢大吊橋'],
];
const TERMS = [
  [/國際機場|国際機場|機場/g, '空港'], [/火車站|車站/g, '駅'], [/站(?=$|\s)/g, '駅'],
  [/拉麵/g, 'ラーメン'], [/之/g, 'の'], [/燒肉|烤肉/g, '焼肉'], [/福岡塔/g, '福岡タワー'], [/購物中心/g, 'モール'],
];
function toJapanese(q) {
  let out = ALIASES.concat(TERMS).reduce((t, [re, to]) => t.replace(re, to), q);
  return [...out].map(c => KANJI[c] || c).join('');
}

// ---- 任意地點搜尋 ----
async function nominatim(q) {
  const b = REGION.bounds;
  const url = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({
    q, format: 'jsonv2', limit: '8', countrycodes: 'jp', 'accept-language': 'zh-TW,ja,en',
    viewbox: `${b.west},${b.north},${b.east},${b.south}`, bounded: '1', extratags: '1', namedetails: '1',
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
// 先用日文寫法搜，結果太少再用原文搜一次（Nominatim 規定每秒最多 1 次）
const pause = () => new Promise(r => setTimeout(r, 1100)); // Nominatim 限制每秒 1 次
// 只留九州範圍內的結果（日本有很多同名地點，例如富山也有「福岡駅」）
const inRegion = r => { const b = REGION.bounds; return r.lat >= b.south && r.lat <= b.north && r.lng >= b.west && r.lng <= b.east; };
async function searchPlace(q, { apiKey } = {}) {
  const ja = toJapanese(q);
  let rows = await nominatim(ja), aiNames = [];
  // 「一蘭の森糸島店」這種帶分店名的，去掉「○○店」再找一次
  const trimmed = ja.replace(/\s*(本店|分店|[^\s]{1,4}店)$/, '');
  if (!rows.length && trimmed !== ja && trimmed.length >= 2) { await pause(); rows = await nominatim(trimmed); }
  if (!rows.length && apiKey) {
    aiNames = (await aiPlaceNames(apiKey, q).catch(() => [])).filter(n => n !== ja);
    for (const n of aiNames) { await pause(); rows = rows.concat(await nominatim(n)); if (rows.length >= 3) break; }
  }
  if (rows.length < 3 && ja !== q) {
    await pause();
    rows = rows.concat(await nominatim(q));
  }
  const seen = [];
  const items = rows.filter(inRegion).filter(r => {
    if (seen.some(x => Math.abs(x.lat - r.lat) < 0.002 && Math.abs(x.lng - r.lng) < 0.002)) return false;
    seen.push(r); return true;
  });
  return { items, ja, aiNames };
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
- 已經在行程裡的景點，除非使用者要求，不要重複安排。
- 使用者提到抵達或離開的機場時，把該機場排在第一天開頭或最後一天結尾。`;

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

// ---- 搜不到時：請 Claude 把中文俗稱翻成日文正式名稱，再拿去 OSM 查 ----
const NAMES_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['names'],
  properties: { names: { type: 'array', items: { type: 'string' } } },
};
async function aiPlaceNames(apiKey, q) {
  if (typeof Anthropic === 'undefined') throw new Error('AI 套件沒有載入');
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  let resp;
  try {
    resp = await client.beta.messages.create({
      model: AI_MODEL,
      max_tokens: 2000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: NAMES_SCHEMA } },
      system: '使用者用中文（常是台灣的俗稱或翻譯）描述日本九州的一個地點。請回傳這個地點在日本當地使用的正式名稱，最多 3 個，最可能的放前面（例如「熊本熊廣場」→「くまモンスクエア」）。只回傳你確定存在的地點；不確定就回傳空陣列。',
      messages: [{ role: 'user', content: q }],
    });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new Error('API 金鑰無效，請到設定重新輸入');
    if (err instanceof Anthropic.RateLimitError) throw new Error('請求太頻繁，請稍等一下再試');
    if (err instanceof Anthropic.APIConnectionError) throw new Error('連不上 Claude API');
    if (err instanceof Anthropic.APIError) throw new Error(`Claude API 錯誤（${err.status}）`);
    throw err;
  }
  if (resp.stop_reason !== 'end_turn') return [];
  try {
    const names = JSON.parse(resp.content.filter(b => b.type === 'text').map(b => b.text).join('')).names || [];
    return [...new Set(names.map(n => String(n).trim()).filter(Boolean))].slice(0, 3);
  } catch (e) { return []; }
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

return { searchPlace, toJapanese, scanArea, fetchRates, aiPlan, AI_MODEL };
})();
