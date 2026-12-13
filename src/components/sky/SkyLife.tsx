import { NavigationContext } from '@react-navigation/native';
import React, { memo, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Svg, { Defs, Ellipse, G, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

import { useTheme } from '../../design/theme';
import { lerp, smooth, type SkyBlend } from './blend';
import { INK, SCENES, ScenePeriod } from './palettes';
import { Cloud, cloudLook, cloudSet, starPoints } from './SkyIllustration';
import type { SkyWeather } from './weather';

const DAY_BIRDS: ScenePeriod[] = ['sunrise', 'dhuhr', 'asr'];
// A haze over everything in fog: pale by day, dim at night.
const FOG = { day: '#E4E7EC', night: '#4A4D63' };
// Rain and snow, a little brighter than the sky they fall through.
const FALL = { rain: 'rgba(235,240,248,0.45)', snow: '#FFFFFF' };
const WINDOW_LIGHT = '#F4C46A';

interface Props {
  period: ScenePeriod;
  width: number;
  height: number;
  clearTop: number;
  groundLift: number;
  /** The open sky (pt) kept free of text. */
  zone?: { top: number; bottom: number };
  /** Windows come lit with the buildings (no Maghrib fade-in). */
  windowsLit?: boolean;
  /** Part-way to the next prayer's sky: what leaves fades out, what arrives fades in. */
  blend?: SkyBlend | null;
  /** The weather outside: clouds as many as there are, rain, snow, fog, the wind they drift on. */
  weather?: SkyWeather | null;
  /** The sky's parts (stars, clouds, birds: they shift with the tilt), the ground's (mist, windows,
   *  and the weather in front of it all), or both. */
  layer?: 'all' | 'sky' | 'ground';
  /** Changes when a prayer comes in: the windows light up one after another. */
  arrival?: number;
}

/**
 * The moving parts of the full-screen sky, drawn over the still illustration:
 * - twinkling stars, and a shooting star now and then at Isha and night;
 * - clouds drifting slowly at sunrise and by day;
 * - morning mist lying in the valley at sunrise;
 * - the mosque's windows lighting up at Maghrib and staying lit through Isha, the night and Fajr;
 * - the weather outside: as many clouds as there are, drifting on the wind, rain, snow and fog;
 * - a flock of birds crossing low over the skyline at Maghrib, and a few now and then by day;
 * - the windows lighting up one after another as a prayer comes in.
 * As one sky turns into the next, each part is weighted rather than restarted, and the windows come
 * on (and go off) one by one. Every animation runs on the native driver. With Reduce Motion they hold still (lights and mist
 * still show), and nothing moves while Home is off screen.
 */
function SkyLifeImpl({ period, width, height, clearTop, groundLift, zone, windowsLit, blend, weather, layer = 'all', arrival = 0 }: Props) {
  const scene = SCENES[period];
  const next = blend ? SCENES[blend.to] : scene;
  const k = blend ? blend.k : 0;
  const colorK = blend ? blend.colorK : 0;
  const weight = (a: boolean, b: boolean, at = k) => lerp(a ? 1 : 0, b ? 1 : 0, at);
  const { reduceMotion } = useTheme();
  const focused = useFocusedSafe();
  const still = reduceMotion || !focused;
  const starCount = Math.max(scene.stars, next.stars);
  const stars = useMemo(() => starPoints(starCount, width, height, clearTop, groundLift), [starCount, width, height, clearTop, groundLift]);
  // Cloud and fog hide the stars as they would.
  const clearSky = weather ? Math.max(0, 1 - weather.cloud * 1.1 - weather.fog) : 1;
  const starLevel = (i: number) => lerp(i < scene.stars ? scene.starOpacity : 0, i < next.stars ? next.starOpacity : 0, k) * clearSky;
  // The half of the fade that owns the things that can't be part-present.
  const lead = k < 0.5 ? period : blend!.to;
  // With the weather known, the clouds are the real ones, by day or night; without it, the scenes' own.
  const clouds = weather ? 1 : weight(scene.clouds, next.clouds, colorK);
  const cloudCount = weather ? (weather.cloud < 0.12 ? 0 : weather.cloud < 0.45 ? 2 : weather.cloud < 0.75 ? 3 : 5) : 3;
  const overcast = weather ? smooth(0.5, 1, weather.cloud) : 0;
  // Downwind, and quicker in a stronger wind (sways further each way).
  const windDrift = weather ? (0.6 + Math.min(weather.wind, 12) / 8) * (weather.windEast < -0.2 ? -1 : 1) : 1;
  const mist = Math.max(weight(period === 'sunrise', blend?.to === 'sunrise' || (!blend && period === 'sunrise')), weather?.fog ?? 0);
  const wet = !!weather && weather.fall !== 'none';
  const birds = wet ? 0 : weight(period === 'maghrib', blend ? blend.to === 'maghrib' : period === 'maghrib');
  // A few birds now and then by day, more often as the day starts.
  const dayBirds = wet || birds > 0 ? 0 : weight(DAY_BIRDS.includes(period), blend ? DAY_BIRDS.includes(blend.to) : DAY_BIRDS.includes(period));
  const showSky = layer !== 'ground';
  const showGround = layer !== 'sky';
  // Scene-unit mapping (same as the full-layout illustration).
  const s = width / 390;
  const shift = height / s - 340 - groundLift / s;
  const zTop = zone ? zone.top / s : 0;
  const zH = zone ? Math.max(0, zone.bottom - zone.top) / s : 0;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {showSky &&
        stars.map((st, i) => (
          <View key={i} style={[StyleSheet.absoluteFill, { opacity: starLevel(i) }]}>
            <Star index={i} x={st.x} y={st.y} r={st.r} opacity={st.o} still={still} />
          </View>
        ))}
      {showSky && zone && clearSky > 0.4 && (lead === 'isha' || lead === 'night') && <ShootingStar width={width} top={clearTop} bottom={zone.bottom} still={still} />}
      {showSky && zone && clouds > 0 && cloudCount > 0 && (
        <View style={[StyleSheet.absoluteFill, { opacity: clouds }]}>
          {cloudSet(zTop, zH)
            .slice(0, cloudCount)
            .map((c, i) => (
              <DriftingCloud
                key={i}
                cloud={{ ...c, drift: Math.abs(c.drift) * windDrift * (weather ? 1 : Math.sign(c.drift)) }}
                s={s}
                look={weather ? cloudLook(period, blend, overcast) : cloudLook(scene.clouds ? period : lead, scene.clouds ? blend : null)}
                still={still}
              />
            ))}
        </View>
      )}
      {showSky && zone && dayBirds > 0 && (
        <View style={[StyleSheet.absoluteFill, { opacity: dayBirds }]}>
          <Birds width={width} y={zone.top + (zone.bottom - zone.top) * 0.45} still={still} count={3} pause={lead === 'sunrise' ? 25000 : 50000} />
        </View>
      )}
      {showGround && mist > 0 && (
        <View style={[StyleSheet.absoluteFill, { opacity: mist }]}>
          <Mist s={s} shift={shift} still={still} />
        </View>
      )}
      {showGround && birds > 0 && (
        <View style={[StyleSheet.absoluteFill, { opacity: birds }]}>
          <Birds width={width} y={(shift + 208) * s} still={still} />
        </View>
      )}
      {showGround && <Windows period={period} blend={blend} s={s} shift={shift} width={width} height={height} still={still || !!windowsLit} />}
      {showGround && arrival > 0 && <WindowRipple key={arrival} s={s} shift={shift} still={still} />}
      {showGround && weather && weather.fog > 0 && <View style={[StyleSheet.absoluteFill, { backgroundColor: FOG[lead === 'isha' || lead === 'night' || lead === 'fajr' ? 'night' : 'day'], opacity: 0.28 * weather.fog }]} />}
      {showGround && weather && weather.fall !== 'none' && (
        <Falling kind={weather.fall} level={weather.fallLevel} windEast={weather.windEast * Math.min(1, weather.wind / 8)} width={width} height={height - groundLift} still={still} />
      )}
    </View>
  );
}

export const SkyLife = memo(SkyLifeImpl);

/** Focus of the enclosing screen; true outside a navigator (the launch overlay). */
function useFocusedSafe() {
  const nav = useContext(NavigationContext);
  const [focused, setFocused] = useState(() => nav?.isFocused() ?? true);
  useEffect(() => {
    if (!nav) return;
    const a = nav.addListener('focus', () => setFocused(true));
    const b = nav.addListener('blur', () => setFocused(false));
    return () => {
      a();
      b();
    };
  }, [nav]);
  return focused;
}

function Star({ index, x, y, r, opacity, still }: { index: number; x: number; y: number; r: number; opacity: number; still: boolean }) {
  const v = useRef(new Animated.Value(opacity)).current;
  useEffect(() => {
    if (still) {
      v.setValue(opacity);
      return;
    }
    // Each star keeps its own slow rhythm so the field shimmers rather than pulsing together.
    const half = 1100 + ((index * 373) % 1700);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: opacity * 0.2, duration: half, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(v, { toValue: opacity, duration: half, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    const t = setTimeout(() => loop.start(), (index * 211) % 2600);
    return () => {
      clearTimeout(t);
      loop.stop();
    };
  }, [still, opacity, index, v]);
  const d = Math.max(1.6, r * 2.2);
  return <Animated.View style={{ position: 'absolute', left: x - d / 2, top: y - d / 2, width: d, height: d, borderRadius: d / 2, backgroundColor: '#FFFFFF', opacity: v }} />;
}

/** One full-layout cloud, swaying slowly sideways so the sun passes behind it. */
function DriftingCloud({ cloud, s, look, still }: { cloud: ReturnType<typeof cloudSet>[number]; s: number; look: ReturnType<typeof cloudLook>; still: boolean }) {
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (still) {
      x.setValue(0);
      return;
    }
    const half = cloud.period / 2;
    const sway = Animated.loop(
      Animated.sequence([
        Animated.timing(x, { toValue: cloud.drift * s, duration: half, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(x, { toValue: 0, duration: half, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    sway.start();
    return () => sway.stop();
  }, [still, cloud.drift, cloud.period, s, x]);
  const { tint, alpha } = look;
  // A box around the cloud in scene units, drawn at screen scale.
  const bx = cloud.x - 16;
  const by = cloud.y - cloud.h * 1.45;
  const bw = cloud.w * 1.3 + 32;
  const bh = cloud.h * 1.7;
  return (
    <Animated.View style={{ position: 'absolute', left: bx * s, top: by * s, width: bw * s, height: bh * s, transform: [{ translateX: x }] }}>
      <Svg width={bw * s} height={bh * s} viewBox={`${bx} ${by} ${bw} ${bh}`}>
        <Cloud x={cloud.x} y={cloud.y} w={cloud.w} h={cloud.h} tint={tint} alpha={alpha * cloud.a} />
      </Svg>
    </Animated.View>
  );
}

// The flock, as offsets from its lead bird (pt), each with its own size and wingbeat.
const FLOCK = [
  { x: 0, y: 0, w: 15, beat: 210 },
  { x: 24, y: 9, w: 13, beat: 240 },
  { x: 28, y: -10, w: 12, beat: 225 },
  { x: 52, y: 16, w: 11, beat: 260 },
  { x: 58, y: -4, w: 12, beat: 235 },
  { x: 84, y: 6, w: 10, beat: 250 },
];
const FLOCK_W = 110;

/** One bird: two wings as a single stroke, closing and opening. */
function Bird({ w, beat, still }: { w: number; beat: number; still: boolean }) {
  const wing = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (still) {
      wing.setValue(1);
      return;
    }
    // A few beats, then a short glide.
    const flap = Animated.sequence([
      Animated.timing(wing, { toValue: 0.25, duration: beat, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(wing, { toValue: 1, duration: beat, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]);
    const loop = Animated.loop(Animated.sequence([flap, flap, flap, Animated.delay(beat * 3)]));
    loop.start();
    return () => loop.stop();
  }, [still, beat, wing]);
  const h = w * 0.5;
  return (
    <Animated.View style={{ width: w, height: h, transform: [{ scaleY: wing }] }}>
      <Svg width={w} height={h} viewBox="0 0 20 10">
        <Path d="M1 2 Q6 1 10 8 Q14 1 19 2" fill="none" stroke={INK} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </Animated.View>
  );
}

/** A small flock heading home across the sunset, low enough to pass the sun and the minarets. */
function Birds({ width, y, still, count = FLOCK.length, pause = 14000 }: { width: number; y: number; still: boolean; count?: number; pause?: number }) {
  const x = useRef(new Animated.Value(width)).current;
  useEffect(() => {
    if (still) return;
    x.setValue(width);
    const fly = Animated.loop(
      Animated.sequence([
        Animated.delay(3000),
        Animated.timing(x, { toValue: -FLOCK_W, duration: 21000, easing: Easing.linear, useNativeDriver: true }),
        Animated.timing(x, { toValue: width, duration: 0, useNativeDriver: true }),
        Animated.delay(pause),
      ]),
    );
    fly.start();
    return () => fly.stop();
  }, [still, width, x, pause]);
  if (still) return null;
  return (
    <Animated.View style={{ position: 'absolute', left: 0, top: y, width: FLOCK_W, height: 40, transform: [{ translateX: x }] }}>
      {FLOCK.slice(0, count).map((b, i) => (
        <View key={i} style={{ position: 'absolute', left: b.x, top: 14 + b.y }}>
          <Bird w={b.w} beat={b.beat} still={still} />
        </View>
      ))}
    </Animated.View>
  );
}

/** A thin streak across the night sky every 35 to 60 seconds, gone in under a second. */
function ShootingStar({ width, top, bottom, still }: { width: number; top: number; bottom: number; still: boolean }) {
  const p = useRef(new Animated.Value(0)).current;
  const [spot, setSpot] = useState({ x: width * 0.6, y: top + 30 });
  useEffect(() => {
    if (still) return;
    let cancelled = false;
    let t: ReturnType<typeof setTimeout>;
    const next = (first: boolean) => {
      t = setTimeout(() => {
        if (cancelled) return;
        setSpot({ x: width * (0.35 + Math.random() * 0.5), y: top + 12 + Math.random() * Math.max(20, (bottom - top) * 0.6) });
        p.setValue(0);
        Animated.timing(p, { toValue: 1, duration: 750, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(() => next(false));
      }, first ? 6000 + Math.random() * 6000 : 35000 + Math.random() * 25000);
    };
    next(true);
    return () => {
      cancelled = true;
      clearTimeout(t);
      p.stopAnimation();
    };
  }, [still, width, top, bottom, p]);
  if (still) return null;
  const L = 86;
  return (
    <Animated.View
      style={{
        position: 'absolute',
        left: spot.x,
        top: spot.y,
        width: L,
        height: 2,
        opacity: p.interpolate({ inputRange: [0, 0.15, 0.7, 1], outputRange: [0, 1, 0.8, 0] }),
        transform: [
          { rotate: '-28deg' },
          { translateX: p.interpolate({ inputRange: [0, 1], outputRange: [0, -150] }) },
        ],
      }}
    >
      <LinearGradient colors={['rgba(255,255,255,0.95)', 'rgba(255,255,255,0)']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ flex: 1, borderRadius: 1 }} />
    </Animated.View>
  );
}

/**
 * Sunrise mist: soft bands of fog lying between the hills, drifting slowly and breathing a little.
 * Drawn with soft-edged radial fills at low opacity.
 */
function Mist({ s, shift, still }: { s: number; shift: number; still: boolean }) {
  const a = useRef(new Animated.Value(0)).current;
  const b = useRef(new Animated.Value(0)).current;
  const breathe = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (still) {
      a.setValue(0);
      b.setValue(0);
      breathe.setValue(1);
      return;
    }
    const sway = (v: Animated.Value, dx: number, ms: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(v, { toValue: dx * s, duration: ms, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
          Animated.timing(v, { toValue: 0, duration: ms, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        ]),
      );
    const loops = [
      sway(a, 30, 22000),
      sway(b, -24, 27000),
      Animated.loop(
        Animated.sequence([
          Animated.timing(breathe, { toValue: 0.7, duration: 9000, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
          Animated.timing(breathe, { toValue: 1, duration: 9000, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        ]),
      ),
    ];
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [still, s, a, b, breathe]);

  // Bands in scene units: one along the far ridge, one in the lower valley.
  const band = (cy: number, rx: number, ry: number, opacity: number, v: Animated.Value, key: string) => {
    const left = (195 - rx - 40) * s;
    const top = (cy + shift - ry) * s;
    const w = (rx * 2 + 80) * s;
    const h = ry * 2 * s;
    return (
      <Animated.View key={key} style={{ position: 'absolute', left, top, width: w, height: h, opacity: breathe, transform: [{ translateX: v }] }}>
        <Svg width={w} height={h} viewBox={`0 0 ${rx * 2 + 80} ${ry * 2}`}>
          <Defs>
            <RadialGradient id={`mist${key}`} cx="50%" cy="50%" rx="50%" ry="50%">
              <Stop offset="0" stopColor="#F6E2D6" stopOpacity={opacity} />
              <Stop offset="0.6" stopColor="#F6E2D6" stopOpacity={opacity * 0.55} />
              <Stop offset="1" stopColor="#F6E2D6" stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Ellipse cx={rx + 40} cy={ry} rx={rx + 40} ry={ry} fill={`url(#mist${key})`} />
        </Svg>
      </Animated.View>
    );
  };
  return (
    <>
      {band(232, 230, 16, 0.42, a, 'far')}
      {band(272, 260, 18, 0.32, b, 'valley')}
    </>
  );
}

// The mosque's windows (scene units, matching the skyline in SkyIllustration): arched openings in
// the prayer hall and the arcade, slits in the minarets, dots round the drum.
const WINDOWS: { x: number; y: number; w: number; h: number }[] = [
  // prayer hall arches
  ...[243, 263, 283, 303, 323].map((x) => ({ x: x - 3.5, y: 297, w: 7, h: 13 })),
  // drum
  ...[258, 270, 282, 294, 306].map((x) => ({ x: x - 1.5, y: 279, w: 3, h: 3 })),
  // left arcade under the low dome
  ...[34, 52, 70, 88, 106].map((x) => ({ x: x - 3, y: 304, w: 6, h: 10 })),
  // minaret slits
  { x: 215.5, y: 244, w: 3, h: 7 },
  { x: 215.5, y: 276, w: 3, h: 7 },
  { x: 349.5, y: 250, w: 3, h: 7 },
  { x: 349.5, y: 282, w: 3, h: 7 },
  { x: 142, y: 276, w: 3, h: 6 },
  // side dome building
  { x: 372, y: 305, w: 6, h: 9 },
];
// How lit the windows are in each period.
const LIT: Record<ScenePeriod, number> = { fajr: 1, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 1, isha: 1, night: 0.8 };

// The order the windows come on in: scattered about the buildings rather than left to right.
const LIGHTING_ORDER = WINDOWS.map((_, i) => ((i * 13 + 5) % WINDOWS.length) / WINDOWS.length);
// How much of the fade one window takes to come up.
const LIGHTING_SPAN = 0.12;

/**
 * Warm light in the mosque's windows. Through a fade they come on (or go off) one by one; arriving at
 * Maghrib with no fade behind it, they all come up together over a few seconds.
 */
function Windows({ period, blend, s, shift, width, height, still }: { period: ScenePeriod; blend?: SkyBlend | null; s: number; shift: number; width: number; height: number; still: boolean }) {
  const level = LIT[period];
  const target = blend ? LIT[blend.to] : level;
  // Windows that a fade has already been lighting don't light again when the prayer arrives.
  const faded = useRef(!!blend);
  if (blend) faded.current = true;
  const rise = period === 'maghrib' && !still && !faded.current;
  const v = useRef(new Animated.Value(rise ? 0 : 1)).current;
  useEffect(() => {
    if (!rise) {
      v.setValue(1);
      return;
    }
    const on = Animated.timing(v, { toValue: 1, duration: 5000, easing: Easing.inOut(Easing.quad), useNativeDriver: true });
    on.start();
    return () => on.stop();
  }, [rise, v]);
  if (level === 0 && target === 0) return null;
  const vbH = height / s;
  const lightOf = (i: number) => {
    if (!blend || level === target) return level;
    // Between two lit skies they only dim; between lit and dark each has its turn.
    if (level > 0 && target > 0) return lerp(level, target, blend.k);
    const at = LIGHTING_ORDER[i] * (1 - LIGHTING_SPAN);
    return lerp(level, target, smooth(at, at + LIGHTING_SPAN, blend.k));
  };
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity: v }]}>
      <Svg width={width} height={height} viewBox={`0 0 390 ${vbH}`}>
        <G transform={`translate(0 ${shift})`} fill="#F4C46A">
          {WINDOWS.map((w, i) =>
            w.h > w.w * 1.4 ? (
              // arched top
              <Path key={i} d={`M${w.x} ${w.y + w.h} V${w.y + w.w / 2} A${w.w / 2} ${w.w / 2} 0 0 1 ${w.x + w.w} ${w.y + w.w / 2} V${w.y + w.h} Z`} opacity={(0.85 + (i % 3) * 0.05) * lightOf(i)} />
            ) : (
              <Rect key={i} x={w.x} y={w.y} width={w.w} height={w.h} rx={w.w / 2} opacity={0.9 * lightOf(i)} />
            ),
          )}
        </G>
      </Svg>
    </Animated.View>
  );
}

/**
 * As a prayer comes in, the windows light one after another across the buildings and settle back,
 * once. Each is its own view on the native driver.
 */
function WindowRipple({ s, shift, still }: { s: number; shift: number; still: boolean }) {
  const vs = useRef(WINDOWS.map(() => new Animated.Value(0))).current;
  useEffect(() => {
    if (still) return;
    const run = Animated.parallel(
      vs.map((v, i) =>
        Animated.sequence([
          Animated.delay(LIGHTING_ORDER[i] * 1600),
          Animated.timing(v, { toValue: 1, duration: 260, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.delay(900),
          Animated.timing(v, { toValue: 0, duration: 1600, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        ]),
      ),
    );
    run.start();
    return () => run.stop();
  }, [still, vs]);
  if (still) return null;
  return (
    <>
      {WINDOWS.map((w, i) => {
        const arched = w.h > w.w * 1.4;
        const r = (w.w * s) / 2;
        return (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              left: w.x * s,
              top: (w.y + shift) * s,
              width: w.w * s,
              height: w.h * s,
              backgroundColor: WINDOW_LIGHT,
              borderTopLeftRadius: r,
              borderTopRightRadius: r,
              borderBottomLeftRadius: arched ? 0 : r,
              borderBottomRightRadius: arched ? 0 : r,
              opacity: vs[i],
            }}
          />
        );
      })}
    </>
  );
}

// Each drop or flake: where across it falls, how long it takes, when it starts.
const DROPS = Array.from({ length: 90 }, (_, i) => ({ x: ((i * 67) % 101) / 100, t: 0.75 + ((i * 37) % 11) / 22, d: ((i * 53) % 97) / 97, z: ((i * 29) % 13) / 13 }));

/** Rain (thin streaks, slanted by the wind) or snow (flakes drifting down), as hard as it's coming down. */
function Falling({ kind, level, windEast, width, height, still }: { kind: 'rain' | 'snow'; level: number; windEast: number; width: number; height: number; still: boolean }) {
  const count = Math.round((kind === 'rain' ? 30 + 60 * level : 20 + 40 * level) * (still ? 0 : 1));
  return (
    <>
      {DROPS.slice(0, count).map((p, i) => (
        <Drop key={i} kind={kind} p={p} windEast={windEast} width={width} height={height} />
      ))}
    </>
  );
}

function Drop({ kind, p, windEast, width, height }: { kind: 'rain' | 'snow'; p: (typeof DROPS)[number]; windEast: number; width: number; height: number }) {
  const v = useRef(new Animated.Value(0)).current;
  const rain = kind === 'rain';
  useEffect(() => {
    const ms = (rain ? 900 : 9000) * p.t;
    const fall = Animated.loop(Animated.timing(v, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: true }));
    const t = setTimeout(() => fall.start(), p.d * ms);
    return () => {
      clearTimeout(t);
      fall.stop();
    };
  }, [rain, p, v]);
  // Further drops are smaller and fainter.
  const near = 0.55 + 0.45 * p.z;
  const len = rain ? 16 * near : 3 + 2.5 * p.z;
  const drift = windEast * (rain ? 60 : 50) + (rain ? 0 : 14);
  return (
    <Animated.View
      style={{
        position: 'absolute',
        left: p.x * (width + 40) - 20,
        top: -len,
        width: rain ? 1.2 : len,
        height: len,
        borderRadius: rain ? 1 : len / 2,
        backgroundColor: rain ? FALL.rain : FALL.snow,
        opacity: rain ? near : 0.55 + 0.4 * p.z,
        transform: [
          { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, height + len] }) },
          { translateX: v.interpolate({ inputRange: rain ? [0, 1] : [0, 0.25, 0.5, 0.75, 1], outputRange: rain ? [0, drift] : [0, drift * 0.25 + 6, drift * 0.5, drift * 0.75 - 6, drift] }) },
          { rotate: rain ? `${-windEast * 14}deg` : '0deg' },
        ],
      }}
    />
  );
}
