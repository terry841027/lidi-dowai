import { vector } from './geo.js?v=07d4a830';
import { STALE_MS } from './room.js?v=07d4a830';
import { SKINS } from './skins.js?v=07d4a830';
import { toBlocks, paint } from './blocks.js?v=07d4a830';

const CELLS = 5; // 從圓心到邊緣的格數
const STEPS = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 500000, 4000000];
const TILE = 'https://tile.openstreetmap.org';
const calm = matchMedia('(prefers-reduced-motion: reduce)');

/** 每秒閃兩下（低於引發光敏不適的每秒三下）。 */
const pulse = (now) => 0.5 + 0.5 * Math.cos(now / 500 * Math.PI * 2);

const turn = (from, to) => ((to - from + 540) % 360) - 180;

export class Radar {
  constructor(canvas, map) {
    this.cv = canvas;
    this.skin = SKINS.pixel;
    this.map = map;
    this.step = 3;
    this.auto = true;
    this.roads = false;
    this.me = null;
    this.peers = [];
    this.target = null;
    this.aligned = false;
    this.heading = 0;
    this.goal = 0;
    this.shown = new Map();
    this.tiles = new Map();
    this.cell = STEPS[this.step];
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    requestAnimationFrame((t) => this.frame(t));
  }

  setSkin(name) { this.skin = SKINS[name] ?? SKINS.pixel; }

  get cellMeters() { return STEPS[this.step]; }

