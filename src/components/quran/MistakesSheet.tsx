import { SymbolView } from 'expo-symbols';
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';

import { getSurah } from '../../data/surahs';
import { ListGroup, ListRow, SectionHeader } from '../../design/List';
import { PressableScale } from '../../design/PressableScale';
import { SegmentedControl } from '../../design/SegmentedControl';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { accuracy, ayahKey, clearHistory, slipsBefore, troubleSpots, useRecitationHistory, type Recitation, type Slip } from '../../recitation/follow/history';
import type { FollowView } from '../../recitation/follow/useFollowAlong';
import { arabicStyle } from '../../theme/theme';
import { Sheet } from '../Sheet';

type Tab = 'now' | 'over';

const DAY = 24 * 60 * 60 * 1000;

const name = (surah: number) => getSurah(surah)?.transliteration ?? `Surah ${surah}`;
const place = (surah: number, ayah: number) => `${name(surah)} ${surah}:${ayah}`;

/** "Al-Mulk 1 to 12", or across surahs "Al-Ikhlas 1 to An-Nas 6". */
function span(r: Recitation): string {
  const [s0, a0, s1, a1] = [Math.floor(r.from / 1000), r.from % 1000, Math.floor(r.to / 1000), r.to % 1000];
  if (s0 === s1) return a0 === a1 ? place(s0, a0) : `${name(s0)} ${a0} to ${a1}`;
  return `${name(s0)} ${a0} to ${name(s1)} ${a1}`;
}

function when(at: number): string {
  const days = Math.floor((new Date().setHours(24, 0, 0, 0) - at) / DAY);
  if (days <= 0) return `Today, ${new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  if (days === 1) return 'Yesterday';
  if (days < 7) return new Date(at).toLocaleDateString([], { weekday: 'long' });
  return new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' });
}

/** The how-manyth time it has gone wrong there: "2nd time". */
const nth = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'} time`;

/** A slip, or a place slipped on: where, the words in the mushaf's face, a line under; tap to go there. */
function PlaceRow({ title, words, detail, onPress }: { title: string; words: string; detail: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <PressableScale onPress={onPress} scaleTo={1} haptic="select" accessibilityRole="button" accessibilityLabel={`${title}. ${detail}`} accessibilityHint="Goes to this ayah">
      {({ pressed }) => (
        <View style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, paddingHorizontal: t.spacing.lg, paddingVertical: t.spacing.md, backgroundColor: pressed ? t.c.surface2 : 'transparent' }}>
          <View style={{ flex: 1, gap: t.spacing.xxs }}>
            <Text variant="subhead" style={{ fontWeight: '600' }}>
              {title}
            </Text>
            {words ? (
              <Text style={[arabicStyle('small'), { color: t.c.text, textAlign: 'right', writingDirection: 'rtl' }]} numberOfLines={2}>
                {words}
              </Text>
            ) : null}
            <Text variant="footnote" color="textSecondary">
              {detail}
            </Text>
          </View>
          <SymbolView name="chevron.right" size={13} weight="semibold" tintColor={t.c.glyphQuiet} />
        </View>
      )}
    </PressableScale>
  );
}

/** What a slip was: words missed, said differently, or both. */
function slipKind(s: Slip): string {
  // A letter said for another: which, as the reciter will want to know.
  const letter = s.words.length === 1 ? s.words[0].letter : undefined;
  if (letter) return !letter.expected ? `A long ${letter.said} that isn't there` : letter.said ? `Said ${letter.said} for ${letter.expected}` : `${letter.expected} not said`;
  // A haraka said wrong: the word as it was said, vowelled.
  const vowels = s.words.length === 1 ? s.words[0].vowels : undefined;
  if (vowels) return `A haraka off: ${vowels}`;
  const peeked = s.words.filter((w) => w.kind === 'peeked').length;
  const missed = s.words.filter((w) => w.kind === 'missed').length;
  const wrong = s.words.length - missed - peeked;
  const parts = [missed ? 'Missed' : '', wrong ? 'Said differently' : '', peeked ? 'Peeked' : ''].filter(Boolean);
  return parts.length > 1 ? `${parts[0]}, ${parts.slice(1).join(', ').toLowerCase()}` : parts[0] ?? 'Missed';
}

/**
 * The reader's mistakes: this recitation's slips, each with how often it has gone wrong before; and over
 * time, the ayahs they keep slipping on, their recent recitations and how many words they get right.
 * All kept on the phone. Tap a place to go to it.
 */
