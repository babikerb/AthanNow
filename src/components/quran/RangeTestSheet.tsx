import { Host, Picker, Text as SwiftText } from '@expo/ui/swift-ui';
import { pickerStyle, tag } from '@expo/ui/swift-ui/modifiers';
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SFSymbol } from 'sf-symbols-typescript';
import { getSurah } from '../../data/surahs';
import { Button } from '../../design/Button';
import { ListGroup, ListRow, SectionHeader } from '../../design/List';
import { SegmentedControl } from '../../design/SegmentedControl';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { space } from '../../theme/theme';
import { EMPTY_BOOK, rangeKey, streakOf, whenLabel, type TestBook } from '../../quran/rangeTest';
import { countOf, EMPTY_RANGE, loadLast, partLabel, partsOf, rangeLabel, roundsFor, storeLast, withPart, type RangeKind, type RangePart, type TestRange } from '../../quran/ranges';
import { loadBook, recentRanges } from '../../quran/testBook';
import { Sheet } from '../Sheet';

const KINDS: { value: RangeKind; label: string }[] = [
  { value: 'surah', label: 'Surah' },
  { value: 'juz', label: 'Juz' },
  { value: 'page', label: 'Page' },
];

/** Each wheel's height: three rows of it in view. */
const WHEEL = 132;

const itemLabel = (kind: RangeKind, n: number) => (kind === 'surah' ? `${n}. ${getSurah(n)?.transliteration ?? ''}` : kind === 'juz' ? `Juz ${n}` : `Page ${n}`);
const ITEMS: Record<RangeKind, number[]> = {
  surah: Array.from({ length: countOf('surah') }, (_, i) => i + 1),
  juz: Array.from({ length: countOf('juz') }, (_, i) => i + 1),
  page: Array.from({ length: countOf('page') }, (_, i) => i + 1),
};
// Where the wheels start for each kind: the end of the Quran, where most begin memorizing.
const START: Record<RangeKind, RangePart> = {
  surah: { kind: 'surah', from: 78, to: 114 },
  juz: { kind: 'juz', from: 30, to: 30 },
  page: { kind: 'page', from: 582, to: 604 },
};
const JUZ_AMMA: TestRange = { surahs: [], juz: [30], pages: [] };
const CUSTOM = 'custom';
const rangeOfPart = (p: RangePart) => withPart(EMPTY_RANGE, p);

function Wheel({ kind, value, onChange }: { kind: RangeKind; value: number; onChange: (n: number) => void }) {
  return (
    <Host style={{ height: WHEEL }}>
      <Picker selection={value} onSelectionChange={(n: number) => onChange(n)} modifiers={[pickerStyle('wheel')]}>
        {ITEMS[kind].map((n) => (
          <SwiftText key={n} modifiers={[tag(n)]}>
            {itemLabel(kind, n)}
          </SwiftText>
        ))}
      </Picker>
    </Host>
  );
}

type Option = { key: string; range: TestRange; icon: SFSymbol; hint?: string };

/**
 * What to be tested on, quick to start: the surah being read, the last range, Juz Amma and the ranges
 * tested lately, each with its last score and when; or a custom run of surahs, juz or pages on two
 * wheels. The choice is remembered. One Start.
 */
