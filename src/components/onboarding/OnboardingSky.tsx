import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing } from 'react-native';

import SkyScene, { ScenePeriod } from '../SkyScene';
import type { SkyBlend } from '../sky/blend';
import type { MoonPhase } from '../sky/moon';

interface Props {
  period: ScenePeriod;
  /** Where the sun or moon should be along its arc. */
  arc: number;
  /** The open sky it moves in. */
  zone: { top: number; bottom: number };
  /** How long the sun or moon takes to get to a new place. */
  moveMs: number;
  width: number;
  height: number;
  clearTop: number;
  groundLift: number;
  blend?: SkyBlend | null;
  moon?: MoonPhase;
  fadeMs: number;
  reduceMotion: boolean;
}

type Drawn = { arc: number; top: number; bottom: number };

/**
 * Onboarding's one sky, mounted for the whole flow. The period crossfades in SkyScene itself; the sun
 * or moon glides to its next place (and the open sky to its next shape) rather than jumping, so the
 * day seems to pass. Only this component redraws while it glides. Reduce Motion puts it straight there.
 */
function OnboardingSkyImpl({ period, arc, zone, moveMs, width, height, clearTop, groundLift, blend, moon, fadeMs, reduceMotion }: Props) {
  const [drawn, setDrawn] = useState<Drawn>({ arc, top: zone.top, bottom: zone.bottom });
  const drawnRef = useRef(drawn);
  drawnRef.current = drawn;
  const v = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const from = drawnRef.current;
    const to: Drawn = { arc, top: zone.top, bottom: zone.bottom };
    if (from.arc === to.arc && from.top === to.top && from.bottom === to.bottom) return;
    v.stopAnimation();
    if (reduceMotion) {
      setDrawn(to);
      return;
    }
    v.setValue(0);
    const id = v.addListener(({ value }) => {
      const k = value;
      const next: Drawn = {
        // Steps of 1/600 of the arc and whole points: no redraw for a change nobody could see.
        arc: Math.round((from.arc + (to.arc - from.arc) * k) * 600) / 600,
        top: Math.round(from.top + (to.top - from.top) * k),
        bottom: Math.round(from.bottom + (to.bottom - from.bottom) * k),
      };
      const cur = drawnRef.current;
      if (next.arc !== cur.arc || next.top !== cur.top || next.bottom !== cur.bottom) setDrawn(next);
    });
    Animated.timing(v, { toValue: 1, duration: moveMs, easing: Easing.inOut(Easing.cubic), useNativeDriver: false }).start(({ finished }) => {
      v.removeListener(id);
      if (finished) setDrawn(to);
    });
    return () => {
      v.removeListener(id);
      v.stopAnimation();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arc, zone.top, zone.bottom]);

  // The same object until it moves, so the sky isn't redrawn for nothing.
  const drawnZone = useMemo(() => ({ top: drawn.top, bottom: drawn.bottom }), [drawn.top, drawn.bottom]);

  return (
    <SkyScene
      period={period}
      width={width}
      height={height}
      layout="full"
      clearTop={clearTop}
      zone={drawnZone}
      arc={drawn.arc}
      groundLift={groundLift}
      blend={blend}
      moon={moon}
      fadeMs={fadeMs}
      windowsLit
    />
  );
}

export const OnboardingSky = memo(OnboardingSkyImpl);
