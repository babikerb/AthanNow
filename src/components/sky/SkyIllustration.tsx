import React, { memo, useId } from 'react';
import Svg, { Circle, ClipPath, Defs, G, LinearGradient, Mask, Path, Rect, Stop } from 'react-native-svg';

import { lerp, mix, mixStops, smooth, type SkyBlend } from './blend';
import { stormLevel } from './canopy';
import { CLOUD_SHAPES } from './cloudShapes';
import { litAngle, moonPath, NEW_MOON, type MoonPhase } from './moon';
import { CLOUDS, CRATERS, HALO, INK, MILKY, MILKY_CLOUD, MILKY_DUST, MILKY_WAY, milkyFrame, milkyPath, MOON, NIGHT_PERIODS, OVERCAST_DRAIN, SCENES, ScenePeriod, SPARKLE_PATH, SPARKLE_SIZE, STAR_FIELD, STAR_KINDS, SUNS, WEATHER } from './palettes';
import type { SkyLight, SkyLights } from './skyStage';
import type { SkyWeather } from './weather';

// Authored once on a 390 x 340 viewBox; `xMidYMax slice` keeps the skyline anchored to the bottom
// edge and crops sky (never ground) on other aspect ratios.
const RIDGE_FAR = 'M0 226 C58 198 112 214 162 204 C222 191 262 224 322 209 C352 201 374 206 390 199 L390 340 L0 340 Z';
export const RIDGE_MID = 'M0 262 C52 243 102 260 152 249 C204 238 252 262 302 254 C342 248 370 257 390 249 L390 340 L0 340 Z';
export const RIDGE_NEAR = 'M0 296 C62 282 122 296 182 288 C242 280 302 298 390 286 L390 340 L0 340 Z';

// The front hill, in the app's ink, that the ground runs on from.
export const FRONT = 'M0 310 C70 298 150 313 230 304 C292 297 344 308 390 299 L390 340 L0 340 Z';

// Top of the far ridge in viewBox units; a body pushed lower than this sinks behind the hills.
const HORIZON = 200;
/** Full layout: how much lower (authored units) the hills sit than as authored, to leave the sky room. */
export const GROUND_DROP = 56;
/** Height (in authored units) of the hills and skyline above the bottom edge. */
export const HILLS_UNITS = 340 - 196 - GROUND_DROP;

interface Props {
  period: ScenePeriod;
  width: number;
  height: number;
  /** Height (pt) of chrome drawn over the top of the scene (city, date). The sun or moon stays below it. */
  clearTop?: number;
  /**
   * 'band': the illustration fills a strip (cropping sky, never ground).
   * 'full': the sky fills the whole screen with the hills and skyline along the bottom edge.
   */
  layout?: 'band' | 'full';
  /** Full layout: the open sky (pt) kept free of text, where the sun or moon travels. */
  zone?: { top: number; bottom: number };
  /**
   * Full layout: how far the sun (sunrise to sunset) or moon (sunset to sunrise) is along its arc,
   * 0 = rising on the left, 1 = setting on the right. Maghrib keeps its sun low behind the skyline.
   */
  arc?: number;
  /** Full layout: the real sun and moon, in place of `arc` and the scene's own sun or moon. */
  lights?: SkyLights;
  /** Full layout: the weather outside, greying the sky and veiling the sun and moon as it does. */
  weather?: SkyWeather | null;
  /**
   * Full layout: draw only the sky (with the sun and moon), only the ground (hills and skyline), both,
   * or only the sun and moon (on a clear canvas, laid over a sky drawn with `bodies={false}`).
   */
  part?: 'all' | 'sky' | 'ground' | 'bodies';
  /** Draw the sun and moon with the sky (default true); false when they have a layer of their own. */
  bodies?: boolean;
  /** Full layout, sky part: how far (pt) it runs past each edge, for any layer that needs room past them. */
  bleed?: number;
  /** Full layout: raise the hills by this much (pt) so the skyline sits on top of the tab bar. */
  groundLift?: number;
  /** Full layout: part-way to the next prayer's sky. */
  blend?: SkyBlend | null;
  /** The moon's real phase; a thin crescent without it. */
  moon?: MoonPhase;
  /** Full layout: where text sits over the sky (pt); the milky way fades out behind it. */
  keepClear?: { top: number; bottom: number }[];
  /** Full layout: a calm sky behind words (onboarding): no milky way. */
  calm?: boolean;
  /**
   * Full layout: how far (pt) past the bottom edge the sky's colours run. A skyline set lower than
   * Home's (onboarding) passes the difference, so the glow over the hills is Home's own.
   */
  skyReach?: number;
}

