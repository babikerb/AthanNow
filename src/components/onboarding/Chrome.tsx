import { SymbolView } from 'expo-symbols';
import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';
import type { SFSymbol } from 'sf-symbols-typescript';

import { IconTarget } from '../../design/IconButton';
import { PressableScale } from '../../design/PressableScale';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { radius, space, TOUCH_TARGET, type as typeScale } from '../../theme/theme';

// The bar's fill moving on: a little firmer than the words' own spring.
const BAR_SPRING = { damping: 24, stiffness: 180, mass: 1 };
// Symbol sizes, from the type scale: the back chevron and the radio, then the check beside a row's own control.
const GLYPH = typeScale.scale.title3.size;
const CHECK = typeScale.scale.headline.size;

/**
 * The thin bar of how far along: a 2 point track in the sky's tone, filled in its text tone. It
 * fills from nothing when it first appears, and springs on as each step leaves (at once under
 * Reduce Motion).
 */
export function ProgressBar({ step, total, track, fill }: { step: number; total: number; track: string; fill: string }) {
  const t = useTheme();
  const v = useRef(new Animated.Value(t.reduceMotion ? step / total : 0)).current;
  useEffect(() => {
    if (t.reduceMotion) {
      v.setValue(step / total);
      return;
    }
    const run = Animated.spring(v, { toValue: step / total, ...BAR_SPRING, useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [step, total, v, t.reduceMotion]);
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`Step ${step} of ${total}`}
      accessibilityValue={{ min: 0, max: total, now: step }}
      style={[styles.track, { backgroundColor: track }]}
    >
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: fill, transformOrigin: 'left', transform: [{ scaleX: v }] }]} />
    </View>
  );
}

/** A back chevron in the sky's tone, the glyph alone in a 44 point target. */
export function BackButton({ onPress, color }: { onPress: () => void; color: string }) {
  return (
    <PressableScale haptic="select" onPress={onPress} accessibilityRole="button" accessibilityLabel="Back" hitSlop={space.xs}>
      <IconTarget>
        <SymbolView name="chevron.left" size={GLYPH} weight="semibold" tintColor={color} style={styles.glyph} />
      </IconTarget>
    </PressableScale>
  );
}

/** A secondary action as words alone, in a 44 point target. */
export function TextAction({ label, onPress, color, hint, inline }: { label: string; onPress: () => void; color: string; hint?: string; inline?: boolean }) {
  return (
    <PressableScale
      haptic="select"
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      // Inline: lined up with the words above it, the target reaching out past the word.
      hitSlop={inline ? { left: space.md, right: space.md } : undefined}
      style={inline ? styles.textActionInline : styles.textAction}
    >
      {({ pressed }) => (
        <View style={[styles.textActionInner, inline && styles.inlineInner, { opacity: pressed ? 0.6 : 1 }]}>
          <Text variant="subhead" maxFontSizeMultiplier={1.3} style={{ color, fontWeight: '600', textAlign: inline ? 'left' : 'center' }}>
            {label}
          </Text>
        </View>
      )}
    </PressableScale>
  );
}

/**
 * One choice on the sky: a radio glyph, the words, and an optional time at the end (title3, tabular
 * figures). The chosen one sits on the sky's veil, its mark in the step's one accent. A row led by
 * its own control (a preview's play) has no radio: the veil and a check at the end mark the choice,
 * and VoiceOver reaches the control as the row's action.
 */
export function ChoiceRow({
  title,
  detail,
  trailing,
  leading,
  leadingAction,
  selected,
  onPress,
  tone,
  veil,
  accent,
  hint,
  compact,
}: {
  title: string;
  detail?: string;
  trailing?: string;
  leading?: React.ReactNode;
  /** What the leading control does, for VoiceOver (it can't reach a control inside the row). */
  leadingAction?: { label: string; onPress: () => void };
  selected: boolean;
  onPress: () => void;
  tone: { text: string; secondary: string };
  veil: string;
  /** The chosen mark's colour (the step's one accent); the text tone without it. */
  accent?: string;
  hint?: string;
  compact?: boolean;
}) {
  const icon: SFSymbol = selected ? 'checkmark.circle.fill' : 'circle';
  const mark = accent ?? tone.text;
  return (
    <PressableScale
      haptic="select"
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityLabel={[title, detail, trailing].filter(Boolean).join(', ')}
      accessibilityHint={hint}
      accessibilityState={{ checked: selected, selected }}
      accessibilityActions={leadingAction ? [{ name: 'activate' }, { name: 'magicTap' }, { name: 'leading', label: leadingAction.label }] : undefined}
      onAccessibilityAction={
        leadingAction
          ? (e) => {
              const name = e.nativeEvent.actionName;
              if (name === 'activate') onPress();
              else leadingAction.onPress();
            }
          : undefined
      }
      scaleTo={0.985}
    >
      <View style={[styles.choice, compact && styles.choiceCompact, { backgroundColor: selected ? veil : 'transparent' }]}>
        {leading ?? <SymbolView name={icon} size={GLYPH} tintColor={selected ? mark : tone.secondary} style={styles.radio} />}
        <View style={styles.choiceText}>
          <Text variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ color: tone.text }}>
            {title}
          </Text>
          {detail ? (
            <Text variant="footnote" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ color: tone.secondary }}>
              {detail}
            </Text>
          ) : null}
        </View>
        {trailing ? (
          <Text variant="title3" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ color: tone.text, fontVariant: ['tabular-nums'] }}>
            {trailing}
          </Text>
        ) : null}
        {leading ? (
          <View style={styles.radio}>{selected ? <SymbolView name="checkmark" size={CHECK} weight="semibold" tintColor={mark} style={styles.radio} /> : null}</View>
        ) : null}
      </View>
    </PressableScale>
  );
}

/**
 * A swipe in from the left edge goes back, as in a navigation stack: a thin strip down the left side
 * that answers only to a sideways drag, so taps near the edge still reach what's under it.
 */
export function EdgeSwipe({ onBack, enabled, top, bottom }: { onBack: () => void; enabled: boolean; top: number; bottom: number }) {
  const back = useRef(onBack);
  back.current = onBack;
  const responder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => g.dx > space.sm && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
        onPanResponderRelease: (_e, g) => {
          if (g.dx > space.huge || g.vx > 0.5) back.current();
        },
      }),
    [],
  );
  if (!enabled) return null;
  return <View {...responder.panHandlers} style={[styles.edge, { top, bottom }]} />;
}

const styles = StyleSheet.create({
  track: { flex: 1, height: space.xxs, borderRadius: radius.pill, overflow: 'hidden' },
  glyph: { width: space.xxl, height: space.xxl },
  textAction: { alignSelf: 'center' },
  textActionInline: { alignSelf: 'flex-start' },
  inlineInner: { paddingHorizontal: 0, alignItems: 'flex-start' },
  textActionInner: { minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET, paddingHorizontal: space.lg, alignItems: 'center', justifyContent: 'center' },
  choice: { minHeight: TOUCH_TARGET, flexDirection: 'row', alignItems: 'center', gap: space.md, borderRadius: radius.lg, borderCurve: 'continuous', paddingHorizontal: space.md, paddingVertical: space.xs },
  choiceCompact: { paddingVertical: space.xxs },
  choiceText: { flex: 1, gap: space.xxs },
  radio: { width: space.xxl, height: space.xxl },
  edge: { position: 'absolute', left: 0, width: space.xl },
});
