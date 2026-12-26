import { Room, newSecret, validSecret, cleanName, MAX_MEMBERS, STALE_MS } from './room.js?v=07d4a830';
import { Compass, Locator, vector, formatDistance, sideOf, compassOf } from './geo.js?v=07d4a830';
import { sound, alertAligned, alertHunted } from './alert.js?v=07d4a830';
import { Radar } from './radar.js?v=07d4a830';

const $ = (id) => document.getElementById(id);
const body = document.body;
const NAME_KEY = 'lidi.name';

const radar = new Radar($('radar'), $('map'));
const compass = new Compass();
const locator = new Locator(onPosition, onLocateError);

let secret = new URLSearchParams(location.hash.slice(1)).get('k');
if (secret && !validSecret(secret)) secret = null;
const invited = !!secret;
let room = null;
let sharing = false;
let asked = false;
let full = false;
let problem = null;
let wake = null;
let course = null;

// ── 小工具 ──
let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 4500);
}
const store = {
  get() { try { return localStorage.getItem(NAME_KEY) ?? ''; } catch { return ''; } },
  set(v) { try { localStorage.setItem(NAME_KEY, v); } catch { /* 無痕模式可能禁止儲存 */ } },
};
const text = (el, v) => { if (el.textContent !== v) el.textContent = v; };

// ── 風格 ──
const NINJA_ART = ['seal', 'title', 'stamp', 'kunai', 'box', 'gauge', 'plank', 'gold', 'scroll', 'stroke'];
function pickSkin(name) {
  window.setSkin(name);
  const now = document.documentElement.dataset.skin;
  radar.setSkin(now);
  for (const b of $('skins').children) b.setAttribute('aria-pressed', b.dataset.skin === now);
  render();
}
$('skins').addEventListener('click', (e) => {
  const name = e.target.closest('button')?.dataset.skin;
  if (name) pickSkin(name);
});
// 先把另一套圖抓好，切換時才不會等。
window.addEventListener('load', () => {
  for (const n of NINJA_ART) new Image().src = `assets/ninja/${n}.webp?v=07d4a830`;
  document.fonts.load('800 16px "Brush Sub"', '北').catch(() => {});
});

// ── 進門 ──
body.dataset.stage = 'door';
$('name').value = cleanName(store.get());
if (invited) {
  text($('enter'), '進入結界');
  text($('status'), '有同伴正在召喚你');
}

$('gate').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (room) return;
  const name = cleanName($('name').value);
  if (!name) { toast('先報上你的稱號'); $('name').focus(); return; }
  if (!window.isSecureContext || !crypto.subtle || !navigator.geolocation) {
    toast('這個瀏覽器無法啟動雷達，請改用 Safari 或 Chrome 開啟');
    return;
  }
  store.set(name);
  $('name').blur();
  sound.unlock();
  secret ??= newSecret();
  history.replaceState(null, '', `#k=${secret}`);
  room = new Room(name, { onChange: render, onFull, onHunted });
  body.dataset.stage = 'live';
  $('knob').disabled = false;
  render();
  await room.open(secret);
  if (document.hidden) room.disconnect();
});

// 同一個分頁貼上別的邀請連結時，整頁重來。
window.addEventListener('hashchange', () => location.reload());

// ── 分享定位 ──
async function startSharing() {
  if (!room || full) return;
  asked = true;
  sharing = true;
  problem = null;
  const permit = Compass.permit(); // 必須緊接著點擊呼叫
  render();
  const ok = await permit;
  if (!sharing) return;
  if (!ok) toast('讀不到方向感測器，雷達改以北方朝上');
  if (!document.hidden) activate();
}

function activate() {
  compass.start();
  locator.start();
  keepAwake();
}

function deactivate() {
  setAligned(null);
  locator.stop();
  compass.stop();
  wake?.release().catch(() => {});
  wake = null;
  radar.me = null;
  course = null;
}

function stopSharing(why = null) {
  asked = true;
  sharing = false;
  problem = why;
  deactivate();
  room?.setPosition(null);
  render();
}

async function keepAwake() {
  try {
    const w = await navigator.wakeLock?.request('screen');
    if (sharing && !document.hidden) wake = w; else w?.release();
  } catch { /* 省電模式會拒絕，不影響使用 */ }
}

function onPosition(p) {
  radar.me = p;
  course = p.course;
  problem = null;
  room.setPosition(p);
  render();
}