  resize() {
    const dpr = Math.min(3, devicePixelRatio || 1);
    this.size = this.cv.clientWidth;
    for (const c of [this.cv, this.map]) {
      c.width = c.height = Math.round(this.size * dpr);
      c.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  zoom(d) {
    this.auto = false;
    this.step = Math.max(0, Math.min(STEPS.length - 1, this.step + d));
  }

  cycle() {
    this.auto = false;
    this.step = (this.step + 1) % STEPS.length;
  }

  /** 自動縮放：鎖定時看目標，否則讓所有人都在畫面內。 */
  fit() {
    if (!this.auto || !this.me) return;
    const list = this.peers.filter((p) => p.pos && (!this.target || p.id === this.target));
    if (!list.length) return;
    const far = Math.max(...list.map((p) => vector(this.me, p.pos).dist));
    const need = STEPS.findIndex((s) => s * CELLS * 0.82 >= far);
    const want = need < 0 ? STEPS.length - 1 : need;
    // 留緩衝，避免在邊界來回跳。
    if (want > this.step || far < STEPS[Math.max(0, this.step - 1)] * CELLS * 0.65) this.step = want;
  }

  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    if (!this.size || document.hidden) return;
    this.fit();
    const k = calm.matches ? 1 : 0.16;
    this.heading = (this.heading + turn(this.heading, this.goal) * k + 360) % 360;
    this.cell *= (STEPS[this.step] / this.cell) ** k;
    if (Math.abs(STEPS[this.step] / this.cell - 1) < 0.002) this.cell = STEPS[this.step];
    const g = this.cv.getContext('2d');
    const S = this.size, R = S / 2;
    g.clearRect(0, 0, S, S);
    this.drawMap(R);
    g.save();
    g.beginPath(); g.arc(R, R, R, 0, 7); g.clip();
    g.translate(R, R);
    const still = calm.matches;
    const phase = still ? null : (now % this.skin.period) / this.skin.period;
    this.skin.grid(g, R, CELLS);
    if (phase !== null) this.skin.scan(g, R, phase);
    this.north(g, R);
    if (this.me) {
      this.dots(g, R, phase, still ? 0 : now);
      this.skin.me(g);
      if (this.aligned) this.flare(g, R, still ? 1 : pulse(now));
    }
    g.restore();
  }

  /** 對準目標時，雷達邊緣亮起。 */
  flare(g, R, k) {
    const glow = g.createRadialGradient(0, 0, R * 0.74, 0, 0, R);
    glow.addColorStop(0, `rgba(${this.skin.flare},0)`);
    glow.addColorStop(1, `rgba(${this.skin.flare},${0.25 + 0.55 * k})`);
    g.fillStyle = glow;
    g.beginPath(); g.arc(0, 0, R, 0, 7); g.fill();
  }

  north(g, R) {
    const a = this.heading * Math.PI / 180;
    g.save();
    g.translate(-Math.sin(a) * (R - this.skin.northRim), -Math.cos(a) * (R - this.skin.northRim));
    g.textAlign = 'center'; g.textBaseline = 'middle';
    this.skin.north(g);
    g.restore();
  }

  dots(g, R, phase, now) {
    const live = new Set();
    const labels = [];
    for (const p of this.peers) {
      if (!p.pos) continue;
      live.add(p.id);
      const v = vector(this.me, p.pos);
      const b = v.bearing * Math.PI / 180;
      const e = Math.sin(b) * v.dist, n = Math.cos(b) * v.dist;
      const s = this.shown.get(p.id) ?? { e, n, seed: Math.random() * 6 };
      s.e += (e - s.e) * 0.1; s.n += (n - s.n) * 0.1;
      this.shown.set(p.id, s);
      const ang = Math.atan2(s.e, s.n) - this.heading * Math.PI / 180;
      const far = Math.hypot(s.e, s.n) / (this.cell * CELLS);
      const edge = 1 - this.skin.rim / R;
      const rr = Math.min(far, edge) * R;
      const x = Math.sin(ang) * rr, y = -Math.cos(ang) * rr;
      const stale = Date.now() - p.seen > STALE_MS;
      const hot = (this.aligned && p.id === this.target) || p.aiming;
      const beat = hot ? (now ? pulse(now) : 1) : 0;
      const glow = Math.max(beat, phase === null ? 0.4 : this.skin.glow(phase, ang, rr / R));
      g.save();
      g.globalAlpha = stale ? 0.45 : 1;
      g.translate(x, y);
      if (hot) {
        g.fillStyle = `rgba(${this.skin.flare},${0.15 + 0.5 * beat})`;
        g.beginPath(); g.arc(0, 0, 24 + 10 * beat, 0, 7); g.fill();
        g.scale(1 + 0.3 * beat, 1 + 0.3 * beat);
      }
      if (far > edge) this.skin.far(g, ang, glow, now, s.seed);
      else this.skin.friend(g, glow, now, s.seed);
      if (p.id === this.target) this.skin.reticle(g, now);
      g.restore();
      labels.push({ name: p.name, x, y, stale });
    }
    const taken = [];
    for (const l of labels) this.label(g, l, R, taken);
    for (const id of this.shown.keys()) if (!live.has(id)) this.shown.delete(id);
  }

  /** 名字優先放在光點下方，撞到別的名字就換位置。 */
  label(g, { name, x, y, stale }, R, taken) {
    g.font = '800 15px system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const w = g.measureText(name).width / 2 + 4;
    const { ink, edge, gap } = this.skin.text;
    const up = gap + 10; // 火焰往上竄，名字放上面時要離遠一點
    const spots = (y > R * 0.55 ? [-up, -up - 18, gap] : [gap, -up, gap + 18, -up - 18, gap + 36]).map((dy) => {
      const ty = y + dy;
      const room = Math.max(0, Math.sqrt(Math.max(0, (R - 14) ** 2 - ty ** 2)) - w);
      return { tx: Math.max(-room, Math.min(room, x)), ty };
    });
    const free = (s) => taken.every((t) => Math.abs(t.tx - s.tx) > t.w + w || Math.abs(t.ty - s.ty) > 17);
    const { tx, ty } = spots.find(free) ?? spots[0];
    taken.push({ tx, ty, w });
    g.globalAlpha = stale ? 0.6 : 1;
    g.lineWidth = 4;
    g.lineJoin = 'round';
    g.strokeStyle = edge;
    g.strokeText(name, tx, ty);
    g.fillStyle = ink;
    g.fillText(name, tx, ty);
    g.globalAlpha = 1;
  }

  tile(z, x, y) {
    const key = `${z}/${x}/${y}`;
    let t = this.tiles.get(key);
    if (t) this.tiles.delete(key);
    else {
      t = new Image();
      t.crossOrigin = 'anonymous'; // 需要讀像素才能簡化成色塊
      t.referrerPolicy = 'strict-origin-when-cross-origin';
      t.onload = () => { try { t.cells = toBlocks(t); } catch { this.onMapError?.(); } };
      t.onerror = () => this.onMapError?.();
      t.src = `${TILE}/${key}.png`;
    }
    this.tiles.set(key, t);
    if (this.tiles.size > 48) this.tiles.delete(this.tiles.keys().next().value);
    return t;
  }

  drawMap(R) {
    const g = this.map.getContext('2d');
    g.clearRect(0, 0, this.size, this.size);
    if (!this.roads || !this.me) return;
    const { lat, lng } = this.me;
    const scale = R / (this.cell * CELLS); // 每公尺幾像素
    const m0 = 156543.034 * Math.cos(lat * Math.PI / 180);
    // 縮放層級以目標比例決定，動畫途中不會多抓中間層的圖磚。
    const z = Math.max(1, Math.min(19, Math.round(Math.log2(m0 * R / (STEPS[this.step] * CELLS)))));
    const n = 2 ** z;
    const px = 256 * (m0 / n) * scale;
    const cx = (lng + 180) / 360 * n;
    const s = Math.sin(lat * Math.PI / 180);
    const cy = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
    const reach = Math.min(R / px, 4);
    g.save();
    // 圓形直接在畫布裡裁好：iPhone 的 Safari 不會替加了濾鏡的畫布裁圓角。
    g.beginPath(); g.arc(R, R, R, 0, 7); g.clip();
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    let budget = 1; // 每個畫面最多上色一張，避免動畫卡頓
    g.translate(R, R);
    g.rotate(-this.heading * Math.PI / 180);
    for (let y = Math.floor(cy - reach); y <= Math.floor(cy + reach); y++) {
      if (y < 0 || y >= n) continue;
      for (let x = Math.floor(cx - reach); x <= Math.floor(cx + reach); x++) {
        const t = this.tile(z, ((x % n) + n) % n, y);
        if (!t.cells) continue;
        if (t.skin !== this.skin) {
          if (!budget--) { budget = 0; continue; }
          t.skin = this.skin;
          t.art = paint(t.cells, this.skin.map);
        }
        g.drawImage(t.art, (x - cx) * px, (y - cy) * px, px + 0.6, px + 0.6);
      }
    }
    g.restore();
  }

  clearMap() { this.tiles.clear(); }
}
