import { NavigationContext } from '@react-navigation/native';
import React, { memo, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { ClipPath, Defs, G, LinearGradient, Mask, Path, Rect, Stop } from 'react-native-svg';

import { useTheme } from '../../design/theme';
import { radius } from '../../theme/theme';
import { lerp, smooth, type SkyBlend } from './blend';
import { FOG_ALPHA, INK, MASK_SHOW, SCENES, ScenePeriod, SPARKLE_PATH, WEATHER } from './palettes';
import { CANOPY, CANOPY_FADE_STOPS, canopyCover, canopyDepth, canopyFade, canopyLayer, canopyLevels, canopyTones, stormLevel, stormTones } from './canopy';
import { CLOUD_SHAPES } from './cloudShapes';
import { DROPS, RAIN, rainLook, type DropSeed } from './drops';
import { mix } from './blend';
import { bodyReach, bodyVeil, Cloud, cloudBlend, skyDrain, skyGaps, starShare, cloudLook, cloudSet, cloudWidth, FRONT, GROUND_DROP, placeBodies, RIDGE_MID, RIDGE_NEAR, sameLightGrey, starLook, starPoints, type CloudLook, type DrawnBody } from './SkyIllustration';
import type { SkyLights } from './skyStage';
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
  /** Where text sits over the sky (pt): no star shows there. */
  keepClear?: { top: number; bottom: number }[];
  /** Windows come lit with the buildings (no Maghrib fade-in). */
  windowsLit?: boolean;
  /** Part-way to the next prayer's sky: what leaves fades out, what arrives fades in. */
  blend?: SkyBlend | null;
  /** The weather outside: clouds as many as there are, rain, snow, fog, the wind they drift on. */
  weather?: SkyWeather | null;
  /** The sky's parts (stars, clouds, birds), the ground's (mist, and the
   *  weather in front of it all), or both. */
  layer?: 'all' | 'sky' | 'ground';
  /** Changes when a prayer comes in by day: a flock lifts off the hills and crosses the sky. */
  arrival?: number;
  /** Hold everything still (as under Reduce Motion), e.g. while the sky is hidden. */
  still?: boolean;
  /** A sky being faded out under the next: nothing runs, and everything stays just where it was. */
  paused?: boolean;
  /** Where the sun and moon are (as the illustration's): the clouds keep clear of them. */
  arc?: number;
  lights?: SkyLights;
  /** A calm sky behind words (onboarding): no drifting clouds. */
  calm?: boolean;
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
function SkyLifeImpl({ period, width, height, clearTop, groundLift, zone, keepClear, windowsLit, blend, weather, layer = 'all', arrival = 0, still: hold = false, paused = false, arc, lights, calm = false }: Props) {
  const scene = SCENES[period];
  const next = blend ? SCENES[blend.to] : scene;
  const k = blend ? blend.k : 0;
  const colorK = blend ? blend.colorK : 0;
  const weight = (a: boolean, b: boolean, at = k) => lerp(a ? 1 : 0, b ? 1 : 0, at);
  const { reduceMotion } = useTheme();
  const focused = useFocusedSafe();
  const still = reduceMotion || !focused || hold;
  const motion: Motion = still ? 'still' : paused ? 'paused' : 'run';
  // Fewer stars as the sky fills, but some in the gaps under all but total cover.
  const starCount = Math.round(Math.max(scene.stars, next.stars) * starShare(weather));
  const stars = useMemo(() => starPoints(starCount, width, height, clearTop, groundLift), [starCount, width, height, clearTop, groundLift]);
  // Cloud and fog hide the stars as they would.
  const clearSky = skyGaps(weather);
  const openSky = weather ? Math.max(0, 1 - weather.cloud * 1.1 - weather.fog) : 1;
  const starLevel = (i: number) => lerp(i < scene.stars ? scene.starOpacity : 0, i < next.stars ? next.starOpacity : 0, k) * clearSky * (underText(stars[i].y) ? 0 : 1);
  const underText = (y: number) => !!keepClear?.some((b) => y > b.top - STAR_CLEAR && y < b.bottom + STAR_CLEAR);
  // The half of the fade that owns the things that can't be part-present.
  const lead = k < 0.5 ? period : blend!.to;
  // With the weather known, the clouds are the real ones, by day or night; without it, the scenes' own.
  // A calm sky (onboarding) has none drifting.
  const clouds = calm ? 0 : weather ? 1 : weight(scene.clouds, next.clouds, colorK);
  // A few soft clouds in a fair or partly cloudy sky, never a crowd: past that the bank overhead (or
  // the grey deck) is the weather.
  const cloudCount = weather ? (weather.cloud < 0.12 ? 0 : weather.cloud < 0.4 ? 2 : 3) : 3;
  const overcast = weather ? smooth(0.5, 1, weather.cloud) : 0;
  // Downwind, and quicker in a stronger wind (sways further each way).
  const windDrift = weather ? (0.6 + Math.min(weather.wind, 12) / 8) * (weather.windEast < -0.2 ? -1 : 1) : 1;
  // Sunrise mist in the valley; real fog lies over the hills in bands of its own.
  // It gathers late in the fade into sunrise and thins out early in the fade out of it.
  const mist = (1 - (weather?.fog ?? 0)) * (period === 'sunrise' ? (blend ? 1 - smooth(0, 0.6, k) : 1) : blend?.to === 'sunrise' ? smooth(0.4, 1, k) : 0);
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
  // The sun and moon, so no cloud ever sits over either: a cloud fades as it nears one.
  // The bank of cloud overhead, hung from the top of the sky down toward the words (never past the
  // top of the open sky, nor onto any text kept clear), as deep as the sky is cloudy: down over Home's
  // whole top block, the date line included (its tones are capped so the words on it read), the same
  // on Home and Qibla, which draws Home's sky.
  const roomTop = zone ? Math.min(zone.top, clearTop > 24 ? clearTop : zone.top, ...(keepClear ?? []).map((b) => b.top).filter((t) => t > 8)) : 0;
  const cover = canopyCover(weather?.cloud ?? 0, !!weather && weather.fall !== 'none');
  // Into the open sky only where it is the open sky (no text kept clear above it).
  const canopy = showSky && zone ? canopyDepth(cover, roomTop / s, roomTop < zone.top ? 0 : zH) : 0;
  const canopyShown = canopyLevels(cover);
  const cloudTones = weather ? cloudLook(period, cloudBlend(period, blend, lights?.sun.h), overcast) : null;
  const skyTop = (() => {
    const c = SCENES[period].full.sky[0][0];
    return mix(c, sameLightGrey(c), skyDrain(period, blend, weather));
  })();
  // Rain and snow come out of the lowest layer showing, half way down its thinning.
  const deepest = canopy > 0 ? canopyShown.reduce((a, v, i) => (v > 0.5 ? i : a), -1) : -1;
  const fallTop = deepest >= 0 ? (() => {
    const f = canopyFade(deepest, canopy);
    return (f.from + f.to) * 0.5 * s;
  })() : null;
  // The clouds that drift match the weather: under rain, snow or a closed sky they are rain cloud, grey
  // and low in contrast in the sky's own colour, never fair weather white.
  const storm = weather ? stormLevel(weather.cloud, weather.fall) : 0;
  const driftTones = weather ? stormTones(cloudLook(period, cloudBlend(period, blend, lights?.sun.h), Math.max(overcast, storm)), skyTop, storm) : cloudLook(scene.clouds ? period : lead, scene.clouds ? blend : null);
  // Under the bank nothing drifts (the bank is the weather); without it, the overcast deck closes in as before.
  const drifting = canopy > 0 ? 0 : cloudCount;
  const deck = weather && canopy === 0 ? smooth(0.7, 1, weather.cloud) : 0;
  const bodies = useMemo(
    () => (layer === 'ground' || !zone ? [] : placeBodies({ period, width, height, clearTop, layout: 'full', zone, arc, lights, groundLift, blend }).map((b) => ({ ...b, opacity: b.opacity * (weather ? bodyVeil(weather) : 1) }))),
    [layer, period, width, height, clearTop, zone, arc, lights, groundLift, blend, weather],
  );
  // The flock flies once for each prayer that comes in: started only by the sky on top, never again
  // when the sky is drawn afresh or Home comes back into focus, and gone once it has crossed.
  const [flying, setFlying] = useState(0);
  useEffect(() => {
    if (!showGround || paused || arrival <= 0 || arrival === lastFlight) return;
    lastFlight = arrival;
    if (!still) setFlying(arrival);
  }, [arrival, paused, still, showGround]);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {showSky &&
        stars.map((st, i) => {
          const level = starLevel(i);
          return level > 0 ? <Star key={i} index={i} x={st.x} y={st.y} r={st.r} s={s} opacity={st.o * level} motion={motion} /> : null;
        })}
      {showSky && zone && openSky > 0.4 && (lead === 'isha' || lead === 'night') && <ShootingStar width={width} top={clearTop} bottom={zone.bottom} motion={motion} />}
      {/* Rain and snow come down out of the clouds (behind them) all the way down the screen, behind
          the words and the hills, fading out as they near the ground. */}
      {showSky && zone && weather && weather.fall !== 'none' && (
        <Falling kind={weather.fall} level={weather.fallLevel} windEast={weather.windEast * Math.min(1, weather.wind / 8)} width={width} top={fallTop ?? zone.top + (zone.bottom - zone.top) * 0.3} bottom={height} night={night} motion={motion} />
      )}
      {showSky && zone && clouds > 0 && drifting > 0 && (
        <View style={[StyleSheet.absoluteFill, { opacity: clouds }]}>
          {/* Overcast: the clouds close into a grey ceiling over the top of the sky. */}
          {deck > 0 && <CloudDeck look={driftTones} level={deck} width={width} s={s} zTop={zTop} zH={zH} bodies={bodies} />}
          {cloudSet(zTop, zH)
            .slice(0, drifting)
            // Far to near, so nearer clouds pass in front.
            .sort((a, b) => a.z - b.z)
            .map((c) => ({ ...c, drift: Math.abs(c.drift) * windDrift * (weather ? 1 : Math.sign(c.drift)) }))
            .map((c, i) => (
              <DriftingCloud
                key={i}
                cloud={c}
                clear={clearOf(c, bodies)}
                s={s}
                look={driftTones}
                motion={motion}
              />
            ))}
        </View>
      )}
      {canopy > 0 && cloudTones && <Canopy depth={canopy} levels={canopyShown} tones={canopyTones(cloudTones, skyTop)} alpha={cloudTones.alpha} s={s} dir={windDrift < 0 ? -1 : 1} motion={motion} />}
      {showSky && zone && dayBirds > 0 && (
        <View style={[StyleSheet.absoluteFill, { opacity: dayBirds }]}>
          <Birds width={width} y={zone.top + (zone.bottom - zone.top) * 0.45} motion={motion} count={3} pause={lead === 'sunrise' ? 25000 : 50000} />
        </View>
      )}
      {showGround && mist > 0 && (
        <View style={[StyleSheet.absoluteFill, { opacity: mist }]}>
          <Mist s={s} shift={shift} motion={motion} />
        </View>
      )}
      {showGround && birds > 0 && (
        <View style={[StyleSheet.absoluteFill, { opacity: birds }]}>
          <Birds width={width} y={(shift + 170) * s} motion={motion} />
        </View>
      )}
      {showGround && flying > 0 && zone && <TakeOff key={flying} width={width} from={(shift + 262) * s} to={zone.top} motion={motion} onDone={() => setFlying(0)} />}
      {showGround && weather && weather.fog > 0 && <Fog color={WEATHER.fog[night ? 'night' : 'day']} level={weather.fog} width={width} height={height} s={s} shift={shift} />}
    </View>
  );
}

