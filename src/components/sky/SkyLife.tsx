import { NavigationContext } from '@react-navigation/native';
import React, { memo, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Svg, { Defs, Ellipse, G, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

import { useTheme } from '../../design/theme';
import { radius } from '../../theme/theme';
import { lerp, smooth, type SkyBlend } from './blend';
import { INK, SCENES, ScenePeriod, WEATHER } from './palettes';
import { Cloud, cloudLook, cloudSet, GROUND_DROP, starPoints } from './SkyIllustration';
import type { SkyWeather } from './weather';

const DAY_BIRDS: ScenePeriod[] = ['sunrise', 'dhuhr', 'asr'];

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
  /** The sky's parts (stars, clouds, birds: they shift with the tilt), the ground's (mist, and the
   *  weather in front of it all), or both. */
  layer?: 'all' | 'sky' | 'ground';
  /** Changes when a prayer comes in by day: a flock lifts off the hills and crosses the sky. */
  arrival?: number;
  /** Hold everything still (as under Reduce Motion), e.g. while the sky is hidden. */
  still?: boolean;
}

/**
 * The moving parts of the full-screen sky, drawn over the still illustration:
 * - twinkling stars, and a shooting star now and then at Isha and night;
 * - clouds drifting slowly at sunrise and by day;
 * - morning mist lying in the valley at sunrise;
 * - the weather outside: as many clouds as there are, drifting on the wind, rain, snow and fog;
 * - a flock of birds crossing low over the hills at Maghrib, and a few now and then by day;
 * - a flock lifting off the hills as Dhuhr, Asr or Maghrib comes in.
 * As one sky turns into the next, each part is weighted rather than restarted, and the windows come
 * on (and go off) one by one. Every animation runs on the native driver. With Reduce Motion they hold still (lights and mist
 * still show), and nothing moves while Home is off screen.
 */
function SkyLifeImpl({ period, width, height, clearTop, groundLift, zone, windowsLit, blend, weather, layer = 'all', arrival = 0, still: hold = false }: Props) {
  const scene = SCENES[period];
  const next = blend ? SCENES[blend.to] : scene;
  const k = blend ? blend.k : 0;
  const colorK = blend ? blend.colorK : 0;
  const weight = (a: boolean, b: boolean, at = k) => lerp(a ? 1 : 0, b ? 1 : 0, at);
  const { reduceMotion } = useTheme();
  const focused = useFocusedSafe();
  const still = reduceMotion || !focused || hold;
  const starCount = Math.max(scene.stars, next.stars);
  const stars = useMemo(() => starPoints(starCount, width, height, clearTop, groundLift), [starCount, width, height, clearTop, groundLift]);
  // Cloud and fog hide the stars as they would.
  const clearSky = weather ? Math.max(0, 1 - weather.cloud * 1.1 - weather.fog) : 1;
  const starLevel = (i: number) => lerp(i < scene.stars ? scene.starOpacity : 0, i < next.stars ? next.starOpacity : 0, k) * clearSky;
  // The half of the fade that owns the things that can't be part-present.
  const lead = k < 0.5 ? period : blend!.to;
  // With the weather known, the clouds are the real ones, by day or night; without it, the scenes' own.
  const clouds = weather ? 1 : weight(scene.clouds, next.clouds, colorK);
  // More clouds, and nearer ones, as the sky fills; overcast is a full sky of them.
  const cloudCount = weather ? (weather.cloud < 0.12 ? 0 : weather.cloud < 0.35 ? 2 : weather.cloud < 0.6 ? 4 : weather.cloud < 0.85 ? 5 : 7) : 3;
  const overcast = weather ? smooth(0.5, 1, weather.cloud) : 0;
  // Downwind, and quicker in a stronger wind (sways further each way).
  const windDrift = weather ? (0.6 + Math.min(weather.wind, 12) / 8) * (weather.windEast < -0.2 ? -1 : 1) : 1;
  // Sunrise mist in the valley; real fog lies over the hills in bands of its own.
  const mist = (1 - (weather?.fog ?? 0)) * weight(period === 'sunrise', blend?.to === 'sunrise' || (!blend && period === 'sunrise'));
  const night = lead === 'isha' || lead === 'night' || lead === 'fajr';
  const wet = !!weather && weather.fall !== 'none';
  const birds = wet ? 0 : weight(period === 'maghrib', blend ? blend.to === 'maghrib' : period === 'maghrib');
  // A few birds now and then by day, more often as the day starts.
  const dayBirds = wet || birds > 0 ? 0 : weight(DAY_BIRDS.includes(period), blend ? DAY_BIRDS.includes(blend.to) : DAY_BIRDS.includes(period));
  const showSky = layer !== 'ground';
  const showGround = layer !== 'sky';
  // Scene-unit mapping (same as the full-layout illustration).
  const s = width / 390;
  const shift = height / s - 340 - groundLift / s + GROUND_DROP;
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
      {/* Rain and snow come down out of the clouds (behind them) through the open sky, and are gone
          before the text under it. */}
      {showSky && zone && weather && weather.fall !== 'none' && (
        <Falling kind={weather.fall} level={weather.fallLevel} windEast={weather.windEast * Math.min(1, weather.wind / 8)} width={width} top={zone.top} bottom={zone.bottom} still={still} />
      )}
      {showSky && zone && clouds > 0 && cloudCount > 0 && (
        <View style={[StyleSheet.absoluteFill, { opacity: clouds }]}>
          {cloudSet(zTop, zH)
            .slice(0, cloudCount)
            // Far to near, so nearer clouds pass in front.
            .sort((a, b) => a.z - b.z)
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
          <Birds width={width} y={(shift + 170) * s} still={still} />
        </View>
      )}
      {showGround && arrival > 0 && zone && <TakeOff key={arrival} width={width} from={(shift + 262) * s} to={zone.top} still={still} />}
      {showGround && weather && weather.fog > 0 && <Fog color={WEATHER.fog[night ? 'night' : 'day']} level={weather.fog} width={width} s={s} shift={shift} still={still} />}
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
  return <Animated.View style={{ position: 'absolute', left: x - d / 2, top: y - d / 2, width: d, height: d, borderRadius: d / 2, backgroundColor: WEATHER.star, opacity: v }} />;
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
  // A box around the cloud (its soft rim included) in scene units, drawn at screen scale.
  const bx = cloud.x - cloud.h * 0.2;
  const by = cloud.y - cloud.h * 1.2;
  const bw = cloud.w + cloud.h * 0.4;
  const bh = cloud.h * 1.4;
  return (
    <Animated.View style={{ position: 'absolute', left: bx * s, top: by * s, width: bw * s, height: bh * s, transform: [{ translateX: x }] }}>
      <Svg width={bw * s} height={bh * s} viewBox={`${bx} ${by} ${bw} ${bh}`}>
        <Cloud x={cloud.x} y={cloud.y} w={cloud.w} h={cloud.h} tint={tint} alpha={alpha * cloud.a} variant={cloud.v} />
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

// Each drop or flake: where across it falls, how quick it is, where in its fall it starts, how near.
const DROPS = Array.from({ length: 52 }, (_, i) => ({ x: ((i * 67) % 101) / 100, t: 0.8 + ((i * 37) % 11) / 25, d: ((i * 53) % 97) / 97, z: ((i * 29) % 13) / 12 }));

/**
 * Rain (short thin drops, all slanting the way the wind blows) or snow (small flakes drifting down),
 * as hard as it's coming down, falling from `top` and gone by `bottom`. Held still, they stay where
 * they are in their fall.
 */
function Falling({ kind, level, windEast, width, top, bottom, still }: { kind: 'rain' | 'snow'; level: number; windEast: number; width: number; top: number; bottom: number; still: boolean }) {
  const span = bottom - top;
  if (span < 60) return null;
  const count = Math.round(kind === 'rain' ? 16 + 34 * level : 12 + 28 * level);
  // A slant even in still air, so rain never reads as straight lines; with the wind, its way.
  const slant = Math.abs(windEast) < 0.15 ? 0.12 : Math.max(-0.4, Math.min(0.4, windEast * 0.4));
  return (
    <>
      {DROPS.slice(0, count).map((p, i) => (
        <Drop key={i} kind={kind} p={p} slant={slant} windEast={windEast} width={width} top={top} span={span} still={still} />
      ))}
    </>
  );
}

function Drop({ kind, p, slant, windEast, width, top, span, still }: { kind: 'rain' | 'snow'; p: (typeof DROPS)[number]; slant: number; windEast: number; width: number; top: number; span: number; still: boolean }) {
  const v = useRef(new Animated.Value(p.d)).current;
  const rain = kind === 'rain';
  useEffect(() => {
    if (still) {
      v.setValue(p.d);
      return;
    }
    // Points a second: rain quick, snow slow; nearer ones a little quicker.
    const speed = (rain ? 520 : 30) * (0.75 + 0.5 * p.z) * p.t;
    const ms = (span / speed) * 1000;
    v.setValue(0);
    const fall = Animated.loop(Animated.timing(v, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: true }));
    const t = setTimeout(() => fall.start(), p.d * ms);
    return () => {
      clearTimeout(t);
      fall.stop();
    };
  }, [rain, p, v, span, still]);
  // Further ones are smaller and fainter.
  const size = rain ? 6 + 5 * p.z : 2 + 2.5 * p.z;
  const peak = rain ? 0.18 + 0.22 * p.z : 0.45 + 0.4 * p.z;
  const dx = rain ? span * Math.tan(slant) : windEast * 30;
  const sway = rain ? 0 : 5 + 4 * p.z;
  return (
    <Animated.View
      style={{
        position: 'absolute',
        left: p.x * (width + 40) - 20 - dx * 0.5,
        top: top - size,
        width: rain ? 1 : size,
        height: size,
        borderRadius: radius.pill,
        backgroundColor: rain ? WEATHER.rain : WEATHER.snow,
        // In out of the clouds, and gone over the lower part of the open sky.
        opacity: v.interpolate({ inputRange: [0, 0.12, 0.6, 1], outputRange: [0, peak, peak, 0] }),
        transform: [
          { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, span] }) },
          { translateX: v.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [0, dx * 0.25 + sway, dx * 0.5, dx * 0.75 - sway, dx] }) },
          { rotate: `${-slant}rad` },
        ],
      }}
    />
  );
}

