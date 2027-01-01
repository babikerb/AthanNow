/**
 * One line of the Qibla tab's words that crossfades between a few set sentences, as the onboarding's:
 * every sentence is laid over the others with the longest holding the height, so a change never moves
 * the compass under it. Kept to one line, shrinking a little rather than wrapping.
 */
import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View, useWindowDimensions } from 'react-native';

import { Text } from '../../design/Text';
import { useTheme, type TypeVariant } from '../../theme/theme';

interface Props<K extends string> {
  lines: Record<K, string>;
  current: K;
  color: string;
  variant: TypeVariant;
  maxFontSizeMultiplier: number;
  /** Tabular figures (a distance), so digits don't shift as the line changes. */
  tabular?: boolean;
}

/** How far a sentence may shrink to stay on one line. */
const MIN_SCALE = 0.8;

export function QiblaWords<K extends string>({ lines, current, color, variant, maxFontSizeMultiplier, tabular }: Props<K>) {
  const t = useTheme();
  // At large text sizes a sentence may take two lines rather than shrink out of reach.
  const large = useWindowDimensions().fontScale > 1.35;
  const keys = Object.keys(lines) as K[];
  const values = useRef(new Map<K, Animated.Value>()).current;
  const valueOf = (k: K) => {
    let v = values.get(k);
    if (!v) {
      v = new Animated.Value(k === current ? 1 : 0);
      values.set(k, v);
    }
    return v;
  };

  // The old sentence goes before the new one comes: two never show over each other.
  useEffect(() => {
    const out = t.motion.duration.micro;
    const runs = keys.map((k) =>
      k === current
        ? Animated.timing(valueOf(k), { toValue: 1, delay: out, duration: t.reduceMotion ? out : t.motion.duration.standard, easing: Easing.out(Easing.cubic), useNativeDriver: true })
        : Animated.timing(valueOf(k), { toValue: 0, duration: out, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    );
    const all = Animated.parallel(runs);
    all.start();
    return () => all.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  const longest = keys.reduce((a, b) => (lines[b].length > lines[a].length ? b : a), keys[0]);
  const text = (s: string) => (
    <Text
      variant={variant}
      numberOfLines={large ? 2 : 1}
      adjustsFontSizeToFit
      minimumFontScale={MIN_SCALE}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      style={[{ color }, tabular && styles.tabular]}
    >
      {s}
    </Text>
  );
  return (
    <View>
      <View style={styles.hold} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {text(lines[longest])}
      </View>
      {keys.map((k) => (
        <Animated.View
          key={k}
          style={[StyleSheet.absoluteFill, { opacity: valueOf(k) }]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {text(lines[k])}
        </Animated.View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  hold: { opacity: 0 },
  tabular: { fontVariant: ['tabular-nums'] },
});
