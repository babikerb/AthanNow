import { SymbolView } from 'expo-symbols';
import React, { useMemo, useRef } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import type { SFSymbol } from 'sf-symbols-typescript';

import { IconTarget } from '../../design/IconButton';
import { PressableScale } from '../../design/PressableScale';
import { Text } from '../../design/Text';
import { radius, space, TOUCH_TARGET, type as typeScale } from '../../theme/theme';

// Symbol sizes, from the type scale: the back chevron and the radio, then the check beside a row's own
// control.
const GLYPH = typeScale.scale.title3.size;
const CHECK = typeScale.scale.headline.size;
// "As-Sudais" never breaks at its hyphen.
const NB_HYPHEN = '\u2011';

/** The sky's tone, as the choices on it use it. */
type Tone = { text: string; secondary: string; tertiary: string; track: string };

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
  detailLines = 1,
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
  /** How many lines the detail may take before it's cut off. */
  detailLines?: number;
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
            <Text variant="footnote" numberOfLines={detailLines} maxFontSizeMultiplier={1.2} style={{ color: tone.secondary }}>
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
 * One reciter in the gallery: their face (or, without the pictures, their name alone), the name under
 * it, the chosen one on the sky's veil with a check over the face's corner.
 */
export function ReciterTile({
  name,
  picture,
  selected,
  onPress,
  tone,
  veil,
  accent,
  face,
  width,
}: {
  name: string;
  /** The face, already sized; null shows the name alone. */
  picture: React.ReactNode | null;
  selected: boolean;
  onPress: () => void;
  tone: Tone;
  veil: string;
  accent: string;
  /** The face's side. */
  face: number;
  width: number;
}) {
  return (
    <PressableScale
      haptic="select"
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityLabel={name}
      accessibilityState={{ checked: selected, selected }}
      scaleTo={0.96}
      style={{ width }}
    >
      <View style={[styles.reciter, { backgroundColor: selected && !picture ? veil : 'transparent' }]}>
        {picture ? (
          <View style={{ width: face, height: face }}>
            {picture}
            {selected ? <View pointerEvents="none" style={[styles.ring, { borderColor: accent }]} /> : null}
          </View>
        ) : null}
        <Text
          variant="footnote"
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
          accessible={false}
          maxFontSizeMultiplier={1.2}
          style={[styles.reciterName, { color: selected ? tone.text : tone.secondary, fontWeight: selected ? '600' : '400' }]}
        >
          {name.replace(/-/g, NB_HYPHEN)}
        </Text>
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
  flex: { flex: 1 },
  glyph: { width: space.xxl, height: space.xxl },
  textAction: { alignSelf: 'center' },
  textActionInline: { alignSelf: 'flex-start' },
  inlineInner: { paddingHorizontal: 0, alignItems: 'flex-start' },
  textActionInner: { minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET, paddingHorizontal: space.lg, alignItems: 'center', justifyContent: 'center' },
  choice: { minHeight: TOUCH_TARGET, flexDirection: 'row', alignItems: 'center', gap: space.md, borderRadius: radius.lg, borderCurve: 'continuous', paddingHorizontal: space.md, paddingVertical: space.xs },
  choiceCompact: { paddingVertical: space.xxs },
  choiceText: { flex: 1, gap: space.xxs },
  radio: { width: space.xxl, height: space.xxl },
  reciter: { minHeight: TOUCH_TARGET, alignItems: 'center', gap: space.xs, borderRadius: radius.lg, borderCurve: 'continuous', paddingVertical: space.xs, paddingHorizontal: space.xxs },
  reciterName: { textAlign: 'center' },
  // The chosen face: a ring just outside it, in the step's accent.
  ring: { position: 'absolute', top: -space.xs, left: -space.xs, right: -space.xs, bottom: -space.xs, borderRadius: radius.pill, borderWidth: space.xxs },
  edge: { position: 'absolute', left: 0, width: space.xl },
});
