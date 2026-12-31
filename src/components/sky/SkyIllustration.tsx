import React, { memo, useId } from 'react';
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { lerp, mix, mixStops, smooth, type SkyBlend } from './blend';
import { litAngle, moonPath, type MoonPhase } from './moon';
import { CLOUDS, INK, SCENES, ScenePeriod, STAR_FIELD, WEATHER } from './palettes';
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
  /** Full layout, sky part: how far (pt) it runs past each edge, to have room to shift as the phone tilts. */
  bleed?: number;
  /** Full layout: raise the hills by this much (pt) so the skyline sits on top of the tab bar. */
  groundLift?: number;
  /** Full layout: part-way to the next prayer's sky. */
  blend?: SkyBlend | null;
  /** The moon's real phase; a thin crescent without it. */
  moon?: MoonPhase;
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

/** A cloud's three tones for this sky, how solid it is and which side its light comes from. */
export type CloudLook = { shade: string; body: string; lit: string; alpha: number; side: number };

/**
 * A cloud's look for this sky. Heavier skies carry heavier clouds: greyer, flatter lit, more solid,
 * until overcast is one grey deck.
 */
export function cloudLook(period: ScenePeriod, blend?: SkyBlend | null, overcast = 0): CloudLook {
  const look = (p: ScenePeriod): CloudLook => {
    const c = CLOUDS[p];
    const heavy = (hex: string) => {
      const toward = mix(hex, WEATHER.cloudShade, 0.3 * overcast);
      return mix(toward, sameLightGrey(toward), 0.55 * overcast);
    };
    const body = heavy(c.body);
    return { shade: heavy(c.shade), body, lit: mix(heavy(c.lit), body, 0.6 * overcast), alpha: Math.min(1, c.alpha + 0.06 * overcast), side: c.side * (1 - overcast) };
  };
  const a = look(period);
  if (!blend) return a;
  const b = look(blend.to);
  const k = blend.colorK;
  return { shade: mix(a.shade, b.shade, k), body: mix(a.body, b.body, k), lit: mix(a.lit, b.lit, k), alpha: lerp(a.alpha, b.alpha, k), side: lerp(a.side, b.side, k) };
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
// (0 top, 1 bottom), length against height, depth (0 far, 2 near), shape, and which way it sways.
const CLOUD_SPOTS = [
  { x: 18, f: 0.45, w: 3.4, z: 1, v: 0, d: 1 },
  { x: 206, f: 0.92, w: 3.1, z: 2, v: 2, d: -1 },
  { x: 168, f: 0.04, w: 4.4, z: 0, v: 1, d: 1 },
  { x: 300, f: 0.36, w: 3.4, z: 0, v: 0, d: -1 },
  { x: 250, f: 0.2, w: 4.2, z: 1, v: 1, d: 1 },
  { x: -40, f: 1, w: 3.6, z: 2, v: 0, d: 1 },
  { x: 76, f: 0, w: 2.9, z: 0, v: 2, d: -1 },
];

/**
 * Full-layout clouds (scene units), shared by the drifting layer. They keep to the upper part of the
 * open sky, never down where the next prayer is written.
 */
export function cloudSet(zTop: number, zH: number) {
  const band = zH * 0.62;
  return CLOUD_SPOTS.map((c) => {
    const t = DEPTHS[c.z];
    const h = Math.max(8, Math.min(t.h, zH * t.k));
    const top = zTop + h;
    return { x: c.x, y: top + c.f * Math.max(0, band - h), w: h * c.w, h, a: t.a, drift: t.drift * c.d, period: t.period, z: c.z, v: c.v };
  });
}

/**
 * A cumulus outline: flat base, uneven rounded bumps over the top (no two the same size), so it reads
 * as a cloud rather than an ellipse. (x, y) is the left end of the base.
 */
export function cloudPath(x: number, y: number, w: number, h: number): string {
  const pts: [number, number][] = [
    [x, y],
    [x + w * 0.16, y - h * 0.42],
    [x + w * 0.38, y - h * 0.82],
    [x + w * 0.6, y - h],
    [x + w * 0.8, y - h * 0.55],
    [x + w, y],
  ];
  let d = `M${x + h * 0.25} ${y} Q${x} ${y} ${x} ${y - h * 0.08}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = i === 1 ? [x, y - h * 0.08] : pts[i - 1];
    const [x1, y1] = pts[i];
    const r = Math.hypot(x1 - x0, y1 - y0) * (0.56 + (i % 2) * 0.1);
    d += ` A${r} ${r} 0 0 1 ${x1} ${y1}`;
  }
  return `${d} Q${x + w} ${y + h * 0.04} ${x + w - h * 0.25} ${y} Z`;
}

// Cumulus shapes: lobes heaped on a flat base into one silhouette, as (across, as a share of the
// length; centre above the base and radius, as shares of the height), each sitting on or above the
// base so the underside stays flat. A heap, a long low bank, a tower.
const PUFFS: [number, number, number][][] = [
  [[0.1, 0.2, 0.2], [0.24, 0.32, 0.3], [0.4, 0.46, 0.36], [0.47, 0.7, 0.28], [0.57, 0.6, 0.4], [0.72, 0.46, 0.34], [0.87, 0.26, 0.26]],
  [[0.07, 0.18, 0.18], [0.18, 0.3, 0.28], [0.31, 0.42, 0.34], [0.45, 0.5, 0.36], [0.58, 0.62, 0.38], [0.71, 0.48, 0.34], [0.83, 0.32, 0.28], [0.93, 0.18, 0.18]],
  [[0.12, 0.2, 0.2], [0.28, 0.34, 0.32], [0.46, 0.5, 0.36], [0.56, 0.68, 0.32], [0.7, 0.46, 0.34], [0.87, 0.24, 0.24]],
];
// Wisps broken off at altitude beside each shape: (across and up, as above; length and thickness,
// as shares of the height).
const FLECKS: [number, number, number, number][][] = [
  [[0.1, 0.62, 0.3, 0.1], [0.9, 0.7, 0.24, 0.08]],
  [[0.1, 0.58, 0.28, 0.09], [0.9, 0.54, 0.32, 0.1]],
  [[0.1, 0.6, 0.26, 0.09], [0.86, 0.8, 0.22, 0.08]],
];
// Lobes whose tops reach this high (share of the height) make the crown that catches the light.
const CROWN = 0.74;
// How far the shade lies below the body (share of the height), and how thick the lit edge on a
// crown lobe is (share of the lobe).
const SHADE_DEPTH = 0.13;
const LIT_INSET = 0.2;

const circle = (cx: number, cy: number, r: number) => `M${cx - r} ${cy} A${r} ${r} 0 1 1 ${cx + r} ${cy} A${r} ${r} 0 1 1 ${cx - r} ${cy} Z`;
/** A capsule from x0 to x1, its bottom on y, `t` tall. */
const capsule = (x0: number, x1: number, y: number, t: number) => {
  const r = t / 2;
  return `M${x0 + r} ${y - t} H${x1 - r} A${r} ${r} 0 0 1 ${x1 - r} ${y} H${x0 + r} A${r} ${r} 0 0 1 ${x0 + r} ${y - t} Z`;
};

/**
 * A cloud's three tones as outlines (every part of each wound the same way, so overlaps never
 * darken): the whole silhouette in shade; the crown's lobes in light; and the body over them, the
 * same silhouette raised off the base so the shade shows along the underside, each crown lobe drawn
 * back from the light (`side`) so a lit edge is left on its sunward side. Then the wisps, small puffs
 * broken off at altitude. (x, y) is the left end of the base; it rises about `h` above it.
 */
export function cloudShapes(x: number, y: number, w: number, h: number, v: number, side: number) {
  const lobes = PUFFS[v % PUFFS.length];
  const t = h * 0.3;
  const d = h * SHADE_DEPTH;
  const first = lobes[0][0];
  const last = lobes[lobes.length - 1][0];
  const lobe = ([cx, cy, r]: [number, number, number], dx = 0, dy = 0, shrink = 0) => circle(x + cx * w + dx, y - cy * h + dy, r * h - shrink);
  const crown = ([, cy, r]: [number, number, number]) => cy + r >= CROWN;
  // The inside, through every lobe's centre down to the base, so the lobes read as one mass with
  // only their edges showing.
  const core = (dy: number) =>
    `M${x + first * w} ${y + dy}` + lobes.map(([cx, cy]) => ` L${x + cx * w} ${y - cy * h + dy}`).join('') + ` L${x + last * w} ${y + dy} Z`;
  const len = Math.hypot(side * 0.6, 1);
  const ux = (side * 0.6) / len;
  const uy = 1 / len;
  const shade = capsule(x + w * 0.06, x + w * 0.94, y, t) + core(0) + lobes.map((l) => lobe(l)).join('');
  const lit = lobes.filter(crown).map((l) => lobe(l, 0, -d)).join('');
  const body =
    capsule(x + w * 0.1, x + w * 0.9, y - d, t) +
    core(-d) +
    lobes
      .map((l) => {
        if (!crown(l)) return lobe(l, 0, -d);
        // Back from the light by `e` and smaller by as much: it still touches the lobe's edge on the
        // far side, and leaves a crescent of light on the near one.
        const e = l[2] * h * LIT_INSET;
        return lobe(l, -ux * e, uy * e - d, e);
      })
      .join('');
  const wisps = FLECKS[v % FLECKS.length]
    .map(([fx, fy, fl, ft]) => {
      const cx = x + fx * w;
      const by = y - fy * h - d;
      return capsule(cx - (fl * h) / 2, cx + (fl * h) / 2, by, ft * h) + circle(cx - fl * h * 0.08, by - ft * h * 0.9, ft * h * 0.95);
    })
    .join('');
  return { shade, lit, body, wisps };
}

/**
 * One cloud in three flat tones, laid down as one (so the shade never shows through the body):
 * a shaded base, the body, and its crown lit from the side the light comes from, with a few wisps
 * broken off at altitude. (x, y) is the left end of its base; it rises `h` above it.
 */
export function Cloud({ x, y, w, h, look, alpha, variant = 0 }: { x: number; y: number; w: number; h: number; look: CloudLook; alpha: number; variant?: number }) {
  const c = cloudShapes(x, y, w, h, variant, look.side);
  return (
    <G opacity={alpha}>
      <Path d={c.shade} fill={look.shade} />
      <Path d={c.lit} fill={look.lit} />
      <Path d={c.body} fill={look.body} />
      <Path d={c.wisps} fill={look.body} />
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

interface DrawnBody {
  kind: 'sun' | 'moon';
  x: number;
  y: number;
  r: number;
  color: string;
  opacity: number;
}

function SkyIllustrationImpl({ period, width, height, clearTop = 0, layout = 'band', zone, arc, groundLift = 0, blend, moon, lights, weather, part = 'all', bodies: withBodies = true, bleed = 0 }: Props) {
  const scene = SCENES[period];
  const next = layout === 'full' && blend ? SCENES[blend.to] : null;
  const k = next ? blend!.k : 0;
  const colorK = next ? blend!.colorK : 0;
  const id = useId().replace(/:/g, '');
  const full = layout === 'full';

  // Band: SVG-style `xMidYMax slice` over the 390 x 340 box. Full: scale by width and let the
  // viewBox run as tall as the screen, with the authored art translated to the bottom.
  const s = full ? width / 390 : Math.max(width / 390, height / 340);
  const vbH = full ? height / s : 340;
  const shift = vbH - 340 - (full ? groundLift / s : 0);
  const visibleTop = full ? 0 : 340 - height / s;

  // The open sky in authored units (full layout only).
  const zTop = zone ? zone.top / s : 0;
  const zBottom = zone ? zone.bottom / s : 0;
  const zH = Math.max(0, zBottom - zTop);
  const place = (p: ScenePeriod, at: number | undefined): DrawnBody => {
    const b = SCENES[p].body;
    const drawn: DrawnBody = { kind: b.kind === 'sun' ? 'sun' : 'moon', x: b.x, y: b.y + shift, r: b.r, color: b.color, opacity: 1 };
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

  // One sun or moon through a fade: it glides and changes size and colour. Where the sun hands over
  // to the moon, the sun sinks behind the skyline first; at dawn the moon is gone before the sun is up.
  const here = place(period, arc);
  let bodies: DrawnBody[] = [here];
  if (next) {
    const there = place(blend!.to, blend!.to === 'sunrise' ? 0 : arc);
    if (here.kind === there.kind) {
      bodies = [{ ...there, x: lerp(here.x, there.x, k), y: lerp(here.y, there.y, k), r: lerp(here.r, there.r, k), color: mix(here.color, there.color, k) }];
    } else if (here.kind === 'sun') {
      bodies = k < 0.75 ? [{ ...here, y: here.y + SUN_SINK * smooth(0, 0.75, k) }] : [{ ...there, opacity: smooth(0.75, 1, k) }];
    } else {
      bodies = [{ ...here, opacity: 1 - smooth(0, 0.5, k) }, { ...there, opacity: smooth(0.5, 1, k) }];
    }
  }

  // The real sun and moon: across the open sky by where they are in it, up it by how high they are
  // against the highest they get today, sized so neither is ever cut off by the text or the edges.
  if (full && zone && lights) {
    const fit = (r: number) => Math.max(6, Math.min(r, zH / 2 - 4));
    const at = (l: SkyLight, r: number) => ({
      x: 16 + r + l.x * (390 - 32 - 2 * r),
      y: zBottom - r - 4 - Math.min(1, Math.max(0, l.h)) * Math.max(0, zH - 2 * r - 8),
    });
    const sunR = fit(SCENES.dhuhr.body.r);
    const moonR = fit(SCENES.night.body.r);
    const low = 1 - smooth(0, 0.25, lights.sun.h);
    const sunUp = smooth(-0.03, 0.01, lights.sun.h);
    const moonUp = smooth(-0.02, 0.02, lights.moon.h);
    bodies = [];
    // The moon shows from sunset on, in its real place, and never with the sun: it comes out once the
    // sun is wholly down, and is gone before the sun starts to show.
    const night = 1 - smooth(-0.08, -0.04, lights.sun.h);
    if (moonUp > 0 && night > 0) bodies.push({ kind: 'moon', ...at(lights.moon, moonR), r: moonR, color: SCENES.night.body.color, opacity: moonUp * night });
    if (sunUp > 0) bodies.push({ kind: 'sun', ...at(lights.sun, sunR), r: sunR, color: mix(SCENES.dhuhr.body.color, SCENES.maghrib.body.color, low), opacity: sunUp });
  }

  const clear: [string, number][] = full ? (next ? mixStops(scene.full.sky, next.full.sky, colorK, k) : scene.full.sky) : scene.sky.map((c, i) => [c, i / (scene.sky.length - 1)]);
  // Cloud and fog drain the colour from the sky without making it lighter or darker, so the text on it
  // reads as well as ever; they veil the sun and moon too.
  const grey = full && weather ? Math.min(0.7, smooth(0.45, 1, weather.cloud) * 0.6 + weather.fog * 0.35) : 0;
  const stops: [string, number][] = grey > 0 ? clear.map(([c, o]) => [mix(c, sameLightGrey(c), grey), o]) : clear;
  if (full && weather) {
    const veil = Math.max(0.12, 1 - 0.85 * smooth(0.55, 1, weather.cloud) - 0.5 * weather.fog);
    bodies = bodies.map((b) => ({ ...b, opacity: b.opacity * veil }));
  }
  const drawSky = part === 'all' || part === 'sky';
  const drawGround = part === 'all' || part === 'ground';
  const drawBodies = part === 'bodies' || (drawSky && withBodies);
  const b = full && (drawSky || part === 'bodies') ? bleed / s : 0;
  // Maghrib has no ridges, so there they fade instead of changing colour.
  const ridges = scene.ridges.length === 3 ? scene.ridges : next?.ridges.length === 3 ? next.ridges : null;
  const ridgeColor = (i: number) => (scene.ridges.length === 3 && next?.ridges.length === 3 ? mix(scene.ridges[i]!, next.ridges[i]!, k) : ridges![i]!);
  const ridgeOpacity = !next ? 1 : scene.ridges.length !== 3 ? k : next.ridges.length !== 3 ? 1 - smooth(0.45, 0.9, k) : 1;
  // The scene's own few clouds in the band layout.
  const cloud = cloudLook(period);
  // Without a phase (band layouts), the scene's own crescent.
  const phase = moon ?? { fraction: 0.18, litRight: !(scene.body.kind === 'crescent' && scene.body.waning) };
  const starY = (y: number) => y;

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
          <Rect x={-b} y={0} width={390 + 2 * b} height={vbH + b} fill={`url(#sky${id})`} />
        </>
      )}

      {drawSky && !full && scene.stars > 0 && (
        <G opacity={scene.starOpacity}>
          {STAR_FIELD.slice(0, scene.stars).map((st, i) => (
            <Circle key={i} cx={st.x} cy={starY(st.y)} r={st.r} fill="#FFFFFF" opacity={st.o} />
          ))}
        </G>
      )}

      {drawBodies &&
        bodies.map((b) =>
        b.kind === 'sun' ? (
          <Circle key="sun" cx={b.x} cy={b.y} r={b.r} fill={b.color} opacity={b.opacity} />
        ) : (
          <Path
            key="moon"
            d={moonPath(b.r, phase.fraction, tilt != null ? true : phase.litRight)}
            transform={`translate(${b.x} ${b.y}) rotate(${tilt ?? (phase.litRight ? -18 : 18)})`}
            fill={b.color}
            opacity={b.opacity}
          />
        ),
      )}

      {/* Full layout: clouds drift, so the animated layer (SkyLife) draws them. */}

      {drawGround && (
      <G transform={`translate(0 ${shift + (full ? GROUND_DROP : 0)})`}>
        {!full && scene.clouds && (
          <>
            <Cloud x={52} y={160} w={96} h={30} look={cloud} alpha={cloud.alpha} />
            <Cloud x={244} y={182} w={92} h={22} look={cloud} alpha={cloud.alpha * 0.8} variant={1} />
          </>
        )}
        {ridges && (
          <G opacity={ridgeOpacity}>
            <Path d={RIDGE_FAR} fill={ridgeColor(0)} />
            <Path d={RIDGE_MID} fill={ridgeColor(1)} />
            <Path d={RIDGE_NEAR} fill={ridgeColor(2)} />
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
