import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, FlatList, Pressable, StyleSheet, Text as RNText, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getSurah, SURAHS, type Surah } from '../../data/surahs';
import { Button } from '../../design/Button';
import { haptic } from '../../design/haptics';
import { PressableScale } from '../../design/PressableScale';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { arabicStyle, radius, space } from '../../theme/theme';
import { juzPages, loadLast, partsOf, storeLast, surahOfJuz, surahOfPage, type TestRange } from '../../quran/ranges';
import { SheetHeader, SheetSearchField } from '../Sheet';

/** Juz Amma as surahs: An-Naba to An-Nas (the juz opens with An-Naba's first ayah). */
const AMMA = { from: 78, to: 114 };

/** Every row the same height, so the list knows where each one is without measuring it. */
const ROW = (arabicStyle('name').lineHeight as number) + space.xxl;
/** Text in a row grows with Dynamic Type only so far: the rows keep their height. */
const ROW_TEXT_MAX = 1.15;

type Span = { from: number; to: number };
type Field = 'from' | 'to' | null;

const nameOf = (n: number) => getSurah(n)?.transliteration ?? `Surah ${n}`;
const ayahsIn = (s: Span) => SURAHS.reduce((sum, x) => (x.id >= s.from && x.id <= s.to ? sum + x.totalVerses : sum), 0);
const rangeOf = (s: Span): TestRange => ({ surahs: Array.from({ length: s.to - s.from + 1 }, (_, i) => s.from + i), juz: [], pages: [] });
/** "naba", "An-Naba", "an naba" and "78" all find An-Naba. */
const fold = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, '');

/** A range kept from before (or of juz and pages, from earlier builds) as surahs, first to last. */
function spanOf(r: TestRange): Span | null {
  const parts = partsOf(r);
  if (!parts.length) return null;
  const ends = parts.flatMap((p) => (p.kind === 'surah' ? [p.from, p.to] : p.kind === 'juz' ? [surahOfJuz(p.from), surahOfPage(juzPages(p.to)[1])] : [surahOfPage(p.from), surahOfPage(p.to)]));
  const from = Math.max(1, Math.min(...ends));
  return { from, to: Math.min(114, Math.max(from, ...ends)) };
}

/** One end of the range, From or To: touched, the next surah tapped in the list sets it. */
function EndField({ label, n, active, waiting, onPress }: { label: string; n: number; active: boolean; waiting: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <PressableScale
      onPress={onPress}
      haptic="select"
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`${label}, ${waiting ? 'not chosen' : nameOf(n)}`}
      accessibilityHint={active ? 'Tap a surah in the list' : `Choose where the range ${label === 'From' ? 'starts' : 'ends'}`}
      style={{ flex: 1, borderRadius: radius.card, backgroundColor: active ? t.c.surface2 : t.c.surface1 }}
    >
      <View style={{ paddingVertical: t.spacing.md, paddingHorizontal: t.spacing.lg, gap: t.spacing.xxs }}>
        <Text variant="footnote" color={active ? 'accentText' : 'textSecondary'} maxFontSizeMultiplier={1.4} style={{ fontWeight: '600' }}>
          {label}
        </Text>
        <Text variant="headline" color={waiting ? 'textTertiary' : 'text'} numberOfLines={1} maxFontSizeMultiplier={1.3}>
          {waiting ? 'Choose' : nameOf(n)}
        </Text>
        <Text variant="footnote" color="textSecondary" numberOfLines={1} maxFontSizeMultiplier={1.4} style={{ fontVariant: ['tabular-nums'] }}>
          {waiting ? ' ' : `Surah ${n}`}
        </Text>
      </View>
    </PressableScale>
  );
}

/**
 * A surah's row: its number, its name and how many ayahs, its Arabic name at the right. In the range,
 * a soft band runs behind it, one band from the first row to the last, rounded at both ends; the first
 * and last rows' numbers sit in a filled capsule.
 */