/** A grey as light as `hex` is (by its luminance), for draining colour from the sky. */
export function sameLightGrey(hex: string): string {
  const lin = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const y = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  const g = Math.round(255 * (y <= 0.0031308 ? 12.92 * y : 1.055 * y ** (1 / 2.4) - 0.055));
  const h = Math.min(255, Math.max(0, g)).toString(16).padStart(2, '0').toUpperCase();
  return `#${h}${h}${h}`;
}

/** A cloud's three tones for this sky, and how solid it is. */
export type CloudLook = { shade: string; body: string; lit: string; alpha: number };

/**
 * A cloud's look for this sky. Heavier skies carry heavier clouds: greyer, flatter lit, more solid,
 * until overcast is one grey deck.
 */
export function cloudLook(period: ScenePeriod, blend?: SkyBlend | null, overcast = 0): CloudLook {
  const look = (p: ScenePeriod): CloudLook => {
    const c = CLOUDS[p];
    // By night heavy cloud goes slate navy, not grey: drained only a little.
    const night = NIGHT_PERIODS.includes(p);
    const heavy = (hex: string) => {
      const toward = mix(hex, night ? WEATHER.cloudShadeNight : WEATHER.cloudShade, 0.3 * overcast);
      return mix(toward, sameLightGrey(toward), (night ? OVERCAST_DRAIN.night : OVERCAST_DRAIN.day) * 0.55 * overcast);
    };
    const body = heavy(c.body);
    return { shade: heavy(c.shade), body, lit: mix(heavy(c.lit), body, 0.6 * overcast), alpha: Math.min(1, c.alpha + 0.06 * overcast) };
  };
  const a = look(period);
  if (!blend) return a;
  const b = look(blend.to);
  const k = blend.colorK;
  return { shade: mix(a.shade, b.shade, k), body: mix(a.body, b.body, k), lit: mix(a.lit, b.lit, k), alpha: lerp(a.alpha, b.alpha, k) };
}

/**
 * The fade the clouds take their tones from: the sky's own, except that once the sun is down their
 * sunset-lit tops dim to the dusk's tones over the next few minutes rather than staying lit until night.
 */
export function cloudBlend(period: ScenePeriod, blend: SkyBlend | null | undefined, sunH?: number): SkyBlend | null | undefined {
  if (sunH == null || period !== 'maghrib') return blend;
  const dusk = smooth(0, -0.1, sunH);
  if (dusk <= 0) return blend;
  const k = Math.max(blend?.to === 'isha' ? blend.k : 0, dusk);
  return { to: 'isha', k, colorK: k };
}

// Three depths. Far clouds are small, faint, high and slow; near ones big, solid, lower and quicker,
// so as they sway the sky reads as deep rather than flat. Each is as tall as `h`, or `k` of the open
// sky where that is smaller.
const DEPTHS = [
  { h: 22, k: 0.3, a: 0.62, drift: 16, period: 120000 },
  { h: 32, k: 0.42, a: 0.86, drift: 26, period: 90000 },
  { h: 44, k: 0.54, a: 1, drift: 38, period: 70000 },
];
// In the order they gather as the sky clouds over: x (scene units), how far down the cloud band
// (0 top, 1 bottom), depth (0 far, 2 near), shape (CLOUD_SHAPES), how tall against its depth's
// height (the thin wisps less), and which way it sways.
const CLOUD_SPOTS = [
  { x: 14, f: 0.5, z: 1, v: 3, s: 1, d: 1 },
  { x: 218, f: 0.92, z: 2, v: 2, s: 1, d: -1 },
  { x: 150, f: 0.04, z: 0, v: 6, s: 0.55, d: 1 },
  { x: 300, f: 0.34, z: 0, v: 4, s: 1, d: -1 },
  { x: 268, f: 0.1, z: 1, v: 1, s: 1.15, d: 1 },
  { x: -36, f: 1, z: 2, v: 0, s: 1, d: 1 },
  { x: 96, f: 0, z: 0, v: 7, s: 0.55, d: -1 },
];

/** How long a cloud of shape `v` is at `h` tall. */
export const cloudWidth = (v: number, h: number) => h * CLOUD_SHAPES[v % CLOUD_SHAPES.length].aspect;

/**
 * Full-layout clouds (scene units), shared by the drifting layer. They keep to the middle of the open
 * sky: a margin under the words above it (the dates), and well above the next prayer written below.
 */
export function cloudSet(zTop: number, zH: number) {
  const margin = zH * 0.14;
  const band = zH * 0.5;
  return CLOUD_SPOTS.map((c) => {
    const t = DEPTHS[c.z];
    const h = Math.max(6, Math.min(t.h, zH * t.k) * c.s);
    const top = zTop + margin + h;
    return { x: c.x, y: top + c.f * Math.max(0, band - h), w: cloudWidth(c.v, h), h, a: t.a, drift: t.drift * c.d, period: t.period, z: c.z, v: c.v };
  });
}