function onLocateError(e) {
  if (e.code === 1) {
    stopSharing('定位權限被拒絕。請到手機設定或網址列旁的選單允許定位，再打開「分享定位」。');
  } else if (!radar.me) {
    problem = '訊號微弱。請確認手機的定位功能已開啟，或移動到窗邊、戶外。';
    render();
  }
}

function onFull() {
  if (full) return;
  full = true;
  sharing = false;
  deactivate();
  room.disconnect();
  render();
}

// ── 對準與被鎖定 ──
const AIM_IN = 10, AIM_OUT = 18; // 進入與離開的角度不同，手抖時才不會反覆觸發
const AIM_HOLD = 300; // 要停留一下才算，快速掃過不算
const AIM_MIN = 20; // 太近時 GPS 誤差比距離還大，方向不可信
let aimSince = 0;

function setAligned(id) {
  aimSince = 0;
  if (radar.aligned === !!id) return;
  radar.aligned = !!id;
  body.classList.toggle('aligned', !!id);
  room?.setAim(id);
  if (id) alertAligned();
}

function checkAim() {
  const p = radar.target && radar.peers.find((x) => x.id === radar.target);
  if (!p?.pos || !radar.me || !hasHeading() || Date.now() - p.seen > STALE_MS) return setAligned(null);
  const v = vector(radar.me, p.pos);
  const off = Math.abs(((v.bearing - radar.heading + 540) % 360) - 180);
  if (v.dist < Math.max(AIM_MIN, (radar.me.acc + p.pos.acc) / 2) || off > (radar.aligned ? AIM_OUT : AIM_IN)) return setAligned(null);
  if (radar.aligned) return;
  aimSince ||= performance.now();
  if (performance.now() - aimSince >= AIM_HOLD) { setAligned(p.id); render(); }
}

const huntedAt = new Map();
function onHunted(p) {
  if (!sharing || Date.now() - (huntedAt.get(p.id) ?? 0) < 8000) return; // 同一人不連續打擾
  huntedAt.set(p.id, Date.now());
  toast(`${p.name} 鎖定了你`);
  const f = $('flash');
  f.classList.remove('go');
  void f.offsetWidth; // 讓動畫能重新播放
  f.classList.add('go');
  alertHunted();
}
$('flash').addEventListener('animationend', () => $('flash').classList.remove('go'));

$('yes').addEventListener('click', startSharing);
$('no').addEventListener('click', () => stopSharing());
$('share').addEventListener('click', () => (sharing ? stopSharing() : startSharing()));

// ── 離開畫面就完全停止，回來才接上 ──
function pause() {
  if (!room) return;
  deactivate();
  room.disconnect();
}
document.addEventListener('visibilitychange', () => {
  if (!room || full) return;
  if (document.hidden) return pause();
  room.connect();
  if (sharing) activate();
  render();
});
window.addEventListener('pagehide', pause);
window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

// ── 控制台 ──
$('knob').addEventListener('click', () => { radar.cycle(); render(); });
$('near').addEventListener('click', () => { radar.zoom(-1); render(); });
$('far').addEventListener('click', () => { radar.zoom(1); render(); });
$('auto').addEventListener('click', () => { radar.auto = !radar.auto; render(); });
$('roads').addEventListener('click', () => {
  radar.roads = !radar.roads;
  if (!radar.roads) radar.clearMap();
  render();
});
$('sound').addEventListener('click', () => { sound.set(!sound.on); render(); });
let mapWarned = 0;
radar.onMapError = () => {
  if (Date.now() - mapWarned < 30000) return;
  mapWarned = Date.now();
  toast('部分道路載入失敗，雷達仍可正常使用');
};

$('invite').addEventListener('click', async () => {
  // openExternalBrowser=1 會讓 LINE 改用手機瀏覽器開啟，定位比較可靠。
  const url = `${location.origin}${location.pathname}?openExternalBrowser=1#k=${secret}`;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ title: '哩底叨位', text: `${room.name} 正在召喚你，打開雷達現身吧！`, url });
      return;
    } catch (e) { if (e.name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('召喚連結已複製，傳給朋友吧');
  } catch { prompt('複製這個連結傳給朋友', url); }
});

$('fresh').addEventListener('click', () => {
  if (!confirm('要離開這個結界嗎？\n新結界會有新的連結，需要重新召喚同伴。')) return;
  pause();
  location.replace(location.pathname);
});

// ── 畫面 ──
function show(view, title, detail) {
  body.dataset.view = view;
  if (title) { $('note-t').dataset.t = title; text($('note-t').firstChild, title); text($('note-p'), detail); }
}

