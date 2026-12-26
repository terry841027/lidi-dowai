// 兩種風格的雷達畫法。座標原點都在圓心，R 是螢幕半徑。
const TAU = Math.PI * 2;
const mod = (a, n) => ((a % n) + n) % n;

// ── 像素 ──────────────────────────────
// 每個字元是一格，旋轉時重新取樣，邊緣才會維持方塊感。
const PX = 3;
const SPRITES = {
  me: [
    '......o......',
    '.....owo.....',
    '.....oro.....',
    '....owrro....',
    '....orrro....',
    '...owrrrdo...',
    '...orrrrdo...',
    '..owrrrrrdo..',
    '..orrrrrrdo..',
    '.owrrrorrrdo.',
    '.orrro.orrdo.',
    '.oroo...oodo.',
    '.oo.......oo.',
  ],
  friend: ['..ooo..', '.oywyo.', 'oywwyyo', 'oyyyygo', 'oyyyggo', '.oyggo.', '..ooo..'],
  far: ['....o....', '...oyo...', '...oyo...', '..oywyo..', '..oyyyo..', '.oywyygo.', '.oyyyygo.', 'oyyyyyggo', 'ooooooooo'],
};
const INKS = { o: '#1c1330', w: '#ffffff', r: '#ff4d6d', d: '#b9264f', y: '#ffe14a', g: '#e39a1c' };

function sprite(g, name, angle = 0) {
  const rows = SPRITES[name];
  const h = rows.length, w = rows[0].length;
  const reach = Math.ceil(Math.hypot(w, h) / 2);
  const c = Math.cos(-angle), s = Math.sin(-angle);
  for (let j = -reach; j <= reach; j++) {
    for (let i = -reach; i <= reach; i++) {
      const ink = INKS[rows[Math.round(i * s + j * c + (h - 1) / 2)]?.[Math.round(i * c - j * s + (w - 1) / 2)]];
      if (!ink) continue;
      g.fillStyle = ink;
      g.fillRect((i - 0.5) * PX, (j - 0.5) * PX, PX, PX);
    }
  }
}

const pixel = {
  unit: '每格',
  period: 2600,
  flare: '255,240,110',
  rim: 30,
  northRim: 28,
  // 陸地、建築、道路、幹道、水域、綠地
  map: ['#0f4f3e', '#0b3f35', '#4fbf74', '#b4ea78', '#1f6f96', '#17633f'],
  text: { ink: '#fff', edge: '#06281f', gap: 32 },

  grid(g, R, cells) {
    g.lineWidth = 2;
    g.strokeStyle = 'rgba(66,190,112,.5)';
    g.beginPath();
    for (let i = -cells; i <= cells; i++) {
      const at = Math.round(i * R / cells);
      g.moveTo(at, -R); g.lineTo(at, R);
      g.moveTo(-R, at); g.lineTo(R, at);
    }
    g.stroke();
  },

  scan(g, R, t) {
    const at = t * TAU, span = 1.15;
    const n = 24;
    if (g.createConicGradient) {
      const c = g.createConicGradient(at - Math.PI / 2 - span, 0, 0);
      const end = span / TAU;
      c.addColorStop(0, 'rgba(88,255,130,0)');
      c.addColorStop(end * 0.6, 'rgba(88,255,130,.12)');
      c.addColorStop(end, 'rgba(88,255,130,.42)');
      c.addColorStop(end + 0.0001, 'rgba(88,255,130,0)');
      g.fillStyle = c;
      g.beginPath(); g.arc(0, 0, R, 0, TAU); g.fill();
    } else {
      for (let i = 0; i < n; i++) {
        const a = at - Math.PI / 2 - (i / n) * span;
        g.fillStyle = `rgba(88,255,130,${0.3 * (1 - i / n) ** 2})`;
        g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R, a - span / n, a); g.fill();
      }
    }
    g.strokeStyle = 'rgba(140,255,150,.85)';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(0, 0); g.lineTo(Math.sin(at) * R, -Math.cos(at) * R);
    g.stroke();
  },

  /** 掃描線剛掃過時最亮，回傳 0～1。 */
  glow: (t, ang) => Math.exp(-mod(t * TAU - ang, TAU) * 0.8),

  north(g) {
    g.fillStyle = '#06281f';
    g.beginPath(); g.arc(0, 0, 13, 0, TAU); g.fill();
    g.fillStyle = '#7dff95';
    g.font = '800 16px system-ui, sans-serif';
    g.fillText('北', 0, 1);
  },

  me(g) { sprite(g, 'me'); },

  friend(g, glow) {
    const h = PX * Math.round(4 + 3 * glow);
    g.fillStyle = `rgba(255,236,110,${0.12 + 0.22 * glow})`;
    g.fillRect(-h, -h + PX * 2, h * 2, h * 2 - PX * 4);
    g.fillRect(-h + PX * 2, -h, h * 2 - PX * 4, h * 2);
    sprite(g, 'friend');
  },

  far(g, ang) { sprite(g, 'far', ang); },

  /** 四個角加十字短線，一開一合。 */
  reticle(g, now) {
    const o = 21 + (now % 900 < 450 ? 0 : PX);
    g.fillStyle = '#7dff95';
    for (const [x, y] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      g.fillRect(x > 0 ? o - 9 : -o, y > 0 ? o - PX : -o, 9, PX);
      g.fillRect(x > 0 ? o - PX : -o, y > 0 ? o - 9 : -o, PX, 9);
    }
    g.fillRect(-1.5, -o - 6, PX, 9); g.fillRect(-1.5, o - 3, PX, 9);
    g.fillRect(-o - 6, -1.5, 9, PX); g.fillRect(o - 3, -1.5, 9, PX);
  },
};

