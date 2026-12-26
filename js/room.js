// 結界（房間）：金鑰只存在網址 # 後面，瀏覽器不會把它送給任何伺服器。
// 中繼站只看得到由金鑰推導出的主題名稱和 AES-GCM 密文。
import { Relay } from './mqtt.js?v=5ea682d4';

const RELAYS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];

export const MAX_MEMBERS = 8;
export const NAME_MAX = 12;
export const STALE_MS = 15000;
const GONE_MS = 40000;
const HEARTBEAT_MS = 5000;
const MIN_GAP_MS = 2000;
const CLOCK_SLACK_MS = 5 * 60000;

const te = new TextEncoder();
const td = new TextDecoder();

export function newSecret() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...b)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

export const validSecret = (s) => /^[A-Za-z0-9_-]{22}$/.test(s);

async function derive(secret) {
  const raw = Uint8Array.from(atob(secret.replaceAll('-', '+').replaceAll('_', '/') + '=='), (c) => c.charCodeAt(0));
  const base = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey', 'deriveBits']);
  const params = (info) => ({ name: 'HKDF', hash: 'SHA-256', salt: te.encode('lidi-dowai/1'), info: te.encode(info) });
  const topic = new Uint8Array(await crypto.subtle.deriveBits(params('topic'), base, 128));
  const key = await crypto.subtle.deriveKey(params('key'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { key, topic: 'lidi/' + [...topic].map((x) => x.toString(16).padStart(2, '0')).join('') };
}

export const cleanName = (s) =>
  [...String(s).normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').trim()].slice(0, NAME_MAX).join('');

const num = (x, lo, hi) => typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi;

export class Room {
  constructor(name, { onChange, onFull, onHunted }) {
    this.name = name;
    this.onChange = onChange;
    this.onFull = onFull;
    this.onHunted = onHunted;
    this.aim = null; // 我正對準的成員
    this.id = newSecret();
    this.joined = Date.now();
    this.peers = new Map();
    this.last = new Map(); // 每位成員最後的訊息時間，用來擋重複與重播
    this.pos = null;
    this.lastT = 0;
    this.relays = [];
    this.gen = 0;
  }

  async open(secret) {
    Object.assign(this, await derive(secret));
    this.connect();
  }

  connect() {
    if (this.relays.length || !this.key) return;
    this.relays = RELAYS.map((url) => new Relay(url, this.topic, {
      onMessage: (b) => this.receive(b),
      onState: () => { this.send(true); this.onChange(); },
    }));
    this.timer = setInterval(() => { this.sweep(); this.send(true); }, HEARTBEAT_MS);
  }

  get online() { return this.relays.some((r) => r.ready); }

  setPosition(pos) {
    const changed = !this.pos !== !pos;
    this.pos = pos;
    if (changed) this.gen++; // 讓加密到一半的舊位置作廢
    this.send(changed);
  }

  setAim(id) {
    if (this.aim === id) return;
    this.aim = id;
    this.send(true);
  }

  async seal(msg) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, te.encode(JSON.stringify(msg))));
    const out = new Uint8Array(12 + ct.length);
    out.set(iv);
    out.set(ct, 12);
    return out;
  }

  async send(force) {
    if (!this.online) return;
    const now = Date.now();
    if (!force && now - this.lastT < MIN_GAP_MS) return;
    const gen = this.gen;
    const t = this.lastT = Math.max(now, this.lastT + 2);
    const msg = { i: this.id, n: this.name, j: this.joined, t };
    if (this.pos) msg.p = [+this.pos.lat.toFixed(6), +this.pos.lng.toFixed(6), Math.round(this.pos.acc)];
    if (this.pos && this.aim) msg.a = this.aim;
    // 離開訊息先加密備好：關頁面的瞬間來不及做非同步加密。
    const [body, bye] = await Promise.all([this.seal(msg), this.seal({ i: this.id, t: t + 1, bye: 1 })]);
    if (gen !== this.gen) return;
    this.bye = bye;
    this.relays.forEach((r) => r.publish(body));
  }

  async receive(bytes) {
    if (bytes.length < 29 || bytes.length > 2048) return;
    let m;
    try {
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) }, this.key, bytes.subarray(12));
      m = JSON.parse(td.decode(pt));
    } catch { return; }
    if (!m || typeof m.i !== 'string' || !validSecret(m.i) || m.i === this.id) return;
    if (!this.relays.length) return;
    const now = Date.now();
    if (!num(m.t, now - CLOCK_SLACK_MS, now + CLOCK_SLACK_MS) || m.t <= (this.last.get(m.i) ?? 0)) return;
    this.last.set(m.i, m.t);
    if (m.bye) {
      if (this.peers.delete(m.i)) this.onChange();
      return;
    }
    if (typeof m.n !== 'string' || !num(m.j, 0, now + CLOCK_SLACK_MS)) return;
    const p = Array.isArray(m.p) && num(m.p[0], -90, 90) && num(m.p[1], -180, 180) && num(m.p[2], 0, 1e7)
      ? { lat: m.p[0], lng: m.p[1], acc: m.p[2] } : null;
    const before = this.peers.get(m.i);
    const isNew = !before;
    const aiming = !!p && m.a === this.id;
    const peer = { id: m.i, name: cleanName(m.n) || '無名者', joined: m.j, pos: p, seen: now, aiming };
    this.peers.set(m.i, peer);
    this.enforceLimit();
    if (aiming && !before?.aiming && this.peers.has(m.i)) this.onHunted(peer);
    if (isNew) this.send(true); // 讓新來的人馬上看到我
    this.onChange();
  }

  // 依加入時間排序，所有人算出來的結果相同；第 9 位之後的人自己退出。
  enforceLimit() {
    const all = [...this.peers.values(), { id: this.id, joined: this.joined }]
      .sort((a, b) => a.joined - b.joined || (a.id < b.id ? -1 : 1));
    if (all.length <= MAX_MEMBERS) return;
    if (all.findIndex((x) => x.id === this.id) >= MAX_MEMBERS) { this.onFull(); return; }
    all.slice(MAX_MEMBERS).forEach((x) => this.peers.delete(x.id));
  }

  sweep() {
    const now = Date.now();
    for (const [id, p] of this.peers) if (now - p.seen > GONE_MS) this.peers.delete(id);
    for (const [id, t] of this.last) if (now - t > CLOCK_SLACK_MS * 2) this.last.delete(id);
    this.onChange();
  }

  // 送出離開訊息並斷線；connect() 可以再接回來。
  disconnect() {
    this.gen++;
    this.pos = null;
    this.aim = null;
    clearInterval(this.timer);
    if (this.bye) this.relays.forEach((r) => r.publish(this.bye));
    this.relays.forEach((r) => r.close());
    this.relays = [];
    this.peers.clear();
  }
}
