import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';

import { haptic } from '../../design/haptics';
import { Text } from '../../design/Text';
import { useQibla } from '../../hooks/useQibla';
import { space, useTheme } from '../../theme/theme';
import { facingQibla, wrap180 } from './logic';

/** What the words under the headline should say: where the Kaaba is, turn the phone, or facing it. */
export type HorizonMode = 'static' | 'turn' | 'facing';

// About a quarter of the horizon across the screen.
const VISIBLE_DEG = 90;
// The strip's own height above the horizon line; the Kaaba rises out from behind it.
const STRIP_H = space.xxxl;
// The Kaaba: a small block with its band left open, on a short tick (from the 4 point rhythm).
const KAABA = space.md + space.xxs;
const BAND_AT = space.xs - 1;
const LINE = space.xxs / 2;
const TICK_H = space.sm;
const MARK_W = space.xxl;
const MINOR_H = space.xs;
// The Kaaba group: glyph, gap, tick; it rises this far, so it starts wholly under the horizon.
const RISE = KAABA + space.xxs + TICK_H;
// Marks are full within this many degrees of the middle and gone by FADE_OUT (the screen edge is 45).
const FADE_IN = 22;
const FADE_OUT = 52;
// Where the arrival starts: the horizon turned this far, so Makkah comes in from the right.
const SWEEP_DEG = 64;
const SPRING = { damping: 20, stiffness: 120, mass: 1 };
const RISE_DELAY = 400;
const RISE_MS = 600;
// No second "facing" tap sooner than this after the last.
const LOCK_GAP_MS = 1500;
const CARDINALS = [
  { deg: 0, label: 'N' },
  { deg: 90, label: 'E' },
  { deg: 180, label: 'S' },
  { deg: 270, label: 'W' },
];
const MINORS = Array.from({ length: 24 }, (_, i) => i * 15).filter((d) => d % 90 !== 0);

interface Props {
  latitude: number;
  longitude: number;
  width: number;
  /** The horizon line (screen points from the top): just above the hills. */
  baseline: number;
  tone: { text: string; tertiary: string };
  onMode: (mode: HorizonMode) => void;
}

/**
 * The horizon as a strip across the open sky, turning with the phone: N E S W where they lie, and
 * the Kaaba where the Qibla is, so the direction you face is always the middle of the screen. It
 * sweeps in once, the Kaaba rising from the horizon. Every mark rides one animated heading through
 * a native modulo, so turning costs nothing on the JavaScript side. Without a compass (or until it
 * settles) the Kaaba waits in the middle and the words name its direction instead.
 */