// How far (pt) a star keeps from text over the sky.
const STAR_CLEAR = 8;
// Phones this narrow (pt) or narrower draw at most this many drops or flakes.
const SMALL_SCREEN = 375;
const SMALL_SCREEN_DROPS = 48;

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

/** The last prayer's arrival a flock flew for, across remounts of the sky. */
let lastFlight = 0;

/** Running, held still at rest (Reduce Motion, off screen), or paused just where it is (a sky fading out). */
type Motion = 'run' | 'still' | 'paused';

/**
 * A 0 to 1 cycle every `ms`, for an interpolation to shape: one linear timing looped on the native
 * side, so nothing is restarted from JS each cycle. Still, it rests at 0; paused, it holds where it is.
 * Started again part-way (a change of speed), it first finishes the cycle it was in, so nothing jumps.
 */
function useCycle(motion: Motion, ms: number, delay = 0) {
  const p = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (motion === 'paused') return;
    if (motion === 'still') {
      p.setValue(0);
      return;
    }
    let cancelled = false;
    let t: ReturnType<typeof setTimeout> | undefined;
    const cycle = Animated.loop(Animated.timing(p, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: true }));
    p.stopAnimation((at) => {
      if (cancelled) return;
      if (at > 0 && at < 1) {
        Animated.timing(p, { toValue: 1, duration: (1 - at) * ms, easing: Easing.linear, useNativeDriver: true }).start(({ finished }) => {
          if (!finished || cancelled) return;
          p.setValue(0);
          cycle.start();
        });
        return;
      }
      p.setValue(0);
      if (delay > 0) t = setTimeout(() => !cancelled && cycle.start(), delay);
      else cycle.start();
    });
    return () => {
      cancelled = true;
      if (t) clearTimeout(t);
      cycle.stop();
      p.stopAnimation();
    };
  }, [motion, ms, delay, p]);
  return p;
}

