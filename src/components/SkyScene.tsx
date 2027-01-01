import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

import { useTheme } from '../design/theme';
import { useResumeSnap } from '../hooks/useResumeSnap';
import { blendsFully, type SkyBlend } from './sky/blend';
import { moonPhase, type MoonPhase } from './sky/moon';
import { SkyIllustration } from './sky/SkyIllustration';
import { SkyLife } from './sky/SkyLife';
import { ScenePeriod } from './sky/palettes';
import type { SkyLights } from './sky/skyStage';
import type { SkyWeather } from './sky/weather';


export type { ScenePeriod } from './sky/palettes';

interface Props {
  period: ScenePeriod;
  width: number;
  height: number;
  /** Height of chrome over the top of the scene; the sun or moon stays below it. */
  clearTop?: number;
  layout?: 'band' | 'full';
  /** Full layout: the open sky (pt) kept free of text. */
  zone?: { top: number; bottom: number };
  /** Full layout: where text sits over the sky (pt), for the stars and the milky way to keep clear of. */
  keepClear?: { top: number; bottom: number }[];
  /** Full layout: where the milky way alone fades out (pt), leaving the stars as they are; else `keepClear`. */
  milkyClear?: { top: number; bottom: number }[];
  /** Full layout: the lowest the overcast bank overhead may hang (pt), so it fades out above the words under it. */
  canopyTo?: number;
  /** Full layout: 0..1 position of the sun or moon along its arc. */
  arc?: number;
  /** Full layout: the real sun and moon. */
  lights?: SkyLights;
  /** Full layout: the weather outside. */
  weather?: SkyWeather | null;
  /** Full layout: changes as a prayer comes in. */
  arrival?: number;
  groundLift?: number;
  /** Swap scenes immediately instead of crossfading (the development scene switcher). */
  instant?: boolean;
  /** Crossfade length when the period changes (default: the theme's slow sky crossfade). */
  fadeMs?: number;
  /** Windows appear already lit with the buildings instead of lighting up at Maghrib. */
  windowsLit?: boolean;
  /** Part-way to the next prayer's sky (full layout). */
  blend?: SkyBlend | null;
  /** The moon's phase (default: today's, seen from the north). */
  moon?: MoonPhase;
  /**
   * Full layout: hold the stars, clouds, birds and weather still (default false). For a sky kept
   * mounted but out of sight, so its loops stop running.
   */
  still?: boolean;
  /**
   * Full layout: draw the sun and moon on a layer of their own, moved by this (pt, native-driven
   * values welcome) on the sky on show. Lets a caller glide them without redrawing the sky.
   */
  sunShift?: { x: Animated.Value | Animated.AnimatedInterpolation<number> | number; y: Animated.Value | Animated.AnimatedInterpolation<number> | number };
  /** Full layout: a calm sky behind words (onboarding): no milky way. Home keeps its full sky. */
  calm?: boolean;
  /**
   * Full layout: how far (pt) past the bottom edge the sky's colours run, for a skyline set lower
   * than Home's: the difference keeps the glow over the hills as Home has it.
   */
  skyReach?: number;
}

/** What a sky draws its sun and moon from; a sky being left keeps its own. */
interface Lit {
  arc?: number;
  lights?: SkyLights;
}

// What is left of a fade whose colours had to stop short for the text.
const FINISH_MS = 1600;
// A change in the weather (the first forecast in, a new one, a new place): the sky with it fades in
// over the one without, rain, cloud and colour together, never a cut.
const WEATHER_FADE_MS = 1200;

/** The weather as the sky draws it, to tell a real change from the same forecast read again. */
const weatherKey = (w: SkyWeather | null | undefined) =>
  w ? `${w.fall}:${w.fallLevel.toFixed(2)}:${w.cloud.toFixed(2)}:${w.fog.toFixed(2)}:${w.wind.toFixed(1)}:${w.windEast.toFixed(2)}` : '';

interface Layer {
  id: number;
  period: ScenePeriod;
  v: Animated.Value;
  /** Set on a layer being left: the fade it had reached. */
  left?: SkyBlend | null;
  /** Finishing a fade: its windows are already lit. */
  arrived?: boolean;
  /** Set on a layer being left: the sun and moon it had, so they stay put while it fades. */
  lit?: Lit;
  /** The weather this layer is drawn with: a new forecast comes in on a layer of its own. */
  weather?: SkyWeather | null;
}