// ── 忍者 ──────────────────────────────
const INK = '#17120f', CINNABAR = '#c8321f';

/** 一道火舌：底寬、向上收尖，尖端隨時間左右飄。 */
function tongue(g, x, base, wide, tall, sway) {
  g.moveTo(x - wide, base);
  g.bezierCurveTo(x - wide * 1.5, base - tall * 0.38, x - wide * 0.1 + sway * 0.3, base - tall * 0.5, x + sway, base - tall);
  g.bezierCurveTo(x + wide * 0.5 + sway * 0.5, base - tall * 0.6, x + wide * 1.6, base - tall * 0.4, x + wide, base);
  g.quadraticCurveTo(x, base + wide * 0.8, x - wide, base);
}

function flame(g, now, seed, glow, scale = 1) {
  const t = now / 1000 + seed;
  const wave = (f, p) => Math.sin(t * f + p + seed * 3);
  g.save();
  g.scale(scale, scale);
  const aura = g.createRadialGradient(0, -5, 3, 0, -5, 27 + 5 * glow);
  aura.addColorStop(0, `rgba(88,40,190,${0.5 + 0.25 * glow})`);
  aura.addColorStop(0.55, `rgba(150,30,70,${0.16 + 0.16 * glow})`);
  aura.addColorStop(1, 'rgba(150,30,70,0)');
  g.fillStyle = aura;
  g.beginPath(); g.arc(0, -5, 33, 0, TAU); g.fill();
  const layer = (grow) => {
    g.beginPath();
    tongue(g, -7, 7, 5 * grow, (17 + 4 * wave(7, 0)) * grow, -3 + 3 * wave(5, 1));
    tongue(g, 7, 7, 5 * grow, (19 + 4 * wave(8, 2)) * grow, 3 + 3 * wave(6, 4));
    tongue(g, 0, 9, 8.5 * grow, (30 + 4 * wave(9, 3)) * grow, 4 * wave(4, 5));
    g.fill();
  };
  g.fillStyle = '#5b2bd0';
  layer(1.13);
  g.fillStyle = '#0b0710';
  layer(1);
  g.fillStyle = `rgba(139,92,255,${0.55 + 0.4 * glow})`;
  g.beginPath();
  tongue(g, 0, 7, 3, 12 + 2.5 * wave(10, 1), 1.6 * wave(6, 2));
  g.fill();
  // 飛散的火星
  g.fillStyle = '#0b0710';
  for (let i = 0; i < 3; i++) {
    const p = mod(t * 0.9 + i / 3, 1);
    g.beginPath();
    g.arc((i - 1) * 8 + 3 * wave(3, i * 2), -16 - p * 20, 2 * (1 - p), 0, TAU);
    g.fill();
  }
  g.restore();
}

/** 正圓，只有筆畫粗細有變化，像用毛筆畫的。 */
function brushRing(g, r, wide, color, phase = 0) {
  if (r <= 1) return;
  g.fillStyle = color;
  g.beginPath();
  const n = 72;
  const half = (a) => wide * (0.5 + 0.2 * Math.sin(a * 2 + phase) + 0.12 * Math.sin(a * 5 + phase * 2));
  for (let i = 0; i <= n; i++) {
    const a = i / n * TAU;
    const x = r + half(a);
    g.lineTo(Math.cos(a) * x, Math.sin(a) * x);
  }
  for (let i = n; i >= 0; i--) {
    const a = i / n * TAU;
    const x = r - half(a);
    g.lineTo(Math.cos(a) * x, Math.sin(a) * x);
  }
  g.fill();
}

const WAVES = 3;

