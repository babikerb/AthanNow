import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, findNodeHandle, Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { Button } from '../../design/Button';
import { Card } from '../../design/Card';
import { Text } from '../../design/Text';
import { SchemeOverride, useTheme } from '../../design/theme';
import { motion, radius, space, TOUCH_TARGET } from '../../theme/theme';

export const RECITE_AI_TITLE = 'Recite to check yourself';
const RECITE_AI_LINE = 'Tap the mic to test this page or a range. It listens on your phone, and like any AI it can mishear a word, so check the mushaf when something looks off.';
/** The same note, under Reader settings. */
export const RECITE_AI_NOTE = 'Recitation is checked on your phone. It can mishear a word, so check the mushaf when something looks off.';

/** Where the mic is on screen: its centre and its width, in window points. */
export interface MicSpot {
  x: number;
  y: number;
  size: number;
}

/** The pointer under the card: half its base, and its height. */
const POINT = space.md;
const POINT_H = space.sm;
/** A popover's width, as the system's tips are, never wider than the screen allows. */
const MAX_WIDTH = space.giant * 5 - space.xl;
/** Air between the pointer's tip and the clear circle round the mic. */
const GAP = space.sm;
/** The clear circle is this much wider than the mic on each side (a 6 point wider circle). */
const RING = space.xxs + space.xxs / 2;
/** The card keeps this far from the screen's sides (near enough the edge for the pointer to reach a mic at the end of the row). */
const EDGE = space.sm;

/** Where the card goes for a mic at `spot`, in a screen `screen` big. It is anchored by its bottom
 *  (the pointer's tip a gap above the clear circle), so its height is its content's alone and never
 *  needs measuring: `bottom` is the distance from the screen's foot, `maxHeight` keeps it under the
 *  status bar (`topLimit`). */
export function placeTip(spot: MicSpot, screen: { width: number; height: number }, topLimit: number) {
  const hole = spot.size / 2 + RING;
  const width = Math.min(MAX_WIDTH, screen.width - 2 * EDGE);
  const left = Math.min(Math.max(spot.x - width / 2, EDGE), screen.width - EDGE - width);
  const tipY = spot.y - hole - GAP;
  const bottom = screen.height - tipY;
  const maxHeight = Math.max(0, tipY - topLimit);
  const tip = Math.min(Math.max(spot.x - left, radius.card + POINT), width - radius.card - POINT);
  return { hole, left, bottom, maxHeight, width, tip };
}

/**
 * Shown once, the first time the reader opens (after the page colour), as the system's tips are: the
 * reader dims, a clear circle is cut round the mic (the cutout alone marks it), and a small card above
 * it points at it, saying what the mic does and that it hears with AI. A tap anywhere, or Got it,
 * closes it the way it came. A new spot while it shows (the bars settling) moves it, without fading.
 */
