import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { space } from '../../theme/theme';
import { curvePoints, dashedPath } from './logic';

// The line's own geometry, in points: a fine stroke in short dashes, a small dot for the city and a
// small block for the Kaaba (scaled from the 4 point rhythm).
const STROKE = 1;
const DASH = space.xs;
const GAP = space.xs + space.xxs;
const DOT = space.xxs + 1;
const KAABA = space.sm + space.xxs;

interface Props {
  width: number;
  /** The open sky the line crosses (screen points). */
  zone: { top: number; bottom: number };
  /** Left and right margins. */
  gutter: number;
  color: string;
  /** The Kaaba's band. */
  band: string;
  drawMs: number;
  reduceMotion: boolean;
}

/**
 * A fine dashed arc across the open sky, from a dot for the user's city to a small Kaaba low near the
 * horizon, drawing itself in once. Decorative: the words under the headline say the same.
 */
export function QiblaLine({ width, zone, gutter, color, band, drawMs, reduceMotion }: Props) {
  const h = Math.max(0, zone.bottom - zone.top);
  const points = useMemo(() => {
    const a = { x: gutter + DOT, y: h * 0.55 };
    const b = { x: width - gutter - KAABA / 2, y: h - KAABA - space.xs };
    const c = { x: width * 0.55, y: h * 0.12 };
    return curvePoints(a, c, b);
  }, [width, h, gutter]);
  const [progress, setProgress] = useState(reduceMotion ? 1 : 0);
  const v = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;

  useEffect(() => {
    if (reduceMotion) {
      setProgress(1);
      return;
    }
    v.setValue(0);
    setProgress(0);
    const id = v.addListener(({ value }) => setProgress(Math.round(value * 100) / 100));
    Animated.timing(v, { toValue: 1, duration: drawMs, easing: Easing.inOut(Easing.cubic), useNativeDriver: false }).start();
    return () => {
      v.removeListener(id);
      v.stopAnimation();
    };
  }, [reduceMotion, drawMs, v]);

  const d = dashedPath(points, DASH, GAP, progress);
  const start = points[0];
  const end = points[points.length - 1];
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.wrap, { top: zone.top, height: h }]}>
      <Svg width={width} height={h}>
        <Circle cx={start.x} cy={start.y} r={DOT} fill={color} />
        {d ? <Path d={d} stroke={color} strokeWidth={STROKE} strokeLinecap="round" fill="none" /> : null}
        <Rect x={end.x - KAABA / 2} y={end.y} width={KAABA} height={KAABA} fill={color} opacity={progress > 0.96 ? 1 : 0.35} />
        <Rect x={end.x - KAABA / 2} y={end.y + KAABA * 0.28} width={KAABA} height={STROKE + 0.5} fill={band} opacity={progress > 0.96 ? 1 : 0.35} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0 },
});