function MistakesSheetBody({
  visible,
  onClose,
  view,
  onGoTo,
  surahs,
}: {
  visible: boolean;
  onClose: () => void;
  /** The recitation just followed, if its marks are still on the page. */
  view: FollowView | null;
  onGoTo: (surah: number, ayah: number) => void;
  /** The surahs on the page being read: Over time is about these only. */
  surahs: number[];
}) {
  const t = useTheme();
  const history = useRecitationHistory();
  const [tab, setTab] = useState<Tab>(view ? 'now' : 'over');
  // Opened after a recitation: the last recording first; from the mic's menu (none on the page): over time.
  useEffect(() => {
    if (visible) setTab(view ? 'now' : 'over');
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownTab: Tab = view ? tab : 'over';
  const everything = history ?? [];
  // Over time is about the surah being read (or the surahs on the page): recitations that reached them,
  // and the ayahs in them to practice.
  const scopeKey = surahs.join(',');
  const all = useMemo(
    () => everything.filter((r) => surahs.some((n) => Math.floor(r.from / 1000) <= n && n <= Math.floor(r.to / 1000))),
    [everything, scopeKey], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const spots = useMemo(() => troubleSpots(all).filter((x) => surahs.includes(x.surah)), [all, scopeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const month = useMemo(() => accuracy(all, 0), [all]);
  const names = surahs.map(name);
  const scopeName = names.length <= 1 ? names[0] ?? '' : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  const go = (surah: number, ayah: number) => {
    onClose();
    setTimeout(() => onGoTo(surah, ayah), 250);
  };
  const confirmClear = () =>
    Alert.alert('Clear history?', 'This can’t be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => void clearHistory() },
    ]);

  const now = view ? (
    <View style={{ gap: t.spacing.lg }}>
      {view.slips.length ? (
        <ListGroup>
          {view.slips.map((s, i) => {
            const before = slipsBefore(everything, s.surah, s.ayah, view.id);
            const words = s.words.map((w) => w.text ?? '').filter(Boolean).join(' ');
            return (
              <PlaceRow
                key={`${ayahKey(s.surah, s.ayah)}-${i}`}
                title={place(s.surah, s.ayah)}
                words={words}
                detail={before ? `${slipKind(s)}, ${nth(before + 1)}` : slipKind(s)}
                onPress={() => go(s.surah, s.ayah)}
              />
            );
          })}
        </ListGroup>
      ) : (
        <View style={{ alignItems: 'center', gap: t.spacing.sm, paddingVertical: t.spacing.xxl }}>
          <SymbolView name="checkmark.circle.fill" size={36} tintColor={t.c.success} style={{ width: 40, height: 40 }} />
          <Text variant="headline">No mistakes</Text>
        </View>
      )}
    </View>
  ) : null;

  const over =
    history == null ? null : !all.length ? (
      <View style={{ alignItems: 'center', gap: t.spacing.sm, paddingVertical: t.spacing.xxl, paddingHorizontal: t.spacing.xl }}>
        <SymbolView name="mic.fill" size={32} tintColor={t.c.textSecondary} style={{ width: 36, height: 36 }} />
        <Text variant="headline">No recitations yet</Text>
      </View>
    ) : (
      <View>
        <SectionHeader title={scopeName} />
        <ListGroup>
          <ListRow title="Recitations" value={`${month.recitations}`} />
          {month.share != null ? <ListRow title="Grade" value={`${Math.round(month.share * 100)}%`} /> : null}
        </ListGroup>

        <SectionHeader title="Ayahs to practice" />
        {spots.length ? (
          <ListGroup footer="Mistakes more than once">
            {spots.map((s) => (
              <PlaceRow
                key={ayahKey(s.surah, s.ayah)}
                title={place(s.surah, s.ayah)}
                words={s.words.join('  ')}
                detail={`${s.slipped} of ${s.recited} times`}
                onPress={() => go(s.surah, s.ayah)}
              />
            ))}
          </ListGroup>
        ) : (
          <Text variant="subhead" color="textSecondary" style={{ paddingHorizontal: t.spacing.lg }}>
            None yet
          </Text>
        )}

        <SectionHeader title="Recent recitations" />
        <ListGroup>
          {all.slice(0, 12).map((r) => (
            <ListRow
              key={r.id}
              title={span(r)}
              subtitle={r.memory ? `${when(r.at)}, from memory` : when(r.at)}
              value={r.slips.length ? (r.slips.length === 1 ? '1 mistake' : `${r.slips.length} mistakes`) : 'No mistakes'}
            />
          ))}
        </ListGroup>

        <View style={{ paddingTop: t.spacing.xxl }}>
          <ListGroup>
            <ListRow title="Clear history" icon="trash.fill" destructive onPress={confirmClear} />
          </ListGroup>
        </View>
      </View>
    );

  return (
    <Sheet visible={visible} onClose={onClose} title="Mistakes" size="large">
      <ScrollView contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.huge, gap: t.spacing.lg }}>
        {view ? (
          <SegmentedControl<Tab>
            options={[
              { value: 'now', label: 'Last recording' },
              { value: 'over', label: 'Over time' },
            ]}
            value={shownTab}
            onChange={setTab}
          />
        ) : null}
        {shownTab === 'now' ? now : over}
      </ScrollView>
    </Sheet>
  );
}

/** Redrawn only when what it's given changes (the reader redraws often while a recitation is followed). */
export const MistakesSheet = React.memo(MistakesSheetBody);
