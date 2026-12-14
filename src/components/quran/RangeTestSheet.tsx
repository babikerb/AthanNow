import { Host, Picker, Text as SwiftText } from '@expo/ui/swift-ui';
import { pickerStyle, tag } from '@expo/ui/swift-ui/modifiers';
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getSurah } from '../../data/surahs';
import { Button } from '../../design/Button';
import { SegmentedControl } from '../../design/SegmentedControl';
import { smooth } from '../../design/motion';
import { SwipeList } from '../../design/SwipeList';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import {
  countOf,
  EMPTY_RANGE,
  isEmpty,
  loadLast,
  loadSaved,
  partLabel,
  partsOf,
  rangeLabel,
  roundsFor,
  storeSaved,
  withoutPart,
  withPart,
  type RangeKind,
  type RangePart,
  type SavedRange,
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
 * added to the range as many times as wanted, the parts listed under them. Ranges can be kept.
 */
function RangeTestSheetBody({ visible, onClose, onStart }: { visible: boolean; onClose: () => void; onStart: (range: TestRange) => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [kind, setKind] = useState<RangeKind>('surah');
  const [span, setSpan] = useState<RangePart>(START.surah);
  const [range, setRange] = useState<TestRange>(EMPTY_RANGE);
  const [saved, setSaved] = useState<SavedRange[]>([]);

  useEffect(() => {
    if (!visible) return;
    void loadLast().then(setRange);
    void loadSaved().then(setSaved);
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
  const rounds = useMemo(() => roundsFor(toTest), [toTest]);

  const save = () =>
    Alert.prompt(
      'Save this range',
      'A name to find it by.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Save',
          onPress: (name?: string) => {
            const next = [...saved, { ...toTest, id: `${Date.now()}`, name: name?.trim() || rangeLabel(toTest) }];
            setSaved(next);
            void storeSaved(next);
          },
        },
      ],
      'plain-text',
      rangeLabel(toTest),
    );
  const removeSaved = (id: string) => {
    const next = saved.filter((s) => s.id !== id);
    setSaved(next);
    void storeSaved(next);
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Test a range" subtitle={`${rangeLabel(toTest)}, ${rounds} rounds`} size="large">
      <ScrollView contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingBottom: 120 + insets.bottom, gap: t.spacing.xl }}>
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
          <Button label={`Add ${partLabel(span)}`} variant="secondary" icon="plus" fullWidth onPress={() => {
              smooth();
              setRange((r) => withPart(r, span));
            }} />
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

        {saved.length ? (
          <View style={{ gap: t.spacing.xs }}>
            <Text variant="footnote" color="textSecondary" style={{ paddingHorizontal: t.spacing.xs }}>
              Saved ranges
            </Text>
            <SwipeList rows={saved.map((s) => ({ key: s.id, title: s.name, value: `${roundsFor(s)} rounds`, onPress: () => onStart(s) }))} onDelete={removeSaved} />
          </View>
        ) : null}
      </ScrollView>

      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: t.spacing.sm, paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.md, paddingBottom: insets.bottom + t.spacing.sm, backgroundColor: t.c.bg }}>
        {parts.length ? <Button label="Clear" variant="secondary" onPress={() => {
          smooth();
          setRange(EMPTY_RANGE);
        }} /> : null}
        <Button label="Save" variant="secondary" onPress={save} />
        <View style={{ flex: 1 }}>
          <Button label={`Start, ${rounds} rounds`} fullWidth onPress={() => onStart(toTest)} />
        </View>
      </View>
    </Sheet>
  );
}

/** Redrawn only when what it's given changes (the reader redraws often while a recitation is followed). */
export const RangeTestSheet = React.memo(RangeTestSheetBody);
