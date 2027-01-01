import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text as RNText, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getSurah, SURAHS } from '../../data/surahs';
import { Button } from '../../design/Button';
import { haptic } from '../../design/haptics';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { arabicStyle, radius, space, type } from '../../theme/theme';
import { juzPages, loadLast, partsOf, storeLast, surahOfJuz, surahOfPage, type TestRange } from '../../quran/ranges';
import { SheetHeader } from '../Sheet';

/** Juz Amma as surahs: An-Naba to An-Nas (the juz opens with An-Naba's first ayah). */
const AMMA = { from: 78, to: 114 };
const LAST = 114;

/** A wheel's row: the Arabic name on its own line height, the transliteration under it. */
const ROW = (arabicStyle('name').lineHeight as number) + type.scale.caption2.line;
/** Rows fade to this at the wheel's edges, and shrink to this. */
const EDGE_OPACITY = 0.2;
const EDGE_SCALE = 0.86;
/** The selection tick, no more often than this while a wheel spins fast. */
const TICK_MS = 35;
/** A release with no fling: how long to wait for a momentum that may still follow. */
const SETTLE_MS = 140;

type Span = { from: number; to: number };

const nameOf = (n: number) => getSurah(n)?.transliteration ?? `Surah ${n}`;
const clamp = (n: number) => Math.max(1, Math.min(LAST, n));
const rowAt = (y: number) => clamp(Math.round(y / ROW) + 1);
const rangeOf = (s: Span): TestRange => ({ surahs: Array.from({ length: s.to - s.from + 1 }, (_, i) => s.from + i), juz: [], pages: [] });

/** A range kept from before (or of juz and pages, from earlier builds) as surahs, first to last. */
function spanOf(r: TestRange): Span | null {
  const parts = partsOf(r);
  if (!parts.length) return null;
  const ends = parts.flatMap((p) => (p.kind === 'surah' ? [p.from, p.to] : p.kind === 'juz' ? [surahOfJuz(p.from), surahOfPage(juzPages(p.to)[1])] : [surahOfPage(p.from), surahOfPage(p.to)]));
  const from = clamp(Math.min(...ends));
  return { from, to: Math.min(LAST, Math.max(from, ...ends)) };
}

/**
 * One wheel of surahs, as in the system's pickers: the row at the centre is the choice, on a flat band;
 * rows fade and shrink toward the edges; it snaps to a row, ticks as each passes, and a tap on a row
 * turns to it. Only the finger (or VoiceOver) changes it; a new `value` from outside turns it there.
 */