/**
 * One cloud in three flat tones, laid down as one (so no tone shows through another): the whole
 * silhouette in the lit tone, the body over it, and the shade along the flat base over that. Shape
 * `variant` of CLOUD_SHAPES; (x, y) is the left end of its base, and it rises `h` above it, `w` long.
 */
export function Cloud({ x, y, w, h, look, alpha, variant = 0 }: { x: number; y: number; w: number; h: number; look: CloudLook; alpha: number; variant?: number }) {
  const c = CLOUD_SHAPES[variant % CLOUD_SHAPES.length];
  return (
    <G opacity={alpha} transform={`translate(${x} ${y}) scale(${w / c.aspect} ${h})`}>
      <Path d={c.lit} fill={look.lit} />
      <Path d={c.body} fill={look.body} />
      <Path d={c.shade} fill={look.shade} />
    </G>
  );
}

/**
 * Star positions (pt) for the full layout, spread over the sky between the chrome and the hills.
 * `count` is how many of the field are drawn; how bright they are is up to the scene.
 */
export function starPoints(count: number, width: number, height: number, clearTop: number, groundLift: number) {
  const s = width / 390;
  const shift = height / s - 340 - groundLift / s;
  const top = clearTop / s;
  const span = shift + HORIZON + GROUND_DROP - 30 - top;
  return STAR_FIELD.slice(0, count).map((st) => ({ x: st.x * s, y: (top + ((st.y - 56) / 130) * span) * s, r: st.r * s, o: st.o }));
}

/**
 * Where (pt, in the scene's own frame) the sun or moon of `period` sits at `arc` along its path, or
 * null where the arc doesn't place it (Maghrib, or no open sky). Only differences between two points
 * are meaningful: they are what the body layer is moved by as it glides.
 */
export function arcPoint(period: ScenePeriod, arc: number, width: number, zone: { top: number; bottom: number } | undefined): { x: number; y: number } | null {
  if (!zone || period === 'maghrib') return null;
  const s = width / 390;
  const r = SCENES[period].body.r;
  const zTop = zone.top / s;
  const zBottom = zone.bottom / s;
  const zH = Math.max(0, zBottom - zTop);
  const f = Math.min(1, Math.max(0, arc));
  const pad = r + 6;
  return { x: (28 + r + f * (390 - 56 - 2 * r)) * s, y: (zBottom - pad - Math.sin(Math.PI * f) * Math.max(0, zH - 2 * pad)) * s };
}

// How far the Maghrib sun drops to be gone behind the skyline (authored units).
const SUN_SINK = 132;

/** The sun's look for this sky (SUNS), part-way to the next one's through a fade. */
export type SunLook = { disc: string; halo: string; inner: number; outer: number };
export function sunLook(period: ScenePeriod, blend?: SkyBlend | null): SunLook {
  const a = SUNS[period];
  if (!blend) return a;
  const b = SUNS[blend.to];
  const k = blend.k;
  return { disc: mix(a.disc, b.disc, k), halo: mix(a.halo, b.halo, k), inner: lerp(a.inner, b.inner, k), outer: lerp(a.outer, b.outer, k) };
}

export interface DrawnBody {
  kind: 'sun' | 'moon';
  x: number;
  y: number;
  r: number;
  opacity: number;
}

// Where the real sun and moon set (scene units down the hills, as authored): behind the far ridge.
const HILL_LINE = 222;
// Under this share of its day's height a sun or moon leaves the open sky for the hills; this far
// under the horizon it is wholly behind them.
const LEAVE = 0.3;
const SET = 0.03;

/** What a sky's sun and moon are placed from: the illustration's own props. */
export interface BodyArgs {
  period: ScenePeriod;
  width: number;
  height: number;
  clearTop?: number;
  layout?: 'band' | 'full';
  zone?: { top: number; bottom: number };
  arc?: number;
  lights?: SkyLights;
  groundLift?: number;
  blend?: SkyBlend | null;
}

/** The scene's frame: scale (pt a unit), the viewBox height, and how far the authored art moves down. */
function frame(width: number, height: number, full: boolean, groundLift: number) {
  const s = full ? width / 390 : Math.max(width / 390, height / 340);
  const vbH = full ? height / s : 340;
  return { s, vbH, shift: vbH - 340 - (full ? groundLift / s : 0) };
}

/**
 * Where the sun and moon are drawn (scene units), and how much of each shows. Pure, so the clouds can
 * keep clear of them: the drifting layer works out the same places.
 */
