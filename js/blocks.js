// 把 OpenStreetMap 圖磚簡化成純色塊：依顏色分類、去掉文字與細線，再用風格自己的顏色填滿。
export const LAND = 0, BUILDING = 1, ROAD = 2, MAJOR = 3, WATER = 4, GREEN = 5;
const NONE = 255;
const SRC = 256;
export const GRID = 64; // 每張圖磚切成 64×64 格

// OSM 標準樣式的底色。沒列到的顏色（文字、外框）視為雜訊。
const PALETTE = [
  [LAND, 'f2efe9', 'e0dfdf', 'f2dad9', 'ebdbe8', 'ffffe5', 'eef0d5', 'f5e9c6', 'ffd6d1'],
  [BUILDING, 'd9d0c9', 'c4b6ab', 'd0c6bd'],
  [ROAD, 'ffffff', 'dddde8'],
  [MAJOR, 'f7fabf', 'fcd6a4', 'f9b29c', 'e892a2'],
  [WATER, 'aad3df'],
  [GREEN, 'c8facc', 'cdebb0', 'add19e', 'def6c0', 'aae0cb', 'c8d7ab', 'aacbaf', '8dc56c', 'dffce2'],
].flatMap(([kind, ...list]) => list.map((h) => [kind, ...[0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16))]));

const TOLERANCE = 15 ** 2;
const EXACT = 5 ** 2; // 路面的白要很準，才不會把文字的半透明白邊當成路
const known = new Uint8Array(1 << 18).fill(254); // 每色 6 位元的查表快取

function classify(r, g, b) {
  const key = (r >> 2) << 12 | (g >> 2) << 6 | b >> 2;
  if (known[key] !== 254) return known[key];
  let best = NONE, near = TOLERANCE;
  for (const [kind, pr, pg, pb] of PALETTE) {
    const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (d < near && (kind !== ROAD || d < EXACT)) { near = d; best = kind; }
  }
  return (known[key] = best);
}

/** 每格取多數決，但路很細，占到五分之一就算路；雜訊太多的格子先留空，再由鄰居補滿。 */
function vote(data) {
  const n = SRC / GRID, out = new Uint8Array(GRID * GRID);
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      const count = [0, 0, 0, 0, 0, 0];
      let noise = 0;
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const at = ((y * n + j) * SRC + x * n + i) * 4;
          const k = classify(data[at], data[at + 1], data[at + 2]);
          if (k === NONE) noise++; else count[k]++;
        }
      }
      const road = count[ROAD] + count[MAJOR];
      out[y * GRID + x] = road >= n * n * 0.18 ? (count[MAJOR] >= count[ROAD] ? MAJOR : ROAD)
        : noise > n * n * 0.4 ? NONE : count.indexOf(Math.max(...count));
    }
  }
  return out;
}

const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const isRoad = (k) => k === ROAD || k === MAJOR;

function fill(cells) {
  for (let pass = 0; pass < GRID; pass++) {
    const before = cells.slice();
    let left = 0;
    for (let i = 0; i < cells.length; i++) {
      if (before[i] !== NONE) continue;
      const count = [0, 0, 0, 0, 0, 0];
      const x = i % GRID, y = (i / GRID) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) continue;
          const k = before[ny * GRID + nx];
          if (k !== NONE) count[k]++;
        }
      }
      const top = Math.max(...count);
      if (top) cells[i] = count.indexOf(top); else left++;
    }
    if (!left) return;
    if (left === cells.length) { cells.fill(LAND); return; }
  }
}

/** 併掉零碎小塊（文字、圖示）。路看長度不看面積，斜的細路也算相連。 */
function mergeSpecks(cells, min) {
  const seen = new Uint8Array(cells.length);
  for (let s = 0; s < cells.length; s++) {
    if (seen[s]) continue;
    const group = [s], edge = [0, 0, 0, 0, 0, 0];
    seen[s] = 1;
    let border = false;
    const road = isRoad(cells[s]);
    let x0 = GRID, x1 = 0, y0 = GRID, y1 = 0;
    for (let q = 0; q < group.length; q++) {
      const x = group[q] % GRID, y = (group[q] / GRID) | 0;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const [dx, dy] of road ? AROUND : AROUND.slice(0, 4)) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) { border = true; continue; }
        const at = ny * GRID + nx;
        const same = road ? isRoad(cells[at]) : cells[at] === cells[s];
        if (!same) edge[cells[at]]++;
        else if (!seen[at]) { seen[at] = 1; group.push(at); }
      }
    }
    // 貼著圖磚邊緣的可能只是一條路的一角，門檻放低。
    const size = road ? Math.max(x1 - x0, y1 - y0) * 2 : group.length;
    // 完全被建築包住的小空地，其實是門牌或店名留下的痕跡。
    const label = cells[s] === LAND && !border && group.length < 160 && edge.every((n, k) => k === BUILDING || !n);
    if ((size >= (border ? min / 3 : min) && !label) || !Math.max(...edge)) continue;
    const to = edge.indexOf(Math.max(...edge));
    for (const at of group) cells[at] = to;
  }
}

const work = document.createElement('canvas');
work.width = work.height = SRC;
const ctx = work.getContext('2d', { willReadFrequently: true });

export function toBlocks(img) {
  ctx.drawImage(img, 0, 0, SRC, SRC);
  const cells = vote(ctx.getImageData(0, 0, SRC, SRC).data);
  fill(cells);
  mergeSpecks(cells, 24);
  return cells;
}

/** 用一組顏色（依上面分類順序）把色塊畫成小圖。 */
export function paint(cells, colors) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = GRID;
  const g = cv.getContext('2d');
  const im = g.createImageData(GRID, GRID);
  const rgb = colors.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
  cells.forEach((k, i) => im.data.set([...rgb[k], 255], i * 4));
  g.putImageData(im, 0, 0);
  // 先整數倍放大，之後旋轉縮放時色塊邊緣才會清楚。
  const big = document.createElement('canvas');
  big.width = big.height = GRID * 4;
  const b = big.getContext('2d');
  b.imageSmoothingEnabled = false;
  b.drawImage(cv, 0, 0, big.width, big.height);
  return big;
}