// A sine wave over one cycle, sampled finely enough that the native side's straight segments never show.
const WAVE_IN = Array.from({ length: 25 }, (_, i) => i / 24);
const WAVE = WAVE_IN.map((u) => (1 - Math.cos(2 * Math.PI * u)) / 2);
/** `from` at the start and end of the cycle and `to` half way, eased in and out (as Easing.inOut(Easing.sin) there and back). */
const wave = (p: Animated.Value, from: number, to: number) => p.interpolate({ inputRange: WAVE_IN, outputRange: WAVE.map((w) => from + (to - from) * w) });

/**
 * How much of a cloud shows beside the sun and moon: none over either (the sun's halo included), all
 * of it a little way off, in between as it nears. Over the whole of its sway, so it never drifts in.
 */
function clearOf(c: { x: number; y: number; w: number; h: number; drift: number }, bodies: DrawnBody[]): number {
  return bodies.reduce((a, b) => {
    // Gone well clear of either, so none ever shows through the moon's faint dark side.
    const reach = bodyReach(b) + 8;
    const lo = Math.min(c.x, c.x + c.drift);
    const hi = Math.max(c.x + c.w, c.x + c.w + c.drift);
    const dx = Math.max(lo - b.x, 0, b.x - hi);
    const dy = Math.max(c.y - c.h - b.y, 0, b.y - c.y);
    return a * lerp(1, smooth(reach, reach + 26, Math.hypot(dx, dy)), Math.min(1, b.opacity * 3));
  }, 1);
}

