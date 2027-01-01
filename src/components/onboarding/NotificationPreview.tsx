import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Animated, Easing, Image, StyleSheet, View } from 'react-native';

import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { radius, space, type as typeScale, type TypeVariant } from '../../theme/theme';
import type { NotificationSample } from './logic';

const ICON = require('../../../assets/icon.png');

// How far the banner rises as the step comes in (as the step's other content does), and drops in
// from when notifications are turned on.
const RISE = space.sm;
const DROP = space.sm;
const ENTER_DELAY_MS = 120;
// Each kind of notification stays this long before the next fades in over it: longer with Reduce
// Motion, where the change is a plain fade.
const HOLD_MS = 3000;
const HOLD_REDUCED_MS = 5000;
// The one going and the one coming cross over this long, the new one rising a little into place.
const SWAP_MS = 420;
const SWAP_RISE = space.xs;
// The body's lines: every kind is laid out for two (one where the room is short), so the banner never
// changes height as they swap.
const bodyLines = (tight: boolean) => (tight ? 1 : 2);

const lineOf = (v: TypeVariant) => typeScale.scale[v].line;

/** A banner's padding above and below: a little less where the room is short. */
const padOf = (tight: boolean) => (tight ? space.sm : space.md);

/** The banner's height at text scale `fs`: the app row, the title, the body's lines, inside its padding. */
export function notificationPreviewHeight(fs: number, tight = false) {
  return 2 * padOf(tight) + (lineOf('caption') + space.xxs + lineOf('headline') + bodyLines(tight) * lineOf('subhead')) * fs;
}

/** The short ayah the ayah of the day's banner shows, with its meaning as the notification gives it. */
export const PREVIEW_AYAH = 'Indeed, with hardship comes ease. (94:6)';

/**
 * What notifications bring, as one lock screen banner on the sky that fades from one kind to the
 * next every few seconds: the next prayer's athan, the reminder before a prayer, the ayah of the day,
 * Tahajjud, each at the time it really comes. It rises into place as the step comes in (a fade alone
 * with Reduce Motion), and drops in again each time `ping` changes (notifications just turned on).
 * It only moves while `live` and the app is in front; VoiceOver reads one summary of them all.
 */