// Fog over the hills: flat bands (scene units) along the ridges, each drifting its own way.
const FOG_BANDS = [
  { y: 212, h: 18, o: 0.5, dx: 18, ms: 30000 },
  { y: 244, h: 24, o: 0.42, dx: -24, ms: 38000 },
  { y: 280, h: 30, o: 0.34, dx: 14, ms: 34000 },
];

/** Fog: a light haze over the whole sky, thickest in flat bands lying over the hills. */
function Fog({ color, level, width, s, shift, still }: { color: string; level: number; width: number; s: number; shift: number; still: boolean }) {
  const vs = useRef(FOG_BANDS.map(() => new Animated.Value(0))).current;
  useEffect(() => {
    if (still) {
      vs.forEach((v) => v.setValue(0));
      return;
    }
    const loops = FOG_BANDS.map((b, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(vs[i], { toValue: b.dx * s, duration: b.ms, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
          Animated.timing(vs[i], { toValue: 0, duration: b.ms, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        ]),
      ),
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [still, s, vs]);
  return (
    <>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: color, opacity: 0.12 * level }]} />
      {FOG_BANDS.map((b, i) => (
        <Animated.View
          key={i}
          style={{
            position: 'absolute',
            left: -width * 0.25,
            top: (b.y + shift - b.h / 2) * s,
            width: width * 1.5,
            height: b.h * s,
            borderRadius: radius.pill,
            backgroundColor: color,
            opacity: b.o * level,
            transform: [{ translateX: vs[i] }],
          }}
        />
      ))}
    </>
  );
}

// The flock that lifts off: where each starts along the hills (share of the width), how far behind
// the first it goes, its size and wingbeat.
const LIFT = [
  { x: 0.22, lag: 0, w: 14, beat: 170 },
  { x: 0.3, lag: 160, w: 12, beat: 190 },
  { x: 0.16, lag: 260, w: 13, beat: 180 },
  { x: 0.36, lag: 380, w: 11, beat: 200 },
  { x: 0.26, lag: 470, w: 12, beat: 185 },
  { x: 0.42, lag: 600, w: 10, beat: 210 },
  { x: 0.12, lag: 700, w: 11, beat: 195 },
];

/** As a prayer comes in by day: a flock rises off the hills, climbing and growing as it nears, and
 *  is gone off the right of the sky in about seven seconds. Once, on the native driver. */
function TakeOff({ width, from, to, still }: { width: number; from: number; to: number; still: boolean }) {
  const vs = useRef(LIFT.map(() => new Animated.Value(0))).current;
  useEffect(() => {
    if (still) return;
    const run = Animated.parallel(
      vs.map((v, i) => Animated.sequence([Animated.delay(LIFT[i].lag), Animated.timing(v, { toValue: 1, duration: 6800, easing: Easing.in(Easing.quad), useNativeDriver: true })])),
    );
    run.start();
    return () => run.stop();
  }, [still, vs]);
  if (still) return null;
  const rise = Math.max(80, from - to);
  return (
    <>
      {LIFT.map((b, i) => {
        const v = vs[i];
        return (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              left: b.x * width,
              top: from,
              opacity: v.interpolate({ inputRange: [0, 0.06, 0.85, 1], outputRange: [0, 1, 1, 0] }),
              transform: [
                { translateX: v.interpolate({ inputRange: [0, 1], outputRange: [0, width * (1 - b.x) + 40] }) },
                // Up steeply off the hills, then levelling out across the sky.
                { translateY: v.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, -rise * 0.7, -rise] }) },
                { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1.15] }) },
              ],
            }}
          >
            <Bird w={b.w} beat={b.beat} still={false} />
          </Animated.View>
        );
      })}
    </>
  );
}
