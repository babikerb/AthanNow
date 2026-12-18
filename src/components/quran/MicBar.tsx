import { SymbolView, type SFSymbol } from 'expo-symbols';
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';

import { Glass, GLASS_FORM_MS, GlassFade } from '../../design/Glass';
import { haptic } from '../../design/haptics';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { radius, space } from '../../theme/theme';

/** The round button's size, as the bookmark's across from it. */
const SIZE = 52;

/**
 * The reader's mic. A tap and its red glass stretches along the row to offer its choices, each in
 * words; the mic turns to a close, and it draws back into the round button. Only the glass's width
 * moves (it is laid out, never scaled or faded, which can lose the system's glass): the choices stay
 * where they are and are uncovered.
 *
 * It takes a round button's room in the row and stands over the rest of it while open.
 */
export function MicBar({
  open,
  onOpenChange,
  opened,
  width,
  tint,
  ink,
  choices,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 0 closed, 1 open, on the native driver: what's in the glass, and the row it stands over, fade by it. */
  opened: Animated.Value;
  /** The row's width, the bar's when open. */
  width: number;
  tint: string;
  ink: string;
  choices: { label: string; hint: string; onPress: () => void }[];
}) {
  const t = useTheme();
  const stretch = useRef(new Animated.Value(open ? 1 : 0)).current;
  useEffect(() => {
    const how = { toValue: open ? 1 : 0, duration: t.reduceMotion ? 0 : GLASS_FORM_MS, easing: Easing.out(Easing.cubic) };
    const move = Animated.parallel([
      Animated.timing(stretch, { ...how, useNativeDriver: false }),
      Animated.timing(opened, { ...how, useNativeDriver: true }),
    ]);
    move.start();
    return () => move.stop();
  }, [open, stretch, opened, t.reduceMotion]);

  // Gone mid-way (reciting starts at once on a choice): the row beside it isn't left faded.
  useEffect(() => () => opened.setValue(0), [opened]);

  const closed = opened.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  const glyph = (name: SFSymbol, opacity: Animated.Value | Animated.AnimatedInterpolation<number>) => (
    <Animated.View style={[StyleSheet.absoluteFill, styles.center, { opacity }]}>
      <SymbolView name={name} size={18} weight="semibold" tintColor={ink} style={styles.glyph} />
    </Animated.View>
  );

  return (
    <View pointerEvents="box-none" style={styles.slot}>
      <Animated.View style={[styles.bar, { width: stretch.interpolate({ inputRange: [0, 1], outputRange: [SIZE, width] }) }]}>
        <Glass interactive tint={tint} style={styles.glass}>
          <GlassFade style={StyleSheet.absoluteFill}>
            <Animated.View
              pointerEvents={open ? 'auto' : 'none'}
              accessibilityElementsHidden={!open}
              importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
              style={[styles.choices, { width: width - SIZE, opacity: opened }]}
            >
              {choices.map((c, i) => (
                <React.Fragment key={c.label}>
                  {i > 0 ? <View style={[styles.divider, { backgroundColor: ink }]} /> : null}
                  <Pressable
                    onPress={() => {
                      onOpenChange(false);
                      c.onPress();
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={c.label}
                    accessibilityHint={c.hint}
                    style={({ pressed }) => [styles.choice, { opacity: pressed ? 0.6 : 1 }]}
                  >
                    <Text variant="subhead" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.3} style={{ color: ink, fontWeight: '600' }}>
                      {c.label}
                    </Text>
                  </Pressable>
                </React.Fragment>
              ))}
            </Animated.View>
            <Pressable
              onPress={() => {
                haptic.select();
                onOpenChange(!open);
              }}
              accessibilityRole="button"
              accessibilityLabel={open ? 'Close' : 'Recite'}
              accessibilityHint={open ? undefined : 'Test yourself on this page or a range'}
              accessibilityState={{ expanded: open }}
              style={styles.button}
            >
              {glyph('mic.fill', closed)}
              {glyph('xmark', opened)}
            </Pressable>
          </GlassFade>
        </Glass>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  slot: { width: SIZE, height: SIZE },
  // Held at the right, where the mic is: it stretches to the left.
  bar: { position: 'absolute', right: 0, top: 0, height: SIZE },
  glass: { flex: 1, borderRadius: radius.pill, overflow: 'hidden' },
  center: { alignItems: 'center', justifyContent: 'center' },
  glyph: { width: space.xxl, height: space.xxl },
  choices: { position: 'absolute', right: SIZE, top: 0, bottom: 0, flexDirection: 'row', alignItems: 'center' },
  choice: { flex: 1, height: SIZE, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.sm },
  divider: { width: StyleSheet.hairlineWidth, height: space.xl, opacity: 0.5 },
  button: { position: 'absolute', right: 0, top: 0, width: SIZE, height: SIZE },
});
