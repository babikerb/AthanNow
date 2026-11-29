import { isLiquidGlassSupported, LiquidGlassView } from '@callstack/liquid-glass';
import React from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { haptic } from './haptics';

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

/**
 * A button of glass: the glass outermost (nothing that scales or moves wraps it, which can stop the
 * system drawing its glass), the touch area filling it, the glass's own response on press.
 */
export function GlassButton({
  onPress,
  label,
  hint,
  style,
  children,
}: {
  onPress: () => void;
  label: string;
  hint?: string;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  return (
    <Glass interactive style={style}>
      <Pressable
        onPress={() => {
          haptic.select();
          onPress();
        }}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={hint}
        style={{ flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' }}
      >
        {children}
      </Pressable>
    </Glass>
  );
}
