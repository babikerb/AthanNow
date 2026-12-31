import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, findNodeHandle, Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { Button } from '../../design/Button';
import { Card } from '../../design/Card';
import { haptic } from '../../design/haptics';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { motion, radius, space } from '../../theme/theme';

export const RECITE_AI_TITLE = 'Test this page or a range';
/** Said once in the spotlight on the mic, and again under Reader settings. */
export const RECITE_AI_NOTE = 'Test this page and Test a range listen with on-device AI, which can make mistakes. Check with the mushaf when in doubt.';
const RECITE_AI_LINE = 'They listen with on-device AI, which can make mistakes. Check with the mushaf when in doubt.';

/** Where the mic is on screen: its centre and its width, in window points. */
export interface MicSpot {
  x: number;
  y: number;
  size: number;
}

// The hole opens from a little inside its final size: the scrim is scaled with it, so it is drawn
// large enough to still cover the screen at that scale.
const START = 0.6;
const NOTCH = space.md;

/**
 * Shown once, the first time the reader opens (after the page colour): the reader dims in its own
 * ink, a clear circle opens around the mic, and a card beside it says the tests hear with AI.
 * A tap anywhere, or Got it, closes it the way it came.
 */
export function ReciteSpotlight({ spot, ink, onDone }: { spot: MicSpot | null; ink: string; onDone: () => void }) {
  const t = useTheme();
  const win = useWindowDimensions();
  const [shown, setShown] = useState<MicSpot | null>(null);
  const fade = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(START)).current;
  const closing = useRef(false);
  const button = useRef<View>(null);
  // As soft as the app's own scrim, in the page's ink rather than black.
  const soft = parseInt(t.c.scrim.slice(7, 9) || 'ff', 16) / 255;

  useEffect(() => {
    if (!spot) return;
    closing.current = false;
    setShown(spot);
    fade.setValue(0);
    scale.setValue(t.reduceMotion ? 1 : START);
    haptic.light();
    Animated.parallel([
      Animated.timing(fade, { toValue: 1, duration: t.reduceMotion ? motion.duration.reducedFade : motion.duration.emphasis, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ...(t.reduceMotion ? [] : [Animated.spring(scale, { toValue: 1, ...motion.spring.gentle, useNativeDriver: true })]),
    ]).start();
    const id = setTimeout(() => {
      const node = button.current && findNodeHandle(button.current);
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    }, motion.duration.emphasis);
    return () => clearTimeout(id);
  }, [spot]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => {
    if (closing.current) return;
    closing.current = true;
    Animated.parallel([
      Animated.timing(fade, { toValue: 0, duration: t.reduceMotion ? motion.duration.reducedFade : motion.duration.standard, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
      ...(t.reduceMotion ? [] : [Animated.timing(scale, { toValue: START, duration: motion.duration.standard, easing: Easing.in(Easing.cubic), useNativeDriver: true })]),
    ]).start(() => {
      setShown(null);
      onDone();
    });
  };

  if (!shown) return null;
  const hole = shown.size / 2 + space.sm;
  const outer = Math.hypot(win.width, win.height) / START;
  const card = win.height - (shown.y - hole) + space.md;
  const rise = fade.interpolate({ inputRange: [0, 1], outputRange: [t.reduceMotion ? 0 : space.sm, 0] });

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={close}>
      <View accessibilityViewIsModal style={StyleSheet.absoluteFill}>
        <Pressable onPress={close} accessible={false} style={StyleSheet.absoluteFill}>
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: fade }]}>
            {/* The scrim is the ring around a clear circle, scaled about the mic. */}
            <Animated.View
              style={{
                position: 'absolute',
                left: shown.x - outer,
                top: shown.y - outer,
                width: outer * 2,
                height: outer * 2,
                borderRadius: radius.pill,
                borderWidth: outer - hole,
                borderColor: ink,
                opacity: soft,
                transform: [{ scale }],
              }}
            />
          </Animated.View>
        </Pressable>
        <Animated.View pointerEvents="box-none" style={{ position: 'absolute', left: space.lg, right: space.lg, bottom: card, opacity: fade, transform: [{ translateY: rise }] }}>
          {/* The notch toward the mic, under the card's edge. */}
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              bottom: -NOTCH / 2,
              left: Math.min(Math.max(shown.x - space.lg - NOTCH / 2, t.radii.card), win.width - 2 * space.lg - t.radii.card - NOTCH),
              width: NOTCH,
              height: NOTCH,
              backgroundColor: t.c.surface1,
              transform: [{ rotate: '45deg' }],
            }}
          />
          <Card feature>
            <View accessible accessibilityLabel={`${RECITE_AI_TITLE}. ${RECITE_AI_LINE}`}>
              <Text variant="title2" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.4}>
                {RECITE_AI_TITLE}
              </Text>
              <Text variant="body" color="textSecondary" style={{ marginTop: t.spacing.xs }}>
                {RECITE_AI_LINE}
              </Text>
            </View>
            <View ref={button} collapsable={false} accessible accessibilityRole="button" accessibilityLabel="Got it" accessibilityHint={RECITE_AI_NOTE} onAccessibilityTap={close} style={{ marginTop: t.spacing.lg }}>
              <Button label="Got it" fullWidth onPress={close} />
            </View>
          </Card>
        </Animated.View>
      </View>
    </Modal>
  );
}
