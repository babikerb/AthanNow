import { SymbolView } from 'expo-symbols';
import React, { useMemo, useRef } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import type { SFSymbol } from 'sf-symbols-typescript';

import { IconTarget } from '../../design/IconButton';
import { PressableScale } from '../../design/PressableScale';
import { Text } from '../../design/Text';
import { radius, space, TOUCH_TARGET, type as typeScale } from '../../theme/theme';

// Symbol sizes, from the type scale: the back chevron and the radio, then the check beside a row's own
// control, then a tile's own symbol.
const GLYPH = typeScale.scale.title3.size;
const CHECK = typeScale.scale.headline.size;
const TILE_GLYPH = typeScale.scale.title2.size;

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
 * One interest as a large tile on the sky: its symbol and a check at the top, its words at the foot.
 * Flat: a faint wash of the sky's tone, the sky's veil once chosen, the check in the step's accent.
 */
export function InterestTile({
  symbol,
  title,
  selected,
  onPress,
  tone,
  veil,
  accent,
  height,
  hint,
}: {
  symbol: SFSymbol;
  title: string;
  selected: boolean;
  onPress: () => void;
  tone: Tone;
  veil: string;
  accent: string;
  height: number;
  hint?: string;
}) {
  return (
    <PressableScale
      haptic="select"
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityLabel={title}
      accessibilityHint={hint}
      accessibilityState={{ checked: selected }}
      style={styles.flex}
    >
      <View style={[styles.tile, { height, backgroundColor: selected ? veil : tone.track }]}>
        <View style={styles.tileTop}>
          <SymbolView name={symbol} size={TILE_GLYPH} tintColor={tone.text} style={styles.tileGlyph} />
          <SymbolView name={selected ? 'checkmark.circle.fill' : 'circle'} size={GLYPH} tintColor={selected ? accent : tone.tertiary} style={styles.radio} />
        </View>
        <Text variant="headline" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.85} maxFontSizeMultiplier={1.2} style={{ color: tone.text }}>
          {title}
        </Text>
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
      <View style={[styles.reciter, { backgroundColor: selected ? veil : 'transparent' }]}>
        {picture ? (
          <View style={{ width: face, height: face }}>
            {picture}
            {selected ? (
              <View style={styles.badge}>
                <SymbolView name="checkmark.circle.fill" size={GLYPH} tintColor={accent} style={styles.radio} />
              </View>
            ) : null}
          </View>
        ) : null}
        <Text
          variant="footnote"
          numberOfLines={2}
          adjustsFontSizeToFit
          minimumFontScale={0.85}
          maxFontSizeMultiplier={1.2}
          style={[styles.reciterName, { color: selected ? tone.text : tone.secondary, fontWeight: selected ? '600' : '400' }]}
        >
          {name}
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
  tile: { justifyContent: 'space-between', borderRadius: radius.card, borderCurve: 'continuous', padding: space.lg },
  tileTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  tileGlyph: { width: space.xxxl, height: space.xxxl },
  reciter: { minHeight: TOUCH_TARGET, alignItems: 'center', gap: space.xs, borderRadius: radius.lg, borderCurve: 'continuous', paddingVertical: space.xs, paddingHorizontal: space.xxs },
  reciterName: { textAlign: 'center' },
  badge: { position: 'absolute', right: -space.xxs, bottom: -space.xxs },
  edge: { position: 'absolute', left: 0, width: space.xl },
});
