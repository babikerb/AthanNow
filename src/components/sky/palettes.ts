// Sky scene palettes, one per period. Flat, layered vector style: a gradient sky, three ridges
// that get lighter and greyer with distance, and one mosque skyline painted in the app's ink so
// the illustration settles into the UI below it.

export type ScenePeriod = 'fajr' | 'sunrise' | 'dhuhr' | 'asr' | 'maghrib' | 'isha' | 'night';

export const INK = '#121316';
/** A mask's full strength (white shows what it masks), for the fades drawn with a mask. Not a colour on screen. */
export const MASK_SHOW = '#FFFFFF';

export type Body =
  | { kind: 'crescent'; x: number; y: number; r: number; color: string; waning?: boolean }
  | { kind: 'sun'; x: number; y: number; r: number; color: string };

export interface ScenePalette {
  /** Top to horizon. */
  sky: string[];
  /** Far, mid, near: darker toward the front (the front hill is the app's ink). */
  ridges: [string, string, string] | [];
  body: Body;
  stars: number;
  starOpacity: number;
  clouds: boolean;
  /** A red and white plane with a contrail flying across the open sky now and then (full layout). */
  plane: boolean;
  /** Status bar icons over the top of this sky (band layout). */
  statusBar: 'light' | 'dark';
  /**
   * Full-screen layout: the sky runs top to bottom with text on it, so these stops are tuned for the
   * text that sits there (screen offsets 0 = top, 1 = bottom), with the tone of that text.
   * Checked: primary text >= 6.3:1 and the next-prayer accent (moonlight) >= 4.85:1 over 3-80% of the height.
   */
  full: { sky: [string, number][]; tone: SkyTone };
}

export type SkyTone = 'light' | 'dark';

/** Text colours for text drawn straight on the sky. */
export const SKY_TONES: Record<SkyTone, { text: string; secondary: string; tertiary: string; hairline: string; track: string; accent: string }> = {
  light: { text: '#F2EDF6', secondary: 'rgba(242,237,246,0.78)', tertiary: 'rgba(242,237,246,0.55)', hairline: 'rgba(242,237,246,0.16)', track: 'rgba(242,237,246,0.22)', accent: '#DCD6FF' },
  dark: { text: '#17121F', secondary: 'rgba(23,18,31,0.72)', tertiary: 'rgba(23,18,31,0.5)', hairline: 'rgba(23,18,31,0.14)', track: 'rgba(23,18,31,0.16)', accent: '#17121F' },
};

/** The same tones under Increase Contrast: nothing on the sky is faint. */
export const SKY_TONES_STRONG: Record<SkyTone, (typeof SKY_TONES)['light']> = {
  light: { text: '#FFFFFF', secondary: 'rgba(255,255,255,0.94)', tertiary: 'rgba(255,255,255,0.82)', hairline: 'rgba(255,255,255,0.4)', track: 'rgba(255,255,255,0.4)', accent: '#EEEAFF' },
  dark: { text: '#0B0810', secondary: 'rgba(11,8,16,0.92)', tertiary: 'rgba(11,8,16,0.8)', hairline: 'rgba(11,8,16,0.36)', track: 'rgba(11,8,16,0.34)', accent: '#0B0810' },
};

