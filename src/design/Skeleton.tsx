import React, { createContext, useContext, useEffect, useRef } from 'react';
import { Animated, type DimensionValue, Easing, type StyleProp, View, type ViewStyle } from 'react-native';

import { radius, space } from '../theme/theme';
import { useTheme } from './theme';

/** One pulse shared by every bar inside a `SkeletonGroup`, so they breathe together. */
const Pulse = createContext<Animated.Value | null>(null);

function usePulse(): Animated.Value {
  const t = useTheme();
  const value = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (t.reduceMotion) {
      value.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(value, { toValue: 0.5, duration: 900, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(value, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [t.reduceMotion, value]);
  return value;
}

/**
 * Where content will be while it loads: its shape in quiet bars that pulse gently (still under
 * Reduce Motion). Wrap a screen's skeleton in one group so its bars pulse as one, and VoiceOver hears
 * a single "Loading".
 */
export function SkeletonGroup({ children, label = 'Loading', style }: { children: React.ReactNode; label?: string; style?: StyleProp<ViewStyle> }) {
  const pulse = usePulse();
  return (
    <Pulse.Provider value={pulse}>
      <Animated.View accessible accessibilityRole="progressbar" accessibilityLabel={label} style={[style, { opacity: pulse }]}>
        {children}
      </Animated.View>
    </Pulse.Provider>
  );
}

/**
 * A skeleton bar. `on` is the surface it sits on (a card is surface1, so its bars are a step
 * darker); a bar outside a group pulses by itself.
 */
export function Skeleton({
  width = '100%',
  height = space.md,
  round,
  on = 'bg',
  style,
}: {
  width?: DimensionValue;
  height?: number;
  /** A circle or capsule (`radius.pill`) rather than the small corner. */
  round?: boolean;
  on?: 'bg' | 'surface1' | 'surface2' | 'sky';
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const shared = useContext(Pulse);
  const fill = on === 'sky' ? t.c.skyFill : on === 'surface2' ? t.c.surface3 : t.c.surface2;
  const bar = <View style={[{ width, height, borderRadius: round ? radius.pill : radius.xs, borderCurve: 'continuous', backgroundColor: fill }, style]} />;
  if (shared) return bar;
  return <Solo>{bar}</Solo>;
}

function Solo({ children }: { children: React.ReactNode }) {
  const pulse = usePulse();
  return (
    <Animated.View accessible accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ opacity: pulse }}>
      {children}
    </Animated.View>
  );
}

/** A paragraph's worth of skeleton lines, the last one shorter. */
export function SkeletonLines({ lines = 3, height = space.md, gap = space.sm, on, align = 'left' }: { lines?: number; height?: number; gap?: number; on?: 'bg' | 'surface1' | 'surface2' | 'sky'; align?: 'left' | 'right' }) {
  return (
    <View style={{ gap, alignItems: align === 'right' ? 'flex-end' : 'flex-start' }}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} on={on} height={height} width={i === lines - 1 && lines > 1 ? '60%' : '100%'} />
      ))}
    </View>
  );
}