export function placeBodies({ period, width, height, clearTop = 0, layout = 'band', zone, arc, lights, groundLift = 0, blend }: BodyArgs): DrawnBody[] {
  const full = layout === 'full';
  const next = full && blend ? SCENES[blend.to] : null;
  const k = next ? blend!.k : 0;
  const { s, shift } = frame(width, height, full, groundLift);
  const visibleTop = full ? 0 : 340 - height / s;
  const zTop = zone ? zone.top / s : 0;
  const zBottom = zone ? zone.bottom / s : 0;
  const zH = Math.max(0, zBottom - zTop);
  const place = (p: ScenePeriod, at: number | undefined): DrawnBody => {
    const b = SCENES[p].body;
    const drawn: DrawnBody = { kind: b.kind === 'sun' ? 'sun' : 'moon', x: b.x, y: b.y + shift, r: b.r, opacity: 1 };
    if (full && zone && at != null && p !== 'maghrib') {
      // A real arc: low at either end of the open sky, highest at midday (or midnight for the moon).
      const f = Math.min(1, Math.max(0, at));
      const pad = b.r + 6;
      drawn.x = 28 + b.r + f * (390 - 56 - 2 * b.r);
      drawn.y = zBottom - pad - Math.sin(Math.PI * f) * Math.max(0, zH - 2 * pad);
    } else if (b.y < HORIZON) {
      if (full && zone) drawn.y = (zTop + zBottom) / 2;
      else {
        const minY = visibleTop + clearTop / s + b.r + 6;
        if (b.y < minY) drawn.y = Math.min(minY, HORIZON - b.r * 0.3);
      }
    }
    return drawn;
  };

  // One sun or moon through a fade: it glides and changes size. Where the sun hands over to the
  // moon, the sun sinks behind the skyline first; at dawn the moon is gone before the sun is up.
  const here = place(period, arc);
  let bodies: DrawnBody[] = [here];
  if (next) {
    const there = place(blend!.to, blend!.to === 'sunrise' ? 0 : arc);
    if (here.kind === there.kind) {
      bodies = [{ ...there, x: lerp(here.x, there.x, k), y: lerp(here.y, there.y, k), r: lerp(here.r, there.r, k) }];
    } else if (here.kind === 'sun') {
      bodies = k < 0.75 ? [{ ...here, y: here.y + SUN_SINK * smooth(0, 0.75, k) }] : [{ ...there, opacity: smooth(0.75, 1, k) }];
    } else {
      bodies = [{ ...here, opacity: 1 - smooth(0, 0.5, k) }, { ...there, opacity: smooth(0.5, 1, k) }];
    }
  }

  // The real sun and moon: across the open sky by where they are in it, up it by how high they are
  // against the highest they get today, sized so neither (the sun's halo included) is ever cut off by
  // the text or the edges. Low in the sky they leave the open sky and go down to the hills, setting
  // behind them (the hills are drawn over them) and rising from behind them; hidden while their path
  // crosses the words, so they never show behind them.
  if (full && zone && lights) {
    const sunR = Math.max(6, Math.min(SCENES.dhuhr.body.r, (zH / 2 - 4) / HALO.outer));
    const moonR = Math.max(6, Math.min(SCENES.isha.body.r, zH / 2 - 4));
    const hills = shift + GROUND_DROP + HILL_LINE;
    const at = (l: SkyLight, r: number) => {
      const x = 16 + r + l.x * (390 - 32 - 2 * r);
      const low = zBottom - r - 4;
      const h = Math.min(1, l.h);
      let y: number;
      if (h >= LEAVE) y = low - ((h - LEAVE) / (1 - LEAVE)) * Math.max(0, zH - 2 * r - 8);
      else if (h >= 0) y = lerp(hills, low, smooth(0, LEAVE, h) * 0.35 + (h / LEAVE) * 0.65);
      else y = hills + r * Math.min(1.3, -h / SET);
      // Never behind the words: it fades out as it leaves the open sky, and back in only in the clear
      // band just above the hills, before setting behind them.
      const behind = smooth(low, low + r * 0.5, y) * (1 - smooth(hills - 80, hills - 55, y));
      return { x, y, dim: 1 - behind };
    };
    const sh = lights.sun.h;
    const sun = at(lights.sun, sunR * HALO.outer);
    const moon = at(lights.moon, moonR);
    // Gone once wholly behind the hills.
    const sunUp = smooth(-SET * 1.5, -SET * 1.2, sh);
    const moonUp = smooth(-SET * 1.5, -SET * 1.2, lights.moon.h);
    bodies = [];
    // The moon shows from sunset on, in its real place, and never with the sun: it comes out as the
    // twilight deepens, and fades as the dawn comes, gone before the sun shows.
    const night = 1 - smooth(-0.14, -0.02, sh);
    if (moonUp > 0 && night > 0) bodies.push({ kind: 'moon', x: moon.x, y: moon.y, r: moonR, opacity: moonUp * night * moon.dim });
    if (sunUp > 0) bodies.push({ kind: 'sun', x: sun.x, y: sun.y, r: sunR, opacity: sunUp * sun.dim });
  }
  return bodies;
}