// Coordinates are in the scene's 390 x 340 viewBox.
export const SCENES: Record<ScenePeriod, ScenePalette> = {
  fajr: {
    sky: ['#142350', '#2E356B', '#81618A', '#B57F92'],
    ridges: ['#463F7E', '#353466', '#262852'],
    body: { kind: 'crescent', x: 300, y: 96, r: 11, color: '#FAE9C2', waning: true },
    stars: 12,
    starOpacity: 0.45,
    clouds: false,
    plane: false,
    statusBar: 'light',
    full: { sky: [['#0E1A3E', 0], ['#142350', 0.3], ['#1E2C5E', 0.55], ['#2E356B', 0.74], ['#4C4479', 0.86], ['#81618A', 0.95], ['#B57F92', 1]], tone: 'light' },
  },
  sunrise: {
    sky: ['#3F3F86', '#58498F', '#E29A97', '#F8BC8C'],
    ridges: ['#94689E', '#64508F', '#463F80'],
    body: { kind: 'sun', x: 112, y: 214, r: 28, color: '#F8AD86' },
    stars: 0,
    starOpacity: 0,
    clouds: true,
    plane: false,
    statusBar: 'light',
    full: { sky: [['#3A3D86', 0], ['#42428B', 0.3], ['#48428A', 0.55], ['#594383', 0.72], ['#6B4373', 0.8], ['#BD6F8C', 0.88], ['#EE9F92', 0.95], ['#F9C08C', 1]], tone: 'light' },
  },
  dhuhr: {
    sky: ['#2753A1', '#2B57A5', '#8FB0E2'],
    ridges: ['#557DBC', '#355796', '#233F77'],
    body: { kind: 'sun', x: 92, y: 78, r: 16, color: '#F9E6BE' },
    stars: 0,
    starOpacity: 0,
    clouds: true,
    plane: false,
    statusBar: 'light',
    full: { sky: [['#24509E', 0], ['#2753A1', 0.3], ['#27529E', 0.55], ['#284F99', 0.8], ['#5A82C5', 0.88], ['#8FB0E2', 0.95], ['#B3CCEE', 1]], tone: 'light' },
  },
  asr: {
    sky: ['#244C93', '#2A529A', '#EDB777'],
    ridges: ['#C99C74', '#7C6383', '#47426F'],
    body: { kind: 'sun', x: 304, y: 128, r: 20, color: '#FCB85A' },
    stars: 0,
    starOpacity: 0,
    clouds: true,
    plane: false,
    statusBar: 'light',
    full: { sky: [['#1F468C', 0], ['#23498F', 0.3], ['#2B4B8B', 0.5], ['#3F4C7E', 0.65], ['#5A5074', 0.8], ['#7E6275', 0.84], ['#A67A72', 0.88], ['#D1A073', 0.93], ['#F6D096', 1]], tone: 'light' },
  },
  maghrib: {
    sky: ['#3A2761', '#7C3B6B', '#EA856F', '#FBB070'],
    ridges: ['#B36280', '#77477D', '#563973'],
    body: { kind: 'sun', x: 282, y: 238, r: 46, color: '#F8885A' },
    stars: 5,
    starOpacity: 0.3,
    clouds: false,
    plane: false,
    statusBar: 'light',
    full: { sky: [['#2C2156', 0], ['#3A2761', 0.28], ['#4D2D68', 0.5], ['#6C3462', 0.68], ['#823A58', 0.8], ['#C55B66', 0.88], ['#EE8A68', 0.95], ['#FBB070', 1]], tone: 'light' },
  },
  isha: {
    sky: ['#0D1531', '#141C40', '#1C244D'],
    ridges: ['#1C2348', '#131A3A', '#0B1029'],
    body: { kind: 'crescent', x: 306, y: 78, r: 18, color: '#FAE9C2' },
    stars: 18,
    starOpacity: 0.85,
    clouds: false,
    plane: false,
    statusBar: 'light',
    full: { sky: [['#0A1128', 0], ['#0D1531', 0.35], ['#111A3B', 0.65], ['#161F45', 0.85], ['#1C244D', 1]], tone: 'light' },
  },
  night: {
    sky: ['#090F25', '#0D142E', '#111938'],
    ridges: ['#151B3B', '#0E142F', '#080C20'],
    body: { kind: 'crescent', x: 84, y: 66, r: 15, color: '#FAE9C2' },
    stars: 28,
    starOpacity: 0.9,
    clouds: false,
    plane: false,
    statusBar: 'light',
    full: { sky: [['#070C1E', 0], ['#090F25', 0.4], ['#0D142E', 0.75], ['#111938', 1]], tone: 'light' },
  },
};

/**
 * The weather's own colours, drawn over every sky. Clouds take their tones from the period (CLOUDS);
 * these are what overcast pulls them toward, the haze of fog and what falls.
 */
export const WEATHER = {
  /** Sunlit cloud tops. */
  cloudLight: '#FFFFFF',
  /** What heavy skies pull every cloud toward by day: a grey deck. */
  cloudShade: '#5B6478',
  /** And by night: slate navy, never a grey-brown. */
  cloudShadeNight: '#283049',
  /** Fog: long flat bands in two tones (laid at FOG_ALPHA), pale by day, slate at night. */
  fog: { day: '#E4E7EC', night: '#5A6488' },
  /** Rain: short slanted streaks in two tones, the near and the far; darker than a pale day sky; pale silver on the night's navy. */
  rain: { day: { near: '#5D6F8E', far: '#7F8FA8' }, night: { near: '#AEB9D8', far: '#6F7CA3' } },
  /** Snow: dots, and a few six-point flakes. */
  snow: '#FFFFFF',
  snowDot: '#DCE2F6',
  /** Stars: four-point sparkles in cream and gold, and pale dots. */
  star: '#F8E5BF',
  starGold: '#F9D8A7',
  starDot: '#C9CCE4',
};

/** How solid fog's two tones are: the long faint bands, and the brighter ones laid over them. */
export const FOG_ALPHA = { low: 0.24, high: 0.42 };

/** How much of the sky's colour heavy cloud drains (SkyIllustration) by day and by night: night keeps its navy. */
export const OVERCAST_DRAIN = { day: 1, night: 0.3 };

