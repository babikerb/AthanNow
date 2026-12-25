import { requireNativeView } from 'expo';
import { requireOptionalNativeModule } from 'expo-modules-core';
import React from 'react';
import { View, type ViewProps } from 'react-native';

const available = !!requireOptionalNativeModule('TabBarScroll');
const Native: React.ComponentType<ViewProps> | null = available ? requireNativeView('TabBarScroll') : null;

/**
 * Holds a tab's scrolling content and tells the tab bar it's the tab's own, so the bar shrinks as it
 * scrolls (iOS 26). A plain view in a build without it.
 */
export function TabBarScroll(props: ViewProps) {
  if (!Native) return <View {...props} />;
  return <Native {...props} />;
}