export function NotificationPreview({
  samples,
  tight = false,
  tone,
  veil,
  fs,
  maxScale,
  ping,
  live,
}: {
  samples: NotificationSample[];
  /** A little shorter, for a short phone. */
  tight?: boolean;
  tone: { text: string; secondary: string };
  veil: string;
  fs: number;
  maxScale: number;
  ping: number;
  /** On screen as the step itself (not the copy laid out for measuring, nor the step leaving). */
  live: boolean;
}) {
  const t = useTheme();
  const reduce = t.reduceMotion;
  const n = samples.length;
  // Two layers, one over the other: the one in front shows a kind, the other waits with the next.
  const layers = useRef([0, 1].map((i) => ({ op: new Animated.Value(i === 0 ? 1 : 0), ty: new Animated.Value(0) }))).current;
  const [front, setFront] = useState(0);
  const [shows, setShows] = useState<[number, number]>([0, 1 % Math.max(1, n)]);
  const enter = useRef({ op: new Animated.Value(live ? 0 : 1), ty: new Animated.Value(live && !reduce ? RISE : 0) }).current;
  const drop = useRef(new Animated.Value(0)).current;
  const [awake, setAwake] = useState(AppState.currentState === 'active');

  // Only while the app is in front.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setAwake(s === 'active'));
    return () => sub.remove();
  }, []);

  // In as the step comes in.
  useEffect(() => {
    if (!live) return;
    const a = reduce
      ? Animated.timing(enter.op, { toValue: 1, duration: t.motion.duration.standard, useNativeDriver: true })
      : Animated.sequence([
          Animated.delay(ENTER_DELAY_MS),
          Animated.parallel([
            Animated.timing(enter.op, { toValue: 1, duration: t.motion.duration.emphasis, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
            Animated.spring(enter.ty, { toValue: 0, ...t.motion.spring.gentle, useNativeDriver: true }),
          ]),
        ]);
    a.start();
    return () => a.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const firstPing = useRef(ping);
  useEffect(() => {
    if (ping === firstPing.current || reduce) return;
    drop.setValue(-DROP);
    Animated.spring(drop, { toValue: 0, ...t.motion.spring.gentle, useNativeDriver: true }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ping]);

  // Every few seconds the next kind, already waiting behind, fades in over the one in front.
  const cycling = live && awake && n > 1;
  useEffect(() => {
    if (!cycling) return;
    const timer = setTimeout(() => {
      const back = 1 - front;
      const incoming = layers[back];
      const outgoing = layers[front];
      incoming.ty.setValue(reduce ? 0 : SWAP_RISE);
      const ease = Easing.inOut(Easing.cubic);
      Animated.parallel([
        Animated.timing(incoming.op, { toValue: 1, duration: SWAP_MS, easing: ease, useNativeDriver: true }),
        Animated.timing(outgoing.op, { toValue: 0, duration: SWAP_MS, easing: ease, useNativeDriver: true }),
        ...(reduce
          ? []
          : [
              Animated.timing(incoming.ty, { toValue: 0, duration: SWAP_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
              Animated.timing(outgoing.ty, { toValue: -SWAP_RISE, duration: SWAP_MS, easing: ease, useNativeDriver: true }),
            ]),
      ]).start(({ finished }) => {
        if (!finished) return;
        // The one that went now waits with the kind after the one in front.
        setShows((s) => {
          const next: [number, number] = [s[0], s[1]];
          next[front] = (s[back] + 1) % n;
          return next;
        });
      });
      // With the swap, not only once it finishes: the one coming in is always the kind after the one
      // going, so a swap cut short never brings the same kind round twice.
      setShows((s) => {
        const want = (s[front] + 1) % n;
        if (s[back] === want) return s;
        const next: [number, number] = [s[0], s[1]];
        next[back] = want;
        return next;
      });
      setFront(back);
    }, reduce ? HOLD_REDUCED_MS : HOLD_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cycling, front, n, reduce]);

  const height = notificationPreviewHeight(fs, tight);
  const summary = useMemo(() => {
    const kinds = samples.map((s) => (s.kind === 'athan' ? 'the athan at each prayer' : s.kind === 'before' ? 'a reminder before each prayer' : s.kind === 'ayah' ? 'the ayah of the day' : 'Tahajjud'));
    const list = kinds.length > 1 ? `${kinds.slice(0, -1).join(', ')} and ${kinds[kinds.length - 1]}` : kinds[0] ?? '';
    return `Example notifications: ${list}.`;
  }, [samples]);

  const banner = (s: NotificationSample | undefined) =>
    s ? (
      <>
        <View style={styles.appRow}>
          <Image source={ICON} style={styles.icon} />
          <Text variant="caption" numberOfLines={1} maxFontSizeMultiplier={maxScale} style={[styles.flex, { color: tone.secondary }]}>
            MyDeen
          </Text>
          <Text variant="caption" numberOfLines={1} maxFontSizeMultiplier={maxScale} style={{ color: tone.secondary }}>
            {s.when}
          </Text>
        </View>
        <Text variant="headline" numberOfLines={1} maxFontSizeMultiplier={maxScale} style={{ color: tone.text }}>
          {s.title}
        </Text>
        <Text variant="subhead" numberOfLines={bodyLines(tight)} maxFontSizeMultiplier={maxScale} style={{ color: tone.text }}>
          {s.body}
        </Text>
      </>
    ) : null;

  return (
    <Animated.View
      accessible
      accessibilityLabel={summary}
      style={[styles.banner, { height, backgroundColor: veil, opacity: enter.op, transform: [{ translateY: Animated.add(enter.ty, drop) }] }]}
    >
      {/* The banner's glass holds still; only what's written on it cross-fades. */}
      {layers.map((l, i) => (
        <Animated.View key={i} style={[styles.layer, { paddingVertical: padOf(tight), opacity: l.op, transform: [{ translateY: l.ty }] }]}>
          {banner(samples[shows[i]])}
        </Animated.View>
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  banner: { borderRadius: radius.card, borderCurve: 'continuous', overflow: 'hidden' },
  layer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, paddingHorizontal: space.md },
  appRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginBottom: space.xxs },
  icon: { width: lineOf('caption'), height: lineOf('caption'), borderRadius: radius.xs },
  flex: { flex: 1 },
});
