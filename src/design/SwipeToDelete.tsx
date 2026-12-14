import { SymbolView } from 'expo-symbols';
import React, { useRef } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, View } from 'react-native';
import { haptic } from './haptics';
import { Text } from './Text';
import { useTheme } from './theme';
import { space, TOUCH_TARGET } from '../theme/theme';

// How far the row opens to show Delete, and how far a swipe must go to delete on release, as in
// Reminders and Mail: a short swipe opens it, a long one deletes it outright.
const OPEN = 88;
const FULL = 0.55;

/**
 * A list row that swipes left to delete, the iOS way: a short swipe leaves Delete showing (tap it, or
 * tap the row to close), a long swipe deletes with a tick as it passes the point of no return. VoiceOver
 * gets the same as a custom action.
 */
export function SwipeToDelete({ onDelete, label = 'Delete', children }: { onDelete: () => void; label?: string; children: React.ReactNode }) {
  const t = useTheme();
  const x = useRef(new Animated.Value(0)).current;
  const width = useRef(0);
  const start = useRef(0);
  const open = useRef(false);
  const armed = useRef(false);

  const settle = (to: number) => {
    open.current = to !== 0;
    Animated.spring(x, { toValue: to, useNativeDriver: true, bounciness: 0, speed: 20 }).start();
  };
  const remove = () => {
    haptic.light();
    Animated.timing(x, { toValue: -width.current, duration: 180, useNativeDriver: true }).start(() => {
      onDelete();
      x.setValue(0);
      open.current = false;
    });
  };

  const pan = useRef(
    PanResponder.create({
      // Only a sideways drag: scrolling the list stays the list's.
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5 && (g.dx < 0 || open.current),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        x.stopAnimation((v) => (start.current = v));
        armed.current = false;
      },
      onPanResponderMove: (_, g) => {
        const v = Math.min(0, start.current + g.dx);
        x.setValue(v);
        const past = -v > width.current * FULL;
        if (past !== armed.current) {
          armed.current = past;
          haptic.select();
        }
      },
      onPanResponderRelease: (_, g) => {
        const v = Math.min(0, start.current + g.dx);
        if (-v > width.current * FULL) remove();
        else settle(-v > OPEN / 2 || g.vx < -0.5 ? -OPEN : 0);
      },
      onPanResponderTerminate: () => settle(0),
    }),
  ).current;

  // Delete grows with the swipe from the right edge.
  const reveal = x.interpolate({ inputRange: [-1000, 0], outputRange: [1000, 0], extrapolate: 'clamp' });

  return (
    <View
      onLayout={(e) => (width.current = e.nativeEvent.layout.width)}
      style={{ overflow: 'hidden' }}
      accessibilityActions={[{ name: 'delete', label }]}
      onAccessibilityAction={(e) => e.nativeEvent.actionName === 'delete' && onDelete()}
    >
      <Animated.View style={[StyleSheet.absoluteFill, { left: undefined, width: reveal, backgroundColor: t.c.danger }]}>
        <Pressable onPress={remove} accessibilityRole="button" accessibilityLabel={label} style={{ flex: 1, minWidth: OPEN, minHeight: TOUCH_TARGET, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', paddingLeft: space.lg, gap: space.xs }}>
          <SymbolView name="trash" size={15} weight="semibold" tintColor={t.c.onDanger} style={{ width: space.lg, height: space.lg }} />
          <Text variant="subhead" style={{ color: t.c.onDanger, fontWeight: '600' }} numberOfLines={1}>
            {label}
          </Text>
        </Pressable>
      </Animated.View>
      <Animated.View {...pan.panHandlers} style={{ transform: [{ translateX: x }], backgroundColor: t.c.surface1 }}>
        {children}
        {/* While open, a tap on the row closes it rather than opening it. */}
        <OpenShield x={x} onPress={() => settle(0)} />
      </Animated.View>
    </View>
  );
}

function OpenShield({ x, onPress }: { x: Animated.Value; onPress: () => void }) {
  const [shown, setShown] = React.useState(false);
  React.useEffect(() => {
    const id = x.addListener(({ value }) => setShown(value < -4));
    return () => x.removeListener(id);
  }, [x]);
  if (!shown) return null;
  return <Pressable style={StyleSheet.absoluteFill} onPress={onPress} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />;
}
