import { SymbolView } from 'expo-symbols';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, ScrollView, StyleSheet, Text as RNText, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getSurah } from '../../data/surahs';
import { Button } from '../../design/Button';
import { haptic } from '../../design/haptics';
import { PressableScale } from '../../design/PressableScale';
import { SegmentedControl } from '../../design/SegmentedControl';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { arabicStyle, radius, space, TOUCH_TARGET, type as typeScale } from '../../theme/theme';
import { EMPTY_BOOK, rangeKey, streakOf, whenLabel, type TestBook } from '../../quran/rangeTest';
import { ayahCount, countOf, EMPTY_RANGE, loadLast, partsOf, rangeLabel, roundsFor, storeLast, surahOfJuz, surahOfPage, withPart, type RangeKind, type RangePart, type TestRange } from '../../quran/ranges';
import { loadBook, recentRanges } from '../../quran/testBook';
import { JUZ_START } from '../../utils/mushaf';
import { SheetHeader } from '../Sheet';

const KINDS: { value: RangeKind; label: string }[] = [
  { value: 'surah', label: 'Surah' },
  { value: 'juz', label: 'Juz' },
  { value: 'page', label: 'Page' },
];

// Where each kind starts: the end of the Quran, where most begin memorizing.
const START: Record<RangeKind, RangePart> = {
  surah: { kind: 'surah', from: 78, to: 114 },
  juz: { kind: 'juz', from: 30, to: 30 },
  page: { kind: 'page', from: 582, to: 604 },
};
const JUZ_AMMA: TestRange = { surahs: [], juz: [30], pages: [] };
const rangeOfPart = (p: RangePart) => withPart(EMPTY_RANGE, p);
const NOUN: Record<RangeKind, [string, string]> = { surah: ['surah', 'surahs'], juz: ['juz', 'juz'], page: ['page', 'pages'] };

// ---- The dial ----

/** The room each mark takes on the dial: a surah's, a juz's, a page's. */
const STEP: Record<RangeKind, number> = { surah: space.md, juz: space.xxxl, page: space.sm };
/** The dial's height, its marks standing up from the bottom of it. */
const TRACK = space.huge + space.md;
const MARK = space.xxs;
const LONGEST = 286;
const JUZ_PAGE = new Set(JUZ_START);

/**
 * How tall a mark stands. A surah's by how long it is (Al-Baqarah tallest, the short surahs at the
 * end of the Quran low), so the dial reads as the shape of the Quran; a juz every fifth taller; a page
 * taller where a juz starts, and every tenth.
 */
function markHeight(kind: RangeKind, n: number): number {
  if (kind === 'surah') return space.md + (TRACK - space.lg - space.md) * Math.sqrt((getSurah(n)?.totalVerses ?? 1) / LONGEST);
  if (kind === 'juz') return n % 5 === 0 ? space.huge : space.xxxl;
  return JUZ_PAGE.has(n) ? space.huge : n % 10 === 0 ? space.xxl : space.md;
}

/** The marks, drawn once for a kind: they never change while the dial turns. */
const Marks = React.memo(function Marks({ kind, color }: { kind: RangeKind; color: string }) {
  const step = STEP[kind];
  const items = useMemo(() => Array.from({ length: countOf(kind) }, (_, i) => i + 1), [kind]);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: TRACK }}>
      {items.map((n) => (
        <View key={n} style={{ width: MARK, marginHorizontal: (step - MARK) / 2, height: markHeight(kind, n), borderRadius: radius.pill, backgroundColor: color }} />
      ))}
    </View>
  );
});

/** What a number on the dial is called, for VoiceOver and the ends. */
const nameOf = (kind: RangeKind, n: number) => (kind === 'surah' ? getSurah(n)?.transliteration ?? `Surah ${n}` : kind === 'juz' ? `Juz ${n}` : `Page ${n}`);

/**
 * A dial of every surah (or juz, or page), turned sideways with the finger under a fixed needle, a
 * tick felt at each one it passes, settling on one. The span chosen is a band on it between its two
 * ends, each end a handle; the dial moves the end being set. VoiceOver: swipe up or down to step.
 */