/** One star, its level (how much the sky shows it) on its own small view, twinkling down and back. */
function Star({ index, x, y, r, s, opacity, motion }: { index: number; x: number; y: number; r: number; s: number; opacity: number; motion: Motion }) {
  // Each star keeps its own slow rhythm so the field shimmers rather than pulsing together.
  const p = useCycle(motion, 2 * (1100 + ((index * 373) % 1700)), (index * 211) % 2600);
  const v = useMemo(() => wave(p, opacity, opacity * 0.2), [p, opacity]);
  const look = starLook(index);
  if (look.kind === 0) {
    const d = Math.max(1.6, r * 2.2);
    return <Animated.View style={{ position: 'absolute', left: x - d / 2, top: y - d / 2, width: d, height: d, borderRadius: radius.pill, backgroundColor: look.color, opacity: v }} />;
  }
  // A four-point sparkle, a size of three.
  const half = look.size * s;
  return (
    <Animated.View style={{ position: 'absolute', left: x - half, top: y - half, width: half * 2, height: half * 2, opacity: v }}>
      <Svg width={half * 2} height={half * 2} viewBox="-1 -1 2 2">
        <Path d={SPARKLE_PATH} fill={look.color} />
      </Svg>
    </Animated.View>
  );
}

/** One full-layout cloud, swaying slowly sideways; `clear` of it shows (it fades away from the sun and moon). */
function DriftingCloud({ cloud, clear, s, look, motion }: { cloud: ReturnType<typeof cloudSet>[number]; clear: number; s: number; look: ReturnType<typeof cloudLook>; motion: Motion }) {
  const p = useCycle(motion, cloud.period);
  const x = useMemo(() => wave(p, 0, cloud.drift * s), [p, cloud.drift, s]);
  const { alpha } = look;
  // A box around the cloud (its soft rim included) in scene units, drawn at screen scale.
  const bx = cloud.x - cloud.h * 0.2;
  const by = cloud.y - cloud.h * 1.2;
  const bw = cloud.w + cloud.h * 0.4;
  const bh = cloud.h * 1.4;
  return (
    <Animated.View style={{ position: 'absolute', left: bx * s, top: by * s, width: bw * s, height: bh * s, transform: [{ translateX: x }] }}>
      <Svg width={bw * s} height={bh * s} viewBox={`${bx} ${by} ${bw} ${bh}`}>
        <Cloud x={cloud.x} y={cloud.y} w={cloud.w} h={cloud.h} look={look} alpha={alpha * cloud.a * clear} variant={cloud.v} />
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

// A bird's wingbeat over one cycle of nine beats: three flaps (each closing the wings to a quarter
// and opening them again over two beats), then a glide of three.
const FLAP_IN: number[] = [];
const FLAP_OUT: number[] = [];
for (let f = 0; f < 3; f++) {
  for (let j = 0; j < 8; j++) {
    FLAP_IN.push((f * 2 + (2 * j) / 8) / 9);
    FLAP_OUT.push(1 - 0.75 * WAVE[j * 3]);
  }
}
FLAP_IN.push(6 / 9, 1);
FLAP_OUT.push(1, 1);

/** One bird: two wings as a single stroke, closing and opening. */
function Bird({ w, beat, motion }: { w: number; beat: number; motion: Motion }) {
  const p = useCycle(motion, beat * 9);
  const wing = useMemo(() => p.interpolate({ inputRange: FLAP_IN, outputRange: FLAP_OUT }), [p]);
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
function Birds({ width, y, motion, count = FLOCK.length, pause = 14000 }: { width: number; y: number; motion: Motion; count?: number; pause?: number }) {
  // Three seconds' wait, 21 across, then `pause` out of sight: one cycle.
  const total = 24000 + pause;
  const p = useCycle(motion, total);
  const x = useMemo(() => p.interpolate({ inputRange: [0, 3000 / total, 24000 / total, 1], outputRange: [width, width, -FLOCK_W, -FLOCK_W] }), [p, total, width]);
  if (motion === 'still') return null;
  return (
    <Animated.View style={{ position: 'absolute', left: 0, top: y, width: FLOCK_W, height: 40, transform: [{ translateX: x }] }}>
      {FLOCK.slice(0, count).map((b, i) => (
        <View key={i} style={{ position: 'absolute', left: b.x, top: 14 + b.y }}>
          <Bird w={b.w} beat={b.beat} motion={motion} />
        </View>
      ))}
    </Animated.View>
  );
}

/** A thin streak across the night sky every 35 to 60 seconds, gone in under a second. */
function ShootingStar({ width, top, bottom, motion }: { width: number; top: number; bottom: number; motion: Motion }) {
  const still = motion !== 'run';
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
  if (motion === 'still') return null;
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
      {/* Flat: a bright head and a fainter tail. */}
      <View style={{ position: 'absolute', left: 0, top: 0, width: L * 0.35, height: 2, borderRadius: radius.pill, backgroundColor: WEATHER.star }} />
      <View style={{ position: 'absolute', left: 0, top: 0.5, width: L, height: 1, borderRadius: radius.pill, backgroundColor: WEATHER.star, opacity: 0.45 }} />
    </Animated.View>
  );
}

/**
 * Sunrise mist: soft bands of fog lying between the hills, drifting slowly and breathing a little.
 * Drawn with soft-edged radial fills at low opacity.
 */
function Mist({ s, shift, motion }: { s: number; shift: number; motion: Motion }) {
  const pa = useCycle(motion, 44000);
  const pb = useCycle(motion, 54000);
  const pBreathe = useCycle(motion, 18000);
  const a = useMemo(() => wave(pa, 0, 30 * s), [pa, s]);
  const b = useMemo(() => wave(pb, 0, -24 * s), [pb, s]);
  const breathe = useMemo(() => wave(pBreathe, 1, 0.7), [pBreathe]);

  // Bands in scene units: one along the far ridge, one in the lower valley, each long flat capsules
  // laid over one another in two tones.
  const band = (cy: number, rx: number, ry: number, opacity: number, v: Animated.AnimatedInterpolation<number>, key: string) => {
    const left = (195 - rx - 40) * s;
    const top = (cy + shift - ry) * s;
    const w = (rx * 2 + 80) * s;
    const h = ry * 2 * s;
    const W = rx * 2 + 80;
    return (
      <Animated.View key={key} style={{ position: 'absolute', left, top, width: w, height: h, opacity: breathe, transform: [{ translateX: v }] }}>
        <Svg width={w} height={h} viewBox={`0 0 ${W} ${ry * 2}`}>
          {MIST_CAPS.map(([x, y, l, t, hi], i) => (
            <Rect key={i} x={x * W} y={y * ry * 2} width={l * W} height={t * ry * 2} rx={(t * ry * 2) / 2} fill={MIST} opacity={opacity * (hi ? 0.36 : 0.24)} />
          ))}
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

// Sunrise mist's colour, and its capsules: x, y, length and thickness as shares of its band, and
// whether it is the brighter tone.
const MIST = '#F6E2D6';
const MIST_CAPS: [number, number, number, number, boolean][] = [
  [0.02, 0.22, 0.46, 0.56, false],
  [0.36, 0.1, 0.52, 0.6, false],
  [0.6, 0.38, 0.38, 0.5, false],
  [0.2, 0.34, 0.34, 0.4, true],
];

/** Which drops are drawn as six-point flakes when it snows (the near ones among them). */
const isFlake = (p: DropSeed) => Math.round(p.x * 100) % 4 === 1;
/** A simple six-point snowflake in a box of -1 to 1: three strokes through the middle, a V near each tip. */
export const FLAKE_PATH = Array.from({ length: 6 }, (_, i) => {
  const a = (i * Math.PI) / 3;
  const [c, sn] = [Math.cos(a), Math.sin(a)];
  const at = (r: number, side: number) => {
    const b = a + side * (Math.PI / 4);
    return `${(c * r + Math.cos(b) * 0.3 * Math.abs(side)).toFixed(3)} ${(sn * r + Math.sin(b) * 0.3 * Math.abs(side)).toFixed(3)}`;
  };
  return `M0 0 L${(c * 0.95).toFixed(3)} ${(sn * 0.95).toFixed(3)} M${at(0.55, 0)} L${at(0.55, 1)} M${at(0.55, 0)} L${at(0.55, -1)}`;
}).join(' ');

/** How a flake of `p` looks: its length, width, peak opacity and speed (pt a second). */
function flakeLook(p: DropSeed) {
  const near = p.z >= 0.5;
  const z = near ? (p.z - 0.5) * 2 : p.z * 2;
  // Snow: small far flakes drifting slowly, bigger near ones quicker.
  const size = near ? 3.8 + 1.2 * z : 2 + 0.6 * z;
  // A few of the near ones are six-point flakes, the rest dots.
  const flake = near && isFlake(p);
  return { len: flake ? size * 2.6 : size, wide: flake ? size * 2.6 : size, peak: near ? 0.85 : 0.5, speed: (near ? 46 : 28) * p.t, flake };
}

/**
 * A rain drop's loop, 0 to 1: RAIN_FALLS falls, each at its own pace and landing somewhere else
 * across, with a pause of its own after each, so no drop is seen to fall the same way twice running.
 * `total` is how long the loop is, in single falls.
 */
function rainTimeline(p: DropSeed) {
  let at = 0;
  const spans = p.f.map((f, k) => {
    const a = at;
    at += f;
    const b = at;
    at += p.g[k];
    return [a, b];
  });
  return { falls: spans.map(([a, b]) => ({ a: a / at, b: b / at })), total: at };
}

// Just after a fall ends, the drop jumps back up (unseen) to where it next comes in.
const JUMP = 1e-4;

/** The input and output of each of a rain drop's moves (down, across, in and out) over its loop. */
function rainTracks(line: ReturnType<typeof rainTimeline>, span: number, dx: number, shift: number[]) {
  const track = () => ({ inputRange: [] as number[], outputRange: [] as number[] });
  const [y, x, op] = [track(), track(), track()];
  const put = (t: ReturnType<typeof track>, at: number, v: number) => {
    t.inputRange.push(at);
    t.outputRange.push(v);
  };
  line.falls.forEach(({ a, b }, k) => {
    const n = b - a;
    const next = shift[(k + 1) % shift.length];
    put(y, a, 0);
    put(y, b, span);
    put(y, b + JUMP, 0);
    put(x, a, shift[k]);
    put(x, b, shift[k] + dx);
    put(x, b + JUMP, next);
    put(op, a, 0);
    put(op, a + 0.06 * n, 1);
    put(op, a + 0.72 * n, 1);
    put(op, b, 0);
  });
  put(y, 1, 0);
  put(x, 1, shift[0]);
  put(op, 1, 0);
  return { y, x, op };
}

/**
 * Gusts: how hard the rain comes in one layer swells and eases very slowly (native driver), each
 * layer on its own, so the fall never sits at one even density.
 */
function useGust(motion: Motion, layer: number) {
  const v = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    if (motion === 'paused') return;
    if (motion === 'still') {
      v.setValue(1);
      return;
    }
    const ease = Easing.inOut(Easing.sin);
    const gust = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 8000 + layer * 3500, easing: ease, useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: 11000 + layer * 2500, easing: ease, useNativeDriver: true }),
      ]),
    );
    const t = setTimeout(() => gust.start(), layer * 4000);
    return () => {
      clearTimeout(t);
      gust.stop();
    };
  }, [motion, layer, v]);
  return useMemo(() => v.interpolate({ inputRange: [0, 1], outputRange: [0.72, 1] }), [v]);
}