const ninja = {
  unit: '每圈',
  period: 4200,
  flare: '214,48,28',
  rim: 40,
  northRim: 22,
  map: ['#f4ead3', '#e2d3b3', '#978c7d', '#6a6056', '#b3c7cb', '#d3d8b2'],
  text: { ink: INK, edge: '#f7efdc', gap: 27 },

  grid(g, R, cells) {
    for (let i = 1; i <= cells; i++) {
      const last = i === cells;
      brushRing(g, last ? R - 3 : i * R / cells, last ? 2.6 : 1.2, `rgba(40,34,30,${last ? 0.75 : 0.34})`, i * 1.7);
    }
    g.fillStyle = 'rgba(40,34,30,.5)';
    for (let i = 0; i < 4; i++) {
      g.rotate(Math.PI / 2);
      g.beginPath();
      g.moveTo(-0.5, -R * 0.12); g.lineTo(-1.6, -R * 0.8); g.lineTo(0, -R + 1); g.lineTo(1.4, -R * 0.75); g.lineTo(0.5, -R * 0.12);
      g.fill();
    }
  },

  /** 查克拉波紋：從自己身上一圈圈往外擴散。 */
  scan(g, R, t) {
    for (let i = 0; i < WAVES; i++) {
      const p = mod(t + i / WAVES, 1);
      const r = p * R, fade = Math.min(1, p * 6) * (1 - p) ** 0.8;
      const tail = R * 0.16;
      const wash = g.createRadialGradient(0, 0, Math.max(0, r - tail), 0, 0, r + 0.5);
      wash.addColorStop(0, 'rgba(200,50,31,0)');
      wash.addColorStop(1, `rgba(200,50,31,${0.3 * fade})`);
      g.fillStyle = wash;
      g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
      brushRing(g, r, 1 + 3 * (1 - p), `rgba(190,40,24,${0.85 * fade})`, i * 2);
    }
  },

  /** 波紋剛經過時最旺。 */
  glow(t, ang, far) {
    const since = Math.min(...Array.from({ length: WAVES }, (_, i) => mod(t + i / WAVES - far, 1)));
    return Math.exp(-since * 9);
  },

  north(g) {
    g.fillStyle = '#f7efdc';
    g.beginPath(); g.arc(0, 0, 13, 0, TAU); g.fill();
    brushRing(g, 13, 2.6, CINNABAR);
    g.fillStyle = INK;
    g.font = '800 15px "Brush Sub", serif';
    g.fillText('北', 0, 1);
  },

  /** 自己：朝上的苦無。 */
  me(g) {
    const part = (fill, ...pts) => {
      g.fillStyle = fill;
      g.beginPath();
      pts.forEach(([x, y]) => g.lineTo(x, y));
      g.closePath(); g.fill();
    };
    g.lineJoin = 'round';
    g.strokeStyle = '#f7efdc'; g.lineWidth = 5;
    g.beginPath();
    [[0, -22], [8, -3], [2, 4], [2, 13], [-2, 13], [-2, 4], [-8, -3]].forEach(([x, y]) => g.lineTo(x, y));
    g.closePath(); g.stroke();
    part(INK, [0, -22], [8, -3], [2.5, 5], [-2.5, 5], [-8, -3]);
    part('#8d8780', [0, -17], [0, 2], [-5.5, -3]);
    part('#4c4744', [0, -17], [5.5, -3], [0, 2]);
    part(CINNABAR, [-2.3, 4], [2.3, 4], [2.3, 13], [-2.3, 13]);
    g.strokeStyle = INK; g.lineWidth = 2.6;
    g.beginPath(); g.arc(0, 17, 4, 0, TAU); g.stroke();
  },

  friend(g, glow, now, seed) { flame(g, now, seed, glow); },

  far(g, ang, glow, now, seed) {
    flame(g, now, seed, glow, 0.72);
    g.save();
    g.rotate(ang);
    g.fillStyle = CINNABAR;
    g.beginPath(); g.moveTo(0, -31); g.lineTo(7, -20); g.lineTo(0, -23); g.lineTo(-7, -20); g.fill();
    g.restore();
  },

  /** 朱印圈加四道短筆觸，緩慢旋轉。 */
  reticle(g, now) {
    g.save();
    g.translate(0, -5);
    g.rotate(now / 1600);
    brushRing(g, 28, 3, CINNABAR, 1);
    g.fillStyle = CINNABAR;
    for (let i = 0; i < 4; i++) {
      g.rotate(Math.PI / 2);
      g.beginPath(); g.moveTo(-2.4, -38); g.lineTo(2, -37); g.lineTo(0.6, -23); g.lineTo(-0.8, -23); g.fill();
    }
    g.restore();
  },
};

export const SKINS = { pixel, ninja };
