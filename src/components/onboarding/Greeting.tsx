import MaskedView from '@react-native-masked-view/masked-view';
import React, { useMemo } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Svg, { Path } from 'react-native-svg';

import { GREETING_BOX, GREETING_CONTOURS, GREETING_WORD_BREAK } from './greetingPaths';

// The pen's soft edge, as a share of the width (a few points on a phone).
const FEATHER = 0.03;
// Of the whole write (0 to 1), the pause between the two words, as the pen lifts.
const LIFT = 0.1;

/** The greeting's height at `width`, by the calligraphy's own proportions. */
export const greetingHeight = (width: number) => (width * GREETING_BOX.height) / GREETING_BOX.width;

/**
 * Where the pen is along the line (0 left, 1 right) at `p` of the write: across السلام from the right,
 * a short lift at the gap, then across عليكم, each word at the same pace.
 */
export function penAt(p: number): number {
  const first = 1 - GREETING_WORD_BREAK;
  const moving = 1 - LIFT;
  const t1 = (first / (first + GREETING_WORD_BREAK)) * moving;
  if (p <= t1) return 1 - (p / t1) * first;
  if (p <= t1 + LIFT) return GREETING_WORD_BREAK;
  return GREETING_WORD_BREAK * (1 - (p - t1 - LIFT) / (moving - t1));
}

const STEPS = 24;
const PROGRESS = Array.from({ length: STEPS + 1 }, (_, i) => i / STEPS);

/**
 * السلام عليكم in Aref Ruqaa, written out already inked: as `progress` goes from 0 to 1 a soft edge
 * sweeps right to left and the filled letters appear behind it, the first word, a breath, then the
 * second. At 1 it is simply the greeting. No outline at any point.
 *
 * All on the native side: the filled letters are drawn once, under a native mask whose soft-edged
 * band slides left on a native translate. Nothing is redrawn while it writes, so nothing else on
 * screen can make it stutter. `progress` must be native-driven.
 */
export function Greeting({ width, color, progress }: { width: number; color: string; progress: Animated.Value }) {
  const height = greetingHeight(width);
  const W = GREETING_BOX.width;
  const H = GREETING_BOX.height;
  const F = width * FEATHER;
  const ink = useMemo(
    () => (
      <Svg width={width} height={height} viewBox={`0 0 ${W} ${H}`}>
        {GREETING_CONTOURS.map((c, i) => (
          <Path key={i} d={c.d} fill={color} />
        ))}
      </Svg>
    ),
    [width, height, color, W, H],
  );
  // The band's left end (pt): its soft edge starts past the right end (nothing shown) and its solid
  // part ends past the left (all of it shown).
  const x = useMemo(
    () => progress.interpolate({ inputRange: PROGRESS, outputRange: PROGRESS.map((p) => penAt(p) * (width + F) - F), extrapolate: 'clamp' }),
    [progress, width, F],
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
  band: { position: 'absolute', top: 0, left: 0, flexDirection: 'row' },
  solid: { flex: 1 },
});
