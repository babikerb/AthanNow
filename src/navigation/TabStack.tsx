import { createNativeStackNavigator, type NativeStackNavigationOptions } from '@react-navigation/native-stack';
import React, { useMemo } from 'react';
import { Platform } from 'react-native';

import { useTheme } from '../design/theme';

const Stack = createNativeStackNavigator();

/** iOS 26 and later: the bars are Liquid Glass, and the content runs under them with the system's scroll edge effect. */
const LIQUID_GLASS = Platform.OS === 'ios' && parseInt(String(Platform.Version), 10) >= 26;

/**
 * The native navigation bar of a tab's first screen, as the system's own apps: the large title that
 * collapses into the bar as the list scrolls, the page's ground showing through it. On iOS 26 the bar
 * is the system's glass with its scroll edge effect; before that, the classic translucent bar, clear at
 * the top of the list and blurred once the list runs under it. Colours follow light and dark.
 *
 * The screen's scroll view needs `contentInsetAdjustmentBehavior="automatic"` (and to come first in
 * the screen) for the title to collapse with it.
 */
export function useLargeTitleOptions(): NativeStackNavigationOptions {
  const t = useTheme();
  return useMemo<NativeStackNavigationOptions>(
    () => ({
      headerLargeTitleEnabled: true,
      headerTransparent: true,
      // Before iOS 26 only: there the scroll edge effect doesn't exist, and the two would overlap after it.
      headerBlurEffect: LIQUID_GLASS ? undefined : t.scheme === 'dark' ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight',
      // Clear while the large title shows, as iOS draws it.
      headerLargeStyle: { backgroundColor: 'transparent' },
      headerLargeTitleShadowVisible: false,
      headerTintColor: t.c.accentText,
      headerTitleStyle: { color: t.c.text },
      headerLargeTitleStyle: { color: t.c.text },
      headerBackButtonDisplayMode: 'minimal',
      contentStyle: { backgroundColor: t.c.bg },
    }),
    [t.scheme, t.c],
  );
}

/**
 * A tab's own native stack, with its one screen under the native large-title bar. The title is the
 * tab's. Anything pushed onto it later gets the system's back button and edge swipe for free.
 */
export function tabStack(name: string, title: string, Screen: React.ComponentType<object>, options?: NativeStackNavigationOptions) {
  function TabStackScreen() {
    const screenOptions = useLargeTitleOptions();
    return (
      <Stack.Navigator screenOptions={screenOptions}>
        <Stack.Screen name={`${name}Root`} component={Screen} options={{ title, ...options }} />
      </Stack.Navigator>
    );
  }
  TabStackScreen.displayName = `${name}Stack`;
  return TabStackScreen;
}
