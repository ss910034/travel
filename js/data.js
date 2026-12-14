// 景點情報資料庫（簡單版：台北）
// cost = 每人預估花費 (NT$)，stay = 建議停留分鐘，heat = 熱門度 1~5（顯示成星星）
const CATEGORIES = {
  landmark: { label: '地標', color: '#ffd23f', icon: '★' },
  food:     { label: '美食', color: '#ff5d8f', icon: '◆' },
  culture:  { label: '文化', color: '#4cc9f0', icon: '▲' },
  nature:   { label: '自然', color: '#57cc99', icon: '♣' },
  shop:     { label: '購物', color: '#c77dff', icon: '$' },
  relax:    { label: '放鬆', color: '#f4a261', icon: '~' },
};

const DEFAULT_SPOTS = [
  { id: 's101',  name: '台北101',       cat: 'landmark', lat: 25.0340, lng: 121.5645, stay: 90,  cost: 600, heat: 5, desc: '89 樓觀景台，俯瞰整座城市。' },
  { id: 'sxs',   name: '象山步道',       cat: 'nature',   lat: 25.0273, lng: 121.5767, stay: 80,  cost: 0,   heat: 4, desc: '20 分鐘登頂，拍 101 夜景的最佳位置。' },
  { id: 'sgf',   name: '國父紀念館',     cat: 'culture',  lat: 25.0400, lng: 121.5602, stay: 45,  cost: 0,   heat: 3, desc: '整點衛兵交接，廣場適合散步。' },
  { id: 'ssy',   name: '松山文創園區',   cat: 'culture',  lat: 25.0437, lng: 121.5606, stay: 60,  cost: 100, heat: 3, desc: '老菸廠改建，展覽與設計小店。' },
  { id: 'sxy',   name: '信義商圈',       cat: 'shop',     lat: 25.0365, lng: 121.5670, stay: 120, cost: 1500,heat: 4, desc: '百貨一條街，逛到腿軟。' },
  { id: 'srh',   name: '饒河夜市',       cat: 'food',     lat: 25.0510, lng: 121.5775, stay: 90,  cost: 350, heat: 5, desc: '胡椒餅排隊名店，夜市入口的慈祐宮很好拍。' },
  { id: 'szz',   name: '中正紀念堂',     cat: 'culture',  lat: 25.0350, lng: 121.5219, stay: 60,  cost: 0,   heat: 4, desc: '白色大牌樓與寬廣廣場。' },
  { id: 'syk',   name: '永康街',         cat: 'food',     lat: 25.0330, lng: 121.5297, stay: 75,  cost: 400, heat: 4, desc: '小籠包、芒果冰、手搖飲聚集地。' },
  { id: 'shs',   name: '華山1914',       cat: 'culture',  lat: 25.0441, lng: 121.5294, stay: 60,  cost: 150, heat: 3, desc: '酒廠變身文創基地，常有快閃展。' },
  { id: 'stp',   name: '台北車站',       cat: 'landmark', lat: 25.0478, lng: 121.5170, stay: 20,  cost: 0,   heat: 2, desc: '交通樞紐，行程起點的好選擇。' },
  { id: 'sxm',   name: '西門町',         cat: 'shop',     lat: 25.0421, lng: 121.5081, stay: 120, cost: 800, heat: 5, desc: '潮流、電影、街頭小吃，年輕人的地盤。' },
  { id: 'slsh',  name: '龍山寺',         cat: 'culture',  lat: 25.0372, lng: 121.4999, stay: 40,  cost: 0,   heat: 4, desc: '百年古剎，香火鼎盛。' },
  { id: 'snx',   name: '寧夏夜市',       cat: 'food',     lat: 25.0560, lng: 121.5154, stay: 80,  cost: 300, heat: 4, desc: '在地人愛去的小吃夜市。' },
  { id: 'sddc',  name: '大稻埕碼頭',     cat: 'landmark', lat: 25.0562, lng: 121.5083, stay: 60,  cost: 100, heat: 4, desc: '河岸夕陽 + 貨櫃市集，傍晚必去。' },
  { id: 'ssl',   name: '士林夜市',       cat: 'food',     lat: 25.0880, lng: 121.5241, stay: 100, cost: 400, heat: 5, desc: '台北最大夜市，豪大雞排的發源地。' },
  { id: 'sys',   name: '圓山大飯店',     cat: 'landmark', lat: 25.0787, lng: 121.5263, stay: 45,  cost: 0,   heat: 3, desc: '宮殿式建築，還有神秘密道傳說。' },
  { id: 'smlh',  name: '美麗華摩天輪',   cat: 'relax',    lat: 25.0833, lng: 121.5575, stay: 60,  cost: 200, heat: 3, desc: '晚上搭摩天輪看內湖夜景。' },
  { id: 'sgg',   name: '故宮博物院',     cat: 'culture',  lat: 25.1024, lng: 121.5485, stay: 150, cost: 350, heat: 5, desc: '翠玉白菜與肉形石，鎮館之寶。' },
  { id: 'sbt',   name: '北投溫泉',       cat: 'relax',    lat: 25.1366, lng: 121.5067, stay: 150, cost: 800, heat: 4, desc: '泡湯 + 地熱谷，放鬆一下。' },
  { id: 'smk',   name: '貓空纜車',       cat: 'nature',   lat: 24.9682, lng: 121.5888, stay: 120, cost: 240, heat: 4, desc: '纜車上山喝茶看夜景。' },
];