function Dial({ kind, span, end, onChange, dimmed }: { kind: RangeKind; span: RangePart; end: 'from' | 'to'; onChange: (n: number) => void; dimmed: boolean }) {
  const t = useTheme();
  const step = STEP[kind];
  const count = countOf(kind);
  const value = span[end];
  const [width, setWidth] = useState(0);
  const pad = width / 2 - step / 2;
  const list = useRef<ScrollView>(null);
  // The number under the needle, as last seen turning.
  const under = useRef(value);
  // Turned to a number from outside (the other end chosen, a quick pick): the numbers passed on
  // the way there aren't choices.
  const driving = useRef<number | null>(null);
  const lastTick = useRef(0);
  // Where the dial opens (for each kind, as it's drawn again): given once, never while it turns.
  const opening = useMemo(() => ({ x: (value - 1) * step, y: 0 }), [kind, width]); // eslint-disable-line react-hooks/exhaustive-deps

  const clear = useCallback(() => {
    driving.current = null;
  }, []);
  useEffect(() => {
    if (!width || value === under.current) return;
    driving.current = value;
    under.current = value;
    list.current?.scrollTo({ x: (value - 1) * step, animated: !t.reduceMotion });
    const done = setTimeout(clear, 700);
    return () => clearTimeout(done);
  }, [value, width]); // eslint-disable-line react-hooks/exhaustive-deps

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const n = Math.min(count, Math.max(1, Math.round(e.nativeEvent.contentOffset.x / step) + 1));
    if (driving.current != null) {
      if (n === driving.current) driving.current = null;
      return;
    }
    if (n === under.current) return;
    under.current = n;
    const now = Date.now();
    if (now - lastTick.current > 24) {
      lastTick.current = now;
      haptic.select();
    }
    onChange(n);
  };

  const by = (d: number) => {
    const n = Math.min(count, Math.max(1, value + d));
    if (n === value) return;
    haptic.select();
    onChange(n);
  };

  const at = (n: number) => (n - 1) * step;
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={end === 'from' ? 'From' : 'To'}
      accessibilityValue={{ text: nameOf(kind, value) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => by(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ height: TRACK + space.xl, opacity: dimmed ? 0.4 : 1 }}
    >
      {width ? (
        <ScrollView
          key={kind}
          ref={list}
          horizontal
          showsHorizontalScrollIndicator={false}
          snapToInterval={step}
          decelerationRate="fast"
          scrollEventThrottle={16}
          onScroll={onScroll}
          onScrollBeginDrag={clear}
          onMomentumScrollEnd={clear}
          contentOffset={opening}
          contentContainerStyle={{ paddingHorizontal: pad, paddingTop: space.xl }}
        >
          <View>
            {/* The span: a band from its first to its last, a handle at each end. */}
            <View style={{ position: 'absolute', top: 0, bottom: 0, left: at(span.from), width: (span.to - span.from + 1) * step, borderRadius: radius.sm, backgroundColor: t.c.accentSoft }} />
            <Marks kind={kind} color={t.c.glyphQuiet} />
            {[span.from, span.to].map((n, i) => (
              <View key={i} style={{ position: 'absolute', bottom: 0, height: TRACK, left: at(n) + step / 2 - MARK, width: MARK * 2, borderRadius: radius.pill, backgroundColor: t.c.accent }} />
            ))}
          </View>
        </ScrollView>
      ) : null}
      {/* The needle: fixed at the middle, the dial turning under it. */}
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: width / 2 - MARK, width: MARK * 2, alignItems: 'center' }}>
        <SymbolView name="arrowtriangle.down.fill" size={space.md} tintColor={t.c.text} style={{ width: space.md, height: space.md, marginTop: space.xxs }} />
        <View style={{ flex: 1, width: MARK, marginTop: space.xxs, borderRadius: radius.pill, backgroundColor: t.c.text }} />
      </View>
    </View>
  );
}

// ---- The ends ----

/** One end of the span: what it is (a surah's Arabic name, a juz or a page, and where it is), and
 *  touched, it's the end the dial sets. */
function End({ kind, n, label, active, onPress }: { kind: RangeKind; n: number; label: string; active: boolean; onPress: () => void }) {
  const t = useTheme();
  const surah = kind === 'surah' ? n : kind === 'juz' ? surahOfJuz(n) : surahOfPage(n);
  const s = getSurah(surah);
  const line = arabicStyle('name').lineHeight as number;
  return (
    <PressableScale
      onPress={onPress}
      haptic={active ? 'none' : 'select'}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`${label}, ${nameOf(kind, n)}`}
      accessibilityHint={active ? 'Turn the dial to change it' : 'Sets this end with the dial'}
      style={{ flex: 1, borderRadius: radius.card, backgroundColor: active ? t.c.surface2 : t.c.surface1 }}
    >
      <View style={{ alignItems: 'center', paddingVertical: t.spacing.md, paddingHorizontal: t.spacing.md, gap: t.spacing.xxs }}>
        <Text variant="footnote" color={active ? 'accentText' : 'textSecondary'} maxFontSizeMultiplier={1.4}>
          {label}
        </Text>
        <View style={{ height: line, justifyContent: 'center' }}>
          {kind === 'surah' ? (
            <RNText allowFontScaling={false} numberOfLines={1} style={[arabicStyle('name'), { color: t.c.text }]}>
              {s?.arabicName ?? ''}
            </RNText>
          ) : (
            <Text variant="title2" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ fontVariant: ['tabular-nums'] }}>
              {nameOf(kind, n)}
            </Text>
          )}
        </View>
        <Text variant="subhead" color="textSecondary" numberOfLines={1} maxFontSizeMultiplier={1.4} style={{ fontVariant: ['tabular-nums'] }}>
          {kind === 'surah' ? `${n} ${s?.transliteration ?? ''}` : s?.transliteration ?? ''}
        </Text>
      </View>
    </PressableScale>
  );
}