const SurahRow = React.memo(function SurahRow({ s, band, end, first, last, onPress }: { s: Surah; band: boolean; end: boolean; first: boolean; last: boolean; onPress: (n: number) => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={() => onPress(s.id)}
      accessibilityRole="button"
      accessibilityState={{ selected: band }}
      accessibilityLabel={`${s.id}, ${s.transliteration}, ${s.totalVerses} ayahs${first && last ? ', the range' : first ? ', start of the range' : last ? ', end of the range' : band ? ', in the range' : ''}`}
      style={{ height: ROW, justifyContent: 'center', paddingHorizontal: t.spacing.xl }}
    >
      {({ pressed }) => (
        <>
          {band || pressed ? (
            <View
              style={{
                position: 'absolute',
                left: t.spacing.sm,
                right: t.spacing.sm,
                top: 0,
                bottom: 0,
                backgroundColor: band ? t.c.accentSoft : t.c.surface1,
                borderTopLeftRadius: !band || first ? radius.lg : 0,
                borderTopRightRadius: !band || first ? radius.lg : 0,
                borderBottomLeftRadius: !band || last ? radius.lg : 0,
                borderBottomRightRadius: !band || last ? radius.lg : 0,
              }}
            />
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
            <View style={{ minWidth: space.xxxl + space.xs, height: space.xxl + space.xs, paddingHorizontal: t.spacing.sm, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: end ? t.c.accent : undefined }}>
              <Text variant="subhead" maxFontSizeMultiplier={ROW_TEXT_MAX} style={{ fontVariant: ['tabular-nums'], fontWeight: end ? '600' : '400', color: end ? t.c.onAccent : band ? t.c.accentText : t.c.textSecondary }}>
                {s.id}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="body" numberOfLines={1} maxFontSizeMultiplier={ROW_TEXT_MAX} style={{ fontWeight: end ? '600' : '400' }}>
                {s.transliteration}
              </Text>
              <Text variant="footnote" color="textSecondary" numberOfLines={1} maxFontSizeMultiplier={ROW_TEXT_MAX} style={{ fontVariant: ['tabular-nums'] }}>
                {`${s.totalVerses} ayahs`}
              </Text>
            </View>
            <RNText allowFontScaling={false} numberOfLines={1} style={[arabicStyle('name'), { color: band ? t.c.text : t.c.textSecondary }]}>
              {s.arabicName}
            </RNText>
          </View>
        </>
      )}
    </Pressable>
  );
});

/**
 * What to be tested on, a page of its own over the reader: From and To at the top, the 114 surahs
 * below, the range a band through them. Tap From (or To), then a surah; tapping a surah with neither
 * chosen starts a new range from it, the next tap its end (before it, the two swap). The range, its
 * size, and Start stay at the foot. The last range is remembered.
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
  const [field, setField] = useState<Field>(null);
  const [query, setQuery] = useState('');
  // The list waits for the last range, so it opens scrolled to where that starts.
  const [ready, setReady] = useState(false);
  const list = useRef<FlatList<Surah>>(null);

  // Opened: the last range again, or the surah being read, or Juz Amma.
  useEffect(() => {
    if (!visible) return;
    let live = true;
    setReady(false);
    setField(null);
    setQuery('');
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

  const shown = useMemo(() => {
    const q = fold(query);
    if (!q) return SURAHS;
    return SURAHS.filter((s) => String(s.id) === q || fold(s.transliteration).includes(q) || fold(s.translation).includes(q));
  }, [query]);

  const scrollTo = useCallback((n: number) => {
    list.current?.scrollToOffset({ offset: Math.max(0, (n - 2) * ROW), animated: !t.reduceMotion });
  }, [t.reduceMotion]);

  const choose = useCallback(
    (n: number) => {
      haptic.select();
      if (field === 'from') {
        setSpan((s) => ({ from: n, to: Math.max(n, s.to) }));
        setField('to');
      } else if (field === 'to') {
        setSpan((s) => (n < s.from ? { from: n, to: s.from } : { from: s.from, to: n }));
        setField(null);
      } else {
        // Neither end chosen: a new range starts here, and the next tap is its end.
        setSpan({ from: n, to: n });
        setField('to');
      }
      // Found by searching: the search gives way to the whole list, at the surah chosen.
      if (query) {
        setQuery('');
        requestAnimationFrame(() => scrollTo(n));
      }
    },
    [field, query, scrollTo],
  );

  const pickField = (f: 'from' | 'to') => {
    setField((now) => (now === f ? null : f));
    if (!query) scrollTo(f === 'from' ? span.from : span.to);
  };

  const juzAmma = () => {
    haptic.select();
    setSpan(AMMA);
    setField(null);
    setQuery('');
    requestAnimationFrame(() => scrollTo(AMMA.from));
  };

  const many = span.to - span.from + 1;
  const ayahs = useMemo(() => ayahsIn(span), [span]);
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

      {/* From and To: the one chosen is set by the next surah tapped. */}
      <View style={{ flexDirection: 'row', gap: t.spacing.sm, paddingHorizontal: t.spacing.xl, paddingBottom: t.spacing.md }}>
        <EndField label="From" n={span.from} active={field === 'from'} waiting={false} onPress={() => pickField('from')} />
        <EndField label="To" n={span.to} active={field === 'to'} waiting={field === 'to' && span.from === span.to} onPress={() => pickField('to')} />
      </View>

      <SheetSearchField placeholder="Search surahs" value={query} onChangeText={setQuery} returnKeyType="search" />

      {ready ? (
        <FlatList
          ref={list}
          data={shown}
          keyExtractor={(s) => String(s.id)}
          extraData={span}
          getItemLayout={(_, i) => ({ length: ROW, offset: ROW * i, index: i })}
          initialScrollIndex={query ? undefined : Math.max(0, span.from - 2)}
          initialNumToRender={14}
          windowSize={7}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingBottom: t.spacing.md }}
          renderItem={({ item: s }) => {
            const band = s.id >= span.from && s.id <= span.to;
            const first = s.id === span.from;
            const last = s.id === span.to;
            return <SurahRow s={s} band={band} end={first || last} first={first} last={last} onPress={choose} />;
          }}
          ListEmptyComponent={
            <View style={{ alignItems: 'center', paddingTop: t.spacing.xxxl, paddingHorizontal: t.spacing.xl }}>
              <Text variant="body" color="textSecondary">{`No surah called "${query.trim()}"`}</Text>
            </View>
          }
          style={{ flex: 1 }}
        />
      ) : (
        <View style={{ flex: 1 }} />
      )}

      {/* The range, how big it is, and Start, always in reach. */}
      <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.c.hairline, paddingHorizontal: t.spacing.xl, paddingTop: t.spacing.md, paddingBottom: insets.bottom + t.spacing.md, gap: t.spacing.md }}>
        <View accessible accessibilityLabel={`${label}, ${many} ${many === 1 ? 'surah' : 'surahs'}, ${ayahs} ayahs`}>
          <Text variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.4}>
            {label}
          </Text>
          <Text variant="footnote" color="textSecondary" numberOfLines={1} maxFontSizeMultiplier={1.4} style={{ fontVariant: ['tabular-nums'] }}>
            {`${many} ${many === 1 ? 'surah' : 'surahs'}, ${ayahs} ayahs`}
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