/** How far round a body (scene units) the clouds keep clear: its halo for the sun, a margin for the moon. */
export const bodyReach = (b: DrawnBody) => (b.kind === 'sun' ? b.r * HALO.outer : b.r * 1.25);

/** A ring between radii `a` and `b` round (x, y), as path data (fill even-odd). */
const ring = (x: number, y: number, a: number, b: number) =>
  `M${x - b} ${y}A${b} ${b} 0 1 0 ${x + b} ${y}A${b} ${b} 0 1 0 ${x - b} ${y}Z M${x - a} ${y}A${a} ${a} 0 1 0 ${x + a} ${y}A${a} ${a} 0 1 0 ${x - a} ${y}Z`;

/** The sun: a flat disc in two flat halo rings. */
export function Sun({ x, y, r, look, opacity = 1 }: { x: number; y: number; r: number; look: SunLook; opacity?: number }) {
  return (
    <G opacity={opacity}>
      <Path d={ring(x, y, r * HALO.inner, r * HALO.outer)} fill={look.halo} fillRule="evenodd" opacity={look.outer} />
      <Path d={ring(x, y, r * 0.9, r * HALO.inner)} fill={look.halo} fillRule="evenodd" opacity={look.inner} />
      <Circle cx={x} cy={y} r={r} fill={look.disc} />
    </G>
  );
}

/**
 * The moon in three flat tones: the dark side barely lighter than the sky, the lit part by the real
 * phase (the terminator a half ellipse), and on fuller moons a few craters, only on the lit part.
 * Lit on the right before `tilt` (degrees) turns it; under NEW_MOON only the dark side shows.
 */
export function Moon({ x, y, r, fraction, litRight, tilt, opacity = 1, clipId }: { x: number; y: number; r: number; fraction: number; litRight: boolean; tilt: number; opacity?: number; clipId: string }) {
  const lit = fraction >= NEW_MOON;
  const d = moonPath(r, Math.min(1, fraction), litRight);
  const craters = lit ? smooth(0.3, 0.55, fraction) : 0;
  return (
    <G transform={`translate(${x} ${y}) rotate(${tilt})`} opacity={opacity}>
      <Circle cx={0} cy={0} r={r} fill={MOON.dark} opacity={MOON.darkAlpha} />
      {lit && <Path d={d} fill={MOON.lit} />}
      {craters > 0 && (
        <>
          <Defs>
            <ClipPath id={clipId}>
              <Path d={d} />
            </ClipPath>
          </Defs>
          <G clipPath={`url(#${clipId})`} opacity={craters}>
            {CRATERS.map(([cx, cy, cr], i) => (
              <Circle key={i} cx={cx * r} cy={cy * r} r={cr * r} fill={MOON.crater} />
            ))}
          </G>
        </>
      )}
    </G>
  );
}

/** One star: a dot, or a four-point sparkle (STAR_KINDS), at (x, y), `size` its sparkle's half-size. */
export function starLook(i: number) {
  const kind = STAR_KINDS[i] ?? 0;
  return { kind, size: SPARKLE_SIZE[kind], color: kind === 0 ? WEATHER.starDot : i % 2 ? WEATHER.starGold : WEATHER.star };
}

const MILKY_PATHS = MILKY_WAY.map((l) => milkyPath(l.edge));
// The milky way's fade at the edge of text (scene units past it, and how much each step hides).
const MILKY_FEATHER: [number, number][] = [
  [14, 0.35],
  [7, 0.5],
  [0, 1],
];

/**
 * The milky way at night: a faint river of stars rising gently to the right along the upper sky,
 * kept above the foot of the open sky (`top` to `bottom`, scene units; see milkyFrame).
 */
export function MilkyWay({ top, bottom, opacity }: { top: number; bottom: number; opacity: number }) {
  const f = milkyFrame(top, bottom);
  if (!f) return null;
  const [cos, sin] = [Math.cos(f.angle), Math.sin(f.angle)];
  return (
    <G opacity={opacity}>
      <G transform={`translate(${f.x0} ${f.y0}) rotate(${(f.angle * 180) / Math.PI}) scale(${f.len} ${f.wide})`}>
        {MILKY_PATHS.map((d, i) => (
          <Path key={i} d={d} fill={MILKY.color} opacity={MILKY_WAY[i].alpha} />
        ))}
      </G>
      {MILKY_DUST.map(([u, v, r, o], i) => (
        <Circle key={i} cx={f.x0 + u * f.len * cos - v * f.wide * sin} cy={f.y0 + u * f.len * sin + v * f.wide * cos} r={r} fill={MILKY.dust} opacity={o} />
      ))}
    </G>
  );
}

