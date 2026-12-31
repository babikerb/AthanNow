#!/usr/bin/env node
// Traces the cloud design (design/mockups/clouds2/reference.png) into src/components/sky/cloudShapes.ts:
// each cloud's three flat tones as one path each, in a box as tall as the cloud (base on y 0, top at
// y -1, left end at x 0, `aspect` long).
//   node scripts/trace-clouds.mjs
// Each pixel is sorted into sky, lit, body or shade by its nearest tone. The masks "any cloud", "body
// or shade" and "shade" (each tone is laid over the one before) are cleaned of anti-aliased rims,
// softened a little, contoured with marching squares, simplified, and drawn as smooth cubics that keep
// sharp turns (the notches between lobes) as corners.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const { PNG } = createRequire(path.join(root, 'package.json'))('pngjs');
const img = PNG.sync.read(fs.readFileSync(path.join(root, 'design/mockups/clouds2/reference.png')));

/** Each cloud's box in the reference (px, inclusive): its left end, top, right end and flat base. */
const CLOUDS = [
  ['wide', 'a long low heap', [60, 106, 583, 303]],
  ['tower', 'a towering heap', [631, 57, 1021, 306]],
  ['heap', 'a middling heap', [1077, 110, 1478, 303]],
  ['bank', 'a low bank', [110, 369, 502, 501]],
  ['puff', 'a small round heap', [612, 369, 952, 501]],
  ['swell', 'a heap leaning left', [1068, 368, 1435, 501]],
  ['wisp', 'a thin lens', [344, 571, 656, 629]],
  ['streak', 'a lens with a trailing tail', [872, 569, 1196, 630]],
];
const TOLERANCE = 0.85; // px off the traced edge a simplified one may stray
const SOFTEN = 1.3; // px blur on the masks before contouring
const CORNER = Math.cos((40 * Math.PI) / 180); // a turn sharper than 40 degrees stays a corner

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const TONES = ['#2C5CA4', '#F8F4EA', '#CCD6E6', '#96B0D8'].map(hex); // sky, lit, body, shade
const pixel = (x, y) => {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
};
const nearest = (c) => {
  let best = 0;
  let bd = Infinity;
  TONES.forEach((k, i) => {
    const d = (c[0] - k[0]) ** 2 + (c[1] - k[1]) ** 2 + (c[2] - k[2]) ** 2;
    if (d < bd) [bd, best] = [d, i];
  });
  return best;
};

function morph(a, W, H, r, erode) {
  const o = new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let v = erode ? 1 : 0;
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dy * dy > r * r) continue;
          const X = x + dx;
          const Y = y + dy;
          const s = X < 0 || Y < 0 || X >= W || Y >= H ? 0 : a[Y * W + X];
          if (erode && !s) v = 0;
          if (!erode && s) v = 1;
        }
      o[y * W + x] = v;
    }
  return o;
}
const open = (a, W, H, r) => morph(morph(a, W, H, r, true), W, H, r, false);

function blur(a, W, H, sg) {
  const r = Math.ceil(sg * 3);
  const k = [];
  for (let i = -r; i <= r; i++) k.push(Math.exp((-i * i) / (2 * sg * sg)));
  const t = k.reduce((s, v) => s + v, 0);
  const tmp = new Float32Array(W * H);
  const o = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += a[y * W + Math.min(W - 1, Math.max(0, x + i))] * k[i + r];
      tmp[y * W + x] = s / t;
    }
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += tmp[Math.min(H - 1, Math.max(0, y + i)) * W + x] * k[i + r];
      o[y * W + x] = s / t;
    }
  return o;
}

/** Marching squares at 0.5, chained into closed loops (pixel centres at n + 0.5). */
function contours(v, W, H) {
  const g = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : v[y * W + x]);
  const cut = (x0, y0, x1, y1) => {
    const a = g(x0, y0) - 0.5;
    const b = g(x1, y1) - 0.5;
    const t = a / (a - b);
    return [x0 + (x1 - x0) * t + 0.5, y0 + (y1 - y0) * t + 0.5];
  };
  const segs = [];
  for (let y = -1; y < H; y++)
    for (let x = -1; x < W; x++) {
      const c = (g(x, y) > 0.5 ? 8 : 0) | (g(x + 1, y) > 0.5 ? 4 : 0) | (g(x + 1, y + 1) > 0.5 ? 2 : 0) | (g(x, y + 1) > 0.5 ? 1 : 0);
      if (c === 0 || c === 15) continue;
      const T = () => cut(x, y, x + 1, y);
      const R = () => cut(x + 1, y, x + 1, y + 1);
      const B = () => cut(x, y + 1, x + 1, y + 1);
      const L = () => cut(x, y, x, y + 1);
      const table = { 1: [[L, B]], 2: [[B, R]], 3: [[L, R]], 4: [[R, T]], 5: [[L, T], [R, B]], 6: [[B, T]], 7: [[L, T]], 8: [[T, L]], 9: [[T, B]], 10: [[T, R], [B, L]], 11: [[T, R]], 12: [[R, L]], 13: [[R, B]], 14: [[B, L]] };
      for (const [a, b] of table[c]) segs.push([a(), b()]);
    }
  const key = (p) => `${p[0].toFixed(4)},${p[1].toFixed(4)}`;
  const from = new Map(segs.map((s) => [key(s[0]), s]));
  const used = new Set();
  const loops = [];
  for (const s of segs) {
    const loop = [];
    let cur = s;
    while (cur && !used.has(key(cur[0]))) {
      used.add(key(cur[0]));
      loop.push(cur[0]);
      cur = from.get(key(cur[1]));
    }
    if (loop.length > 20) loops.push(loop);
  }
  return loops;
}