/**
 * Rain or snow, as hard as it's coming down, falling out of the clouds at `top` down the whole
 * screen to `bottom`, fading near the ground. Rain: fine streaks at every depth, the far ones short,
 * thin, faint and slow, the near ones longer, clearer, quicker and a touch steeper, all slanting the
 * way the wind blows, each drop its own length, pace and opacity, landing somewhere new each fall,
 * and coming in slow gusts. Snow: soft flakes of two sizes. Each drop loops on its own (native
 * driver), so it never falls as one sheet. Held still (Reduce Motion), they stay where they are in
 * their fall, fainter.
 */
function Falling({ kind, level, windEast, width, top, bottom, night, motion }: { kind: 'rain' | 'snow'; level: number; windEast: number; width: number; top: number; bottom: number; night: boolean; motion: Motion }) {
  const rain = kind === 'rain';
  const gustFar = useGust(rain ? motion : 'still', 0);
  const gustNear = useGust(rain ? motion : 'still', 1);
  const span = bottom - top;
  if (span < 40) return null;
  // Fewer on a small phone, where the older chips are.
  const most = width <= SMALL_SCREEN ? SMALL_SCREEN_DROPS : DROPS.length;
  const count = Math.min(most, Math.round(rain ? RAIN.count[0] + RAIN.count[1] * level : 18 + 40 * level));
  // A slant even in still air, so rain never reads as straight lines; with the wind, its way.
  const slant = Math.abs(windEast) < 0.15 ? 0.1 : Math.max(-0.26, Math.min(0.26, windEast * 0.26));
  const tones = WEATHER.rain[night ? 'night' : 'day'];
  return (
    <>
      {DROPS.slice(0, count).map((p, i) => {
        const near = p.z >= 0.5;
        return <Drop key={i} kind={kind} p={p} level={level} color={rain ? (near ? tones.near : tones.far) : near ? WEATHER.snow : WEATHER.snowDot} slant={slant} windEast={windEast} width={width} top={top} span={span} motion={motion} gust={rain ? (near ? gustNear : gustFar) : null} />;
      })}
    </>
  );
}

