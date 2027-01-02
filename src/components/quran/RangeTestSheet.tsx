import { Host, Picker, Text as SwiftText } from '@expo/ui/swift-ui';
import { pickerStyle, tag } from '@expo/ui/swift-ui/modifiers';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getSurah } from '../../data/surahs';
import { Button } from '../../design/Button';
import { SegmentedControl } from '../../design/SegmentedControl';
import { SwipeList } from '../../design/SwipeList';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { space } from '../../theme/theme';
import {
  countOf,
  EMPTY_RANGE,
  isEmpty,
  loadLast,
  partLabel,
  partsOf,
  rangeLabel,
  storeLast,
  withoutPart,
  withPart,
  type RangeKind,
  type RangePart,
  type TestRange,
} from '../../quran/ranges';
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

/**
 * What to be tested on, as Tarteel picks it: surahs, juz or pages on two wheels, from one to another,
 * added to the range as many times as wanted, the parts listed under them. The last range tested
 * comes back the first time it opens.
 */
function RangeTestSheetBody({ visible, onClose, onStart, onClosed }: { visible: boolean; onClose: () => void; onStart: (range: TestRange) => void; onClosed?: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [kind, setKind] = useState<RangeKind>('surah');
  const [span, setSpan] = useState<RangePart>(START.surah);
  const [range, setRange] = useState<TestRange>(EMPTY_RANGE);
  // The range lasts while the app is open (closing the sheet keeps it); the first opening brings
  // back the last range tested, listed under the wheels.
  const loaded = useRef(false);
  useEffect(() => {
    if (!visible || loaded.current) return;
    loaded.current = true;
    void loadLast()
      .catch(() => null)
      .then((l) => {
        if (!l) return;
        setRange((r) => (isEmpty(r) ? l : r));
        const first = partsOf(l)[0];
        if (first) {
          setKind(first.kind);
          setSpan(first);
        }
      });
  }, [visible]);

  const chooseKind = (k: RangeKind) => {
    setKind(k);
    setSpan(START[k]);
  };
  // From never past To, and To never before From.
  const setFrom = (n: number) => setSpan((s) => ({ ...s, from: n, to: Math.max(n, s.to) }));
  const setTo = (n: number) => setSpan((s) => ({ ...s, to: n, from: Math.min(n, s.from) }));

  const parts = useMemo(() => partsOf(range), [range]);
  // Nothing added yet: the wheels' choice is the range.
  const toTest = useMemo(() => (isEmpty(range) ? withPart(EMPTY_RANGE, span) : range), [range, span]);

  const start = () => {
    void storeLast(toTest);
    onStart(toTest);
  };

  return (
    <Sheet visible={visible} onClose={onClose} onClosed={onClosed} title="Test a range" subtitle={rangeLabel(toTest)} size="large">
      <ScrollView contentContainerStyle={{ paddingHorizontal: t.spacing.xl, paddingBottom: space.giant + space.huge + insets.bottom, gap: t.spacing.xl }}>
        <View style={{ gap: t.spacing.md }}>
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
          <Button label={`Add ${partLabel(span)}`} variant="secondary" icon="plus" fullWidth onPress={() => setRange((r) => withPart(r, span))} />
        </View>

        {parts.length ? (
          <View style={{ gap: t.spacing.xs }}>
            <Text variant="footnote" color="textSecondary" style={{ paddingHorizontal: t.spacing.xs }}>
              Your range
            </Text>
            <SwipeList
              deleteLabel="Remove"
              rows={parts.map((p) => ({
                key: `${p.kind}:${p.from}`,
                title: partLabel(p),
                value: p.kind === 'surah' ? (p.from === p.to ? 'Surah' : 'Surahs') : p.kind === 'juz' ? 'Juz' : p.from === p.to ? 'Page' : 'Pages',
              }))}
              onDelete={(key) => {
                const p = parts.find((x) => `${x.kind}:${x.from}` === key);
                if (p) setRange((r) => withoutPart(r, p));
              }}
            />
          </View>
        ) : null}

      </ScrollView>

      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: t.spacing.sm, paddingHorizontal: t.spacing.xl, paddingTop: t.spacing.md, paddingBottom: insets.bottom + t.spacing.sm, backgroundColor: t.c.bg }}>
        {parts.length ? <Button label="Clear" variant="destructive" onPress={() => setRange(EMPTY_RANGE)} /> : null}
        <View style={{ flex: 1 }}>
          <Button label="Start" fullWidth haptic="light" onPress={start} accessibilityHint={rangeLabel(toTest)} />
        </View>
      </View>
    </Sheet>
  );
}

/** Redrawn only when what it's given changes (the reader redraws often while a recitation is followed). */
export const RangeTestSheet = React.memo(RangeTestSheetBody);
