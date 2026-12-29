import React, { useEffect, useMemo, useRef } from 'react';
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
// The Kaaba waits faint until the line reaches it.
const WAITING = 0.35;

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
 * horizon, drawing itself in once. The path is drawn once; a window sliding open from the left on the
 * native driver reveals it, so nothing is rebuilt while it draws. Decorative: the words say the same.
 */
export function QiblaLine({ width, zone, gutter, color, band, drawMs, reduceMotion }: Props) {
  const h = Math.max(0, zone.bottom - zone.top);
  const points = useMemo(() => {
    const a = { x: gutter + DOT, y: h * 0.55 };
    const b = { x: width - gutter - KAABA / 2, y: h - KAABA - space.xs };
    const c = { x: width * 0.55, y: h * 0.12 };
    return curvePoints(a, c, b);
  }, [width, h, gutter]);
  const d = useMemo(() => dashedPath(points, DASH, GAP, 1), [points]);
  const v = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;

  useEffect(() => {
    if (reduceMotion) {
      v.setValue(1);
      return;
    }
    v.setValue(0);
    const run = Animated.timing(v, { toValue: 1, duration: drawMs, easing: Easing.inOut(Easing.cubic), useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [reduceMotion, drawMs, v]);

  const start = points[0];
  const end = points[points.length - 1];
  const open = v.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] });
  const hold = v.interpolate({ inputRange: [0, 1], outputRange: [width, 0] });
  const kaaba = v.interpolate({ inputRange: [0, 0.96, 1], outputRange: [WAITING, WAITING, 1] });
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.wrap, { top: zone.top, height: h }]}>
      {/* The window opens left to right; the line inside holds still. */}
      <Animated.View style={[styles.window, { width, height: h, transform: [{ translateX: open }] }]}>
        <Animated.View style={{ width, height: h, transform: [{ translateX: hold }] }}>
          <Svg width={width} height={h}>
            <Circle cx={start.x} cy={start.y} r={DOT} fill={color} />
            {d ? <Path d={d} stroke={color} strokeWidth={STROKE} strokeLinecap="round" fill="none" /> : null}
          </Svg>
        </Animated.View>
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: kaaba }]}>
        <Svg width={width} height={h}>
          <Rect x={end.x - KAABA / 2} y={end.y} width={KAABA} height={KAABA} fill={color} />
          <Rect x={end.x - KAABA / 2} y={end.y + KAABA * 0.28} width={KAABA} height={STROKE + 0.5} fill={band} />
        </Svg>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0 },
  window: { overflow: 'hidden' },
});