const area = (pts) => pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
function segDist(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
function rdp(pts, tol) {
  if (pts.length < 3) return pts;
  let md = 0;
  let mi = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = segDist(pts[i], pts[0], pts[pts.length - 1]);
    if (d > md) [md, mi] = [d, i];
  }
  if (md <= tol) return [pts[0], pts[pts.length - 1]];
  return rdp(pts.slice(0, mi + 1), tol).slice(0, -1).concat(rdp(pts.slice(mi), tol));
}
function simplifyLoop(pts, tol) {
  let far = 0;
  let md = 0;
  pts.forEach((p, i) => {
    const d = Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]);
    if (d > md) [md, far] = [d, i];
  });
  return rdp(pts.slice(0, far + 1), tol).slice(0, -1).concat(rdp(pts.slice(far).concat([pts[0]]), tol).slice(0, -1));
}
const f = (v) => `${+v.toFixed(3)}`;
/** A closed smooth path through the points; sharp turns stay corners, and nothing overshoots. */
function smoothPath(pts) {
  const n = pts.length;
  const len = (v) => Math.hypot(v[0], v[1]);
  const tan = pts.map((p1, i) => {
    const p0 = pts[(i - 1 + n) % n];
    const p2 = pts[(i + 1) % n];
    const a = [p1[0] - p0[0], p1[1] - p0[1]];
    const b = [p2[0] - p1[0], p2[1] - p1[1]];
    if ((a[0] * b[0] + a[1] * b[1]) / (len(a) * len(b) || 1) < CORNER) return [0, 0];
    const d = [p2[0] - p0[0], p2[1] - p0[1]];
    return [d[0] / (len(d) || 1), d[1] / (len(d) || 1)];
  });
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [p1, p2] = [pts[i], pts[j]];
    const l = len([p2[0] - p1[0], p2[1] - p1[1]]) / 3;
    d += `C${f(p1[0] + tan[i][0] * l)} ${f(p1[1] + tan[i][1] * l)} ${f(p2[0] - tan[j][0] * l)} ${f(p2[1] - tan[j][1] * l)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return `${d}Z`;
}

const shapes = CLOUDS.map(([name, about, [x0, y0, x1, y1]]) => {
  const pad = 4;
  const W = x1 - x0 + 1 + 2 * pad;
  const H = y1 - y0 + 1 + 2 * pad;
  const tone = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) tone[y * W + x] = nearest(pixel(x0 - pad + x, y0 - pad + y));
  const unit = y1 - y0 + 1;
  const base = pad + unit;
  const trace = (min, r) => {
    const mask = open(Uint8Array.from(tone, (k) => (k >= min ? 1 : 0)), W, H, r);
    return contours(blur(mask, W, H, SOFTEN), W, H)
      .filter((l) => Math.abs(area(l)) > 40)
      // Wound clockwise on screen, like every other part, so overlapping parts never cut holes.
      .map((l) => (area(l) < 0 ? l.reverse() : l))
      .map((l) => smoothPath(simplifyLoop(l, TOLERANCE).map(([x, y]) => [(x - pad) / unit, (y - base) / unit])))
      .join('');
  };
  return { name, about, aspect: +((x1 - x0 + 1) / unit).toFixed(3), lit: trace(1, 1), body: trace(2, 2), shade: trace(3, 2) };
});

const out = `// Generated by scripts/trace-clouds.mjs from design/mockups/clouds2/reference.png. Do not edit by hand.
// Each cloud in three flat tones, each one path: the whole silhouette (lit), the body laid over it, and
// the shade along the flat base over that. Drawn in a box as tall as the cloud: the base on y 0, the
// top at y -1, the left end at x 0 and the right at x \`aspect\`.

export interface CloudShape {
  name: string;
  /** Length against height. */
  aspect: number;
  lit: string;
  body: string;
  shade: string;
}

export const CLOUD_SHAPES: CloudShape[] = [
${shapes.map((s) => `  // ${s.about[0].toUpperCase()}${s.about.slice(1)}.\n  {\n    name: '${s.name}',\n    aspect: ${s.aspect},\n    lit: '${s.lit}',\n    body: '${s.body}',\n    shade: '${s.shade}',\n  },`).join('\n')}
];
`;
fs.writeFileSync(path.join(root, 'src/components/sky/cloudShapes.ts'), out);
console.log(`wrote src/components/sky/cloudShapes.ts (${shapes.map((s) => s.name).join(', ')}; ${out.length} bytes)`);
