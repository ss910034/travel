// 多人同步：Firebase Realtime Database（REST + Server-Sent Events，不需 SDK）
// 每個旅程存在 /trips/{房間代碼}，只上傳有變動的欄位（days、expenses…），降低互相覆蓋的機會
const Sync = (() => {
'use strict';

let es = null, base = '', remote = null, lastSynced = {}, handlers = {}, firstEvent = true;

function normalizeDb(url) {
  url = String(url || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.(firebaseio\.com|firebasedatabase\.app)$/i.test(url)) {
    throw new Error('資料庫網址格式不對，應該像 https://xxx-default-rtdb.firebaseio.com');
  }
  return url;
}

function setAt(obj, path, value, merge) {
  const keys = path.split('/').filter(Boolean);
  if (!keys.length) {
    if (merge) return Object.assign(obj || {}, value || {});
    return value;
  }
  obj = obj || {};
  let cur = obj;
  keys.slice(0, -1).forEach(k => { if (typeof cur[k] !== 'object' || cur[k] === null) cur[k] = {}; cur = cur[k]; });
  const last = keys[keys.length - 1];
  if (merge) cur[last] = Object.assign(cur[last] || {}, value || {});
  else if (value === null) delete cur[last];
  else cur[last] = value;
  return obj;
}

function connect({ dbUrl, room, onRemote, onStatus, getLocal }) {
  disconnect();
  room = String(room || '').trim();
  if (!/^[A-Za-z0-9_-]{6,40}$/.test(room)) throw new Error('房間代碼需 6–40 個英數字');
  base = normalizeDb(dbUrl) + '/trips/' + room;
  handlers = { onRemote, onStatus, getLocal };
  remote = null; lastSynced = {}; firstEvent = true;
  onStatus('connecting');
  es = new EventSource(base + '.json');
  const handle = merge => e => {
    const msg = JSON.parse(e.data);
    remote = setAt(remote, msg.path, msg.data, merge);
    if (firstEvent) {
      firstEvent = false;
      onStatus('online');
      if (!remote || !Object.keys(remote).length) {
        // 房間是空的：把自己的行程上傳當作初始內容
        push(getLocal(), true);
        return;
      }
    }
    if (!remote) return;
    // 自己剛寫入的回音就略過
    const changed = Object.keys(remote).some(k => JSON.stringify(remote[k]) !== lastSynced[k]);
    Object.keys(remote).forEach(k => { lastSynced[k] = JSON.stringify(remote[k]); });
    if (changed) onRemote(remote);
  };
  es.addEventListener('put', handle(false));
  es.addEventListener('patch', handle(true));
  es.addEventListener('cancel', () => { onStatus('denied'); disconnect(true); });
  es.addEventListener('auth_revoked', () => { onStatus('denied'); disconnect(true); });
  es.onerror = () => { if (es) onStatus(es.readyState === EventSource.CLOSED ? 'offline' : 'connecting'); };
}

async function push(shared, all) {
  if (!base || !shared) return;
  const changes = {};
  Object.keys(shared).forEach(k => {
    const s = JSON.stringify(shared[k] ?? null);
    if (all || s !== lastSynced[k]) { changes[k] = shared[k] ?? null; lastSynced[k] = s; }
  });
  if (!Object.keys(changes).length) return;
  try {
    const res = await fetch(base + '.json', { method: 'PATCH', body: JSON.stringify(changes) });
    if (!res.ok) throw new Error(res.status);
  } catch (e) {
    // 寫入失敗：清掉紀錄，下次再試
    Object.keys(changes).forEach(k => { delete lastSynced[k]; });
    handlers.onStatus && handlers.onStatus('error');
  }
}

function disconnect(keepStatus) {
  if (es) { es.close(); es = null; }
  base = '';
  if (!keepStatus && handlers.onStatus) handlers.onStatus('off');
}

const isOn = () => !!base;

return { connect, push, disconnect, isOn };
})();
