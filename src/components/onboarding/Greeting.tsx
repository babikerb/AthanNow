import MaskedView from '@react-native-masked-view/masked-view';
import React, { useMemo } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
// The Quran reader registers KFGQPC Hafs as its module is created: importing it makes sure that has
// happened before the greeting first draws.
import { HAFS_FONT } from 'quran-reader';

import { arabicStyle } from '../../theme/theme';
import { GREETING_EMS, GREETING_LINE, GREETING_WORD_BREAK, greetingSize, penAt } from './logic';

// The greeting, fully voweled as the mushaf sets it.
const GREETING = 'السَّلَامُ عَلَيْكُمْ';
// The pen's soft edge, as a share of the line: wide enough that a letter half written fades in
// rather than looking cut.
const FEATHER = 0.1;

/** The greeting's height at `width`. */
export const greetingHeight = (width: number) => Math.ceil(greetingSize(width) * GREETING_LINE);

const STEPS = 32;
const PROGRESS = Array.from({ length: STEPS + 1 }, (_, i) => i / STEPS);

/**
 * السلام عليكم in the mushaf's KFGQPC Hafs, the app's one Arabic face, large: as `progress` goes from
 * 0 to 1 a soft edge sweeps right to left and the letters appear behind it, the first word, a breath,
 * then the second. At 1 it is simply the greeting.
 *
 * All on the native side: the text is drawn once, under a native mask whose soft-edged band slides
 * left on a native translate. Nothing is redrawn while it writes. `progress` must be native-driven.
 */
export function Greeting({ width, color, progress }: { width: number; color: string; progress: Animated.Value }) {
  const size = greetingSize(width);
  const height = greetingHeight(width);
  // The line itself, centred in the width (its own advances, so the pen keeps to the letters).
  const lineW = size * GREETING_EMS;
  const left = (width - lineW) / 2;
  const F = lineW * FEATHER;
  const ink = useMemo(
    () => (
      <View style={[styles.box, { width, height }]}>
        <Text
          allowFontScaling={false}
          numberOfLines={1}
          style={[arabicStyle('ayahLarge'), { fontFamily: HAFS_FONT, fontSize: size, lineHeight: height, color, writingDirection: 'rtl', textAlign: 'center' }]}
        >
          {GREETING}
        </Text>
      </View>
    ),
    [width, height, size, color],
  );
  // The band's left end (pt): its soft edge starts past the line's right end (nothing shown) and its
  // solid part ends past its left (all of it shown).
  const x = useMemo(
    () =>
      progress.interpolate({
        inputRange: PROGRESS,
        outputRange: PROGRESS.map((p) => left + penAt(p, GREETING_WORD_BREAK) * (lineW + F) - F),
        extrapolate: 'clamp',
      }),
    [progress, width, left, lineW, F],
  );
  // Only the mask's alpha counts: clear ahead of the pen, the ink's own opaque colour behind it.
  const mask = (
    <View style={{ width, height }}>
      <Animated.View style={[styles.band, { width: width + 2 * F, height, transform: [{ translateX: x }] }]}>
        <LinearGradient colors={['transparent', color]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ width: F, height }} />
        <View style={[styles.solid, { height, backgroundColor: color }]} />
      </Animated.View>
    </View>
  );
  return (
    <MaskedView style={{ width, height }} maskElement={mask}>
      {ink}
    </MaskedView>
  );
}

const styles = StyleSheet.create({
  box: { justifyContent: 'center' },
  band: { position: 'absolute', top: 0, left: 0, flexDirection: 'row' },
  solid: { flex: 1 },
});
