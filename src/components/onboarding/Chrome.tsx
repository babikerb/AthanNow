import { SymbolView } from 'expo-symbols';
import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, PanResponder, StyleSheet, useWindowDimensions, View } from 'react-native';

import { IconTarget } from '../../design/IconButton';
import { PressableScale } from '../../design/PressableScale';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { radius, space, TOUCH_TARGET, type as typeScale } from '../../theme/theme';

// The back chevron's size, from the type scale.
const GLYPH = typeScale.scale.title3.size;
// "As-Sudais" never breaks at its hyphen.
const NB_HYPHEN = '\u2011';
// The playing face's ring breathing: down to this, and back, over this long each way.
const PULSE_LOW = 0.35;
const PULSE_MS = 900;
/** How far a reciter's name grows with Dynamic Type: not at all, so every name's longest word fits
 *  its column whole on the narrowest phone (VoiceOver reads the full name). */
export const NAME_SCALE = 1;
/** Every name is one line under its face, never broken inside a word (shrinking a little only as a last resort). */
export const NAME_LINES = 1;
// How far a name may shrink to stay on its line.
const NAME_MIN_SCALE = 0.8;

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
 * One choice on the sky: an optional leading control (a preview's play), the words, and an optional
 * time at the end (title3, tabular figures). No radio and no check: the chosen one sits on the sky's
 * veil with its title in full weight, the others' titles lighter. VoiceOver reaches a leading control
 * as the row's action.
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
  hint?: string;
  compact?: boolean;
}) {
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
        {leading}
        <View style={styles.choiceText}>
          <Text variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ color: tone.text, fontWeight: selected ? '600' : '400' }}>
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
      </View>
    </PressableScale>
  );
}

/**
 * One reciter in the gallery: their face (or, without the pictures, their name alone), the name under
 * it, the chosen face ringed in the step's accent (the name alone on the sky's veil).
 */
export function ReciterTile({
  name,
  label,
  picture,
  selected,
  onPress,
  tone,
  veil,
  accent,
  face,
  width,
  sound = null,
}: {
  name: string;
  /** Their full name, for VoiceOver, when `name` is the short one. */
  label?: string;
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
  /** Their Al-Fatihah preview: on its way, or being heard. */
  sound?: 'loading' | 'playing' | null;
}) {
  const { reduceMotion } = useTheme();
  const { fontScale } = useWindowDimensions();
  // The ring alone says it: faint while their Al-Fatihah is on its way, breathing while it's heard
  // (steady under Reduce Motion).
  const pulse = useRef(new Animated.Value(1)).current;
  const breathing = sound === 'playing' && !reduceMotion;
  useEffect(() => {
    if (!breathing) {
      pulse.setValue(sound === 'loading' ? PULSE_LOW : 1);
      return;
    }
    const ease = Easing.inOut(Easing.sin);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: PULSE_LOW, duration: PULSE_MS, easing: ease, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: PULSE_MS, easing: ease, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [breathing, sound, pulse]);
  // Every name the same size, weight and colour: the ring alone marks the chosen face. Without the
  // pictures the chosen name sits on the sky's veil instead.
  return (
    <PressableScale
      haptic="select"
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityLabel={label ?? name}
      accessibilityHint={sound === 'playing' ? 'Stops Al-Fatihah' : 'Chooses them and plays Al-Fatihah'}
      accessibilityState={{ checked: selected, selected, busy: sound === 'loading' }}
      accessibilityValue={sound === 'playing' ? { text: 'Playing Al-Fatihah' } : undefined}
      scaleTo={0.96}
      style={{ width }}
    >
      <View style={[styles.reciter, { backgroundColor: selected && !picture ? veil : 'transparent' }]}>
        {picture ? (
          <View style={{ width: face, height: face }}>
            {picture}
            {selected ? <Animated.View pointerEvents="none" style={[styles.ring, { borderColor: accent, opacity: pulse }]} /> : null}
          </View>
        ) : null}
        <Text
          variant="footnote"
          numberOfLines={NAME_LINES}
          adjustsFontSizeToFit
          minimumFontScale={NAME_MIN_SCALE}
          accessible={false}
          maxFontSizeMultiplier={NAME_SCALE}
          style={[styles.reciterName, picture ? { minHeight: NAME_LINES * typeScale.scale.footnote.line * Math.min(fontScale, NAME_SCALE) } : null, { color: tone.text }]}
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
  reciter: { minHeight: TOUCH_TARGET, alignItems: 'center', gap: space.xs, borderRadius: radius.lg, borderCurve: 'continuous', paddingVertical: space.xs, paddingHorizontal: space.xxs },
  reciterName: { textAlign: 'center', alignSelf: 'stretch' },
  // The chosen face: a ring just outside it, in the step's accent.
  ring: { position: 'absolute', top: -space.xs, left: -space.xs, right: -space.xs, bottom: -space.xs, borderRadius: radius.pill, borderWidth: space.xxs },
  edge: { position: 'absolute', left: 0, width: space.xl },
});