export function HorizonStrip({ latitude, longitude, width, baseline, tone, onMode }: Props) {
  const t = useTheme();
  const reduce = t.reduceMotion;
  const q = useQibla(latitude, longitude, true, false, false);
  const live = q.settled && q.compassAvailable === true && !q.stalled;
  const bearing = q.qiblaBearing;

  // The heading node reads -heading once the compass has settled and stays at 0 until then, so the
  // parked offset (-bearing) holds the Kaaba in the middle meanwhile. When the first real heading
  // lands, the offset takes the jump in the same tick and then glides away, so nothing snaps.
  const park = useRef(new Animated.Value(-bearing)).current;
  const sweep = useRef(new Animated.Value(reduce ? 0 : SWEEP_DEG)).current;
  const show = useRef(new Animated.Value(0)).current;
  const rise = useRef(new Animated.Value(0)).current;
  const caught = useRef(false);
  const bearingRef = useRef(bearing);
  bearingRef.current = bearing;

  useEffect(() => {
    if (!caught.current) park.setValue(-bearing);
  }, [bearing, park]);

  useEffect(() => {
    const id = q.headingAnim.addListener(({ value }) => {
      if (caught.current) return;
      caught.current = true;
      // Only the first reading is needed; letting go keeps the turning entirely off the JS thread.
      q.headingAnim.removeListener(id);
      park.setValue(wrap180(-bearingRef.current - value));
      if (reduce) Animated.timing(park, { toValue: 0, duration: t.motion.duration.standard, useNativeDriver: true }).start();
      else Animated.spring(park, { toValue: 0, ...SPRING, useNativeDriver: true }).start();
    });
    return () => q.headingAnim.removeListener(id);
  }, [q.headingAnim, park, reduce, t.motion.duration.standard]);

  // The arrival: the strip fades in turning to where you face, then the Kaaba rises and lands.
  const arrived = useRef(false);
  useEffect(() => {
    const fadeIn = Animated.timing(show, { toValue: 1, duration: t.motion.duration.standard, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    const up = Animated.timing(rise, {
      toValue: 1,
      delay: reduce ? 0 : RISE_DELAY,
      duration: reduce ? t.motion.duration.standard : RISE_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    const turn = Animated.spring(sweep, { toValue: 0, ...SPRING, useNativeDriver: true });
    fadeIn.start();
    if (!reduce) turn.start();
    up.start(({ finished }) => {
      arrived.current = true;
      if (finished) haptic.select();
    });
    return () => {
      fadeIn.stop();
      turn.stop();
      up.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Facing the Qibla: only with the compass at its best, as on the Qibla tab, and one tap each time.
  const [facing, setFacing] = useState(false);
  const lastLock = useRef(0);
  useEffect(() => {
    const next = live && q.headingAccuracy === 3 && facingQibla(q.heading, bearing, q.toleranceDeg, facing);
    if (next === facing) return;
    setFacing(next);
    if (next && arrived.current && Date.now() - lastLock.current > LOCK_GAP_MS) {
      lastLock.current = Date.now();
      haptic.success();
      AccessibilityInfo.announceForAccessibility("You're facing the Qibla");
    }
  }, [live, q.heading, q.headingAccuracy, q.toleranceDeg, bearing, facing]);

  const mode: HorizonMode = !live ? 'static' : facing ? 'facing' : 'turn';
  useEffect(() => onMode(mode), [mode, onMode]);

  const ppd = width / VISIBLE_DEG;
  const aim = useMemo(() => Animated.add(q.headingAnim, Animated.add(park, sweep)), [q.headingAnim, park, sweep]);
  // A mark at `deg`: across the screen by how far it is from the heading (folded the short way), and
  // fading out toward the edges.
  const place = useMemo(
    () => (deg: number) => {
      const m = Animated.modulo(Animated.add(aim, deg + 180), 360);
      return {
        translateX: m.interpolate({ inputRange: [0, 360], outputRange: [width / 2 - 180 * ppd - MARK_W / 2, width / 2 + 180 * ppd - MARK_W / 2] }),
        opacity: m.interpolate({ inputRange: [0, 180 - FADE_OUT, 180 - FADE_IN, 180 + FADE_IN, 180 + FADE_OUT, 360], outputRange: [0, 0, 1, 1, 0, 0] }),
      };
    },
    [aim, width, ppd],
  );

  const marks = useMemo(() => {
    const clear = (d: number, room: number) => Math.abs(wrap180(d - bearing)) > room;
    return {
      cardinals: CARDINALS.filter((c) => clear(c.deg, 8)).map((c) => ({ ...c, at: place(c.deg) })),
      minors: MINORS.filter((d) => clear(d, 4)).map((d) => ({ deg: d, at: place(d) })),
      kaaba: place(bearing),
    };
  }, [place, bearing]);

  const lift = rise.interpolate({ inputRange: [0, 1], outputRange: [reduce ? 0 : RISE, 0] });

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.strip, { top: baseline - STRIP_H, height: STRIP_H, opacity: show }]}
    >
      {marks.minors.map((m) => (
        <Animated.View key={m.deg} style={[styles.mark, { opacity: m.at.opacity, transform: [{ translateX: m.at.translateX }] }]}>
          <View style={[styles.minor, { backgroundColor: tone.tertiary }]} />
        </Animated.View>
      ))}
      {marks.cardinals.map((c) => (
        <Animated.View key={c.label} style={[styles.mark, { opacity: c.at.opacity, transform: [{ translateX: c.at.translateX }] }]}>
          <Text variant="caption" maxFontSizeMultiplier={1} style={{ color: tone.tertiary }}>
            {c.label}
          </Text>
        </Animated.View>
      ))}
      <Animated.View style={[styles.mark, { opacity: Animated.multiply(marks.kaaba.opacity, rise), transform: [{ translateX: marks.kaaba.translateX }, { translateY: lift }] }]}>
        <Svg width={KAABA} height={KAABA}>
          <Rect x={0} y={0} width={KAABA} height={BAND_AT} fill={tone.text} />
          <Rect x={0} y={BAND_AT + LINE} width={KAABA} height={KAABA - BAND_AT - LINE} fill={tone.text} />
        </Svg>
        <View style={[styles.tick, { backgroundColor: t.c.accent }]} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // Clipped at the horizon line, so the Kaaba comes up from behind it.
  strip: { position: 'absolute', left: 0, right: 0, overflow: 'hidden' },
  mark: { position: 'absolute', left: 0, bottom: 0, width: MARK_W, alignItems: 'center', justifyContent: 'flex-end' },
  minor: { width: LINE, height: MINOR_H },
  tick: { width: LINE, height: TICK_H, marginTop: space.xxs },
});
