// The drops and flakes of the weather, laid out once from a seeded random so they're the same every
// launch (and in the widget, scripts/make-sky-swift.mjs reads this file) but follow no pattern.

/** A small seeded random (mulberry32): 0 to 1. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How many falls a rain drop makes before its loop comes round again, each somewhere else across. */
export const RAIN_FALLS = 3;

export interface DropSeed {
  /** Where across it falls (0 to 1). */
  x: number;
  /** How quick it is against the others. */
  t: number;
  /** Where in its fall it starts. */
  d: number;
  /** How near: 0 the farthest, 1 the nearest (under a half, the far tone). */
  z: number;
  /** Its length and its opacity against the others of its depth. */
  l: number;
  o: number;
  /** A touch off the wind's slant (radians). */
  a: number;
  /** Rain: how far across (share of the width) each later fall lands from the first, how much
   *  quicker or slower it comes down, and the pause after it before the next. */
  j: number[];
  f: number[];
  g: number[];
}

const rnd = seeded(0x5eed);
// Each prefix of the list (a lighter fall draws fewer) still covers the width evenly: a golden-ratio
// walk across it, each drop nudged off its spot so there's no grid.
const GOLDEN = 0.618033988749895;
export const DROPS: DropSeed[] = Array.from({ length: 96 }, (_, i) => {
  const x = (((i * GOLDEN + (rnd() - 0.5) * 0.12) % 1) + 1) % 1;
  // More far drops than near ones, as there are in a real fall.
  const z = Math.pow(rnd(), 1.35);
  const r3 = () => Array.from({ length: RAIN_FALLS }, rnd);
  const j = r3().map((v, k) => (k === 0 ? 0 : v));
  const f = r3().map((v) => 0.9 + 0.2 * v);
  // Never no pause at all: the drop has to be gone before it jumps back up.
  const g = r3().map((v) => 0.02 + v * 0.43);
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return {
    x: round(x),
    t: round(0.85 + 0.35 * rnd()),
    d: round(rnd()),
    z: round(z),
    l: round(0.75 + 0.55 * rnd()),
    o: round(0.7 + 0.4 * rnd()),
    a: round((rnd() - 0.5) * 0.03),
    j: j.map(round),
    f: f.map(round),
    g: g.map(round),
  };
});

/**
 * How rain looks by depth (z) and how hard it's coming down (level): far drops short, thin, faint
 * and slow, near ones longer, clearer and quicker; drizzle short, faint and slow, heavy rain longer
 * and quicker. Each value is base + by-depth * z, times (at level 0 + by level * level).
 */
export const RAIN = {
  len: [8, 10],
  lenLevel: [0.8, 0.4],
  peak: [0.15, 0.2],
  peakLevel: [0.8, 0.45],
  peakMax: 0.5,
  speed: [240, 300],
  speedLevel: [0.75, 0.55],
  /** From this near, a drop is drawn wider. */
  wideFrom: 0.72,
  /** How much steeper than the far drops the near ones slant (share of the wind's slant). */
  steeper: 0.3,
  /** How many drops: base + by level * level. */
  count: [28, 68],
};

/** A rain drop's length, width, peak opacity, speed (pt a second) and slant. */
export function rainLook(p: DropSeed, level: number, slant: number) {
  const lv = (r: number[]) => r[0] + r[1] * level;
  const dz = (r: number[]) => r[0] + r[1] * p.z;
  return {
    len: dz(RAIN.len) * p.l * lv(RAIN.lenLevel),
    wide: p.z >= RAIN.wideFrom ? 1.5 : 1,
    peak: Math.min(RAIN.peakMax, dz(RAIN.peak) * p.o * lv(RAIN.peakLevel)),
    speed: dz(RAIN.speed) * lv(RAIN.speedLevel) * p.t,
    slant: slant * (1 - RAIN.steeper / 2 + RAIN.steeper * p.z) + p.a,
  };
}
