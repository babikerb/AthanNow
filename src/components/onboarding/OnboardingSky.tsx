import React, { memo, useEffect, useState } from 'react';
import { Animated, Easing } from 'react-native';

import SkyScene, { ScenePeriod } from '../SkyScene';
import { arcPoint } from '../sky/SkyIllustration';
import type { SkyBlend } from '../sky/blend';
import type { MoonPhase } from '../sky/moon';
import type { SkyLights } from '../sky/skyStage';
import type { SkyWeather } from '../sky/weather';

interface Props {
  period: ScenePeriod;
  /** Where the sun or moon should be along its arc. */
  arc: number;
  /** The open sky it moves in: one for the whole flow. */
  zone: { top: number; bottom: number };
  /**
   * Glide the sun to a new arc under the same sky (the Asr choice) over this long, rather than
   * carrying it across in the step's crossfade. 0 puts it straight there.
   */
  glideMs: number;
  width: number;
  height: number;
  clearTop: number;
  groundLift: number;
  blend?: SkyBlend | null;
  lights?: SkyLights;
  weather?: SkyWeather | null;
  moon?: MoonPhase;
  fadeMs: number;
  reduceMotion: boolean;
}

// The glide's ease, and how finely its curve is sampled for the native interpolation.
const GLIDE_EASE = Easing.inOut(Easing.cubic);
const STEPS = 24;
const STILL = { x: 0, y: 0 };

interface Glide {
  from: number;
  to: number;
  started: number;
  /** Progress 0..1 (eased), on the native driver. */
  v: Animated.Value;
  shift: { x: Animated.AnimatedInterpolation<number>; y: Animated.AnimatedInterpolation<number> };
}

/**
 * Onboarding's one sky, mounted for the whole flow. A new step's sky crossfades in SkyScene itself,
 * with the sun or moon already in its new place, so nothing is redrawn frame by frame. Only the Asr
 * choice, which keeps the same sky, glides the sun to the chosen time: the sky is drawn once with the
 * sun where it ends, and the sun's own layer runs back along the arc to where it was and then home,
 * all on the native side.
 */
function OnboardingSkyImpl({ period, arc, zone, glideMs, width, height, clearTop, groundLift, blend, lights, weather, moon, fadeMs, reduceMotion }: Props) {
  const [seen, setSeen] = useState({ arc, period });
  const [glide, setGlide] = useState<Glide | null>(null);

  // Worked out as the arc changes, in the same render, so the sky and the sun's offset land together.
  if (seen.arc !== arc || seen.period !== period) {
    setSeen({ arc, period });
    const a = arcPoint(period, arc, width, zone);
    if (seen.arc === arc || !glideMs || reduceMotion || seen.period !== period || !a) {
      setGlide(null);
    } else {
      // From wherever the sun is now, even part-way through a glide.
      const from = glide ? glide.from + (glide.to - glide.from) * GLIDE_EASE(Math.min(1, (Date.now() - glide.started) / glideMs)) : seen.arc;
      const inputRange: number[] = [];
      const xs: number[] = [];
      const ys: number[] = [];
      for (let i = 0; i <= STEPS; i++) {
        const u = i / STEPS;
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
    if (!glide) return;
    const run = Animated.timing(glide.v, { toValue: 1, duration: glideMs, easing: GLIDE_EASE, useNativeDriver: true });
    run.start(({ finished }) => {
      if (finished) setGlide((cur) => (cur === glide ? null : cur));
    });
    return () => run.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [glide]);

  return (
    <SkyScene
      period={period}
      width={width}
      height={height}
      layout="full"
      clearTop={clearTop}
      zone={zone}
      arc={arc}
      lights={glide ? undefined : lights}
      weather={weather}
      groundLift={groundLift}
      blend={blend}
      moon={moon}
      fadeMs={fadeMs}
      windowsLit
      sunShift={glide?.shift ?? STILL}
    />
  );
}

export const OnboardingSky = memo(OnboardingSkyImpl);