function Drop({ kind, p, level, color, slant, windEast, width, top, span, motion, gust }: { kind: 'rain' | 'snow'; p: DropSeed; level: number; color: string; slant: number; windEast: number; width: number; top: number; span: number; motion: Motion; gust: Animated.AnimatedInterpolation<number> | null }) {
  const v = useRef(new Animated.Value(p.d)).current;
  const rain = kind === 'rain';
  const still = motion !== 'run';
  const look = rain ? { ...rainLook(p, level, slant), flake: false } : { ...flakeLook(p), slant };
  const line = useMemo(() => (rain ? rainTimeline(p) : null), [rain, p]);
  // A new reading of how hard it's coming down changes how each drop looks at once, but its speed
  // only when it next starts falling: the drops never all restart together.
  const speed = useRef(look.speed);
  speed.current = look.speed;
  useEffect(() => {
    if (motion === 'paused') return;
    // Held still, or waiting to start: somewhere in its first fall.
    const first = line ? line.falls[0].b : 1;
    if (motion === 'still') {
      v.setValue(p.d * first);
      return;
    }
    const ms = (span / speed.current) * 1000 * (line ? line.total : 1);
    v.setValue(0);
    const fall = Animated.loop(Animated.timing(v, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: true }));
    const t = setTimeout(() => fall.start(), p.d * first * ms);
    return () => {
      clearTimeout(t);
      fall.stop();
    };
  }, [p, v, span, motion, line]);
  const dx = rain ? span * Math.tan(look.slant) : windEast * 30;
  // Spread so the whole width is covered however far the wind carries it.
  const leftOf = (x: number) => x * (width + 40 + Math.abs(dx)) - 20 - Math.max(dx, 0);
  const left = leftOf(p.x);
  const peak = look.peak * (still ? 0.7 : 1);
  let translateY, translateX, opacity;
  if (line) {
    const tracks = rainTracks(line, span, dx, p.j.map((j) => leftOf((p.x + j) % 1) - left));
    translateY = v.interpolate(tracks.y);
    translateX = v.interpolate(tracks.x);
    const fade = v.interpolate({ inputRange: tracks.op.inputRange, outputRange: tracks.op.outputRange.map((o) => o * peak) });
    opacity = gust ? Animated.multiply(fade, gust) : fade;
  } else {
    // Near flakes swing wider as they drift down.
    const sway = p.z >= 0.5 ? 7 : 3;
    translateY = v.interpolate({ inputRange: [0, 1], outputRange: [0, span] });
    translateX = v.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [0, dx * 0.25 + sway, dx * 0.5, dx * 0.75 - sway, dx] });
    // In out of the clouds, and gently gone as it nears the hills.
    opacity = v.interpolate({ inputRange: [0, 0.06, 0.72, 1], outputRange: [0, 1, 1, 0].map((o) => o * peak) });
  }
  return (
    <Animated.View
      style={{
        position: 'absolute',
        left,
        top: top - look.len,
        width: look.wide,
        height: look.len,
        borderRadius: radius.pill,
        backgroundColor: look.flake ? undefined : color,
        opacity,
        transform: [{ translateY }, { translateX }, { rotate: `${-look.slant}rad` }],
      }}
    >
      {look.flake && (
        <Svg width={look.wide} height={look.len} viewBox="-1.1 -1.1 2.2 2.2">
          <Path d={FLAKE_PATH} stroke={color} strokeWidth={0.2} strokeLinecap="round" fill="none" />
        </Svg>
      )}
    </Animated.View>
  );
}