/** How much the night's milky way shows for a sky this starry. */
export const milkyLevel = (starOpacity: number) => smooth(0.5, 0.72, starOpacity);

/** How much of the milky way the weather leaves: all of it when clear, some when partly cloudy, none under rain, snow or overcast. */
export const milkyClear = (weather: SkyWeather | null | undefined) =>
  !weather ? 1 : weather.fall !== 'none' ? 0 : (1 - smooth(MILKY_CLOUD.from, MILKY_CLOUD.to, weather.cloud)) * Math.max(0, 1 - weather.fog);

/** How much cloud and fog drain the colour from the sky (by night, far less: it stays navy). */
export function skyDrain(period: ScenePeriod, blend: SkyBlend | null | undefined, weather: SkyWeather | null | undefined): number {
  if (!weather) return 0;
  const grey = Math.min(0.7, smooth(0.45, 1, weather.cloud) * 0.6 + weather.fog * 0.35);
  const at = (p: ScenePeriod) => (NIGHT_PERIODS.includes(p) ? OVERCAST_DRAIN.night : OVERCAST_DRAIN.day);
  return grey * (blend ? lerp(at(period), at(blend.to), blend.colorK) : at(period));
}

/**
 * How much of the sun and moon the weather leaves: veiled a little through broken cloud, gone as the
 * sky closes over, and never through rain or snow (an overcast sky shows no disc).
 */
export const bodyVeil = (weather: SkyWeather) =>
  weather.fall !== 'none' ? 0 : Math.max(0.7, 1 - 0.3 * smooth(0.55, 1, weather.cloud) - 0.25 * weather.fog) * (1 - smooth(0.85, 0.95, weather.cloud));

/** How much of the starry sky shows through the weather: a few stars in the gaps under all but total cover. */
export const skyGaps = (weather: SkyWeather | null | undefined) =>
  weather ? Math.max(1 - weather.cloud * 1.1 - weather.fog, 0.6 * (1 - smooth(0.92, 1, weather.cloud)) * (1 - weather.fog)) : 1;

/** How many of the stars show through the weather (a share): fewer as the sky fills, none only under total cover. */
export const starShare = (weather: SkyWeather | null | undefined) => (weather ? 1 - 0.6 * smooth(0.35, 0.95, weather.cloud) : 1);

/**
 * How far the weather veils the hills: as far as the clouds turn to rain cloud (stormLevel: rain,
 * snow, a closed sky), or as thick as the fog is. None in fair weather.
 */
export const hillLevel = (weather: SkyWeather | null | undefined) => (weather ? Math.max(stormLevel(weather.cloud, weather.fall), weather.fog) : 0);

// The hills seen through rain, far to near: how much of their colour drains, how much darker they go
// (toward the front hill's ink), and how far they fade into the sky by the horizon, the far one most.
const HILL_WET = [
  { drain: 0.75, dim: 0.16, haze: 0.45 },
  { drain: 0.7, dim: 0.22, haze: 0.28 },
  { drain: 0.65, dim: 0.3, haze: 0.14 },
];
// The haze lying over the hills (at most this solid), and how far (authored units) each ridge's
// edge is feathered up into what is behind it.
const HILL_HAZE = 0.32;
const HILL_FEATHER = 1.4;

/**
 * The three ridges' colours under weather `level` (hillLevel): drained (by night far less, as the sky
 * is), darker, and leaning into `haze`, the sky's colour just behind the far ridge. Fair weather keeps them.
 */
export function hillTones(ridges: string[], haze: string, level: number, drainK: number): string[] {
  if (level <= 0) return ridges;
  return ridges.map((c, i) => {
    const w = HILL_WET[Math.min(i, HILL_WET.length - 1)];
    const drained = mix(c, sameLightGrey(c), w.drain * drainK * level);
    return mix(mix(drained, INK, w.dim * level), haze, w.haze * level);
  });
}

/** The colour of a gradient (stops as drawn) at `at` (0..1). */
function colorAt(stops: [string, number][], at: number): string {
  if (at <= stops[0][1]) return stops[0][0];
  for (let i = 1; i < stops.length; i++) {
    const [c, o] = stops[i];
    if (at <= o) {
      const [pc, po] = stops[i - 1];
      return mix(pc, c, o > po ? (at - po) / (o - po) : 1);
    }
  }
  return stops[stops.length - 1][0];
}

