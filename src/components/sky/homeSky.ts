import { useSyncExternalStore } from 'react';

import type { SkyBlend } from './blend';
import type { MoonPhase } from './moon';
import type { ScenePeriod } from './palettes';
import type { SkyLights } from './skyStage';
import type { SkyWeather } from './weather';

/** Everything needed to draw the sky exactly as Home is drawing it right now. */
export interface HomeSky {
  period: ScenePeriod;
  arc: number;
  lights?: SkyLights;
  weather?: SkyWeather | null;
  zone?: { top: number; bottom: number };
  clearTop: number;
  groundLift: number;
  blend: SkyBlend | null;
  moon: MoonPhase;
}

// Home publishes its sky here; the launch overlay draws the same sky so the hand-off to Home only
// reveals the text. Module-level so no provider is needed.
let current: HomeSky | null = null;
const listeners = new Set<() => void>();

export function publishHomeSky(next: HomeSky) {
  const same =
    current &&
    current.period === next.period &&
    current.arc === next.arc &&
    current.weather === next.weather &&
    current.lights?.sun.x === next.lights?.sun.x &&
    current.lights?.sun.h === next.lights?.sun.h &&
    current.lights?.moon.x === next.lights?.moon.x &&
    current.lights?.moon.h === next.lights?.moon.h &&
    current.clearTop === next.clearTop &&
    current.groundLift === next.groundLift &&
    current.blend?.to === next.blend?.to &&
    current.blend?.k === next.blend?.k &&
    current.moon.fraction === next.moon.fraction &&
    current.zone?.top === next.zone?.top &&
    current.zone?.bottom === next.zone?.bottom;
  if (same) return;
  current = next;
  listeners.forEach((l) => l());
}

export function useHomeSky(): HomeSky | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
