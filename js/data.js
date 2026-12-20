// 九州景點情報資料庫
// cost = 每人預估花費（日圓），stay = 建議停留分鐘，heat = 熱門度 1~5
// 座標為大略位置，出發前請再以地圖確認
const CATEGORIES = {
  landmark: { label: '地標', color: '#ffd23f', icon: '★' },
  food:     { label: '美食', color: '#ff5d8f', icon: '◆' },
  culture:  { label: '文化', color: '#4cc9f0', icon: '▲' },
  nature:   { label: '自然', color: '#57cc99', icon: '♣' },
  shop:     { label: '購物', color: '#c77dff', icon: '$' },
  onsen:    { label: '溫泉', color: '#f4a261', icon: '♨' },
  transport:{ label: '交通', color: '#e6e8ee', icon: '✈' },
};

const AREAS = ['福岡', '北九州', '佐賀', '長崎', '熊本', '大分', '宮崎', '鹿兒島'];

const DEFAULT_SPOTS = [
  // ---- 福岡 ----
  { id: 'fk-hakata',  area: '福岡', name: '博多站',             ja: '博多駅',             cat: 'transport', lat: 33.5902, lng: 130.4207, stay: 30,  cost: 0,    heat: 3, desc: '九州交通樞紐，新幹線與機場線都在這。' },
  { id: 'fk-yatai',   area: '福岡', name: '中洲屋台',           ja: '中洲屋台',           cat: 'food',     lat: 33.5925, lng: 130.4047, stay: 90,  cost: 3000, heat: 5, desc: '河邊路邊攤，拉麵、關東煮、烤雞串配啤酒。' },
  { id: 'fk-ichiran', area: '福岡', name: '一蘭拉麵 總本店',     ja: '一蘭 本社総本店',     cat: 'food',     lat: 33.5927, lng: 130.4057, stay: 45,  cost: 1200, heat: 4, desc: '豚骨拉麵代表，24 小時營業。' },
  { id: 'fk-kushida', area: '福岡', name: '櫛田神社',           ja: '櫛田神社',           cat: 'culture',  lat: 33.5930, lng: 130.4106, stay: 30,  cost: 0,    heat: 3, desc: '博多總鎮守，祇園山笠的飾山常設展示。' },
  { id: 'fk-canal',   area: '福岡', name: '博多運河城',         ja: 'キャナルシティ博多', cat: 'shop',     lat: 33.5897, lng: 130.4110, stay: 120, cost: 5000, heat: 4, desc: '運河貫穿的大型購物中心，有噴水秀。' },
  { id: 'fk-tenjin',  area: '福岡', name: '天神商圈',           ja: '天神',               cat: 'shop',     lat: 33.5903, lng: 130.3990, stay: 150, cost: 8000, heat: 4, desc: '百貨、地下街、藥妝一次逛完。' },
  { id: 'fk-yanagi',  area: '福岡', name: '柳橋連合市場',       ja: '柳橋連合市場',       cat: 'food',     lat: 33.5868, lng: 130.4045, stay: 60,  cost: 2000, heat: 3, desc: '博多的廚房，海鮮丼早午餐。' },
  { id: 'fk-ohori',   area: '福岡', name: '大濠公園',           ja: '大濠公園',           cat: 'nature',   lat: 33.5862, lng: 130.3762, stay: 60,  cost: 0,    heat: 3, desc: '湖畔散步，旁邊就是福岡城跡。' },
  { id: 'fk-tower',   area: '福岡', name: '福岡塔',             ja: '福岡タワー',         cat: 'landmark', lat: 33.5933, lng: 130.3515, stay: 60,  cost: 1000, heat: 4, desc: '海濱百道的 234m 地標，夜景很美。' },
  { id: 'fk-dazaifu', area: '福岡', name: '太宰府天滿宮',       ja: '太宰府天満宮',       cat: 'culture',  lat: 33.5215, lng: 130.5349, stay: 120, cost: 1000, heat: 5, desc: '學問之神，參道上必吃梅枝餅。' },
  { id: 'fk-itoshima',area: '福岡', name: '糸島 二見浦夫婦岩',  ja: '桜井二見ヶ浦',       cat: 'nature',   lat: 33.6406, lng: 130.1948, stay: 90,  cost: 0,    heat: 4, desc: '海中白色鳥居，夕陽名所，沿途有海景咖啡。' },
  { id: 'fk-yanagawa',area: '福岡', name: '柳川遊船',           ja: '柳川川下り',         cat: 'nature',   lat: 33.1630, lng: 130.4060, stay: 120, cost: 1800, heat: 4, desc: '搭小船遊水鄉，再吃一份鰻魚蒸籠飯。' },
  // ---- 北九州 ----
  { id: 'kk-mojiko',  area: '北九州', name: '門司港懷舊區',     ja: '門司港レトロ',       cat: 'landmark', lat: 33.9450, lng: 130.9617, stay: 120, cost: 1500, heat: 4, desc: '大正浪漫建築群，必吃燒咖哩。' },
  { id: 'kk-kokura',  area: '北九州', name: '小倉城',           ja: '小倉城',             cat: 'culture',  lat: 33.8845, lng: 130.8742, stay: 60,  cost: 350,  heat: 3, desc: '重建天守閣，旁邊有日式庭園。' },
  { id: 'kk-tanga',   area: '北九州', name: '旦過市場',         ja: '旦過市場',           cat: 'food',     lat: 33.8829, lng: 130.8795, stay: 60,  cost: 1500, heat: 3, desc: '北九州的廚房，小吃與熟食。' },
  { id: 'kk-kawachi', area: '北九州', name: '河內藤園',         ja: '河内藤園',           cat: 'nature',   lat: 33.8370, lng: 130.8070, stay: 90,  cost: 1500, heat: 4, desc: '紫藤花隧道（4–5 月）與楓葉季，需預約。' },
  // ---- 佐賀 ----
  { id: 'sg-takeo',   area: '佐賀', name: '武雄溫泉樓門',       ja: '武雄温泉楼門',       cat: 'onsen',    lat: 33.1946, lng: 130.0185, stay: 90,  cost: 800,  heat: 3, desc: '朱紅色龍宮城樓門，泡一下千年古湯。' },
  { id: 'sg-library', area: '佐賀', name: '武雄市圖書館',       ja: '武雄市図書館',       cat: 'culture',  lat: 33.1957, lng: 130.0151, stay: 45,  cost: 500,  heat: 3, desc: '被稱為最美圖書館，附設咖啡。' },
  { id: 'sg-ureshino',area: '佐賀', name: '嬉野溫泉',           ja: '嬉野温泉',           cat: 'onsen',    lat: 33.1003, lng: 129.9893, stay: 120, cost: 1500, heat: 4, desc: '日本三大美肌之湯，必吃溫泉湯豆腐。' },
  { id: 'sg-yutoku',  area: '佐賀', name: '祐德稻荷神社',       ja: '祐徳稲荷神社',       cat: 'culture',  lat: 33.1131, lng: 130.1197, stay: 75,  cost: 300,  heat: 4, desc: '懸崖上的朱紅本殿，被稱為鎮西日光。' },
  { id: 'sg-karatsu', area: '佐賀', name: '唐津城',             ja: '唐津城',             cat: 'culture',  lat: 33.4567, lng: 129.9765, stay: 60,  cost: 500,  heat: 3, desc: '海邊的舞鶴城，附近可吃呼子烏賊。' },
  // ---- 長崎 ----
  { id: 'ng-peace',   area: '長崎', name: '和平公園/原爆資料館', ja: '平和公園',           cat: 'culture',  lat: 32.7735, lng: 129.8636, stay: 90,  cost: 200,  heat: 4, desc: '和平祈念像與原爆資料館。' },
  { id: 'ng-megane',  area: '長崎', name: '眼鏡橋',             ja: '眼鏡橋',             cat: 'landmark', lat: 32.7487, lng: 129.8803, stay: 30,  cost: 0,    heat: 3, desc: '倒影成眼鏡的石拱橋，找找愛心石。' },
  { id: 'ng-china',   area: '長崎', name: '新地中華街',         ja: '長崎新地中華街',     cat: 'food',     lat: 32.7419, lng: 129.8761, stay: 60,  cost: 1500, heat: 3, desc: '角煮包、什錦燒賣、皿烏龍麵。' },
  { id: 'ng-shikairo',area: '長崎', name: '四海樓',             ja: '四海樓',             cat: 'food',     lat: 32.7357, lng: 129.8707, stay: 60,  cost: 1500, heat: 4, desc: '長崎強棒麵的發源店。' },
  { id: 'ng-glover',  area: '長崎', name: '哥拉巴園',           ja: 'グラバー園',         cat: 'culture',  lat: 32.7341, lng: 129.8695, stay: 90,  cost: 620,  heat: 4, desc: '山坡上的西洋古宅，俯瞰長崎港。' },
  { id: 'ng-inasa',   area: '長崎', name: '稻佐山夜景',         ja: '稲佐山',             cat: 'landmark', lat: 32.7553, lng: 129.8478, stay: 90,  cost: 1250, heat: 5, desc: '世界新三大夜景，搭纜車上山。' },
  { id: 'ng-gunkan',  area: '長崎', name: '軍艦島',             ja: '端島（軍艦島）',     cat: 'culture',  lat: 32.6278, lng: 129.7386, stay: 180, cost: 4500, heat: 4, desc: '廢墟島，需搭登島船團（看天候）。' },
  { id: 'ng-htb',     area: '長崎', name: '豪斯登堡',           ja: 'ハウステンボス',     cat: 'landmark', lat: 33.0857, lng: 129.7880, stay: 300, cost: 7600, heat: 4, desc: '荷蘭風主題樂園，晚上燈光秀。' },
  // ---- 熊本 ----
  { id: 'km-castle',  area: '熊本', name: '熊本城',             ja: '熊本城',             cat: 'culture',  lat: 32.8063, lng: 130.7059, stay: 90,  cost: 800,  heat: 5, desc: '日本三大名城，地震後修復中可走特別步道。' },
  { id: 'km-suizenji',area: '熊本', name: '水前寺成趣園',       ja: '水前寺成趣園',       cat: 'nature',   lat: 32.7909, lng: 130.7342, stay: 60,  cost: 400,  heat: 3, desc: '縮景東海道五十三次的回遊式庭園。' },
  { id: 'km-shimotori',area:'熊本', name: '下通商店街',         ja: '下通アーケード',     cat: 'shop',     lat: 32.8019, lng: 130.7116, stay: 90,  cost: 3000, heat: 3, desc: '熊本熊廣場就在附近，晚上吃馬肉刺身。' },
  { id: 'fk-ichiran-mori', area: '福岡', name: '一蘭之森 糸島', ja: '一蘭の森', cat: 'food', lat: 33.5700, lng: 130.1880, stay: 75, cost: 1500, heat: 3, gq: '一蘭の森 糸島', alias: '一蘭之森 一蘭森林 糸島店 ichiran', desc: '一蘭的製麵工廠，可參觀製程、吃限定拉麵。位置為概略，導航用名稱搜尋。' },
  { id: 'kk-outlet', area: '北九州', name: '北九州 Outlet', ja: 'ジ アウトレット北九州', cat: 'shop', lat: 33.8722, lng: 130.8108, stay: 150, cost: 5000, heat: 3, gq: 'THE OUTLETS KITAKYUSHU', alias: 'outlet outlets アウトレット 暢貨中心 the outlets kitakyushu 八幡', desc: '前太空世界樂園舊址，JR スペースワールド站步行約 7 分鐘。位置為概略，導航用名稱搜尋。' },
  { id: 'km-kumamon',  area: '熊本', name: '熊本熊廣場',         ja: 'くまモンスクエア',   cat: 'landmark', lat: 32.8030, lng: 130.7117, stay: 45,  cost: 0,    heat: 4, gq: 'くまモンスクエア 熊本', desc: '熊本熊的辦公室，有部長室與表演時段，免費入場。', alias: '熊本熊 くまもん kumamon' },
  { id: 'km-kumaport', area: '熊本', name: '熊本熊港八代（熊本熊公園）', ja: 'くまモンポート八代', cat: 'landmark', lat: 32.5200, lng: 130.5560, stay: 60, cost: 0, heat: 3, gq: 'くまモンポート八代', desc: '八代港郵輪碼頭旁的くまモンパーク，有 84 隻熊本熊像。位置為概略，導航用名稱搜尋。', alias: '熊本熊公園 港八代 八代港 くまモンパーク kumamon port' },
  { id: 'km-aso',     area: '熊本', name: '阿蘇火山口',         ja: '阿蘇山 中岳火口',    cat: 'nature',   lat: 32.8846, lng: 131.0850, stay: 90,  cost: 0,    heat: 5, desc: '活火山口近距離觀看，依火山情況開放。' },
  { id: 'km-kusasen', area: '熊本', name: '草千里之濱',         ja: '草千里ヶ浜',         cat: 'nature',   lat: 32.8861, lng: 131.0581, stay: 60,  cost: 0,    heat: 4, desc: '火山口草原，可以騎馬。' },
  { id: 'km-kurokawa',area: '熊本', name: '黑川溫泉',           ja: '黒川温泉',           cat: 'onsen',    lat: 33.0750, lng: 131.1387, stay: 180, cost: 1500, heat: 5, desc: '買入湯手形木牌，一次泡三家露天風呂。' },
  // ---- 大分 ----
  { id: 'ot-kinrin',  area: '大分', name: '由布院 金鱗湖',       ja: '金鱗湖',             cat: 'nature',   lat: 33.2667, lng: 131.3692, stay: 45,  cost: 0,    heat: 4, desc: '清晨湖面起霧最夢幻。' },
  { id: 'ot-yunotsubo',area:'大分', name: '湯之坪街道',         ja: '湯の坪街道',         cat: 'shop',     lat: 33.2647, lng: 131.3628, stay: 120, cost: 3000, heat: 5, desc: '由布院的小店街，B-speak 蛋糕捲、可樂餅。' },
  { id: 'ot-jigoku',  area: '大分', name: '別府地獄巡禮',       ja: '別府地獄めぐり',     cat: 'onsen',    lat: 33.3157, lng: 131.4719, stay: 150, cost: 2200, heat: 5, desc: '海地獄、血池地獄等七大地獄溫泉景觀。' },
  { id: 'ot-mushi',   area: '大分', name: '地獄蒸工房 鐵輪',     ja: '地獄蒸し工房 鉄輪',  cat: 'food',     lat: 33.3172, lng: 131.4775, stay: 60,  cost: 1500, heat: 4, desc: '用溫泉蒸氣自己蒸海鮮蔬菜。' },
  { id: 'ot-takegawara',area:'大分',name: '竹瓦溫泉',           ja: '竹瓦温泉',           cat: 'onsen',    lat: 33.2805, lng: 131.5039, stay: 60,  cost: 300,  heat: 3, desc: '明治時代的公共溫泉，可體驗砂湯。' },
  // ---- 宮崎 ----
  { id: 'mz-takachiho',area:'宮崎', name: '高千穗峽',           ja: '高千穂峡',           cat: 'nature',   lat: 32.7028, lng: 131.3006, stay: 120, cost: 4100, heat: 5, desc: '划小船看真名井瀑布，船要早點預約。' },
  { id: 'mz-aoshima', area: '宮崎', name: '青島神社',           ja: '青島神社',           cat: 'culture',  lat: 31.8053, lng: 131.4744, stay: 60,  cost: 0,    heat: 4, desc: '被「鬼之洗衣板」岩石包圍的小島神社。' },
  { id: 'mz-udo',     area: '宮崎', name: '鵜戶神宮',           ja: '鵜戸神宮',           cat: 'culture',  lat: 31.6497, lng: 131.4675, stay: 60,  cost: 0,    heat: 4, desc: '建在海蝕洞裡的神社，丟運玉許願。' },
  // ---- 鹿兒島 ----
  { id: 'kg-tenmonkan',area:'鹿兒島', name: '天文館',           ja: '天文館',             cat: 'food',     lat: 31.5911, lng: 130.5560, stay: 120, cost: 3000, heat: 4, desc: '黑豬肉涮涮鍋、白熊刨冰本店。' },
  { id: 'kg-sengan',  area: '鹿兒島', name: '仙巖園',           ja: '仙巌園',             cat: 'culture',  lat: 31.6178, lng: 130.5764, stay: 90,  cost: 1600, heat: 4, desc: '島津家庭園，以櫻島為借景。' },
  { id: 'kg-shiroyama',area:'鹿兒島', name: '城山展望台',       ja: '城山展望台',         cat: 'landmark', lat: 31.5975, lng: 130.5508, stay: 40,  cost: 0,    heat: 3, desc: '眺望櫻島與市區的最佳角度。' },
  { id: 'kg-sakura',  area: '鹿兒島', name: '櫻島 湯之平展望所', ja: '湯之平展望所',       cat: 'nature',   lat: 31.5939, lng: 130.6380, stay: 90,  cost: 200,  heat: 5, desc: '搭 15 分鐘渡輪上活火山島。' },
  { id: 'kg-ibusuki', area: '鹿兒島', name: '指宿砂蒸溫泉',     ja: '砂むし会館 砂楽',    cat: 'onsen',    lat: 31.2236, lng: 130.6449, stay: 90,  cost: 1500, heat: 4, desc: '躺在熱沙裡蒸 10 分鐘，全身暢快。' },
  { id: 'kg-kirishima',area:'鹿兒島', name: '霧島神宮',         ja: '霧島神宮',           cat: 'culture',  lat: 31.8586, lng: 130.8714, stay: 60,  cost: 0,    heat: 3, desc: '朱紅社殿藏在森林中，附近有霧島溫泉鄉。' },
  // ---- 機場與主要車站（行程起點/終點） ----
  { id: 'ap-fuk', area: '福岡',   name: '福岡機場',       ja: '福岡空港',         cat: 'transport', lat: 33.5859, lng: 130.4507, stay: 60, cost: 0, heat: 4, desc: '離博多站只要地鐵 5 分鐘；國際線航廈在另一側，有接駁巴士。' },
  { id: 'ap-kkj', area: '北九州', name: '北九州機場',     ja: '北九州空港',       cat: 'transport', lat: 33.8459, lng: 131.0349, stay: 60, cost: 0, heat: 2, desc: '海上機場，搭巴士到小倉站約 35 分鐘。' },
  { id: 'ap-hsg', area: '佐賀',   name: '佐賀機場',       ja: '九州佐賀国際空港', cat: 'transport', lat: 33.1497, lng: 130.3022, stay: 60, cost: 0, heat: 2, desc: '有台灣直飛航班，搭巴士到佐賀站約 35 分鐘。' },
  { id: 'ap-ngs', area: '長崎',   name: '長崎機場',       ja: '長崎空港',         cat: 'transport', lat: 32.9169, lng: 129.9136, stay: 60, cost: 0, heat: 3, desc: '海上機場，搭巴士到長崎站約 45 分鐘。' },
  { id: 'ap-kmj', area: '熊本',   name: '熊本機場',       ja: '阿蘇くまもと空港', cat: 'transport', lat: 32.8373, lng: 130.8551, stay: 60, cost: 0, heat: 3, desc: '有台灣直飛航班，往熊本市區或阿蘇都方便。' },
  { id: 'ap-oit', area: '大分',   name: '大分機場',       ja: '大分空港',         cat: 'transport', lat: 33.4794, lng: 131.7370, stay: 60, cost: 0, heat: 2, desc: '搭巴士到別府約 45 分鐘。' },
  { id: 'ap-kmi', area: '宮崎',   name: '宮崎機場',       ja: '宮崎ブーゲンビリア空港', cat: 'transport', lat: 31.8772, lng: 131.4486, stay: 60, cost: 0, heat: 2, desc: '離宮崎站搭 JR 約 10 分鐘。' },
  { id: 'ap-koj', area: '鹿兒島', name: '鹿兒島機場',     ja: '鹿児島空港',       cat: 'transport', lat: 31.8034, lng: 130.7194, stay: 60, cost: 0, heat: 3, desc: '搭巴士到鹿兒島中央站約 40 分鐘。' },
  { id: 'st-kokura',  area: '北九州', name: '小倉站',       ja: '小倉駅',       cat: 'transport', lat: 33.8866, lng: 130.8826, stay: 20, cost: 0, heat: 3, desc: '新幹線停靠站，北九州的玄關。' },
  { id: 'st-saga',    area: '佐賀',   name: '佐賀站',       ja: '佐賀駅',       cat: 'transport', lat: 33.2643, lng: 130.2975, stay: 20, cost: 0, heat: 2, desc: '佐賀市中心車站。' },
  { id: 'st-nagasaki',area: '長崎',   name: '長崎站',       ja: '長崎駅',       cat: 'transport', lat: 32.7524, lng: 129.8696, stay: 20, cost: 0, heat: 3, desc: '西九州新幹線終點，路面電車在站前。' },
  { id: 'st-kumamoto',area: '熊本',   name: '熊本站',       ja: '熊本駅',       cat: 'transport', lat: 32.7898, lng: 130.6886, stay: 20, cost: 0, heat: 3, desc: '新幹線停靠站，搭市電到熊本城約 15 分鐘。' },
  { id: 'st-oita',    area: '大分',   name: '大分站',       ja: '大分駅',       cat: 'transport', lat: 33.2333, lng: 131.6066, stay: 20, cost: 0, heat: 2, desc: '大分市中心車站。' },
  { id: 'st-beppu',   area: '大分',   name: '別府站',       ja: '別府駅',       cat: 'transport', lat: 33.2789, lng: 131.5004, stay: 20, cost: 0, heat: 3, desc: '往地獄巡禮的巴士在這裡搭。' },
  { id: 'st-yufuin',  area: '大分',   name: '由布院站',     ja: '由布院駅',     cat: 'transport', lat: 33.2627, lng: 131.3561, stay: 20, cost: 0, heat: 3, desc: '觀光列車「由布院之森」終點站。' },
  { id: 'st-miyazaki',area: '宮崎',   name: '宮崎站',       ja: '宮崎駅',       cat: 'transport', lat: 31.9155, lng: 131.4320, stay: 20, cost: 0, heat: 2, desc: '宮崎市中心車站。' },
  { id: 'st-kagoshima',area:'鹿兒島', name: '鹿兒島中央站', ja: '鹿児島中央駅', cat: 'transport', lat: 31.5838, lng: 130.5413, stay: 20, cost: 0, heat: 3, desc: '九州新幹線終點，站上有摩天輪。' },
];

// 九州範圍（AI 推薦座標檢查與搜尋偏好用）
const REGION = {
  name: '九州',
  center: [32.75, 130.75],
  zoom: 8,
  bounds: { south: 30.9, north: 34.3, west: 128.5, east: 132.2 },
};

// 支援幣別：rates 皆為「1 日圓 = ? 該幣別」，之後可連網更新
const CURRENCIES = {
  JPY: { label: '日圓', symbol: '¥',   digits: 0 },
  TWD: { label: '台幣', symbol: 'NT$', digits: 0 },
  USD: { label: '美元', symbol: 'US$', digits: 2 },
  HKD: { label: '港幣', symbol: 'HK$', digits: 1 },
  KRW: { label: '韓元', symbol: '₩',   digits: 0 },
};
const DEFAULT_RATES = { JPY: 1, TWD: 0.21, USD: 0.0066, HKD: 0.052, KRW: 9.2 };

const EXPENSE_TYPES = {
  food:      '🍜 餐飲',
  transport: '🚄 交通',
  stay:      '🏨 住宿',
  ticket:    '🎫 門票',
  shopping:  '🛍 購物',
  other:     '📦 其他',
};