// Overcast's ceiling: long low banks (the long heap and the low bank) laid end to end along the top
// of the open sky, behind the clouds, so as the sky fills they close into one grey layer: (x, scene
// units; shape).
const DECK: [number, number][] = [[-56, 3], [40, 0], [142, 3], [240, 0], [330, 3]];
/** How tall the ceiling's banks are (share of the open sky), and how much longer than their shape. */
const DECK_H = 0.46;
const DECK_W = 1.35;

/** Overcast: the clouds close into a grey ceiling along the top of the open sky. */
function CloudDeck({ look, level, width, s, zTop, zH, bodies }: { look: CloudLook; level: number; width: number; s: number; zTop: number; zH: number; bodies: DrawnBody[] }) {
  const ch = zH * DECK_H;
  const y = zTop + ch;
  const top = Math.max(0, zTop - ch * 0.3);
  const bh = (y + ch * 0.2 - top) * s;
  return (
    <View style={{ position: 'absolute', left: 0, top: top * s, width, height: bh }}>
      <Svg width={width} height={bh} viewBox={`0 ${top} 390 ${bh / s}`}>
        <G opacity={look.alpha * level * 0.9}>
          {DECK.map(([x, v], i) => {
            // A bank fades where the sun or moon is, so there's always clear sky round it.
            const c = { x, y: y + (i % 2) * ch * 0.08, w: cloudWidth(v, ch) * DECK_W, h: ch, drift: 0 };
            return <Cloud key={i} x={c.x} y={c.y} w={c.w} h={c.h} look={look} alpha={clearOf(c, bodies)} variant={v} />;
          })}
        </G>
      </Svg>
    </View>
  );
}

/**
 * The bank of cloud overhead (canopy.ts): its three layers far to near, each one flat tone, swaying
 * slowly on the wind on its own (native driver), the nearest least.
 */
function Canopy({ depth, levels, tones, alpha, s, dir, motion }: { depth: number; levels: number[]; tones: [string, string, string]; alpha: number; s: number; dir: number; motion: Motion }) {
  return (
    <>
      {[2, 1, 0].map((i) => (levels[i] > 0 ? <CanopyLayer key={i} i={i} depth={depth} tone={tones[i]} opacity={levels[i] * Math.max(alpha, 0.94)} s={s} dir={i === 1 ? -dir : dir} motion={motion} /> : null))}
    </>
  );
}

