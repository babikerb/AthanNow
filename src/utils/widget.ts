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
  where?: { latitude: number; longitude: number },
): Promise<void> {
  // Where, to a hundredth of a degree (about a kilometre): for the real sun and moon in the widget's sky.
  const lat = where ? Math.round(where.latitude * 100) / 100 : undefined;
  const lon = where ? Math.round(where.longitude * 100) / 100 : undefined;
  try {
    await SharedGroupPreferences.setItem(KEY, JSON.stringify({ city, times, use24Hour, lat, lon }), APP_GROUP);
    reloadWidgets();
  } catch {
    // Native module/widget not in this build yet, or App Group unavailable.
  }
}
