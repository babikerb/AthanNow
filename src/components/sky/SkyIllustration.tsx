import React, { memo, useId } from 'react';
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { lerp, mix, mixStops, smooth, type SkyBlend } from './blend';
import { litAngle, moonPath, type MoonPhase } from './moon';
import { INK, SCENES, ScenePeriod, STAR_FIELD, WEATHER } from './palettes';
import type { SkyLight, SkyLights } from './skyStage';
import type { SkyWeather } from './weather';

// Authored once on a 390 x 340 viewBox; `xMidYMax slice` keeps the skyline anchored to the bottom
// edge and crops sky (never ground) on other aspect ratios.
const RIDGE_FAR = 'M0 226 C58 198 112 214 162 204 C222 191 262 224 322 209 C352 201 374 206 390 199 L390 340 L0 340 Z';
const RIDGE_MID = 'M0 262 C52 243 102 260 152 249 C204 238 252 262 302 254 C342 248 370 257 390 249 L390 340 L0 340 Z';
const RIDGE_NEAR = 'M0 296 C62 282 122 296 182 288 C242 280 302 298 390 286 L390 340 L0 340 Z';

// The front hill, in the app's ink, that the ground runs on from.
const FRONT = 'M0 310 C70 298 150 313 230 304 C292 297 344 308 390 299 L390 340 L0 340 Z';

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

/**
 * A cumulus outline: flat base, uneven rounded bumps over the top (no two the same size), so it reads
 * as a cloud rather than an ellipse. (x, y) is the left end of the base.
 */
/** Cloud colour: warm at sunrise, white by day, a little stronger on the pale daytime skies. */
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

// Clouds take the light of the sky they're in: white by day, warm at sunrise and sunset, slate at night.
const CLOUD_TINT: Record<ScenePeriod, string> = { fajr: '#C7D0E0', sunrise: '#F1C7B4', dhuhr: '#FFFFFF', asr: '#FFFFFF', maghrib: '#E3A792', isha: '#4A4870', night: '#35344F' };

export function cloudLook(period: ScenePeriod, blend?: SkyBlend | null, overcast = 0) {
  const look = (p: ScenePeriod) => ({
    // Heavier skies carry heavier, greyer clouds.
    tint: mix(CLOUD_TINT[p], WEATHER.cloudShade, 0.22 * overcast),
    alpha: (p === 'sunrise' ? 0.3 : p === 'isha' || p === 'night' ? 0.62 : 0.42) + 0.22 * overcast,
  });
  const a = look(period);
  if (!blend) return a;
  const b = look(blend.to);
  return { tint: mix(a.tint, b.tint, blend.colorK), alpha: lerp(a.alpha, b.alpha, blend.colorK) };
}

// Three depths. Far clouds are small, faint, high and slow; near ones big, solid, lower and quicker,
// so as they sway the sky reads as deep rather than flat.
const DEPTHS = [
  { h: 15, a: 0.55, drift: 16, period: 120000 },
  { h: 24, a: 0.8, drift: 26, period: 90000 },
  { h: 34, a: 1, drift: 38, period: 70000 },
];
// In the order they gather as the sky clouds over: x (scene units), how far down the cloud band
// (0 top, 1 bottom), length against height, depth (0 far, 2 near), shape, and which way it sways.
const CLOUD_SPOTS = [
  { x: 24, f: 0.45, w: 4.6, z: 1, v: 0, d: 1 },
  { x: 214, f: 0.92, w: 4.8, z: 2, v: 1, d: -1 },
  { x: 168, f: 0.04, w: 4.2, z: 0, v: 2, d: 1 },
  { x: 300, f: 0.36, w: 4.4, z: 0, v: 0, d: -1 },
  { x: 236, f: 0.2, w: 4.4, z: 1, v: 2, d: 1 },
  { x: -36, f: 1, w: 5, z: 2, v: 0, d: 1 },
  { x: 70, f: 0, w: 4, z: 0, v: 1, d: -1 },
];

/**
 * Full-layout clouds (scene units), shared by the drifting layer. They keep to the upper part of the
 * open sky, never down where the next prayer is written.
 */