const Wheel = React.memo(function Wheel({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  const t = useTheme();
  const [height, setHeight] = useState(0);
  const list = useRef<ScrollView>(null);
  // Where it opens, held: a changed contentOffset would jump the list, not turn it.
  const [opening] = useState(() => ({ x: 0, y: (value - 1) * ROW }));
  const y = useRef(new Animated.Value(opening.y)).current;
  /** The row at the centre now, and where the list is. */
  const at = useRef(value);
  const lastY = useRef(opening.y);
  /** The finger is turning it (a drag, or the fling after one). */
  const user = useRef(false);
  const tick = useRef(0);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const change = useRef(onChange);
  change.current = onChange;

  const animated = !t.reduceMotion;
  const turnTo = useCallback((n: number) => list.current?.scrollTo({ y: (n - 1) * ROW, animated }), [animated]);

  // Moved from outside (the other wheel pushing it, Juz Amma, VoiceOver, a tap): turn there.
  useEffect(() => {
    if (user.current || value === at.current) return;
    at.current = value;
    turnTo(value);
  }, [value, turnTo]);

  useEffect(() => () => {
    if (settle.current) clearTimeout(settle.current);
  }, []);

  const onScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { y } } }], {
        useNativeDriver: true,
        listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
          lastY.current = e.nativeEvent.contentOffset.y;
          const n = rowAt(lastY.current);
          if (n === at.current) return;
          at.current = n;
          if (!user.current) return;
          const now = Date.now();
          if (now - tick.current > TICK_MS) {
            tick.current = now;
            haptic.select();
          }
          change.current(n);
        },
      }),
    [y],
  );

  const finish = useCallback(() => {
    if (settle.current) clearTimeout(settle.current);
    settle.current = null;
    if (!user.current) return;
    user.current = false;
    const n = rowAt(lastY.current);
    at.current = n;
    if (Math.abs(lastY.current - (n - 1) * ROW) > 0.5) turnTo(n);
    change.current(n);
  }, [turnTo]);

  const tap = useCallback((n: number) => {
    if (n === at.current) return;
    haptic.select();
    change.current(n);
  }, []);

  const pad = Math.max(0, (height - ROW) / 2);
  // How far from the centre, in rows, a row has faded all the way.
  const reach = Math.max(2, height / 2 / ROW);

  // Every row drawn (114 is few): a fast fling never shows a gap.
  const rows = useMemo(
    () =>
      SURAHS.map((s, i) => {
        const centre = i * ROW;
        const range = { inputRange: [centre - reach * ROW, centre, centre + reach * ROW], extrapolate: 'clamp' as const };
        const opacity = y.interpolate({ ...range, outputRange: [EDGE_OPACITY, 1, EDGE_OPACITY] });
        const scale = y.interpolate({ ...range, outputRange: [EDGE_SCALE, 1, EDGE_SCALE] });
        return (
          <Pressable key={s.id} onPress={() => tap(s.id)} style={{ height: ROW }}>
            <Animated.View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: t.spacing.md, gap: t.spacing.sm, opacity, transform: [{ scale }] }}>
              <Text variant="subhead" color="textSecondary" maxFontSizeMultiplier={1.15} style={{ minWidth: space.xxl + space.xs, fontVariant: ['tabular-nums'] }}>
                {s.id}
              </Text>
              <View style={{ flex: 1, alignItems: 'center' }}>
                <RNText allowFontScaling={false} numberOfLines={1} style={[arabicStyle('name'), { color: t.c.text }]}>
                  {s.arabicName}
                </RNText>
                <Text variant="caption2" color="textSecondary" numberOfLines={1} maxFontSizeMultiplier={1}>
                  {s.transliteration}
                </Text>
              </View>
            </Animated.View>
          </Pressable>
        );
      }),
    [reach, y, tap, t],
  );

  return (
    <View
      style={{ flex: 1 }}
      onLayout={(e: LayoutChangeEvent) => setHeight(Math.round(e.nativeEvent.layout.height))}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: `${nameOf(value)}, surah ${value}` }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => {
        const n = clamp(value + (e.nativeEvent.actionName === 'increment' ? 1 : -1));
        if (n !== value) change.current(n);
      }}
    >
      {/* The choice: a flat band behind the centre row. */}
      {height > 0 ? <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: pad, height: ROW, borderRadius: radius.control, backgroundColor: t.c.surface2 }} /> : null}
      {height > 0 ? (
        <Animated.ScrollView
          ref={list}
          contentOffset={opening}
          contentContainerStyle={{ paddingVertical: pad }}
          snapToInterval={ROW}
          decelerationRate="normal"
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={onScroll}
          onScrollBeginDrag={() => {
            if (settle.current) clearTimeout(settle.current);
            settle.current = null;
            user.current = true;
          }}
          onScrollEndDrag={() => {
            if (settle.current) clearTimeout(settle.current);
            settle.current = setTimeout(finish, SETTLE_MS);
          }}
          onMomentumScrollBegin={() => {
            if (settle.current) clearTimeout(settle.current);
            settle.current = null;
          }}
          onMomentumScrollEnd={finish}
          style={{ flex: 1 }}
        >
          {rows}
        </Animated.ScrollView>
      ) : null}
    </View>
  );
});

/**
 * What to be tested on, a page of its own over the reader: two wheels of surahs, From and To, set like
 * an alarm. To never comes before From: turning one past the other brings the other along. The range
 * and how many surahs it holds sit under the wheels, Start at the foot. The last range is remembered.
 */
