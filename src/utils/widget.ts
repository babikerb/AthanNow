import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import SharedGroupPreferences from 'react-native-shared-group-preferences';

/** The widget extension's Expo module; `reloadWidgets` is missing from binaries built before it. */
const widgetModule =
  Platform.OS === 'ios'
    ? requireOptionalNativeModule<{ reloadWidgets?: () => void }>('ReactNativeWidgetExtension')
    : null;

/** Asks iOS to redraw every widget now, so they pick up the times just written. */
function reloadWidgets(): void {
  try {
    if (typeof widgetModule?.reloadWidgets === 'function') widgetModule.reloadWidgets();
  } catch {
    // An older binary, or WidgetKit unavailable: the widgets reload on their own schedule.
  }
}

/**
 * Writes the day's prayer times to the App Group so the iOS home-screen widget
 * can render them. No-ops gracefully until a build that includes the native
 * shared-group module + widget extension (it cannot ship via OTA).
 */

const APP_GROUP = 'group.com.bbabiker.AthanNow';
const KEY = 'athannow_widget';

export interface WidgetPrayer {
  name: string;
  time: number; // epoch seconds
}

/**
 * The prayer times themselves already reflect the user's calculation method and
 * madhab (the app computes them with those settings before calling here). We also
 * pass `use24Hour` so the widget renders clock times in the user's chosen format.
 */
export async function updateWidgetData(
  city: string,
  times: WidgetPrayer[],
  use24Hour: boolean,
  where?: { latitude: number; longitude: number; timezone?: string },
): Promise<void> {
  // Where, to a hundredth of a degree (about a kilometre): for the real sun and moon in the widget's sky.
  const lat = where ? Math.round(where.latitude * 100) / 100 : undefined;
  const lon = where ? Math.round(where.longitude * 100) / 100 : undefined;
  // The place's IANA time zone, so the widget writes its clock times as the app does (not in the device's zone).
  const tz = where?.timezone || undefined;
  last = { city, times, use24Hour, lat, lon, tz };
  await write();
}

type WidgetWeather = {
  cloud: number;
  fall: 'none' | 'rain' | 'snow';
  fallLevel: number;
  fog: number;
  wind: number;
  windEast: number;
};

/** The last times written, so the weather can be added to them without the caller passing them again. */
let last: { city: string; times: WidgetPrayer[]; use24Hour: boolean; lat?: number; lon?: number; tz?: string } | null = null;
/** Home's live weather, stamped with when it was read (the widget lets it go after a few hours). */
let weather: (WidgetWeather & { at: number }) | null = null;

async function write(): Promise<void> {
  if (!last) return;
  try {
    await SharedGroupPreferences.setItem(KEY, JSON.stringify(weather ? { ...last, weather } : last), APP_GROUP);
    reloadWidgets();
  } catch {
    // Native module/widget not in this build yet, or App Group unavailable.
  }
}

/** Gives the widgets the sky's weather as Home shows it (null when it's off or unknown). */
export async function updateWidgetWeather(w: WidgetWeather | null): Promise<void> {
  const next = w ? { ...w, at: Math.round(Date.now() / 1000) } : null;
  const same = (weather === null && next === null) ||
    (weather !== null && next !== null && weather.cloud === next.cloud && weather.fall === next.fall &&
      weather.fallLevel === next.fallLevel && weather.fog === next.fog && weather.wind === next.wind &&
      weather.windEast === next.windEast && next.at - weather.at < 3600);
  if (same) return;
  weather = next;
  await write();
}