/** Periods drawn as night (night tones for clouds, rain and fog). */
export const NIGHT_PERIODS: ScenePeriod[] = ['isha', 'night', 'fajr'];

/**
 * The sun for each sky (as the design's panels): its disc, and two flat halo rings in `halo` round
 * it, the inner one (out to HALO.inner radii) as solid as `inner`, the outer (to HALO.outer) as `outer`.
 * Dawn peach, midday pale cream with pale grey-white rings, afternoon golden orange, sunset deep coral
 * with violet-rose rings. Skies with no sun keep the one nearest them, so a fade never swaps it.
 */
export const SUNS: Record<ScenePeriod, { disc: string; halo: string; inner: number; outer: number }> = {
  night: { disc: '#F8AD86', halo: '#F2A08E', inner: 0.5, outer: 0.24 },
  fajr: { disc: '#F8AD86', halo: '#F2A08E', inner: 0.5, outer: 0.24 },
  sunrise: { disc: '#F8AD86', halo: '#F2A08E', inner: 0.5, outer: 0.24 },
  dhuhr: { disc: '#F9E6BE', halo: '#F1EEE6', inner: 0.6, outer: 0.24 },
  asr: { disc: '#FCB85A', halo: '#FCD08E', inner: 0.4, outer: 0.16 },
  maghrib: { disc: '#F8885A', halo: '#E0708A', inner: 0.4, outer: 0.2 },
  isha: { disc: '#F8885A', halo: '#E0708A', inner: 0.4, outer: 0.2 },
};
/** The halo rings' outer radii, in sun radii. */
export const HALO = { inner: 1.42, outer: 1.85 };

/**
 * The moon in three flat tones: the lit face, its craters, and the dark side, laid at `darkAlpha` so
 * it is barely lighter than whatever sky is behind it.
 */
export const MOON = { lit: '#FAE9C2', crater: '#E6D6B8', dark: '#8FA6D8', darkAlpha: 0.18 };
/** Craters on the fuller moons: centre and radius in moon radii (the face facing right as drawn). */
export const CRATERS: [number, number, number][] = [
  [-0.4, 0.16, 0.3],
  [0.3, -0.42, 0.15],
  [0.08, 0.56, 0.12],
];

/**
 * The milky way: a faint river of stars across the upper night sky. Three long irregular layers, each
 * one flat shape (no circles to show their edges), laid one inside the next at a very low `alpha` so
 * the band only lightens toward its spine; and a fine dust of tiny stars along that spine. In a frame
 * where the band runs from 0 (left) to 1 (right) along x, and y is across it in band widths, the
 * outer layer half a band either side at most. Each layer's edge is sampled as (x, top, bottom).
 */
const MW_SAMPLES = 25;
const mwCentre = (x: number) => 0.07 * Math.sin(2 * Math.PI * (x * 1.15 + 0.12)) + 0.03 * Math.sin(2 * Math.PI * (x * 2.7 + 0.4));
function mwLayer(half: number, seed: number, offset: number): [number, number, number][] {
  return Array.from({ length: MW_SAMPLES }, (_, i) => {
    const x = -0.03 + (1.06 * i) / (MW_SAMPLES - 1);
    const w = half * (0.74 + 0.16 * Math.sin(2 * Math.PI * (x * 1.6 + seed)) + 0.1 * Math.sin(2 * Math.PI * (x * 4.1 + seed * 2.3)));
    const c = mwCentre(x) + offset;
    const top = c - w * (1 + 0.12 * Math.sin(2 * Math.PI * (x * 3.3 + seed * 1.7)));
    const bottom = c + w * (1 + 0.12 * Math.sin(2 * Math.PI * (x * 2.9 + seed * 0.6)));
    return [+x.toFixed(4), +top.toFixed(4), +bottom.toFixed(4)];
  });
}
export const MILKY_WAY: { alpha: number; edge: [number, number, number][] }[] = [
  { alpha: 0.026, edge: mwLayer(0.5, 0.1, 0) },
  { alpha: 0.03, edge: mwLayer(0.3, 0.55, 0.02) },
  { alpha: 0.034, edge: mwLayer(0.14, 0.83, -0.01) },
];
/** The dust along the spine: (along, across in band widths, radius in pt on a 390 wide sky, opacity). */
export const MILKY_DUST: [number, number, number, number][] = (() => {
  let s = 41;
  const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  return Array.from({ length: 70 }, () => {
    const x = rnd();
    const across = mwCentre(x) + ((rnd() + rnd() + rnd() - 1.5) / 1.5) * 0.34;
    return [+x.toFixed(4), +across.toFixed(4), +(0.35 + rnd() * 0.4).toFixed(3), +(0.22 + rnd() * 0.38).toFixed(3)];
  });
})();
export const MILKY = { color: '#8FA8E8', dust: '#D3DCF6' };
/**
 * How the milky way gives way to cloud: whole under a clear or lightly cloudy sky, fading out from
 * `from` to `to` cover (so partly cloudy still shows some), and gone under rain, snow or heavy overcast.
 */