function RangeTestSheetBody({
  visible,
  onClose,
  onStart,
  onClosed,
  currentSurah,
}: {
  visible: boolean;
  onClose: () => void;
  onStart: (range: TestRange) => void;
  onClosed?: () => void;
  /** The surah the reader is on, offered first. */
  currentSurah?: number;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [kind, setKind] = useState<RangeKind>('surah');
  const [span, setSpan] = useState<RangePart>(START.surah);
  const [book, setBook] = useState<TestBook | null>(null);
  const [last, setLast] = useState<TestRange | null>(null);
  const [choice, setChoice] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // Opened: what's been tested, and the last choice (chosen again, the wheels set to it if it was one run).
  useEffect(() => {
    if (!visible) return;
    let live = true;
    setNow(Date.now());
    void Promise.all([loadBook().catch(() => EMPTY_BOOK), loadLast().catch(() => null)]).then(([b, l]) => {
      if (!live) return;
      setBook(b);
      setLast(l);
      setChoice((c) => {
        if (c) return c;
        if (!l) return currentSurah ? rangeKey({ surahs: [currentSurah], juz: [], pages: [] }) : rangeKey(JUZ_AMMA);
        return rangeKey(l);
      });
      const parts = l ? partsOf(l) : [];
      if (parts.length === 1) {
        setKind(parts[0].kind);
        setSpan(parts[0]);
      }
    });
    return () => {
      live = false;
    };
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const options = useMemo(() => {
    const out: Option[] = [];
    const add = (range: TestRange, icon: SFSymbol, hint?: string) => {
      const key = rangeKey(range);
      if (!out.some((o) => o.key === key)) out.push({ key, range, icon, hint });
    };
    if (currentSurah) add({ surahs: [currentSurah], juz: [], pages: [] }, 'book', 'The surah you are reading');
    if (last) add(last, 'clock.arrow.circlepath', 'The last range you chose');
    add(JUZ_AMMA, 'moon.stars', 'An-Naba to An-Nas');
    for (const r of recentRanges(book ?? EMPTY_BOOK, 3)) if (out.length < 5) add(r, 'clock');
    return out;
  }, [currentSurah, last, book]);

  const chooseKind = (k: RangeKind) => {
    setKind(k);
    setSpan(START[k]);
    setChoice(CUSTOM);
  };
  // From never past To, and To never before From.
  const setFrom = (n: number) => {
    setSpan((s) => ({ ...s, from: n, to: Math.max(n, s.to) }));
    setChoice(CUSTOM);
  };
  const setTo = (n: number) => {
    setSpan((s) => ({ ...s, to: n, from: Math.min(n, s.from) }));
    setChoice(CUSTOM);
  };

  const custom = useMemo(() => rangeOfPart(span), [span]);
  // The choice, or (gone from the list) the first there is.
  const selected = choice === CUSTOM || options.some((o) => o.key === choice) ? choice : options[0]?.key ?? CUSTOM;
  const chosen = selected === CUSTOM ? custom : options.find((o) => o.key === selected)?.range ?? custom;
  const streak = book ? streakOf(book.days, now) : 0;

  /** A range's row: its name, how many rounds, and when it was last tested and how it went. */
  const row = (key: string, range: TestRange, icon: SFSymbol, onPress: () => void, hint?: string, title = rangeLabel(range)) => {
    const rec = book?.ranges[rangeKey(range)];
    const rounds = roundsFor(range);
    return (
      <ListRow
        key={key}
        icon={icon}
        title={title}
        subtitle={rounds === 1 ? '1 round' : `${rounds} rounds`}
        detail={rec ? `Last tested ${whenLabel(rec.at, now)}` : undefined}
        value={rec ? `${rec.clean}/${rec.total}` : undefined}
        selected={key === selected}
        onPress={onPress}
        accessibilityHint={hint}
      />
    );
  };

  const start = () => {
    void storeLast(chosen);
    setLast(chosen);
    onStart(chosen);
  };

  return (
    <Sheet visible={visible} onClose={onClose} onClosed={onClosed} title="Test a range" subtitle={streak > 1 ? `${streak} day streak` : undefined} size="large">
      <ScrollView contentContainerStyle={{ paddingHorizontal: t.spacing.xl, paddingBottom: space.giant + space.huge + insets.bottom }}>
        <ListGroup>{options.map((o) => row(o.key, o.range, o.icon, () => setChoice(o.key), o.hint))}</ListGroup>

        <SectionHeader title="Custom" />
        <View style={{ gap: t.spacing.md }}>
          <ListGroup>{row(CUSTOM, custom, 'slider.horizontal.3', () => setChoice(CUSTOM), undefined, partLabel(span))}</ListGroup>
          <SegmentedControl options={KINDS} value={kind} onChange={chooseKind} />
          {/* From, then To, each a wheel the width of the sheet, so a surah's whole name shows. */}
          <View style={{ gap: t.spacing.xs }}>
            <Text variant="footnote" color="textSecondary" style={{ paddingHorizontal: t.spacing.xs }}>
              From
            </Text>
            <Wheel kind={kind} value={span.from} onChange={setFrom} />
          </View>
          <View style={{ gap: t.spacing.xs }}>
            <Text variant="footnote" color="textSecondary" style={{ paddingHorizontal: t.spacing.xs }}>
              To
            </Text>
            <Wheel kind={kind} value={span.to} onChange={setTo} />
          </View>
        </View>
      </ScrollView>

      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, gap: t.spacing.xs, paddingHorizontal: t.spacing.xl, paddingTop: t.spacing.md, paddingBottom: insets.bottom + t.spacing.sm, backgroundColor: t.c.bg }}>
        <Button label="Start" solid fullWidth onPress={start} accessibilityHint={rangeLabel(chosen)} />
      </View>
    </Sheet>
  );
}

/** Redrawn only when what it's given changes (the reader redraws often while a recitation is followed). */
export const RangeTestSheet = React.memo(RangeTestSheetBody);
