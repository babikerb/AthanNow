import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, findNodeHandle, Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { Button } from '../../design/Button';
import { Card } from '../../design/Card';
import { Text } from '../../design/Text';
import { SchemeOverride, useTheme } from '../../design/theme';
import { motion, radius, space } from '../../theme/theme';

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
const GAP = space.xs;
/** The card keeps this far from the screen's sides (near enough the edge for the pointer to reach a mic at the end of the row). */
const EDGE = space.sm;

/** Where the card goes for a mic at `spot`, in a screen `screen` big: it hugs its content (`cardH`
 *  tall), sits above the circle with its pointer on the mic's centre, and keeps inside the screen. */
export function placeTip(spot: MicSpot, screen: { width: number; height: number }, cardH: number, topLimit: number) {
  const hole = spot.size / 2 + space.sm;
  const width = Math.min(MAX_WIDTH, screen.width - 2 * EDGE);
  const left = Math.min(Math.max(spot.x - width / 2, EDGE), screen.width - EDGE - width);
  const top = Math.max(topLimit, spot.y - hole - GAP - POINT_H - cardH);
  const tip = Math.min(Math.max(spot.x - left, radius.card + POINT), width - radius.card - POINT);
  return { hole, left, top, width, tip };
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
  // The modal's own frame in the window (the mic is measured in window points), and the card's height.
  const [frame, setFrame] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [cardH, setCardH] = useState(0);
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

  // Fades in once the card is measured and placed, so it never shows where it shouldn't be.
  const ready = !!shown && cardH > 0 && !!frame;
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
      setCardH(0);
      onDone();
    });
  };

  if (!shown) return null;
  const screen = frame ?? { x: 0, y: 0, width: win.width, height: win.height };
  // The mic in the modal's own points.
  const local = { x: shown.x - screen.x, y: shown.y - screen.y, size: shown.size };
  const place = placeTip(local, screen, cardH, insets.top + space.sm);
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
            onCardHeight={(h) => setCardH((prev) => (Math.abs(prev - h) < 0.5 ? prev : h))}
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
  onCardHeight,
  onClose,
}: {
  scrim: string;
  shade: string;
  strength: number;
  fade: Animated.Value;
  rise: Animated.AnimatedInterpolation<number>;
  frame: { left: number; top: number; width: number; tip: number };
  cardRef: React.RefObject<View | null>;
  onCardHeight: (h: number) => void;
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
      {/* Placed by its top, its height its content's alone: the card, then the pointer under it. */}
      <Animated.View pointerEvents="box-none" style={{ position: 'absolute', left: frame.left, top: frame.top, width: frame.width, opacity: fade, transform: [{ translateY: rise }] }}>
        <Card
          onLayout={(e) => onCardHeight(e.nativeEvent.layout.height)}
          style={{ width: frame.width, flexGrow: 0, flexShrink: 0, alignSelf: 'flex-start', paddingBottom: t.spacing.xs }}
        >
          <View ref={cardRef} accessible accessibilityLabel={`${RECITE_AI_TITLE}. ${RECITE_AI_LINE}`}>
            <Text variant="headline" maxFontSizeMultiplier={1.4}>
              {RECITE_AI_TITLE}
            </Text>
            <Text variant="subhead" color="textSecondary" maxFontSizeMultiplier={1.4} style={{ marginTop: t.spacing.xs }}>
              {RECITE_AI_LINE}
            </Text>
          </View>
          <Button label="Got it" variant="ghost" onPress={onClose} style={{ alignSelf: 'flex-end', marginRight: -t.spacing.lg }} />
        </Card>
        {/* The pointer, its tip on the mic's centre. */}
        <Svg width={POINT * 2} height={POINT_H} style={{ marginLeft: frame.tip - POINT, marginTop: -StyleSheet.hairlineWidth }}>
          <Path d={`M0 0H${POINT * 2}L${POINT} ${POINT_H}Z`} fill={t.c.surface1} />
        </Svg>
      </Animated.View>
    </View>
  );
}