function toggleTarget(id) {
  setAligned(null);
  radar.target = radar.target === id ? null : id;
  render();
}

const rows = new Map();
function row(id) {
  const li = document.createElement('li');
  li.innerHTML = '<button type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1 21 22 12 17 3 22Z"/></svg><span><b></b><small></small></span><em></em></button>';
  const btn = li.firstChild;
  btn.addEventListener('click', () => toggleTarget(id));
  return { li, btn, svg: btn.querySelector('svg'), name: btn.querySelector('b'), sub: btn.querySelector('small'), dist: btn.querySelector('em') };
}

function describe(p) {
  if (!p.pos) return { sub: '氣息封印中，沒有分享定位', dist: '' };
  if (!radar.me) return { sub: '分享你的定位後才能感應方位', dist: '' };
  const v = vector(radar.me, p.pos);
  const rel = v.bearing - radar.goal;
  const age = Date.now() - p.seen;
  const where = v.dist < Math.max(8, Math.min(40, (radar.me.acc + p.pos.acc) / 2)) ? '近在咫尺，抬頭找找看'
    : hasHeading() ? `在你的${sideOf(rel)}` : `在你的${compassOf(v.bearing)}`;
  const sub = age > STALE_MS ? `氣息微弱，${Math.round(age / 1000)} 秒前的位置`
    : p.pos.acc > 60 ? `${where}（誤差約 ${formatDistance(p.pos.acc)}）` : where;
  return { sub, dist: formatDistance(v.dist), rel, where };
}

const hasHeading = () => compass.heading !== null || course !== null;

function render() {
  if (!room) return;
  const peers = [...room.peers.values()].sort((a, b) => a.joined - b.joined);
  if (radar.target && !room.peers.has(radar.target)) radar.target = null;
  // 雙向：自己沒分享時，也看不到別人的位置。
  radar.peers = sharing ? peers : [];

  if (full) show('note', '結界已滿', `這個結界最多 ${MAX_MEMBERS} 人。請朋友空出位置後，重新整理再試。`);
  else if (!asked) show('ask');
  else if (!sharing) show('note', '座標封印中', problem ?? '互相分享才看得到彼此。打開下方「分享定位」就能啟動雷達。');
  else if (!radar.me) show('note', '感應座標中', problem ?? '如果跳出詢問，請選擇允許定位。');
  else show('radar');

  text($('status'), full ? '無法進入' : !room.online ? '連線中…'
    : peers.length ? `感應到 ${peers.length} 位同伴` : '結界已展開');
  body.dataset.link = room.online ? 'on' : 'off';
  $('share').setAttribute('aria-checked', sharing);
  $('share').disabled = full;
  $('sound').setAttribute('aria-checked', sound.on);
  $('roads').setAttribute('aria-checked', radar.roads);
  $('auto').setAttribute('aria-pressed', radar.auto);
  $('attr').hidden = !radar.roads;
  text($('cell'), `${radar.skin.unit} ${formatDistance(radar.cellMeters)}`);
  $('alone').hidden = full || peers.length > 0;

  for (const [id, r] of rows) if (!room.peers.has(id)) { r.li.remove(); rows.delete(id); }
  for (const p of peers) {
    let r = rows.get(p.id);
    if (!r) { rows.set(p.id, r = row(p.id)); $('crew').append(r.li); }
    const d = describe(p);
    text(r.name, p.name);
    text(r.sub, d.sub);
    text(r.dist, d.dist);
    r.svg.style.visibility = d.rel === undefined ? 'hidden' : '';
    r.svg.style.transform = `rotate(${d.rel ?? 0}deg)`;
    r.btn.disabled = d.rel === undefined;
    r.btn.setAttribute('aria-pressed', radar.target === p.id);
  }
  const t = radar.target && room.peers.get(radar.target);
  const d = t && describe(t);
  $('lock').hidden = !d?.where;
  if (d?.where) text($('lock'), radar.aligned ? `對準了！${t.name} 就在正前方` : `鎖定 ${t.name}：${d.where}`);
}

pickSkin(document.documentElement.dataset.skin);

setInterval(() => {
  if (!room || document.hidden) return;
  radar.goal = compass.heading ?? course ?? 0;
  render();
}, 250);
(function steer() {
  radar.goal = compass.heading ?? course ?? 0;
  checkAim();
  requestAnimationFrame(steer);
})();
