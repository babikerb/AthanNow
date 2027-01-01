import { createNativeStackNavigator, type NativeStackNavigationOptions } from '@react-navigation/native-stack';
import React, { useMemo } from 'react';
import { Platform } from 'react-native';
import { TabBarScroll } from 'tab-bar-scroll';

import { NATIVE_LARGE_TITLES } from '../config/features';
import { useTheme } from '../design/theme';
import { fade } from '../theme/theme';

export { NATIVE_LARGE_TITLES };

/**
 * The room after the last row of a list under the native bar. With contentInsetAdjustmentBehavior
 * "automatic" the system already insets the list by the tab bar (its safe area), so adding the tab
 * bar's clearance as well doubled the gap. Only the fade's depth is added: the list ends just above
 * the bar, its last row clear of the ScrollFade.
 */
export const LARGE_TITLE_LIST_END = fade.edge;

const Stack = createNativeStackNavigator();

/** iOS 26 and later: the bars are Liquid Glass, and the list runs under them with the system's scroll edge effect. */
const LIQUID_GLASS = Platform.OS === 'ios' && parseInt(String(Platform.Version), 10) >= 26;

/**
 * The stack's look for anything pushed onto it: the system's bar in the page's colours, no shadow.
 */
function useStackOptions(): NativeStackNavigationOptions {
  const t = useTheme();
  return useMemo<NativeStackNavigationOptions>(
    () => ({
      headerShadowVisible: false,
      headerStyle: { backgroundColor: t.c.bg },
      headerTintColor: t.c.accentText,
      headerTitleStyle: { color: t.c.text },
      headerBackButtonDisplayMode: 'minimal',
      contentStyle: { backgroundColor: t.c.bg },
    }),
    [t.c],
  );
}

/**
 * The tab's first screen under the system's large title (NATIVE_LARGE_TITLES), as the Settings app:
 * the title on the page's ground, collapsing into the bar as the list scrolls.
 *
 * - Translucent (the content runs under the bar) with no bar colour: a colour with a large title
 *   makes the title invisible on iOS 26, and the stack makes a large-title bar translucent anyway.
 * - iOS 26: no blur, the system's scroll edge effect under the glass (the two overlap if both are set).
 *   Before 26: the system's bar material once the list runs under it, clear while the large title shows.
 * - The screen's list must link to the bar: LargeTitleScroll round a ScrollView with
 *   contentInsetAdjustmentBehavior="automatic" and no top padding of its own (the system insets it).
 */
function useLargeTitleOptions(): NativeStackNavigationOptions {
  const t = useTheme();
  return useMemo<NativeStackNavigationOptions>(
    () => ({
      headerShown: true,
      headerLargeTitleEnabled: true,
      headerTransparent: true,
      headerStyle: undefined,
      headerBlurEffect: LIQUID_GLASS ? undefined : t.scheme === 'dark' ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight',
      headerLargeStyle: { backgroundColor: 'transparent' },
      headerLargeTitleShadowVisible: false,
      // The hairline under the collapsed bar, as the system draws it (before iOS 26; none on glass).
      headerShadowVisible: true,
      headerTintColor: t.c.accentText,
      headerTitleStyle: { color: t.c.text },
      headerLargeTitleStyle: { color: t.c.text },
    }),
    [t.scheme, t.c],
  );
}

/**
 * Round a screen's one ScrollView under the native large title: tells the navigation bar that this is
 * the list it follows (the large title collapses, the scroll edge effect tracks it). UIKit can't find
 * it on its own through react-native-bottom-tabs' SwiftUI wrapper, which is why build 122's title
 * stayed put. Nothing at all when NATIVE_LARGE_TITLES is off. Keep the ScrollView its first child.
 */
export function LargeTitleScroll({ children }: { children: React.ReactNode }) {
  if (!NATIVE_LARGE_TITLES) return <>{children}</>;
  return (
    <TabBarScroll navigationBar collapsable={false} style={{ flex: 1 }}>
      {children}
    </TabBarScroll>
  );
}

/**
 * A tab's own native stack. With NATIVE_LARGE_TITLES its first screen has the system's large-title
 * bar (useLargeTitleOptions); without it the bar is hidden and the screen draws its own header
 * (design/ScreenHeader: the title fixed on the page's ground, a hairline once the list runs under it).
 * Anything pushed later gets the system's back button and edge swipe.
 */
export function tabStack(name: string, title: string, Screen: React.ComponentType<object>, options?: NativeStackNavigationOptions) {
  function TabStackScreen() {
    const screenOptions = useStackOptions();
    const largeTitle = useLargeTitleOptions();
    const root = NATIVE_LARGE_TITLES ? largeTitle : { headerShown: false };
    return (
      <Stack.Navigator screenOptions={screenOptions}>
        <Stack.Screen name={`${name}Root`} component={Screen} options={{ title, ...root, ...options }} />
      </Stack.Navigator>
    );
  }
  TabStackScreen.displayName = `${name}Stack`;
  return TabStackScreen;
}
