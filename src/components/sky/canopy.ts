// The overhead cloud bank: a canopy of cloud hanging from the top of the sky, as the hills stand up
// from the bottom of it, upside down and puffier. Three flat layers, the nearest (highest) darkest and
// the farthest (lowest) nearest the sky's own colour, each edged below with a row of the traced cloud
// shapes turned over, so its lower edge is a row of soft heaps. Only under an overcast sky, or rain or
// snow (lighter skies keep their drifting clouds), hanging down past the date line.
// Pure (no drawing), so the widget generator and the tests read the same numbers Home draws with.
import { lerp, mix, smooth } from './blend';
import { CLOUD_SHAPES } from './cloudShapes';
import { SKY_TONES } from './palettes';

/** Cover under which there's no bank at all: it is only for an overcast sky, or one raining or snowing. */
export const CANOPY_FROM = 0.8;

/** The cover the bank is drawn for: rain or snow out of any sky hangs it as though it were overcast. */
export const canopyCover = (cover: number, falling: boolean) => (falling ? Math.max(cover, 0.92) : cover);

/**
 * The three layers, near (highest) to far (lowest): how far down the bank each reaches at its lowest
 * (share of the bank's depth), how tall its heaps are (share of the depth), the lightest it may be
 * (relative luminance, so the words over it always read), how far it sways each way and how slowly
 * (scene units, ms), and the cover it comes in at (and is whole by).
 */
export const CANOPY = [
  { reach: 0.56, puff: 0.3, maxL: 0.058, drift: 10, period: 150000, from: 0.78, full: 0.82 },
  { reach: 0.8, puff: 0.27, maxL: 0.076, drift: 15, period: 120000, from: 0.8, full: 0.86 },
  { reach: 1, puff: 0.23, maxL: 0.095, drift: 22, period: 95000, from: 0.82, full: 0.9 },
];

/** Which cloud shapes (CLOUD_SHAPES) edge a layer, in turn, and how tall each heap is against the row's. */
const PUFF_SHAPES = [2, 4, 0, 5, 3];
const PUFF_HEIGHTS = [1, 0.72, 0.9, 0.64, 0.84];
/** Heaps overlap by this much of their length, so the edge never gaps. */
const PUFF_STEP = 0.58;
/** A heap runs this much longer than its shape, so the edge reads soft and wide rather than lumpy. */
const PUFF_STRETCH = 1.15;

/**
 * How deep the bank hangs (scene units from the top of the sky), over a sky `cover` cloudy, when the
 * open sky starts `room` down it and is `open` tall: none under a lighter sky; overcast, the words
 * above the open sky all on it, with its heaps hanging a little way into the open sky (never far: the sun or moon is there, and the next prayer under it).
 */
export function canopyDepth(cover: number, room: number, open: number): number {
  if (cover < CANOPY_FROM || room < 24) return 0;
  const full = room + Math.min(10, Math.max(0, open) * 0.25);
  return full * lerp(0.82, 1, smooth(CANOPY_FROM, 0.92, cover));
}

/** How much of each layer shows under this much cover: they gather near to far as the sky fills. */
export const canopyLevels = (cover: number) => CANOPY.map((l) => smooth(l.from, l.full, cover));

/** One heap along a layer's lower edge (scene units): the left end of its flat top, its length and height, its shape. */
export interface Puff {
  x: number;
  w: number;
  h: number;
  v: number;
}

/**
 * A layer's lower edge for a bank `depth` deep: where its flat body ends (`base`), and the heaps hung
 * under it end to end across the sky and `bleed` past each side (for its sway).
 */
export function canopyLayer(i: number, depth: number, bleed: number): { base: number; bottom: number; puffs: Puff[] } {
  const l = CANOPY[i];
  const ph = depth * l.puff;
  const bottom = depth * l.reach;
  const base = bottom - ph;
  const puffs: Puff[] = [];
  let x = -bleed - 18 - i * 23;
  for (let j = 0; x < 390 + bleed && j < 64; j++) {
    const v = PUFF_SHAPES[(j + i * 2) % PUFF_SHAPES.length];
    const h = ph * PUFF_HEIGHTS[(j + i) % PUFF_HEIGHTS.length];
    const w = h * CLOUD_SHAPES[v].aspect * PUFF_STRETCH;
    puffs.push({ x, w, h, v });
    x += w * PUFF_STEP;
  }
  return { base, bottom, puffs };
}

