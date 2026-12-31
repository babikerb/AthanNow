// Sky scene palettes, one per period. Flat, layered vector style: a gradient sky, three ridges
// that get lighter and greyer with distance, and one mosque skyline painted in the app's ink so
// the illustration settles into the UI below it.

export type ScenePeriod = 'fajr' | 'sunrise' | 'dhuhr' | 'asr' | 'maghrib' | 'isha' | 'night';

export const INK = '#121316';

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
    full: { sky: [['#1F468C', 0], ['#23498F', 0.3], ['#2B4B8B', 0.5], ['#3F4C7E', 0.65], ['#5A5074', 0.8], ['#C29470', 0.84], ['#E9B877', 0.9], ['#F6D096', 1]], tone: 'light' },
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
    sky: ['#14285B', '#203C7B', '#33559E'],
    ridges: ['#25417F', '#1A316A', '#132451'],
    body: { kind: 'crescent', x: 306, y: 78, r: 18, color: '#FAE9C2' },
    stars: 18,
    starOpacity: 0.85,
    clouds: false,
    plane: false,
    statusBar: 'light',
    full: { sky: [['#112050', 0], ['#14285B', 0.3], ['#19316A', 0.6], ['#203C7B', 0.8], ['#2A4A8F', 0.92], ['#33559E', 1]], tone: 'light' },
  },
  night: {
    sky: ['#0F1F4C', '#15295C', '#1C3570'],
    ridges: ['#1E3874', '#152B60', '#0F1E49'],
    body: { kind: 'crescent', x: 84, y: 66, r: 15, color: '#FAE9C2' },
    stars: 28,
    starOpacity: 0.9,
    clouds: false,
    plane: false,
    statusBar: 'light',
    full: { sky: [['#0B173F', 0], ['#0F1F4C', 0.4], ['#15295C', 0.75], ['#1C3570', 1]], tone: 'light' },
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
  cloudShadeNight: '#34497A',
  /** Fog: long flat bands in two tones (laid at FOG_ALPHA), pale by day, slate at night. */
  fog: { day: '#E4E7EC', night: '#8A9CCB' },
  /** Rain: short slanted streaks in two tones, the near and the far; darker than a pale day sky, paler than the dark. */
  rain: { day: { near: '#5D6F8E', far: '#7F8FA8' }, night: { near: '#5E80CA', far: '#4766AD' } },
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
  asr: { disc: '#FCB85A', halo: '#FCB85A', inner: 0.56, outer: 0.22 },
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
 * The milky way: soft overlapping blobs along a band across the night sky, each laid flat at
 * MILKY_ALPHA so where they overlap reads a tone lighter. Ellipses (cx, cy, rx, ry) in a frame where
 * the band runs from 0 (lower left) to 1 (upper right) along x, and y is across it (band widths).
 */
export const MILKY_WAY: [number, number, number, number][] = [
  [0.03, 0.00, 0.07, 0.36], [0.10, 0.16, 0.08, 0.52], [0.17, -0.04, 0.10, 0.44], [0.23, -0.15, 0.07, 0.36], [0.30, 0.08, 0.08, 0.52],
  [0.37, 0.13, 0.10, 0.44], [0.43, -0.11, 0.07, 0.36], [0.50, -0.10, 0.08, 0.52], [0.57, 0.14, 0.10, 0.44], [0.63, 0.06, 0.07, 0.36],
  [0.70, -0.15, 0.08, 0.52], [0.77, -0.02, 0.10, 0.44], [0.83, 0.16, 0.07, 0.36], [0.90, -0.02, 0.08, 0.52], [0.97, -0.16, 0.10, 0.44],
  [0.10, 0.03, 0.09, 0.22], [0.30, -0.03, 0.09, 0.22], [0.50, 0.03, 0.09, 0.22], [0.70, -0.03, 0.09, 0.22], [0.90, 0.03, 0.09, 0.22],
];
export const MILKY = { color: '#8FA8E8', alpha: 0.075 };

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
  isha: { shade: '#33528C', body: '#6684BA', lit: '#ADBDDA', alpha: 0.9 },
  night: { shade: '#33528C', body: '#6684BA', lit: '#ADBDDA', alpha: 0.86 },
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