/**
 * The illustrated sky (full screen on Home, a band in onboarding). In the minutes before a prayer it blends into the
 * next sky in place, so the prayer itself passes without a change. A period change with no blend behind it crossfades
 * the whole illustration once (shortened under Reduce Motion) and snaps if the app has just resumed.
 */
function SkyScene({ period, width, height, clearTop, layout, zone, keepClear, milkyClear, canopyTo, arc, lights, weather, arrival, groundLift, instant, fadeMs, windowsLit, blend, moon, still, sunShift, calm, skyReach }: Props) {
  const { motion, reduceMotion } = useTheme();
  const recentlyResumed = useResumeSnap();
  const nextId = useRef(1);
  const [layers, setLayers] = useState<Layer[]>(() => [{ id: 0, period, v: new Animated.Value(1), weather }]);
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const shown = useRef(period);
  const day = new Date().toDateString();
  const today = useMemo(() => moon ?? moonPhase(new Date()), [moon, day]); // eslint-disable-line react-hooks/exhaustive-deps
  // The blend last drawn for the sky on show, kept for the moment the period moves on from it.
  const lastBlend = useRef<SkyBlend | null>(null);
  const reached = lastBlend.current;
  useEffect(() => {
    if (shown.current === period) lastBlend.current = blend ?? null;
  });
  // The sun and moon last drawn for the sky on show, likewise kept for a sky being left.
  const lastLit = useRef<Lit>({ arc, lights });
  const litBefore = lastLit.current;

  // Layers fully drawn (the first, a snap, or a fade that finished): a new fade may drop what lies under one.
  const opaque = useRef(new Set<number>([0]));

  useEffect(() => () => layersRef.current.forEach((l) => l.v.stopAnimation()), []);

  // The weather the sky on show was drawn with, by value (a forecast read again changes nothing).
  const shownWeather = useRef(weatherKey(weather));

  /**
   * A new layer fading in over what is on show, which stays opaque underneath so nothing flashes
   * through. A fade still under way is held where it is (its timing stopped, so it can't finish and
   * drop the newer layer), and kept along with everything down to the last fully drawn layer under it.
   */
  const fadeIn = (layer: Layer, duration: number, mark: (l: Layer) => Layer) => {
    const cur = layersRef.current;
    cur.forEach((l) => l.v.stopAnimation());
    let floor = cur.length - 1;
    while (floor > 0 && !opaque.current.has(cur[floor].id)) floor--;
    setLayers([...cur.slice(floor).map(mark), layer]);
    Animated.timing(layer.v, { toValue: 1, duration, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start(({ finished }) => {
      if (!finished) return;
      opaque.current.add(layer.id);
      // Only what lies under it goes; a newer layer fading in over it stays. Never none.
      setLayers((now) => {
        const kept = now.filter((l) => l.id >= layer.id);
        return kept.length ? kept : now;
      });
    });
  };

  useEffect(() => {
    if (period === shown.current) return;
    const was = shown.current;
    const from = lastBlend.current;
    const lit = lastLit.current;
    shown.current = period;
    lastBlend.current = blend ?? null;
    const arriving = from?.to === period && from.k > 0.9;
    if (arriving && blendsFully(was, period) && !instant) {
      // Already drawn as the new sky: carry on in the same layer, so nothing restarts.
      setLayers((cur) => cur.map((l, i) => (i === cur.length - 1 ? { ...l, period } : l)));
      return;
    }
    // The new scene comes with the weather as it is now.
    shownWeather.current = weatherKey(weather);
    if (instant || recentlyResumed()) {
      layersRef.current.forEach((l) => l.v.stopAnimation());
      const id = nextId.current++;
      opaque.current = new Set([id]);
      setLayers([{ id, period, v: new Animated.Value(1), weather }]);
      return;
    }
    // The new scene fades in over the old one.
    const layer: Layer = { id: nextId.current++, period, v: new Animated.Value(0), arrived: arriving, weather };
    fadeIn(layer, reduceMotion ? motion.duration.reducedFade : arriving ? FINISH_MS : fadeMs ?? motion.duration.skyCrossfade, (l) => (l.lit ? l : { ...l, left: from, lit }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period]);

  // New weather on the same sky: the sky with it fades in over the one without (after the period
  // effect, so a new scene already carrying it doesn't fade a second time).
  useEffect(() => {
    const key = weatherKey(weather);
    if (key === shownWeather.current) return;
    shownWeather.current = key;
    const cur = layersRef.current;
    const topLayer = cur[cur.length - 1];
    if (instant) {
      setLayers(cur.map((l) => (l === topLayer ? { ...l, weather } : l)));
      return;
    }
    const layer: Layer = { id: nextId.current++, period: topLayer.period, v: new Animated.Value(0), arrived: topLayer.arrived, weather };
    fadeIn(layer, reduceMotion ? motion.duration.reducedFade : WEATHER_FADE_MS, (l) => l);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weather]);

  // After the period effect, so a sky being left above still has the sun it was drawn with.
  useEffect(() => {
    lastLit.current = { arc, lights };
  });

  return (
    <View style={{ width, height }} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {layers.map((l) => {
        // A layer still on the previous period (leaving, or about to be moved on) keeps the fade it had reached.
        const current = l.period === period;
        const at = current ? blend : l.left ?? reached;
        // Its own sun and moon too: a new step's arc never moves the sky it is leaving.
        const own = l.lit ?? (current ? { arc, lights } : litBefore);
        const top = l === layers[layers.length - 1];
        const shift = sunShift && current && top ? sunShift : null;
        // Only the sky on top runs its life; one being faded out under it is paused where it is.
        return (
          <Animated.View key={l.id} style={[StyleSheet.absoluteFill, { opacity: l.v }]}>
            {layout === 'full' ? (
              <>
                {/* The sky, its sun and moon, stars, clouds and birds: still however the phone moves. */}
                <View style={StyleSheet.absoluteFill}>
                  <SkyIllustration period={l.period} width={width} height={height} clearTop={clearTop} layout="full" zone={zone} keepClear={milkyClear ?? keepClear} arc={own.arc} lights={own.lights} weather={l.weather} groundLift={groundLift} blend={at} moon={today} part="sky" bodies={false} calm={calm} skyReach={skyReach} />
                  <SkyLife layer="sky" calm={calm} period={l.period} width={width} height={height} clearTop={clearTop ?? 0} groundLift={groundLift ?? 0} zone={zone} keepClear={keepClear} canopyTo={canopyTo} blend={at} weather={l.weather} still={still} paused={!top} arc={own.arc} lights={own.lights} />
                  {/* The sun and moon on a layer of their own over the clouds (which fade away round
                      them), so neither is ever lost behind one; a glide moves this layer on the
                      native side and redraws nothing. */}
                  <Animated.View style={[StyleSheet.absoluteFill, shift && { transform: [{ translateX: shift.x }, { translateY: shift.y }] }]}>
                    <SkyIllustration period={l.period} width={width} height={height} clearTop={clearTop} layout="full" zone={zone} arc={own.arc} lights={own.lights} weather={l.weather} groundLift={groundLift} blend={at} moon={today} part="bodies" />
                  </Animated.View>
                </View>
                {/* The hills and the skyline in front, still, seen through the weather, with any fog lying over them. */}
                <SkyIllustration period={l.period} width={width} height={height} clearTop={clearTop} layout="full" zone={zone} groundLift={groundLift} blend={at} moon={today} weather={l.weather} part="ground" />
                <SkyLife
                  layer="ground"
                  period={l.period}
                  width={width}
                  height={height}
                  clearTop={clearTop ?? 0}
                  groundLift={groundLift ?? 0}
                  zone={zone}
                  windowsLit={windowsLit || l.arrived}
                  blend={at}
                  weather={l.weather}
                  arrival={top ? arrival : 0}
                  still={still}
                  paused={!top}
                />
              </>
            ) : (
              <SkyIllustration period={l.period} width={width} height={height} clearTop={clearTop} layout={layout} zone={zone} arc={own.arc} groundLift={groundLift} blend={at} moon={today} />
            )}
          </Animated.View>
        );
      })}
    </View>
  );
}

/** Home redraws every second for its countdown; the sky only when what it draws changes. */
export default React.memo(SkyScene);