function CanopyLayer({ i, depth, tone, opacity, s, dir, motion }: { i: number; depth: number; tone: string; opacity: number; s: number; dir: number; motion: Motion }) {
  const l = CANOPY[i];
  const p = useCycle(motion, l.period);
  const x = useMemo(() => wave(p, 0, l.drift * dir * s), [p, l.drift, dir, s]);
  const bleed = l.drift + 12;
  const { base, puffs } = useMemo(() => canopyLayer(i, depth, bleed), [i, depth, bleed]);
  const fade = useMemo(() => canopyFade(i, depth), [i, depth]);
  const W = 390 + 2 * bleed;
  // Drawn only as far down as it shows: below its fade it is gone.
  const H = fade.to + 2;
  return (
    <Animated.View style={{ position: 'absolute', left: -bleed * s, top: 0, width: W * s, height: H * s, opacity, transform: [{ translateX: x }] }}>
      <Svg width={W * s} height={H * s} viewBox={`${-bleed} 0 ${W} ${H}`}>
        {/* It thins away down the sky on an easing curve (canopy.ts canopyFade), gone about where its
            heaps begin, so the bank is soft overcast with no scalloped foot and no seam between its
            layers or where it meets the open sky (functional, as the reader's edge fade). */}
        <Defs>
          <LinearGradient id={`canopyFade${i}`} x1={0} y1={fade.from} x2={0} y2={fade.to} gradientUnits="userSpaceOnUse">
            {CANOPY_FADE_STOPS.map(([o, a]) => (
              <Stop key={o} offset={o} stopColor={MASK_SHOW} stopOpacity={a} />
            ))}
          </LinearGradient>
          <Mask id={`canopyMask${i}`} maskUnits="userSpaceOnUse" x={-bleed} y={0} width={W} height={H}>
            <Rect x={-bleed} y={0} width={W} height={H} fill={`url(#canopyFade${i})`} />
          </Mask>
        </Defs>
        <G mask={`url(#canopyMask${i})`}>
          {/* Its flat body down from the top, and the heaps along its foot, turned over, overlapping it a little so no seam shows. */}
          <Rect x={-bleed} y={0} width={W} height={base + 0.6} fill={tone} />
          {puffs.map((p, j) => {
            const c = CLOUD_SHAPES[p.v];
            return <Path key={j} d={c.lit} transform={`translate(${p.x} ${base}) scale(${p.w / c.aspect} ${-p.h})`} fill={tone} />;
          })}
        </G>
      </Svg>
    </Animated.View>
  );
}

// Fog in the valleys (scene units of the 340 tall scene): each bank lies flat from `y` down to the
// ridge in front of it, so that ridge stands out of it; thicker the lower it lies.
const FOG_BANDS = [
  { y: 222, front: RIDGE_MID, o: 0.42 },
  { y: 262, front: RIDGE_NEAR, o: 0.5 },
  { y: 296, front: FRONT, o: 0.58 },
];
/** How far above a bank its fainter fringe reaches (scene units), so its edge reads soft without a blur. */
const FOG_FRINGE = 7;

/**
 * Fog: a gentle veil over the sky, thickening toward the hills, and flat banks lying in the valleys
 * between them, each with a fainter fringe. Held still: fading a whole screen of it in and out costs
 * every frame for a change no one sees.
 */
function Fog({ color, level, width, height, s, shift }: { color: string; level: number; width: number; height: number; s: number; shift: number }) {
  // A bank: everything from `top` down, less the ridge in front (even-odd), so it lies behind that ridge.
  const bank = (top: number, front: string) => `M-20 ${top} H410 V340 H-20 Z ${front}`;
  return (
    <>
      {/* A faint flat veil over the whole sky. */}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: color, opacity: 0.08 * level }]} />
      <View style={StyleSheet.absoluteFill}>
        <Svg width={width} height={height} viewBox={`0 ${-shift} 390 ${height / s}`}>
          {FOG_BANDS.map((b, i) => (
            <G key={i}>
              <Defs>
                <ClipPath id={`fogbank${i}`}>
                  <Path d={bank(b.y - FOG_FRINGE - 14, b.front)} clipRule="evenodd" />
                </ClipPath>
              </Defs>
              <G clipPath={`url(#fogbank${i})`} opacity={level * (b.o / 0.5)}>
                {FOG_CAPS.map(([x, dy, l, t, hi], j) => (
                  <Rect key={j} x={x + ((i * 53) % 90) - 45} y={b.y + dy} width={l} height={t} rx={t / 2} fill={color} opacity={hi ? FOG_ALPHA.high : FOG_ALPHA.low} />
                ))}
              </G>
            </G>
          ))}
        </Svg>
      </View>
    </>
  );
}

/**
 * Fog's long flat bands, laid over one another in two tones round each bank (scene units): x, how far
 * below the bank's line, length, thickness, and whether it is the brighter tone. Each bank's set is
 * moved along a little so they don't line up.
 */
export const FOG_CAPS: [number, number, number, number, boolean][] = [
  [-40, -8, 230, 10, false],
  [170, -3, 260, 10, false],
  [40, 4, 190, 9, true],
  [-10, 12, 250, 10, false],
  [230, 9, 150, 8, true],
];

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
 *  is gone off the right of the sky in about seven seconds. Once, on the native driver; `onDone`
 *  when it has gone (or is held still), so it is taken away. */
function TakeOff({ width, from, to, motion, onDone }: { width: number; from: number; to: number; motion: Motion; onDone: () => void }) {
  const vs = useRef(LIFT.map(() => new Animated.Value(0))).current;
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (motion === 'paused') return;
    if (motion === 'still') {
      done.current();
      return;
    }
    const run = Animated.parallel(
      vs.map((v, i) => Animated.sequence([Animated.delay(LIFT[i].lag), Animated.timing(v, { toValue: 1, duration: 6800, easing: Easing.in(Easing.quad), useNativeDriver: true })])),
    );
    run.start(({ finished }) => finished && done.current());
    return () => run.stop();
  }, [motion, vs]);
  if (motion === 'still') return null;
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
            <Bird w={b.w} beat={b.beat} motion={motion === 'paused' ? 'paused' : 'run'} />
          </Animated.View>
        );
      })}
    </>
  );
}
