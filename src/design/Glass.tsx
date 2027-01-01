import { isLiquidGlassSupported, LiquidGlassView } from '@callstack/liquid-glass';
import React, { createContext, useContext } from 'react';
import { Animated, Pressable, type StyleProp, type ViewStyle } from 'react-native';

import { haptic } from './haptics';

import { useTheme } from './theme';

/** How long glass takes to form or dissolve. */
export const GLASS_FORM_MS = 320;

/**
 * Controls on glass that come and go together, in place (the reader's bars). `shown` forms or
 * dissolves every Glass inside; `opacity` (0 to 1, native driver) fades what the glass holds. A
 * GlassButton fades its own content; anything else put in a Glass goes in a `GlassFade`.
 */
type Presence = { shown: boolean; opacity: Animated.Value | Animated.AnimatedInterpolation<number> };
const GlassPresenceContext = createContext<Presence | null>(null);
export const GlassPresence = GlassPresenceContext.Provider;

/** What a Glass holds, fading with the GlassPresence round it (inside the glass, never round it). */
export function GlassFade({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const presence = useContext(GlassPresenceContext);
  return <Animated.View style={[style, presence && { opacity: presence.opacity }]}>{children}</Animated.View>;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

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
  const presence = useContext(GlassPresenceContext);
  const on = shown && (presence?.shown ?? true);
  // No glass to lose before iOS 26: the plain surface fades as a whole.
  if (!isLiquidGlassSupported)
    return (
      <Animated.View style={[{ backgroundColor: tint ?? t.c.surface1, overflow: 'hidden', opacity: presence ? presence.opacity : shown ? 1 : 0 }, style]}>
        {children}
      </Animated.View>
    );
  return (
    <LiquidGlassView effect={on ? 'regular' : 'none'} animationDuration={GLASS_FORM_MS} colorScheme={t.scheme} interactive={interactive} tintColor={tint} style={style}>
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
  eager,
}: {
  onPress: () => void;
  /** Acts as the finger comes down, not as it lifts: the interactive glass's own response can cancel
   *  a press before it lifts, and a control that must never miss (the range test's skip) can't wait. */
  eager?: boolean;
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
  const presence = useContext(GlassPresenceContext);
  return (
    <Glass interactive={!disabled} tint={tint} style={style}>
      <AnimatedPressable
        disabled={disabled}
        accessibilityState={{ disabled }}
        onPress={eager ? undefined : onPress}
        onPressIn={eager ? onPress : undefined}
        onLongPress={
          onLongPress
            ? () => {
                haptic.light();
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
        style={[{ flexGrow: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' }, presence && { opacity: presence.opacity }]}
      >
        {children}
      </AnimatedPressable>
    </Glass>
  );
}