/** A figure and what it counts. */
function Figure({ value, label }: { value: string; label: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <Text variant="title2" maxFontSizeMultiplier={1.3} style={{ fontVariant: ['tabular-nums'] }}>
        {value}
      </Text>
      <Text variant="footnote" color="textSecondary" maxFontSizeMultiplier={1.4}>
        {label}
      </Text>
    </View>
  );
}

type Pick = { key: string; label: string; range: TestRange };

/**
 * What to be tested on, a screen of its own over the reader: Surah, Juz or Page, then the span on a
 * dial, its two ends above it, what it holds as figures (how many, ayahs, rounds) and how it went
 * last time, a few quick picks (the surah being read, the last range, Juz Amma), one Start. Nothing
 * scrolls at the usual text sizes. The choice is remembered.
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
  /** The surah the reader is on, offered first. */
  currentSurah?: number;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [kind, setKind] = useState<RangeKind>('surah');
  const [spans, setSpans] = useState<Record<RangeKind, RangePart>>(START);
  const [end, setEnd] = useState<'from' | 'to'>('from');
  // A quick pick of more than one run (a last range of surahs and pages): it stands until the dial is touched.
  const [pick, setPick] = useState<TestRange | null>(null);
  const [book, setBook] = useState<TestBook | null>(null);
  const [last, setLast] = useState<TestRange | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const span = spans[kind];

  /** A range put on the dial: one run of it sets its kind and ends; more than one stands as it is. */
  const show = useCallback((r: TestRange) => {
    const parts = partsOf(r);
    if (parts.length === 1) {
      setKind(parts[0].kind);
      setSpans((s) => ({ ...s, [parts[0].kind]: parts[0] }));
      setPick(null);
    } else setPick(r);
    setEnd('from');
  }, []);

  // Opened: what's been tested, and the last choice, on the dial again.
  useEffect(() => {
    if (!visible) return;
    let live = true;
    setNow(Date.now());
    void Promise.all([loadBook().catch(() => EMPTY_BOOK), loadLast().catch(() => null)]).then(([b, l]) => {
      if (!live) return;
      setBook(b);
      setLast(l);
      if (l) show(l);
      else if (currentSurah) show({ surahs: [currentSurah], juz: [], pages: [] });
    });
    return () => {
      live = false;
    };
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  // The screen coming up: a cover fades from over it.
  const cover = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!visible) return;
    cover.setValue(1);
    Animated.timing(cover, { toValue: 0, duration: t.reduceMotion ? 0 : 220, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const picks = useMemo(() => {
    const out: Pick[] = [];
    const add = (range: TestRange, label: string) => {
      const key = rangeKey(range);
      if (out.length < 3 && !out.some((o) => o.key === key)) out.push({ key, label, range });
    };
    if (currentSurah) add({ surahs: [currentSurah], juz: [], pages: [] }, 'Reading');
    if (last) add(last, 'Last');
    add(JUZ_AMMA, 'Juz Amma');
    for (const r of recentRanges(book ?? EMPTY_BOOK, 3)) add(r, 'Recent');
    return out;
  }, [currentSurah, last, book]);

  const chooseKind = (k: RangeKind) => {
    setKind(k);
    setPick(null);
  };
  // From never past To, and To never before From.
  const turn = (n: number) => {
    setPick(null);
    setSpans((s) => {
      const p = s[kind];
      const next = end === 'from' ? { ...p, from: n, to: Math.max(n, p.to) } : { ...p, to: n, from: Math.min(n, p.from) };
      return { ...s, [kind]: next };
    });
  };
  const chooseEnd = (e: 'from' | 'to') => {
    setEnd(e);
    setPick(null);
  };

  const chosen = useMemo(() => pick ?? rangeOfPart(span), [pick, span]);
  const key = rangeKey(chosen);
  const figures = useMemo(() => ({ ayahs: ayahCount(chosen), rounds: roundsFor(chosen) }), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const rec = book?.ranges[key];
  const streak = book ? streakOf(book.days, now) : 0;
  const many = span.to - span.from + 1;

  // At large text sizes only, the page scrolls.
  const [tall, setTall] = useState(false);
  const room = useRef({ view: 0, content: 0 });
  const measure = (view?: number, content?: number) => {
    if (view != null) room.current.view = view;
    if (content != null) room.current.content = content;
    const { view: v, content: c } = room.current;
    setTall(v > 0 && c > v + 1);
  };

  const start = () => {
    void storeLast(chosen);
    setLast(chosen);
    onStart(chosen);
  };

  if (!visible) return null;
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 30, backgroundColor: t.c.bg }]}>
      <SheetHeader title="Test a range" subtitle={streak > 1 ? `${streak} day streak` : undefined} onClose={onClose} top={insets.top + t.spacing.sm} />
      <ScrollView
        scrollEnabled={tall}
        onLayout={(e) => measure(e.nativeEvent.layout.height)}
        onContentSizeChange={(_, h) => measure(undefined, h)}
        showsVerticalScrollIndicator={tall}
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: t.spacing.xl, paddingBottom: insets.bottom + t.spacing.md, gap: t.spacing.lg }}
      >
        <SegmentedControl options={KINDS} value={kind} onChange={chooseKind} />

        <View style={{ flex: 1, justifyContent: 'center', gap: t.spacing.lg }}>
          {/* The two ends, From and To: the one touched is set by the dial. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm, opacity: pick ? 0.4 : 1 }}>
            <End kind={kind} n={span.from} label="From" active={!pick && end === 'from'} onPress={() => chooseEnd('from')} />
            <SymbolView name="arrow.right" size={typeScale.scale.footnote.size} tintColor={t.c.glyphQuiet} style={{ width: space.lg, height: space.lg }} />
            <End kind={kind} n={span.to} label="To" active={!pick && end === 'to'} onPress={() => chooseEnd('to')} />
          </View>

          <View style={{ marginHorizontal: -t.spacing.xl }}>
            <Dial kind={kind} span={span} end={end} onChange={turn} dimmed={!!pick} />
          </View>

          {/* What the span holds, and how it went last time. */}
          <View style={{ gap: t.spacing.sm }}>
            <View accessible accessibilityLabel={`${pick ? rangeLabel(chosen) : `${many} ${NOUN[kind][many === 1 ? 0 : 1]}`}, ${figures.ayahs} ayahs, ${figures.rounds} rounds`} style={{ flexDirection: 'row' }}>
              {pick ? null : <Figure value={String(many)} label={NOUN[kind][many === 1 ? 0 : 1]} />}
              <Figure value={String(figures.ayahs)} label="ayahs" />
              <Figure value={String(figures.rounds)} label={figures.rounds === 1 ? 'round' : 'rounds'} />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: t.spacing.lg, minHeight: typeScale.scale.footnote.line }}>
              {pick ? (
                <Text variant="footnote" color="textSecondary" numberOfLines={1}>
                  {rangeLabel(chosen)}
                </Text>
              ) : null}
              {rec ? (
                <>
                  <Text variant="footnote" color="textSecondary" style={{ fontVariant: ['tabular-nums'] }}>{`Last ${rec.clean}/${rec.total}, ${whenLabel(rec.at, now)}`}</Text>
                  {rec.times > 1 ? <Text variant="footnote" color="textSecondary" style={{ fontVariant: ['tabular-nums'] }}>{`Best ${rec.bestClean}/${rec.bestTotal}`}</Text> : null}
                </>
              ) : null}
            </View>
          </View>
        </View>

        {/* Quick picks, side by side. */}
        <View style={{ flexDirection: 'row', gap: t.spacing.sm }}>
          {picks.map((p) => {
            const on = p.key === key;
            return (
              <PressableScale
                key={p.key}
                haptic="select"
                onPress={() => show(p.range)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${p.label}, ${rangeLabel(p.range)}`}
                style={{ flex: 1, minHeight: TOUCH_TARGET + t.spacing.md, borderRadius: radius.control, backgroundColor: on ? t.c.accentSoft : t.c.surface1 }}
              >
                <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: t.spacing.sm, paddingVertical: t.spacing.sm }}>
                  <Text variant="caption" color={on ? 'accentText' : 'textSecondary'} numberOfLines={1} maxFontSizeMultiplier={1.4}>
                    {p.label}
                  </Text>
                  <Text variant="subhead" color={on ? 'accentText' : 'text'} numberOfLines={1} maxFontSizeMultiplier={1.4}>
                    {rangeLabel(p.range)}
                  </Text>
                </View>
              </PressableScale>
            );
          })}
        </View>

        <Button label="Start" solid fullWidth haptic="light" onPress={start} accessibilityHint={rangeLabel(chosen)} />
      </ScrollView>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: t.c.bg, opacity: cover }]} />
    </View>
  );
}

/** Redrawn only when what it's given changes (the reader redraws often while a recitation is followed). */
export const RangeTestSheet = React.memo(RangeTestSheetBody);