export function cloudSet(zTop: number, zH: number) {
  const band = zH * 0.62;
  return CLOUD_SPOTS.map((c) => {
    const t = DEPTHS[c.z];
    const h = Math.max(8, Math.min(t.h, zH * 0.22));
    const top = zTop + h * 1.05;
    return { x: c.x, y: top + c.f * Math.max(0, band - h * 1.05), w: h * c.w, h, a: t.a, drift: t.drift * c.d, period: t.period, z: c.z, v: c.v };
  });
}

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

// Cloud shapes: puffs along a rounded base, as (across, as a share of the length; centre above the
// base and radius, as shares of the height). No two alike: a heap, a long low bank, a tower.
const PUFFS: [number, number, number][][] = [
  [[0.22, 0.42, 0.26], [0.45, 0.55, 0.42], [0.7, 0.45, 0.3], [0.86, 0.3, 0.2]],
  [[0.16, 0.36, 0.22], [0.36, 0.5, 0.34], [0.57, 0.4, 0.27], [0.76, 0.52, 0.36], [0.92, 0.3, 0.18]],
  [[0.24, 0.38, 0.24], [0.5, 0.58, 0.4], [0.76, 0.4, 0.26]],
];

const circle = (cx: number, cy: number, r: number) => `M${cx - r} ${cy} A${r} ${r} 0 1 1 ${cx + r} ${cy} A${r} ${r} 0 1 1 ${cx - r} ${cy} Z`;
/** A capsule from x0 to x1, its bottom on y, `t` tall. */
const capsule = (x0: number, x1: number, y: number, t: number) => {
  const r = t / 2;
  return `M${x0 + r} ${y - t} H${x1 - r} A${r} ${r} 0 0 1 ${x1 - r} ${y} H${x0 + r} A${r} ${r} 0 0 1 ${x0 + r} ${y - t} Z`;
};

/** The whole outline as one shape (every part wound the same way), so overlaps never darken. */
function cloudShape(x: number, y: number, w: number, h: number, v: number, grow = 0) {
  const base = capsule(x - grow, x + w + grow, y + grow, h * 0.42 + grow * 2);
  return base + PUFFS[v % PUFFS.length].map(([cx, cy, r]) => circle(x + cx * w, y - cy * h, r * h + grow)).join('');
}

/**
 * One cloud in flat layered tones: a faint wider rim that softens its edge, the body, a shaded base
 * and sunlit tops. (x, y) is the left end of its base; it rises about `h` above it.
 */
export function Cloud({ x, y, w, h, tint, alpha, variant = 0 }: { x: number; y: number; w: number; h: number; tint: string; alpha: number; variant?: number }) {
  const puffs = PUFFS[variant % PUFFS.length];
  // The two highest puffs catch the light.
  const tops = [...puffs].sort((a, b) => b[1] + b[2] - (a[1] + a[2])).slice(0, 2);
  return (
    <G>
      <Path d={cloudShape(x, y, w, h, variant, h * 0.1)} fill={tint} opacity={alpha * 0.28} />
      <Path d={cloudShape(x, y, w, h, variant)} fill={tint} opacity={alpha} />
      <Path d={capsule(x + w * 0.08, x + w * 0.92, y, h * 0.26)} fill={mix(tint, WEATHER.cloudShade, 0.35)} opacity={alpha * 0.4} />
      <Path d={tops.map(([cx, cy, r]) => circle(x + cx * w - r * h * 0.12, y - cy * h - r * h * 0.2, r * h * 0.62)).join('')} fill={WEATHER.cloudLight} opacity={alpha * 0.42} />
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
  // Warm at sunrise, white by day; a little stronger on the pale daytime skies.
  const { tint: cloudTint, alpha: cloudAlpha } = cloudLook(period);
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
            <Cloud x={52} y={156} w={120} h={26} tint={cloudTint} alpha={cloudAlpha} />
            <Cloud x={236} y={180} w={110} h={22} tint={cloudTint} alpha={cloudAlpha * 0.8} />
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
