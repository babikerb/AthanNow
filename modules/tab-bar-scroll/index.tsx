import { requireNativeView } from 'expo';
import { requireOptionalNativeModule } from 'expo-modules-core';
import React from 'react';
import { View, type ViewProps } from 'react-native';

const available = !!requireOptionalNativeModule('TabBarScroll');
export type TabBarScrollProps = ViewProps & {
  /**
   * Link the scroll view to the native stack's navigation bar (its top edge) instead of the tab bar,
   * so the large title collapses and the scroll edge effect follows it. The scroll view must be inside.
   */
  navigationBar?: boolean;
};

const Native: React.ComponentType<TabBarScrollProps> | null = available ? requireNativeView('TabBarScroll') : null;

/**
 * Holds a tab's scrolling content and tells the tab bar it's the tab's own, so the bar shrinks as it
 * scrolls (iOS 26); with `navigationBar`, tells the navigation bar instead. A plain view in a build
 * without it.
 */
export function TabBarScroll({ navigationBar, ...props }: TabBarScrollProps) {
  if (!Native) return <View {...props} />;
  return <Native {...props} navigationBar={navigationBar} />;
}