/**
 * How each layer thins away down the sky, near to far: full from the top of the sky to `from` (a share
 * of the bank's depth), gone by `gone` of the way from the roots of its heaps to their tips. Each
 * starts lower than the one above it and all are gone about where their heaps begin, so the bank reads
 * as soft overcast darkening overhead: no scalloped line, and no layer's foot a seam across the next.
 */
export const CANOPY_FADE = [
  { from: 0, gone: 0.3 },
  { from: 0.12, gone: 0.3 },
  { from: 0.24, gone: 0.3 },
];

/** Where layer `i` of a bank `depth` deep starts to thin and where it's gone (scene units from the top). */
export function canopyFade(i: number, depth: number): { from: number; to: number } {
  const l = CANOPY[i];
  const bottom = depth * l.reach;
  const base = bottom - depth * l.puff;
  return { from: depth * CANOPY_FADE[i].from, to: base + (bottom - base) * CANOPY_FADE[i].gone };
}

/**
 * The thinning itself, as gradient stops (offset from `from` to `to`, opacity): an ease with no
 * corner at either end (smootherstep), so neither where it starts nor where it's gone shows as a line.
 */
export const CANOPY_FADE_STOPS: [number, number][] = Array.from({ length: 9 }, (_, j) => {
  const u = j / 8;
  return [u, Math.round((1 - u * u * u * (u * (u * 6 - 15) + 10)) * 1000) / 1000];
});

const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const unlin = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
/** Relative luminance (WCAG) of '#RRGGBB'. */
export function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** `hex` darkened (its hue kept) until it is no lighter than `maxL`. */
export function capLight(hex: string, maxL: number): string {
  const y = luminance(hex);
  if (y <= maxL) return hex;
  const k = maxL / y;
  // Rounding each channel to the nearest step can overshoot by a hair: floor instead.
  return `#${[1, 3, 5].map((i) => Math.floor(255 * unlin(lin(parseInt(hex.slice(i, i + 2), 16) / 255) * k)).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

/** WCAG contrast between two luminances. */
export const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/**
 * The bank's three tones from the clouds' own for this sky (shade, body, lit) and the colour at the
 * top of the sky: the near layer in the shade, the middle between shade and body, the far one lit and
 * leaning to the sky, as the far hills do. Each kept dark enough that the words over it (in the sky's
 * light ink, the secondary line too) read at 4.5:1 or better, whatever the time of day.
 */
export function canopyTones(look: { shade: string; body: string; lit: string }, skyTop: string): [string, string, string] {
  return [
    capLight(mix(look.shade, skyTop, 0.45), CANOPY[0].maxL),
    capLight(mix(mix(look.shade, look.body, 0.5), skyTop, 0.3), CANOPY[1].maxL),
    capLight(mix(look.lit, skyTop, 0.2), CANOPY[2].maxL),
  ];
}

/**
 * How far the drifting clouds turn to rain cloud: all the way under rain, most of the way under snow
 * (a lighter grey), and as a dry sky closes over; none under a lighter sky, which keeps its fair clouds.
 */
export const stormLevel = (cover: number, fall: 'none' | 'rain' | 'snow') => (fall === 'rain' ? 1 : fall === 'snow' ? 0.6 : smooth(0.85, 1, cover));

/**
 * Rain cloud's three tones (shade, body, lit): each pulled toward the sky overhead and darkened to no
 * lighter than `maxL`, the lit tops first flattened into the body, so a wet sky's clouds are low
 * contrast greys of its own colour, a little lighter than the bank above them.
 */
const STORM = [
  { sky: 0.4, maxL: 0.075 },
  { sky: 0.3, maxL: 0.11 },
  { sky: 0.25, maxL: 0.15 },
];

/** A cloud's tones `level` of the way (stormLevel) to rain cloud under a sky whose top is `skyTop`. */
export function stormTones<L extends { shade: string; body: string; lit: string }>(look: L, skyTop: string, level: number): L {
  if (level <= 0) return look;
  const flat = mix(look.lit, look.body, 0.5 * level);
  const to = (hex: string, i: number) => mix(hex, capLight(mix(hex, skyTop, STORM[i].sky), STORM[i].maxL), level);
  return { ...look, shade: to(look.shade, 0), body: to(look.body, 1), lit: to(flat, 2) };
}

/** The ink over the bank: the words that may sit on it are in this. */
export const CANOPY_INK = SKY_TONES.light.text;
