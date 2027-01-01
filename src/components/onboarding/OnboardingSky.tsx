import React, { memo, useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

import SkyScene, { ScenePeriod } from '../SkyScene';
import { arcPoint } from '../sky/SkyIllustration';
import type { SkyBlend } from '../sky/blend';
import type { MoonPhase } from '../sky/moon';
import type { SkyLights } from '../sky/skyStage';
import type { SkyWeather } from '../sky/weather';

interface Props {
  /** Which step's sky this is: a new one crossfades in over the last, which keeps its own drawing. */
  stage: number;
  period: ScenePeriod;
  /** Where the sun or moon should be along its arc. */
  arc: number;
  /** The open sky the sun, moon and clouds keep to: the step's own, never under its words. */
  zone: { top: number; bottom: number };
  /** Where the words and content are (pt): the stars and the milky way keep clear of them. */
  keepClear?: { top: number; bottom: number }[];
  /**
   * Glide the sun to a new arc under the same sky (the Asr choice) over this long, rather than
   * putting it straight there. 0 puts it straight there.
   */
  glideMs: number;
  width: number;
  height: number;
  clearTop: number;
  groundLift: number;
  /** How far (pt) past the bottom edge the sky's colours run: Home's skyline lift less this one's. */
  skyReach?: number;
  blend?: SkyBlend | null;
  lights?: SkyLights;
  weather?: SkyWeather | null;
  moon?: MoonPhase;
  fadeMs: number;
  reducedFadeMs: number;
  reduceMotion: boolean;
}

// The glide's ease, and how finely its curve is sampled for the native interpolation.
const GLIDE_EASE = Easing.inOut(Easing.cubic);
const SAMPLES = 24;
const STILL = { x: 0, y: 0 };

interface Glide {
  from: number;
  to: number;
  started: number;
  /** Progress 0..1 (eased), on the native driver. */
  v: Animated.Value;
  shift: { x: Animated.AnimatedInterpolation<number>; y: Animated.AnimatedInterpolation<number> };
}

/** What one step's sky is drawn with, kept as it was while that sky fades away. */
interface Drawn {
  period: ScenePeriod;
  arc: number;
  zone: { top: number; bottom: number };
  keepClear?: { top: number; bottom: number }[];
  blend?: SkyBlend | null;
  lights?: SkyLights;
  weather?: SkyWeather | null;
}

interface Layer {
  stage: number;
  v: Animated.Value;
  /** Frozen once the layer is being left; the top layer follows the props. */
  drawn: Drawn | null;
}

/**
 * Onboarding's sky, mounted for the whole flow, calm behind the words (no milky way), its horizon over the hills as Home's is. Each step's sky is a layer of its own: a new one fades
 * in over the last, which stays opaque underneath and keeps the zone, sun and clouds it was drawn
 * with, so nothing of the old step's sky ever jumps into the new step's words. Only the Asr choice,
 * which keeps the same sky, glides the sun to the chosen time: the sky is drawn once with the sun
 * where it ends, and the sun's own layer runs back along the arc to where it was and then home, all
 * on the native side.
 */
function OnboardingSkyImpl({ stage, period, arc, zone, keepClear, glideMs, width, height, clearTop, groundLift, skyReach, blend, lights, weather, moon, fadeMs, reducedFadeMs, reduceMotion }: Props) {
  const [layers, setLayers] = useState<Layer[]>(() => [{ stage, v: new Animated.Value(1), drawn: null }]);
  const [seen, setSeen] = useState({ arc, period, stage });
  const [glide, setGlide] = useState<Glide | null>(null);
  const live: Drawn = { period, arc, zone, keepClear, blend, lights, weather };
  // What the sky on show was last drawn with: frozen into it as a new step's sky comes in.
  const liveRef = useRef(live);

  if (layers[layers.length - 1].stage !== stage) {
    const frozen = liveRef.current;
    setLayers((cur) => [...cur.slice(-1).map((l) => ({ ...l, drawn: l.drawn ?? frozen })), { stage, v: new Animated.Value(0), drawn: null }]);
  }

  // Worked out as the arc changes, in the same render, so the sky and the sun's offset land together.
  if (seen.arc !== arc || seen.period !== period || seen.stage !== stage) {
    setSeen({ arc, period, stage });
    const a = arcPoint(period, arc, width, zone);
    if (seen.arc === arc || !glideMs || reduceMotion || seen.period !== period || seen.stage !== stage || !a) {
      setGlide(null);
    } else {
      // From wherever the sun is now, even part-way through a glide.
      const from = glide ? glide.from + (glide.to - glide.from) * GLIDE_EASE(Math.min(1, (Date.now() - glide.started) / glideMs)) : seen.arc;
      const inputRange: number[] = [];
      const xs: number[] = [];
      const ys: number[] = [];
      for (let i = 0; i <= SAMPLES; i++) {
        const u = i / SAMPLES;
        const p = arcPoint(period, from + (arc - from) * u, width, zone)!;
        inputRange.push(u);
        xs.push(p.x - a.x);
        ys.push(p.y - a.y);
      }
      const v = new Animated.Value(0);
      setGlide({
        from,
        to: arc,
        started: Date.now(),
        v,
        shift: { x: v.interpolate({ inputRange, outputRange: xs }), y: v.interpolate({ inputRange, outputRange: ys }) },
      });
    }
  }

  useEffect(() => {
    liveRef.current = live;
  });

  // The new sky fading in; once it's whole, the ones under it go.
  const top = layers[layers.length - 1];
  useEffect(() => {
    if (layers.length < 2) return;
    const run = Animated.timing(top.v, { toValue: 1, duration: reduceMotion ? reducedFadeMs : fadeMs, easing: Easing.inOut(Easing.cubic), useNativeDriver: true });
    run.start(({ finished }) => {
      if (finished) setLayers((cur) => cur.filter((l) => l.stage === top.stage));
    });
    return () => run.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [top]);

  useEffect(() => {
    if (!glide) return;
    const run = Animated.timing(glide.v, { toValue: 1, duration: glideMs, easing: GLIDE_EASE, useNativeDriver: true });
    run.start(({ finished }) => {
      if (finished) setGlide((cur) => (cur === glide ? null : cur));
    });
    return () => run.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [glide]);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {layers.map((l) => {
        const d = l.drawn ?? live;
        const onTop = l === top;
        return (
          <Animated.View key={l.stage} style={[StyleSheet.absoluteFill, { opacity: l.v }]}>
            <SkyScene
              period={d.period}
              width={width}
              height={height}
              layout="full"
              clearTop={clearTop}
              zone={d.zone}
              keepClear={d.keepClear}
              arc={d.arc}
              lights={onTop && glide ? undefined : d.lights}
              weather={d.weather}
              groundLift={groundLift}
              blend={d.blend}
              moon={moon}
              fadeMs={fadeMs}
              windowsLit
              calm
              skyReach={skyReach}
              sunShift={onTop ? (glide?.shift ?? STILL) : STILL}
            />
          </Animated.View>
        );
      })}
    </View>
  );
}

export const OnboardingSky = memo(OnboardingSkyImpl);
