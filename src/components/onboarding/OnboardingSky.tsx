import React, { memo, useEffect, useRef, useState } from 'react';
import { Animated, Easing } from 'react-native';

import SkyScene, { ScenePeriod } from '../SkyScene';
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

/**
 * Onboarding's one sky, mounted for the whole flow. A new step's sky crossfades in SkyScene itself,
 * with the sun or moon already in its new place, so nothing is redrawn frame by frame. Only the Asr
 * choice, which keeps the same sky, glides the sun to the chosen time.
 */
function OnboardingSkyImpl({ period, arc, zone, glideMs, width, height, clearTop, groundLift, blend, lights, weather, moon, fadeMs, reduceMotion }: Props) {
  const [gliding, setGliding] = useState<number | null>(null);
  const last = useRef({ arc, period });
  const v = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const from = last.current;
    last.current = { arc, period };
    if (from.arc === arc) return;
    v.stopAnimation();
    if (!glideMs || reduceMotion || from.period !== period) {
      setGliding(null);
      return;
    }
    v.setValue(0);
    const id = v.addListener(({ value }) => {
      // Steps of 1/300 of the arc: no redraw for a change nobody could see.
      const next = Math.round((from.arc + (arc - from.arc) * value) * 300) / 300;
      setGliding((cur) => (cur === next ? cur : next));
    });
    Animated.timing(v, { toValue: 1, duration: glideMs, easing: Easing.inOut(Easing.cubic), useNativeDriver: false }).start(() => {
      v.removeListener(id);
      setGliding(null);
    });
    return () => {
      v.removeListener(id);
      v.stopAnimation();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arc, period]);

  return (
    <SkyScene
      period={period}
      width={width}
      height={height}
      layout="full"
      clearTop={clearTop}
      zone={zone}
      arc={gliding ?? arc}
      lights={gliding == null ? lights : undefined}
      weather={weather}
      groundLift={groundLift}
      blend={blend}
      moon={moon}
      fadeMs={fadeMs}
      windowsLit
    />
  );
}

export const OnboardingSky = memo(OnboardingSkyImpl);
