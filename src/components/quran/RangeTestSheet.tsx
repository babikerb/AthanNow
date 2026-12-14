import { SymbolView } from 'expo-symbols';
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SURAHS } from '../../data/surahs';
import { Button } from '../../design/Button';
import { ListGroup, ListRow } from '../../design/List';
import { SegmentedControl } from '../../design/SegmentedControl';
import { SwipeToDelete } from '../../design/SwipeToDelete';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import {
  EMPTY_RANGE,
  isEmpty,
  juzPages,
  loadLast,
  loadSaved,
  rangeLabel,
  roundsFor,
  storeSaved,
  TOTAL_PAGES,
  type RangeKind,
  type SavedRange,
  type TestRange,
} from '../../quran/ranges';
import { space } from '../../theme/theme';
import { Sheet } from '../Sheet';

const KINDS: { value: RangeKind; label: string }[] = [
  { value: 'surah', label: 'Surah' },
  { value: 'juz', label: 'Juz' },
  { value: 'page', label: 'Page' },
];

type Row = { kind: RangeKind; n: number; title: string; subtitle?: string };

const ROWS: Record<RangeKind, Row[]> = {
  surah: SURAHS.map((s) => ({ kind: 'surah', n: s.id, title: `${s.id}  ${s.transliteration}`, subtitle: `${s.totalVerses} ayahs` })),
  juz: Array.from({ length: 30 }, (_, i) => {
    const [a, b] = juzPages(i + 1);
    return { kind: 'juz' as const, n: i + 1, title: `Juz ${i + 1}`, subtitle: `Pages ${a} to ${b}` };
  }),
  page: Array.from({ length: TOTAL_PAGES }, (_, i) => ({ kind: 'page' as const, n: i + 1, title: `Page ${i + 1}` })),
};

const field = (k: RangeKind): keyof TestRange => (k === 'surah' ? 'surahs' : k === 'juz' ? 'juz' : 'pages');

/**
 * What to be tested on: any mix of surahs, juz and pages, as one range, and the ranges kept to test
 * again. The rounds follow the size of the range.
 */
export function RangeTestSheet({ visible, onClose, onStart }: { visible: boolean; onClose: () => void; onStart: (range: TestRange) => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [kind, setKind] = useState<RangeKind>('surah');
  const [range, setRange] = useState<TestRange>(EMPTY_RANGE);
  const [saved, setSaved] = useState<SavedRange[]>([]);

  useEffect(() => {
    if (!visible) return;
    void loadLast().then(setRange);
    void loadSaved().then(setSaved);
  }, [visible]);

  const rounds = useMemo(() => roundsFor(range), [range]);
  const has = (r: Row) => range[field(r.kind)].includes(r.n);
  const toggle = (r: Row) =>
    setRange((cur) => {
      const f = field(r.kind);
      const list = cur[f].includes(r.n) ? cur[f].filter((x) => x !== r.n) : [...cur[f], r.n].sort((a, b) => a - b);
      return { ...cur, [f]: list };
    });

  const save = () =>
    Alert.prompt('Save this range', 'A name to find it by.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Save',
        onPress: (name?: string) => {
          const next = [...saved, { ...range, id: `${Date.now()}`, name: name?.trim() || rangeLabel(range) }];
          setSaved(next);
          void storeSaved(next);
        },
      },
    ], 'plain-text', rangeLabel(range));
  const remove = (id: string) => {
    const next = saved.filter((s) => s.id !== id);
    setSaved(next);
    void storeSaved(next);
  };

  const head = (
    <View style={{ gap: t.spacing.md, paddingBottom: t.spacing.md }}>
      {saved.length ? (
        <View style={{ gap: t.spacing.xs }}>
          <Text variant="footnote" color="textSecondary" header style={{ paddingHorizontal: t.spacing.xs }}>
            Saved ranges
          </Text>
          <ListGroup>
            {saved.map((s) => (
              <SwipeToDelete key={s.id} onDelete={() => remove(s.id)}>
                <ListRow title={s.name} value={`${roundsFor(s)} rounds`} onPress={() => onStart(s)} accessibilityHint="Starts a test on this range" />
              </SwipeToDelete>
            ))}
          </ListGroup>
        </View>
      ) : null}
      <SegmentedControl options={KINDS} value={kind} onChange={setKind} />
    </View>
  );

  return (
    <Sheet visible={visible} onClose={onClose} title="Test a range" subtitle={isEmpty(range) ? 'Choose what to recite' : rangeLabel(range)} size="large">
      <FlatList
        data={ROWS[kind]}
        keyExtractor={(r) => `${r.kind}${r.n}`}
        ListHeaderComponent={head}
        contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingBottom: 120 + insets.bottom }}
        initialNumToRender={20}
        renderItem={({ item, index }) => (
          <View
            style={{
              backgroundColor: t.c.surface1,
              borderTopLeftRadius: index === 0 ? t.radii.control : 0,
              borderTopRightRadius: index === 0 ? t.radii.control : 0,
              borderBottomLeftRadius: index === ROWS[kind].length - 1 ? t.radii.control : 0,
              borderBottomRightRadius: index === ROWS[kind].length - 1 ? t.radii.control : 0,
              borderTopWidth: index ? 0.5 : 0,
              borderTopColor: t.c.hairline,
              overflow: 'hidden',
            }}
          >
            <ListRow
              title={item.title}
              subtitle={item.subtitle}
              selected={has(item)}
              onPress={() => toggle(item)}
              accessory={has(item) ? <SymbolView name="checkmark" size={15} weight="semibold" tintColor={t.c.accent} style={{ width: space.lg, height: space.lg }} /> : <View />}
            />
          </View>
        )}
      />
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: t.spacing.sm, paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.md, paddingBottom: insets.bottom + t.spacing.sm, backgroundColor: t.c.bg }}>
        {!isEmpty(range) ? (
          <Button label="Clear" variant="secondary" onPress={() => setRange(EMPTY_RANGE)} />
        ) : null}
        {!isEmpty(range) ? <Button label="Save" variant="secondary" onPress={save} /> : null}
        <View style={{ flex: 1 }}>
          <Button label={isEmpty(range) ? 'Choose a range' : `Start, ${rounds} rounds`} fullWidth disabled={isEmpty(range)} onPress={() => onStart(range)} />
        </View>
      </View>
    </Sheet>
  );
}
