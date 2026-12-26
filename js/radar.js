import { vector } from './geo.js';
import { STALE_MS } from './room.js';

const CELLS = 5; // 從圓心到邊緣的格數
const STEPS = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 500000, 4000000];
const TILE = 'https://tile.openstreetmap.org';
const SWEEP_MS = 2600;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const turn = (from, to) => ((to - from + 540) % 360) - 180;

export class Radar {
  constructor(canvas, map) {
    this.cv = canvas;
    this.map = map;
    this.step = 3;
    this.auto = true;
    this.roads = false;
    this.me = null;
    this.peers = [];
    this.target = null;
    this.heading = 0;
    this.goal = 0;
    this.shown = new Map();
    this.tiles = new Map();
    this.cell = STEPS[this.step];
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    requestAnimationFrame((t) => this.frame(t));
  }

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
    g.translate(R, R);
    this.grid(g, R);
    const sweep = calm.matches ? null : ((now % SWEEP_MS) / SWEEP_MS) * Math.PI * 2;
    if (sweep !== null) this.beam(g, R, sweep);
    this.north(g, R);
    if (this.me) {
      this.dots(g, R, sweep, now);
      g.fillStyle = '#e8321e';
      g.strokeStyle = '#fff6d8';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(0, -12); g.lineTo(9, 9); g.lineTo(-9, 9);
      g.closePath();
      g.fill(); g.stroke();
    }
    g.restore();
  }

  grid(g, R) {
    const c = R / CELLS;
    g.lineWidth = 1.25;
    g.strokeStyle = this.roads ? 'rgba(3,48,30,.42)' : 'rgba(3,48,30,.62)';
    g.beginPath();
    for (let i = -CELLS; i <= CELLS; i++) {
      g.moveTo(i * c, -R); g.lineTo(i * c, R);
      g.moveTo(-R, i * c); g.lineTo(R, i * c);
    }
    g.stroke();
  }

  beam(g, R, at) {
    const n = 26, span = 1.15;
    if (g.createConicGradient) {
      const c = g.createConicGradient(at - Math.PI / 2 - span, 0, 0);
      const end = span / (Math.PI * 2);
      c.addColorStop(0, 'rgba(222,255,160,0)');
      c.addColorStop(end * 0.6, 'rgba(222,255,160,.12)');
      c.addColorStop(end, 'rgba(222,255,160,.42)');
      c.addColorStop(end + 0.0001, 'rgba(222,255,160,0)');
      g.fillStyle = c;
      g.beginPath(); g.arc(0, 0, R, 0, 7); g.fill();
      return;
    }
    for (let i = 0; i < n; i++) {
      const a = at - Math.PI / 2 - (i / n) * span;
      g.fillStyle = `rgba(222,255,160,${0.3 * (1 - i / n) ** 2})`;
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, R, a - span / n - 0.004, a);
      g.fill();
    }
  }

  north(g, R) {
    const a = -this.heading * Math.PI / 180;
    g.save();
    g.rotate(a);
    g.translate(0, -R + 20);
    g.rotate(-a);
    g.fillStyle = '#03301e';
    g.beginPath(); g.arc(0, 0, 11, 0, 7); g.fill();
    g.fillStyle = '#fff6d8';
    g.font = '700 13px system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('北', 0, 1);
    g.restore();
  }

  dots(g, R, sweep, now) {
    const live = new Set();
    const labels = [];
    for (const p of this.peers) {
      if (!p.pos) continue;
      live.add(p.id);
      const v = vector(this.me, p.pos);
      const b = v.bearing * Math.PI / 180;
      const e = Math.sin(b) * v.dist, n = Math.cos(b) * v.dist;
      const s = this.shown.get(p.id) ?? { e, n };
      s.e += (e - s.e) * 0.1; s.n += (n - s.n) * 0.1;
      this.shown.set(p.id, s);
      const ang = Math.atan2(s.e, s.n) - this.heading * Math.PI / 180;
      const r = Math.hypot(s.e, s.n) / (this.cell * CELLS) * R;
      const edge = R - 22;
      const out = r > edge;
      const rr = Math.min(r, edge);
      const x = Math.sin(ang) * rr, y = -Math.cos(ang) * rr;
      const stale = Date.now() - p.seen > STALE_MS;
      let glow = 0.5;
      if (sweep !== null) {
        const since = ((sweep - ang) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        glow = 0.35 + 0.65 * Math.exp(-since * 0.8);
      }
      g.save();
      g.globalAlpha = stale ? 0.45 : 1;
      g.translate(x, y);
      g.fillStyle = `rgba(255,226,61,${0.4 * glow})`;
      g.beginPath(); g.arc(0, 0, 12 + 10 * glow, 0, 7); g.fill();
      g.fillStyle = '#ffd91f';
      g.strokeStyle = '#5a3500';
      g.lineWidth = 2;
      g.beginPath();
      if (out) {
        g.rotate(ang);
        g.moveTo(0, -13); g.lineTo(10, 7); g.lineTo(-10, 7); g.closePath();
        g.fill(); g.stroke();
        g.rotate(-ang);
      } else {
        g.arc(0, 0, 8.5, 0, 7);
        g.fill(); g.stroke();
      }
      if (p.id === this.target) this.reticle(g, now);
      g.restore();
      labels.push({ name: p.name, x, y, stale });
    }
    const taken = [];
    for (const l of labels) this.label(g, l, R, taken);
    for (const id of this.shown.keys()) if (!live.has(id)) this.shown.delete(id);
  }

  reticle(g, now) {
    g.save();
    g.rotate(calm.matches ? 0 : now / 900);
    g.strokeStyle = '#e8321e';
    g.lineWidth = 3;
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      g.arc(0, 0, 19, i * Math.PI / 2 + 0.25, (i + 1) * Math.PI / 2 - 0.25);
      g.stroke();
    }
    g.restore();
  }

  /** 名字優先放在光點下方，撞到別的名字就換位置。 */
  label(g, { name, x, y, stale }, R, taken) {
    g.font = '700 14px system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const w = g.measureText(name).width / 2 + 4;
    const spots = (y > R * 0.55 ? [-28, -46, 28] : [28, -28, 46, -46, 64, -64]).map((dy) => {
      const ty = y + dy;
      const room = Math.max(0, Math.sqrt(Math.max(0, (R - 6) ** 2 - ty ** 2)) - w);
      return { tx: Math.max(-room, Math.min(room, x)), ty };
    });
    const free = (s) => taken.every((t) => Math.abs(t.tx - s.tx) > t.w + w || Math.abs(t.ty - s.ty) > 17);
    const { tx, ty } = spots.find(free) ?? spots[0];
    taken.push({ tx, ty, w });
    g.globalAlpha = stale ? 0.6 : 1;
    g.lineWidth = 4;
    g.lineJoin = 'round';
    g.strokeStyle = '#03301e';
    g.strokeText(name, tx, ty);
    g.fillStyle = '#fff6d8';
    g.fillText(name, tx, ty);
    g.globalAlpha = 1;
  }

  tile(z, x, y) {
    const key = `${z}/${x}/${y}`;
    let t = this.tiles.get(key);
    if (t) this.tiles.delete(key);
    else {
      t = new Image();
      t.referrerPolicy = 'strict-origin-when-cross-origin';
      t.onerror = () => { t.bad = true; this.onMapError?.(); };
      t.src = `${TILE}/${key}.png`;
    }
    this.tiles.set(key, t);
    if (this.tiles.size > 160) this.tiles.delete(this.tiles.keys().next().value);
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
    g.translate(R, R);
    g.rotate(-this.heading * Math.PI / 180);
    for (let y = Math.floor(cy - reach); y <= Math.floor(cy + reach); y++) {
      if (y < 0 || y >= n) continue;
      for (let x = Math.floor(cx - reach); x <= Math.floor(cx + reach); x++) {
        const t = this.tile(z, ((x % n) + n) % n, y);
        if (t.complete && t.naturalWidth) g.drawImage(t, (x - cx) * px, (y - cy) * px, px + 0.6, px + 0.6);
      }
    }
    g.restore();
  }

  clearMap() { this.tiles.clear(); }
}