function SkyIllustrationImpl({ period, width, height, clearTop = 0, layout = 'band', zone, arc, groundLift = 0, blend, moon, lights, weather, part = 'all', bodies: withBodies = true, bleed = 0, keepClear, calm = false, skyReach = 0 }: Props) {
  const scene = SCENES[period];
  const next = layout === 'full' && blend ? SCENES[blend.to] : null;
  const k = next ? blend!.k : 0;
  const colorK = next ? blend!.colorK : 0;
  const id = useId().replace(/:/g, '');
  const full = layout === 'full';

  // Band: SVG-style `xMidYMax slice` over the 390 x 340 box. Full: scale by width and let the
  // viewBox run as tall as the screen, with the authored art translated to the bottom.
  const { s, vbH, shift } = frame(width, height, full, groundLift);

  let bodies = placeBodies({ period, width, height, clearTop, layout, zone, arc, lights, groundLift, blend });
  const sun = sunLook(period, next ? blend : null);

  const drawn: [string, number][] = full ? (next ? mixStops(scene.full.sky, next.full.sky, colorK, k) : scene.full.sky) : scene.sky.map((c, i) => [c, i / (scene.sky.length - 1)]);
  // Cloud and fog drain the colour from the sky without making it lighter or darker, so the text on it
  // reads as well as ever; by night they leave it navy.
  const grey = full ? skyDrain(period, next ? blend : null, weather) : 0;
  const stops: [string, number][] = grey > 0 ? drawn.map(([c, o]) => [mix(c, sameLightGrey(c), grey), o]) : drawn;
  // The colours run this far under the bottom edge (authored units), hidden by the ground.
  const reach = full ? Math.max(0, skyReach) / s : 0;
  if (full && weather) {
    const veil = bodyVeil(weather);
    bodies = bodies.map((b) => ({ ...b, opacity: b.opacity * veil }));
  }
  const drawSky = part === 'all' || part === 'sky';
  const drawGround = part === 'all' || part === 'ground';
  const drawBodies = part === 'bodies' || (drawSky && withBodies);
  const b = full && (drawSky || part === 'bodies') ? bleed / s : 0;
  const ridges = scene.ridges.length === 3 ? scene.ridges : next?.ridges.length === 3 ? next.ridges : null;
  const fairRidge = (i: number) => (scene.ridges.length === 3 && next?.ridges.length === 3 ? mix(scene.ridges[i]!, next.ridges[i]!, k) : ridges![i]!);
  // Under rain, snow, fog or a closed sky the hills are seen through the weather: greyer, darker and
  // fading into the sky by the horizon, the farther the more, under a light haze that softens them.
  const wet = full && drawGround && ridges ? hillLevel(weather) : 0;
  const groundAt = shift + (full ? GROUND_DROP : 0);
  const haze = wet > 0 ? colorAt(stops, Math.min(1, (groundAt + 206) / (vbH + reach))) : '';
  const drainOf = (p: ScenePeriod) => (NIGHT_PERIODS.includes(p) ? OVERCAST_DRAIN.night : OVERCAST_DRAIN.day);
  const wetRidges = wet > 0 ? hillTones([0, 1, 2].map(fairRidge), haze, wet, next ? lerp(drainOf(period), drainOf(blend!.to), colorK) : drainOf(period)) : null;
  const ridgeColor = (i: number) => (wetRidges ? wetRidges[i] : fairRidge(i));
  const ridgeOpacity = !next ? 1 : scene.ridges.length !== 3 ? k : next.ridges.length !== 3 ? 1 - smooth(0.45, 0.9, k) : 1;
  // The scene's own few clouds in the band layout.
  const cloud = cloudLook(period);
  // Without a phase (band layouts), the scene's own crescent.
  const phase = moon ?? { fraction: 0.18, litRight: !(scene.body.kind === 'crescent' && scene.body.waning) };
  // The night's milky way, as starry as the sky is, hidden by cloud and fog as the stars are.
  const starOp = lerp(scene.starOpacity, next ? next.starOpacity : scene.starOpacity, k);
  const milky = full && !calm ? milkyLevel(starOp) * milkyClear(weather) : 0;
  // It keeps above the foot of the open sky, so it never lies behind the words under it.
  const milkyTop = zone ? zone.top / s : 0;
  const milkyBottom = zone ? zone.bottom / s : 0;

  // The real tilt of the moon's lit side from here, where the sun and moon are known (else a set tilt).
  const sunAt = lights?.sun, moonAt = lights?.moon;
  const tilt = sunAt?.alt != null && sunAt.az != null && moonAt?.alt != null && moonAt.az != null ? litAngle({ alt: sunAt.alt, az: sunAt.az }, { alt: moonAt.alt, az: moonAt.az }) : null;
  return (
    <Svg width={width + 2 * b * s} height={height + 2 * b * s} viewBox={`${-b} ${-b} ${390 + 2 * b} ${vbH + 2 * b}`} preserveAspectRatio={full ? 'xMidYMax meet' : 'xMidYMax slice'} style={b ? { position: 'absolute', left: -b * s, top: -b * s } : undefined}>
      <Defs>
        <LinearGradient id={`sky${id}`} x1="0" y1="0" x2="0" y2="1">
          {stops.map(([c, o], i) => (
            <Stop key={i} offset={o} stopColor={c} />
          ))}
        </LinearGradient>
      </Defs>

      {/* Extends above the viewBox so a taller-than-authored band never shows a seam. */}
      {drawSky && (
        <>
          <Rect x={-b} y={-400} width={390 + 2 * b} height={vbH + 400 + b} fill={stops[0][0]} />
          <Rect x={-b} y={0} width={390 + 2 * b} height={vbH + b + reach} fill={`url(#sky${id})`} />
        </>
      )}

      {drawSky && milky > 0 && zone && keepClear?.length ? (
        <>
          {/* Faded out behind the text, softly at the edges. */}
          <Defs>
            <Mask id={`clear${id}`} maskUnits="userSpaceOnUse" x={-b} y={-400} width={390 + 2 * b} height={vbH + 400 + b}>
              <Rect x={-b} y={-400} width={390 + 2 * b} height={vbH + 400 + b} fill="#FFFFFF" />
              {keepClear.map((c, i) =>
                MILKY_FEATHER.map(([f, o], j) => <Rect key={`${i}-${j}`} x={-b} y={c.top / s - f} width={390 + 2 * b} height={(c.bottom - c.top) / s + 2 * f} fill="#000000" opacity={o} />),
              )}
            </Mask>
          </Defs>
          <G mask={`url(#clear${id})`}>
            <MilkyWay top={milkyTop} bottom={milkyBottom} opacity={milky} />
          </G>
        </>
      ) : (
        drawSky && milky > 0 && zone && <MilkyWay top={milkyTop} bottom={milkyBottom} opacity={milky} />
      )}

      {drawSky && !full && scene.stars > 0 && (
        <G opacity={scene.starOpacity}>
          {STAR_FIELD.slice(0, scene.stars).map((st, i) => {
            const look = starLook(i);
            return look.kind === 0 ? (
              <Circle key={i} cx={st.x} cy={st.y} r={st.r} fill={look.color} opacity={st.o} />
            ) : (
              <Path key={i} d={SPARKLE_PATH} transform={`translate(${st.x} ${st.y}) scale(${look.size})`} fill={look.color} opacity={st.o} />
            );
          })}
        </G>
      )}

      {drawBodies &&
        bodies.map((d) =>
          d.kind === 'sun' ? (
            <Sun key="sun" x={d.x} y={d.y} r={d.r} look={sun} opacity={d.opacity} />
          ) : (
            <Moon key="moon" x={d.x} y={d.y} r={d.r} fraction={phase.fraction} litRight={tilt != null ? true : phase.litRight} tilt={tilt ?? (phase.litRight ? -18 : 18)} opacity={d.opacity} clipId={`moon${id}`} />
          ),
        )}

      {/* Full layout: clouds drift, so the animated layer (SkyLife) draws them. */}

      {drawGround && (
      <G transform={`translate(0 ${shift + (full ? GROUND_DROP : 0)})`}>
        {!full && scene.clouds && (
          <>
            <Cloud x={52} y={160} w={cloudWidth(2, 30)} h={30} look={cloud} alpha={cloud.alpha} variant={2} />
            <Cloud x={244} y={182} w={cloudWidth(3, 22)} h={22} look={cloud} alpha={cloud.alpha * 0.8} variant={3} />
          </>
        )}
        {ridges && (
          <G opacity={ridgeOpacity}>
            {[RIDGE_FAR, RIDGE_MID, RIDGE_NEAR].map((d, i) => (
              <React.Fragment key={i}>
                {/* In the wet, a fainter copy just above each edge feathers it into what is behind. */}
                {wet > 0 && <Path d={d} fill={ridgeColor(i)} opacity={0.5 * wet} transform={`translate(0 ${-HILL_FEATHER})`} />}
                <Path d={d} fill={ridgeColor(i)} />
              </React.Fragment>
            ))}
            {wet > 0 && (
              <>
                <Defs>
                  <LinearGradient id={`haze${id}`} x1="0" y1="0" x2="0" y2="1">
                    <Stop offset={0} stopColor={haze} stopOpacity={0} />
                    <Stop offset={0.3} stopColor={haze} stopOpacity={HILL_HAZE * wet} />
                    <Stop offset={1} stopColor={haze} stopOpacity={0} />
                  </LinearGradient>
                </Defs>
                <Rect x={-1} y={190} width={392} height={116} fill={`url(#haze${id})`} />
              </>
            )}
          </G>
        )}
        <Path d={FRONT} fill={INK} />
        {/* Ground under a lifted skyline, overlapping the skyline's own ground so no seam shows. */}
        <Rect x={-1} y={318} width={392} height={422} fill={INK} />
      </G>
      )}
    </Svg>
  );
}

export const SkyIllustration = memo(SkyIllustrationImpl);
