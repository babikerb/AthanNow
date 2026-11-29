import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../design/theme';

/**
 * A page pushed over a tab's own screen, as the Quran reader is over the Quran tab: it slides in from
 * the right, and goes back with its back button or a swipe in from the left edge. It is only mounted
 * while it shows, so it opens fresh each time.
 */
export function PushedPage({ open, onClose, children }: { open: boolean; onClose: () => void; children: React.ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  // 0 is in place, 1 is off to the right.
  const push = useRef(new Animated.Value(1)).current;
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) {
      setMounted(true);
      push.setValue(1);
      Animated.timing(push, { toValue: 0, duration: t.reduceMotion ? 0 : 340, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    } else if (mounted) {
      Animated.timing(push, { toValue: 1, duration: t.reduceMotion ? 0 : 260, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() => setMounted(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const edge = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_e, g) => g.dx > 4,
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_e, g) => push.setValue(Math.max(0, Math.min(1, g.dx / width))),
        onPanResponderRelease: (_e, g) => {
          if (g.dx > width * 0.33 || g.vx > 0.6) onClose();
          else Animated.spring(push, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
        },
      }),
    [push, width, onClose],
  );

  if (!mounted) return null;
  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: t.c.bg, transform: [{ translateX: push.interpolate({ inputRange: [0, 1], outputRange: [0, width] }) }] },
      ]}
    >
      {children}
      {/* The left edge: swipe in to go back. */}
      <View style={{ position: 'absolute', left: 0, top: insets.top + 56, bottom: 0, width: 22 }} {...edge.panHandlers} />
    </Animated.View>
  );
}