export const MILKY_CLOUD = { from: 0.2, to: 0.75 };

/**
 * A layer's outline (scene units, in the band's own frame): along its top edge and back along its
 * bottom, curving through the midpoints of the samples so no corner shows.
 */
export function milkyPath(edge: [number, number, number][]): string {
  const ring = [...edge.map(([x, t]) => [x, t]), ...edge.slice().reverse().map(([x, , b]) => [x, b])];
  const mid = (a: number[], b: number[]) => `${((a[0] + b[0]) / 2).toFixed(4)} ${((a[1] + b[1]) / 2).toFixed(4)}`;
  let d = `M${mid(ring[ring.length - 1], ring[0])}`;
  ring.forEach((p, i) => {
    d += ` Q${p[0].toFixed(4)} ${p[1].toFixed(4)} ${mid(p, ring[(i + 1) % ring.length])}`;
  });
  return `${d} Z`;
}

/**
 * Where the milky way lies (scene units): along the upper sky from `top` down to the foot of the
 * open sky at `bottom`, rising gently to the right; at least `MILKY_SPAN` tall, so where the open
 * sky is short it runs on up behind the chrome at the top, so faint the words over it read as ever.
 * Its origin, angle (radians), length and width, or null where there's no room for it.
 */
export const MILKY_SPAN = 150;
export function milkyFrame(top: number, bottom: number) {
  const lo = Math.max(16, Math.min(top, bottom - MILKY_SPAN));
  const h = bottom - lo;
  if (h < 56) return null;
  const wide = Math.min(56, h * 0.46);
  const rise = Math.max(0, Math.min(84, h - wide * 1.45));
  const mid = lo + h / 2;
  const x0 = -24, x1 = 414;
  const y0 = mid + rise / 2, y1 = mid - rise / 2;
  return { x0, y0, angle: Math.atan2(y1 - y0, x1 - x0), len: Math.hypot(x1 - x0, y1 - y0), wide };
}

/**
 * Clouds in three flat tones for each sky (sampled from design/mockups/clouds2/reference.png): the lit
 * tops, the body and the shade along the base; and how solid they are. Dawn's are peach and rose,
 * midday's cream and blue grey (warmed a little by Asr), sunset's gold, coral and mauve, and night's
 * slate and navy; sunrise is half way from dawn to midday.
 */
export const CLOUDS: Record<ScenePeriod, { shade: string; body: string; lit: string; alpha: number }> = {
  fajr: { shade: '#D98396', body: '#F9AF9A', lit: '#FCD7B8', alpha: 0.9 },
  sunrise: { shade: '#B99BB7', body: '#E7C6C2', lit: '#FBE6D2', alpha: 0.94 },
  dhuhr: { shade: '#98B3D8', body: '#D5DDEA', lit: '#FAF4EB', alpha: 0.96 },
  asr: { shade: '#9BABD0', body: '#D9D4DC', lit: '#FBEAD2', alpha: 0.96 },
  maghrib: { shade: '#B36D94', body: '#F89073', lit: '#FDC26E', alpha: 0.94 },
  isha: { shade: '#252D4A', body: '#3A4366', lit: '#566083', alpha: 0.9 },
  night: { shade: '#1F2642', body: '#323A5B', lit: '#4B5476', alpha: 0.86 },
};

// Deterministic star field (same sky every launch), kept above the ridges and off the chrome strip.
function seededStars(n: number) {
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  return Array.from({ length: n }, () => ({ x: 8 + rnd() * 374, y: 56 + rnd() * 130, r: 0.6 + rnd() * 0.9, o: 0.5 + rnd() * 0.5 }));
}
export const STAR_FIELD = seededStars(28);

/**
 * What each star of the field is: 0 a dot, else a four-point sparkle of size 1 (small), 2 or 3 (the
 * big few); and its half-size (pt on a 390 wide sky) for each. Sparkles are cream, every other one gold.
 */
export const STAR_KINDS = STAR_FIELD.map((_, i) => (i % 9 === 0 ? 3 : i % 9 === 4 ? 2 : i % 4 === 1 ? 1 : 0));
export const SPARKLE_SIZE = [0, 3, 4.6, 6.6];
/** A four-point sparkle, arms out to 1, sides drawn in to the middle. */
export const SPARKLE_PATH = 'M0 -1 Q0.13 -0.13 1 0 Q0.13 0.13 0 1 Q-0.13 0.13 -1 0 Q-0.13 -0.13 0 -1 Z';