function RangeTestSheetBody({
  visible,
  onClose,
  onStart,
  currentSurah,
}: {
  visible: boolean;
  onClose: () => void;
  onStart: (range: TestRange) => void;
  /** The surah the reader is on, where a first range starts. */
  currentSurah?: number;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [span, setSpan] = useState<Span>(AMMA);
  // The wheels wait for the last range, so they open turned to it.
  const [ready, setReady] = useState(false);

  // Opened: the last range again, or the surah being read, or Juz Amma.
  useEffect(() => {
    if (!visible) return;
    let live = true;
    setReady(false);
    void loadLast()
      .catch(() => null)
      .then((l) => {
        if (!live) return;
        setSpan((l && spanOf(l)) || (currentSurah ? { from: currentSurah, to: currentSurah } : AMMA));
        setReady(true);
      });
    return () => {
      live = false;
    };
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  // The page coming up: a cover fades from over it.
  const cover = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!visible) return;
    cover.setValue(1);
    Animated.timing(cover, { toValue: 0, duration: t.reduceMotion ? 0 : 220, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const setFrom = useCallback((n: number) => setSpan((s) => (s.from === n ? s : { from: n, to: Math.max(n, s.to) })), []);
  const setTo = useCallback((n: number) => setSpan((s) => (s.to === n ? s : { from: Math.min(n, s.from), to: n })), []);

  const juzAmma = () => {
    haptic.select();
    setSpan(AMMA);
  };

  const many = span.to - span.from + 1;
  const count = `${many} ${many === 1 ? 'surah' : 'surahs'}`;
  const label = span.from === span.to ? nameOf(span.from) : `${nameOf(span.from)} to ${nameOf(span.to)}`;
  const isAmma = span.from === AMMA.from && span.to === AMMA.to;

  const start = () => {
    const range = rangeOf(span);
    void storeLast(range);
    onStart(range);
  };

  if (!visible) return null;
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 30, backgroundColor: t.c.bg }]}>
      <SheetHeader
        title="Test a range"
        right={isAmma ? null : <Button label="Juz Amma" variant="ghost" compact onPress={juzAmma} accessibilityHint="An-Naba to An-Nas" />}
        onClose={onClose}
        top={insets.top + t.spacing.sm}
      />

      <View style={{ flexDirection: 'row', gap: t.spacing.sm, paddingHorizontal: t.spacing.xl }}>
        {(['From', 'To'] as const).map((l) => (
          <Text key={l} variant="caption" color="textSecondary" maxFontSizeMultiplier={1.4} importantForAccessibility="no" accessibilityElementsHidden style={{ flex: 1, textAlign: 'center' }}>
            {l}
          </Text>
        ))}
      </View>

      <View style={{ flex: 1, flexDirection: 'row', gap: t.spacing.sm, paddingHorizontal: t.spacing.xl, paddingVertical: t.spacing.sm }}>
        {ready ? (
          <>
            <Wheel label="From" value={span.from} onChange={setFrom} />
            <Wheel label="To" value={span.to} onChange={setTo} />
          </>
        ) : null}
      </View>

      <View style={{ paddingHorizontal: t.spacing.xl, paddingTop: t.spacing.sm, paddingBottom: insets.bottom + t.spacing.md, gap: t.spacing.md }}>
        <View accessible accessibilityLabel={`${label}, ${count}`} style={{ flexDirection: 'row', alignItems: 'baseline', gap: t.spacing.md }}>
          <Text variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.4} style={{ flex: 1 }}>
            {label}
          </Text>
          <Text variant="footnote" color="textSecondary" numberOfLines={1} maxFontSizeMultiplier={1.4} style={{ fontVariant: ['tabular-nums'] }}>
            {count}
          </Text>
        </View>
        <Button label="Start" solid fullWidth haptic="light" onPress={start} accessibilityHint={label} />
      </View>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: t.c.bg, opacity: cover }]} />
    </View>
  );
}

/** Redrawn only when what it's given changes (the reader redraws often while a recitation is followed). */
export const RangeTestSheet = React.memo(RangeTestSheetBody);
