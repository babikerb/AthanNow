import { createNativeStackNavigator, type NativeStackNavigationOptions } from '@react-navigation/native-stack';
import React, { useMemo } from 'react';

import { useTheme } from '../design/theme';

const Stack = createNativeStackNavigator();

/**
 * The stack's look for anything pushed onto it: the system's bar in the page's colours, no shadow.
 * The tab's own first screen has no native bar (see tabStack).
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
 * A tab's own native stack, its first screen drawing its own header (design/ScreenHeader): the title
 * fixed on the page's ground with a hairline once the list runs under it, the list below it.
 *
 * Build 122 had the native large-title bar here (transparent, collapsing on scroll). Inside the
 * SwiftUI tab view (react-native-bottom-tabs) the bar never picked up the list: the large title stayed
 * put over the rows, the rows ran up under the status bar with no bar behind them, and on iOS 26 a bar
 * colour can't be given with a large title (the title goes invisible). Not reliable without a device,
 * so the tab draws its own header again. Anything pushed later still gets the system's back button
 * and edge swipe.
 */
export function tabStack(name: string, title: string, Screen: React.ComponentType<object>, options?: NativeStackNavigationOptions) {
  function TabStackScreen() {
    const screenOptions = useStackOptions();
    return (
      <Stack.Navigator screenOptions={screenOptions}>
        <Stack.Screen name={`${name}Root`} component={Screen} options={{ title, headerShown: false, ...options }} />
      </Stack.Navigator>
    );
  }
  TabStackScreen.displayName = `${name}Stack`;
  return TabStackScreen;
}
