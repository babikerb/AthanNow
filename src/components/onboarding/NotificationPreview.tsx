import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, Image, StyleSheet, View } from 'react-native';

import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { radius, space, type as typeScale, type TypeVariant } from '../../theme/theme';

const ICON = require('../../../assets/icon.png');

// How far each banner rises as the step comes in (as the step's other content does), and drops in
// from when notifications are turned on.
const RISE = space.sm;
const DROP = space.sm;
const STAGGER_MS = 60;
// The one behind: a touch smaller and quieter, as iOS stacks them.
const BEHIND_SCALE = 0.96;
const BEHIND_OPACITY = 0.82;
const GAP = space.sm;

const lineOf = (v: TypeVariant) => typeScale.scale[v].line;

/** A banner's padding above and below: a little less where the room is short. */
const padOf = (tight: boolean) => (tight ? space.sm : space.md);

/** One banner's height at text scale `fs`: the app row, the title, the body, inside its padding. */
const bannerHeight = (fs: number, tight = false) => 2 * padOf(tight) + (lineOf('caption') + space.xxs + lineOf('headline') + lineOf('subhead')) * fs;

/** The height `count` banners take (two, or one where the room is short), to decide how many fit. */
export function notificationPreviewHeight(fs: number, count: 1 | 2 = 2, tight = false) {
  return count * bannerHeight(fs, tight) + (count - 1) * GAP;
}

/** The ayah the second banner shows: a short one, with its meaning as the notification gives it. */
export const PREVIEW_AYAH = { title: 'Ayah of the day', body: 'Indeed, with hardship comes ease. (94:6)', short: 'With hardship comes ease. (94:6)' };

type Banner = { title: string; body: string; when: string };

/**
 * What notifications bring, shown as two lock screen banners on the sky: the next prayer's athan and the
 * ayah of the day (at the time it really comes, half an hour after Fajr). Where the room is short,
 * `count` 1 shows the athan alone rather than letting the banners crowd the words. They rise into place as the step comes in (a fade alone with Reduce Motion),
 * and the first drops in again each time `ping` changes (notifications just turned on).
 */
export function NotificationPreview({
  prayer,
  ayahAt,
  count = 2,
  tight = false,
  short = false,
  tone,
  veil,
  fs,
  maxScale,
  ping,
}: {
  prayer: string;
  /** When the ayah of the day arrives, as a clock ("5:52 AM"). */
  ayahAt: string;
  count?: 1 | 2;
  /** Banners a little shorter, so both fit a short phone. */
  tight?: boolean;
  /** The ayah's shorter line, where even two lines of the whole one won't fit. */
  short?: boolean;
  tone: { text: string; secondary: string };
  veil: string;
  fs: number;
  maxScale: number;
  ping: number;
}) {
  const t = useTheme();
  const reduce = t.reduceMotion;
  const op = useRef([0, 1].map(() => new Animated.Value(0))).current;
  const ty = useRef([0, 1].map(() => new Animated.Value(reduce ? 0 : RISE))).current;
  const drop = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const one = (i: number) =>
      reduce
        ? Animated.timing(op[i], { toValue: 1, duration: t.motion.duration.standard, useNativeDriver: true })
        : Animated.parallel([
            Animated.timing(op[i], { toValue: 1, duration: t.motion.duration.emphasis, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
            Animated.spring(ty[i], { toValue: 0, ...t.motion.spring.gentle, useNativeDriver: true }),
          ]);
    const delay = reduce ? 0 : 2 * STAGGER_MS;
    const a = Animated.sequence([Animated.delay(delay), Animated.stagger(reduce ? 0 : STAGGER_MS, [one(0), one(1)])]);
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

  const banners: Banner[] = [
    { title: prayer, body: `It's time for ${prayer}.`, when: 'now' },
    { title: PREVIEW_AYAH.title, body: short ? PREVIEW_AYAH.short : PREVIEW_AYAH.body, when: ayahAt },
  ].slice(0, count);
  const styleFor = useMemo(
    () => [
      { opacity: op[0], transform: [{ translateY: Animated.add(ty[0], drop) }] },
      { opacity: Animated.multiply(op[1], BEHIND_OPACITY), transform: [{ translateY: ty[1] }, { scale: BEHIND_SCALE }] },
    ],
    [op, ty, drop],
  );

  return (
    <View
      accessible
      accessibilityLabel={`For example: ${banners.map((b) => `${b.title}, ${b.body}`).join(' ')}`}
      style={{ gap: GAP }}
    >
      {banners.map((b, i) => (
        <Animated.View key={b.title} style={[styles.banner, { backgroundColor: veil, minHeight: bannerHeight(fs, tight), paddingVertical: padOf(tight) }, styleFor[i]]}>
          <View style={styles.appRow}>
            <Image source={ICON} style={styles.icon} />
            <Text variant="caption" numberOfLines={1} maxFontSizeMultiplier={maxScale} style={[styles.flex, { color: tone.secondary }]}>
              MyDeen
            </Text>
            <Text variant="caption" numberOfLines={1} maxFontSizeMultiplier={maxScale} style={{ color: tone.secondary }}>
              {b.when}
            </Text>
          </View>
          <Text variant="headline" numberOfLines={1} maxFontSizeMultiplier={maxScale} style={{ color: tone.text }}>
            {b.title}
          </Text>
          <Text variant="subhead" numberOfLines={2} maxFontSizeMultiplier={maxScale} style={{ color: tone.text }}>
            {b.body}
          </Text>
        </Animated.View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { borderRadius: radius.card, borderCurve: 'continuous', paddingHorizontal: space.md },
  appRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginBottom: space.xxs },
  icon: { width: lineOf('caption'), height: lineOf('caption'), borderRadius: radius.xs },
  flex: { flex: 1 },
});
