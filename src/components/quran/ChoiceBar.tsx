import { SymbolView, type SFSymbol } from 'expo-symbols';
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';

import { Glass, GLASS_FORM_MS, GlassFade } from '../../design/Glass';
import { haptic } from '../../design/haptics';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { control, radius, space } from '../../theme/theme';

/** The round button's size. */
const SIZE = control.roundLarge;
/** How far the choices reach into the close button's own margin, so the gap beside its cross looks the
 *  same as the others. */
const TUCK = space.md;
/** Choices with less room than this are set a size smaller, so their words stay whole. */
const ROOMY = 280;

/**
 * A round button in the reader's row that opens out (the mic, the bookmark). A tap and its glass
 * stretches along the row to offer its choices, each in words; its symbol turns to a close, and it
 * draws back into the round button. Only the glass's width moves (it is laid out, never scaled or
 * faded, which can lose the system's glass): the choices stay where they are and are uncovered.
 *
 * It takes a round button's room at its end of the row and stands over the rest of it while open.
 */
export function ChoiceBar({
  side,
  icon,
  iconColor,
  label,
  hint,
  open,
  onOpenChange,
  opened,
  width,
  tint,
  ink,
  choices,
}: {
  /** The end of the row it sits at; it opens towards the other. */
  side: 'left' | 'right';
  icon: SFSymbol;
  /** The symbol's colour, when not the ink. */
  iconColor?: string;
  /** Read by VoiceOver. */
  label: string;
  hint: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 0 closed, 1 open, on the native driver: what's in the glass, and the row it stands over, fade by it. */
  opened: Animated.Value;
  /** The row's width, the bar's when open. */
  width: number;
  tint?: string;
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
  const end = side === 'right' ? { right: 0 } : { left: 0 };
  const glyph = (name: SFSymbol, color: string, opacity: Animated.Value | Animated.AnimatedInterpolation<number>) => (
    <Animated.View style={[StyleSheet.absoluteFill, styles.center, { opacity }]}>
      <SymbolView name={name} size={18} weight="semibold" tintColor={color} style={styles.glyph} />
    </Animated.View>
  );

  return (
    <View pointerEvents="box-none" style={[styles.slot, { zIndex: open ? 1 : 0 }]}>
      <Animated.View style={[styles.bar, end, { width: stretch.interpolate({ inputRange: [0, 1], outputRange: [SIZE, width] }) }]}>
        <Glass interactive tint={tint} style={styles.glass}>
          <GlassFade style={StyleSheet.absoluteFill}>
            <Animated.View
              pointerEvents={open ? 'auto' : 'none'}
              accessibilityElementsHidden={!open}
              importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
              style={[styles.choices, side === 'right' ? { right: SIZE - TUCK } : { left: SIZE - TUCK }, { width: width - SIZE + TUCK, opacity: opened }]}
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
                    <Text variant={width - SIZE < ROOMY ? 'footnote' : 'subhead'} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.3} style={{ color: ink, fontWeight: '600' }}>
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
              accessibilityLabel={open ? 'Close' : label}
              accessibilityHint={open ? undefined : hint}
              accessibilityState={{ expanded: open }}
              style={[styles.button, end]}
            >
              {glyph(icon, iconColor ?? ink, closed)}
              {glyph('xmark', ink, opened)}
            </Pressable>
          </GlassFade>
        </Glass>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  slot: { width: SIZE, height: SIZE },
  bar: { position: 'absolute', top: 0, height: SIZE },
  glass: { flex: 1, borderRadius: radius.pill, overflow: 'hidden' },
  center: { alignItems: 'center', justifyContent: 'center' },
  glyph: { width: space.xxl, height: space.xxl },
  choices: { position: 'absolute', top: 0, bottom: 0, flexDirection: 'row', alignItems: 'center' },
  // Each as wide as its words need, the room left over shared evenly round them.
  choice: { flexGrow: 1, flexShrink: 1, height: SIZE, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.sm },
  divider: { width: StyleSheet.hairlineWidth, height: space.xl, opacity: 0.5 },
  button: { position: 'absolute', top: 0, width: SIZE, height: SIZE },
});
