import { isLiquidGlassSupported, LiquidGlassView } from '@callstack/liquid-glass';
import React from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { haptic } from './haptics';

import { useTheme } from './theme';

/** How long glass takes to form or dissolve. */
export const GLASS_FORM_MS = 320;

/**
 * A surface of the system's glass (iOS 26 Liquid Glass) in the app's light or dark, for controls that
 * float over content (the reader's player). Before iOS 26, the raised surface colour instead.
 */
export function Glass({
  style,
  children,
  interactive,
  tint,
  shown = true,
}: {
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
  interactive?: boolean;
  /** Glass tinted with this colour (a main action). */
  tint?: string;
  /** Off, the glass dissolves away; on again, it forms (the system's own animation, never a fade of
   *  the view: glass drawn below full opacity can come up without its glass). Mount it off, then turn
   *  it on, for glass that appears. */
  shown?: boolean;
}) {
  // In the scheme of what it's over (a SchemeOverride round it says which).
  const t = useTheme();
  if (!isLiquidGlassSupported) return <View style={[{ backgroundColor: tint ?? t.c.surface1, overflow: 'hidden', opacity: shown ? 1 : 0 }, style]}>{children}</View>;
  return (
    <LiquidGlassView effect={shown ? 'regular' : 'none'} animationDuration={GLASS_FORM_MS} colorScheme={t.scheme} interactive={interactive} tintColor={tint} style={style}>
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
  disabled,
  tint,
  onLongPress,
  longPressLabel,
}: {
  onPress: () => void;
  /** Holding it does something more; VoiceOver offers it as an action named `longPressLabel`. */
  onLongPress?: () => void;
  longPressLabel?: string;
  label: string;
  hint?: string;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  disabled?: boolean;
  tint?: string;
}) {
  return (
    <Glass interactive={!disabled} tint={tint} style={style}>
      <Pressable
        disabled={disabled}
        accessibilityState={{ disabled }}
        onPress={() => {
          haptic.select();
          onPress();
        }}
        onLongPress={
          onLongPress
            ? () => {
                haptic.medium();
                onLongPress();
              }
            : undefined
        }
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={hint}
        accessibilityActions={onLongPress ? [{ name: 'longpress', label: longPressLabel ?? label }] : undefined}
        onAccessibilityAction={onLongPress ? (e) => e.nativeEvent.actionName === 'longpress' && onLongPress() : undefined}
        // Grows to fill a glass of set size, but from its content's own height (not `flex: 1`, whose zero
        // basis let a glass sized by its content shrink to its minimum and its lines spill over the edges).
        style={{ flexGrow: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' }}
      >
        {children}
      </Pressable>
    </Glass>
  );
}