// 地圖範圍（經緯度 → 地圖座標）
const MAP_BOUNDS = { latMin: 24.955, latMax: 25.150, lngMin: 121.470, lngMax: 121.610 };
// 每 1km = 100 單位
const MAP_W = Math.round((MAP_BOUNDS.lngMax - MAP_BOUNDS.lngMin) * 111 * Math.cos(25 * Math.PI / 180) * 100);
const MAP_H = Math.round((MAP_BOUNDS.latMax - MAP_BOUNDS.latMin) * 111 * 100);

// 河流（經緯度折線，示意用）
const RIVERS = [
  // 淡水河：西側由南往北
  { w: 60, pts: [[25.005,121.470],[25.020,121.488],[25.035,121.496],[25.050,121.506],[25.065,121.508],[25.080,121.505],[25.100,121.495],[25.125,121.480],[25.150,121.470]] },
  // 新店溪：南方匯入
  { w: 45, pts: [[24.955,121.545],[24.975,121.540],[24.995,121.530],[25.010,121.515],[25.020,121.500],[25.030,121.494]] },
  // 基隆河：東邊繞到北邊再匯入
  { w: 40, pts: [[25.050,121.610],[25.058,121.590],[25.070,121.578],[25.078,121.562],[25.075,121.545],[25.073,121.532],[25.080,121.520],[25.090,121.512],[25.098,121.500]] },
];

// 綠地（中心 + 半徑 km）
const PARKS = [
  { lat: 25.032, lng: 121.536, r: 0.45, name: '大安森林' },
  { lat: 25.026, lng: 121.580, r: 0.7,  name: '四獸山' },
  { lat: 24.972, lng: 121.585, r: 1.6,  name: '貓空山區' },
  { lat: 25.125, lng: 121.545, r: 2.2,  name: '陽明山麓' },
  { lat: 25.095, lng: 121.580, r: 1.2,  name: '內湖山區' },
  { lat: 25.070, lng: 121.522, r: 0.35, name: '花博公園' },
];

// 區域標籤
const DISTRICTS = [
  { lat: 25.033, lng: 121.567, name: '信義' },
  { lat: 25.027, lng: 121.543, name: '大安' },
  { lat: 25.037, lng: 121.505, name: '萬華' },
  { lat: 25.060, lng: 121.512, name: '大同' },
  { lat: 25.062, lng: 121.540, name: '中山' },
  { lat: 25.093, lng: 121.528, name: '士林' },
  { lat: 25.132, lng: 121.500, name: '北投' },
  { lat: 25.080, lng: 121.580, name: '內湖' },
  { lat: 25.058, lng: 121.565, name: '松山' },
  { lat: 24.990, lng: 121.565, name: '文山' },
];