export function ReciteSpotlight({ spot, ink, dark, onDone }: { spot: MicSpot | null; ink: string; dark: boolean; onDone: () => void }) {
  const app = useTheme();
  const win = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [shown, setShown] = useState<MicSpot | null>(null);
  // The modal's own frame in the window (the mic is measured in window points).
  const [frame, setFrame] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const fade = useRef(new Animated.Value(0)).current;
  const closing = useRef(false);
  const showing = useRef(false);
  const root = useRef<View>(null);
  const card = useRef<View>(null);
  // The app's scrim laid twice: dark enough for the clear circle to stand out. In the page's own ink
  // on a light page; on a dark page, whose ink is light, in the scrim's black.
  const soft = parseInt(app.c.scrim.slice(7, 9) || 'ff', 16) / 255;
  const strength = 1 - (1 - soft) * (1 - soft);
  const shade = dark ? app.c.scrimBase : ink;

  useEffect(() => {
    if (!spot) return;
    setShown(spot);
    if (showing.current && !closing.current) return;
    showing.current = true;
    closing.current = false;
    fade.setValue(0);
  }, [spot]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fades in once the modal's frame is known, so the card never shows where it shouldn't be.
  const ready = !!shown && !!frame;
  useEffect(() => {
    if (!ready || closing.current) return;
    Animated.timing(fade, { toValue: 1, duration: app.reduceMotion ? motion.duration.reducedFade : motion.duration.emphasis, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    const id = setTimeout(() => {
      const node = card.current && findNodeHandle(card.current);
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    }, motion.duration.emphasis);
    return () => clearTimeout(id);
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => {
    if (closing.current) return;
    closing.current = true;
    Animated.timing(fade, { toValue: 0, duration: app.reduceMotion ? motion.duration.reducedFade : motion.duration.standard, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() => {
      showing.current = false;
      setShown(null);
      onDone();
    });
  };

  if (!shown) return null;
  const screen = frame ?? { x: 0, y: 0, width: win.width, height: win.height };
  // The mic in the modal's own points.
  const local = { x: shown.x - screen.x, y: shown.y - screen.y, size: shown.size };
  const place = placeTip(local, screen, insets.top + space.sm);
  // The scrim: the screen with a circle cut from it, round the mic.
  const scrim = `M0 0H${screen.width}V${screen.height}H0Z M${local.x - place.hole} ${local.y} a${place.hole} ${place.hole} 0 1 0 ${place.hole * 2} 0 a${place.hole} ${place.hole} 0 1 0 ${-place.hole * 2} 0Z`;
  const rise = fade.interpolate({ inputRange: [0, 1], outputRange: [app.reduceMotion ? 0 : space.sm, 0] });

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={close}>
      <View
        ref={root}
        collapsable={false}
        style={StyleSheet.absoluteFill}
        onLayout={() =>
          root.current?.measureInWindow((x, y, width, height) => {
            if (width > 0 && height > 0) setFrame((f) => (f && f.x === x && f.y === y && f.width === width && f.height === height ? f : { x, y, width, height }));
          })
        }
      >
        <SchemeOverride scheme={dark ? 'dark' : 'light'}>
          <Popover
            scrim={scrim}
            shade={shade}
            strength={strength}
            fade={fade}
            rise={rise}
            frame={place}
            cardRef={card}
            onClose={close}
          />
        </SchemeOverride>
      </View>
    </Modal>
  );
}

function Popover({
  scrim,
  shade,
  strength,
  fade,
  rise,
  frame,
  cardRef,
  onClose,
}: {
  scrim: string;
  shade: string;
  strength: number;
  fade: Animated.Value;
  rise: Animated.AnimatedInterpolation<number>;
  frame: { left: number; bottom: number; maxHeight: number; width: number; tip: number };
  cardRef: React.RefObject<View | null>;
  onClose: () => void;
}) {
  // In the page's light or dark, so the card is light on a light page.
  const t = useTheme();
  return (
    <View accessibilityViewIsModal onAccessibilityEscape={onClose} style={StyleSheet.absoluteFill}>
      <Pressable onPress={onClose} accessible={false} style={StyleSheet.absoluteFill}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: fade }]}>
          <Svg style={StyleSheet.absoluteFill}>
            <Path d={scrim} fill={shade} fillOpacity={strength} fillRule="evenodd" />
          </Svg>
        </Animated.View>
      </Pressable>
      {/* Anchored by its bottom (the pointer's tip), so nothing above can stretch it: the card is its
          content's height, the pointer under it touching it. */}
      <Animated.View
        pointerEvents="box-none"
        style={{ position: 'absolute', left: frame.left, bottom: frame.bottom, width: frame.width, maxHeight: frame.maxHeight, opacity: fade, transform: [{ translateY: rise }] }}
      >
        <Card style={{ width: frame.width, paddingBottom: t.spacing.xs }}>
          <View ref={cardRef} accessible accessibilityLabel={`${RECITE_AI_TITLE}. ${RECITE_AI_LINE}`}>
            <Text variant="headline" maxFontSizeMultiplier={1.4}>
              {RECITE_AI_TITLE}
            </Text>
            <Text variant="subhead" color="textSecondary" maxFontSizeMultiplier={1.4} style={{ marginTop: t.spacing.xs }}>
              {RECITE_AI_LINE}
            </Text>
          </View>
          {/* A row exactly one touch target tall: the button can't lend the card any height of its own. */}
          <View style={{ height: TOUCH_TARGET, marginTop: t.spacing.xs, overflow: 'hidden', flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', marginRight: -t.spacing.lg }}>
            <Button label="Got it" variant="ghost" fit={false} onPress={onClose} style={{ alignSelf: 'center' }} />
          </View>
        </Card>
        {/* The pointer, its tip on the mic's centre. */}
        <Svg width={POINT * 2} height={POINT_H} style={{ marginLeft: frame.tip - POINT, marginTop: -StyleSheet.hairlineWidth }}>
          <Path d={`M0 0H${POINT * 2}L${POINT} ${POINT_H}Z`} fill={t.c.surface1} />
        </Svg>
      </Animated.View>
    </View>
  );
}
