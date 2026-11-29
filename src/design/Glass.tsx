import { isLiquidGlassSupported, LiquidGlassView } from '@callstack/liquid-glass';
import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from './theme';

/**
 * A surface of the system's glass (iOS 26 Liquid Glass) in the app's light or dark, for controls that
 * float over content (the reader's player). Before iOS 26, the raised surface colour instead.
 */
export function Glass({ style, children, interactive }: { style?: StyleProp<ViewStyle>; children?: React.ReactNode; interactive?: boolean }) {
  // In the scheme of what it's over (a SchemeOverride round it says which).
  const t = useTheme();
  if (!isLiquidGlassSupported) return <View style={[{ backgroundColor: t.c.surface1, overflow: 'hidden' }, style]}>{children}</View>;
  return (
    <LiquidGlassView effect="regular" colorScheme={t.scheme} interactive={interactive} style={style}>
      {children}
    </LiquidGlassView>
  );
}
