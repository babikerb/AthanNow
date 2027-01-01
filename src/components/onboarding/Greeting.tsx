import React, { useMemo } from 'react';
import { Animated, View } from 'react-native';
import Svg, { Defs, G, LinearGradient, Mask, Path, Rect, Stop } from 'react-native-svg';

import { GREETING_BOX, GREETING_CONTOURS, GREETING_WORD_BREAK } from './greetingPaths';

const AnimatedRect = Animated.createAnimatedComponent(Rect);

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

/**
 * السلام عليكم in Aref Ruqaa, written out already inked: as `progress` goes from 0 to 1 a soft edge
 * sweeps right to left and the filled letters appear behind it, the first word, a breath, then the
 * second. At 1 it is simply the greeting. No outline at any point.
 */
export function Greeting({ width, color, progress }: { width: number; color: string; progress: Animated.Value }) {
  const height = greetingHeight(width);
  const W = GREETING_BOX.width;
  const H = GREETING_BOX.height;
  const F = W * FEATHER;
  // The mask's left edge, in the box's units: past the right end (nothing shown) to past the left.
  const x = useMemo(() => {
    const steps = 24;
    const inputRange = Array.from({ length: steps + 1 }, (_, i) => i / steps);
    const outputRange = inputRange.map((p) => (p >= 1 ? -F : penAt(p) * (W + F) - F));
    outputRange[0] = W;
    return progress.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
  }, [progress, W, F]);
  return (
    <View style={{ width, height }}>
      <Svg width={width} height={height} viewBox={`0 0 ${W} ${H}`}>
        <Defs>
          <LinearGradient id="greeting-pen" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor="#fff" stopOpacity={0} />
            <Stop offset={String(F / (W + 2 * F))} stopColor="#fff" stopOpacity={1} />
            <Stop offset="1" stopColor="#fff" stopOpacity={1} />
          </LinearGradient>
          <Mask id="greeting-ink" maskUnits="userSpaceOnUse" x="0" y="0" width={W} height={H}>
            <AnimatedRect x={x} y={0} width={W + 2 * F} height={H} fill="url(#greeting-pen)" />
          </Mask>
        </Defs>
        <G mask="url(#greeting-ink)">
          {GREETING_CONTOURS.map((c, i) => (
            <Path key={i} d={c.d} fill={color} />
          ))}
        </G>
      </Svg>
    </View>
  );
}
