import { SymbolView } from 'expo-symbols';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, ScrollView, StyleSheet, Text as RNText, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { micCue } from 'recitation-mic';
import { getSurah } from '../../data/surahs';
import { Button } from '../../design/Button';
import { haptic } from '../../design/haptics';
import { ListGroup, ListRow } from '../../design/List';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { nextInRange, pickRounds, rangeLabel, roundsFor, storeLast, type AyahRef, type TestRange } from '../../quran/ranges';
import { loadHistory } from '../../recitation/follow/history';
import { useFollowAlong } from '../../recitation/follow/useFollowAlong';
import { surahWords } from '../../recitation/follow/words';
import { arabicStyle, radius, space, TOUCH_TARGET } from '../../theme/theme';
import { Sheet } from '../Sheet';

/** The words given at the start of each round, to recite on from. */
const HINT = 3;
/** A round's first ayah shorter than this many words takes the next one too. */
const SHORT_AYAH = 8;
/** How long a finished round shows its result before the next one comes. */
const RESULT_MS = 1100;

type Result = { kind: 'clean' | 'missed' | 'wrong' | 'skipped'; slips: number; peeks: number };
type Round = { start: AyahRef; end: AyahRef; hint: string };

const placeOf = (r: Round) => {
  const name = getSurah(r.start.surah)?.transliteration ?? `Surah ${r.start.surah}`;
  if (r.end.surah !== r.start.surah) return `${name} ${r.start.ayah} on`;
  return r.end.ayah > r.start.ayah ? `${name} ${r.start.ayah} to ${r.end.ayah}` : `${name} ${r.start.ayah}`;
};
const resultLabel = (r: Result) =>
  r.kind === 'clean' ? (r.peeks ? `Clean, ${r.peeks} peeked` : 'Clean') : r.kind === 'skipped' ? 'Skipped' : r.kind === 'wrong' ? (r.slips > 1 ? `${r.slips} slips` : 'A word said differently') : r.slips > 1 ? `${r.slips} slips` : 'A word missed';

/**
 * A test on a range, a round at a time, as a sheikh tests: each round gives the first words of a
 * passage from somewhere in the range, and the reciter goes on from memory. The words show as they're
 * said; a slip is marked in its colour and the round goes on to its end. Then the rounds at a glance.
 */
export function RangeTestSession({ range, onClose }: { range: TestRange | null; onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const follow = useFollowAlong();
  const [rounds, setRounds] = useState<Round[]>([]);
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<Result[]>([]);
  const [placeHidden, setPlaceHidden] = useState(false);
  const [showing, setShowing] = useState<Result | null>(null);
  const finished = rounds.length > 0 && results.length >= rounds.length;
  const round = rounds[index];

  // A new test: its rounds, from the range and where the reciter has slipped before.
  const plan = useCallback(async (r: TestRange, only?: AyahRef[]) => {
    const history = await loadHistory().catch(() => []);
    const starts = only ?? pickRounds(r, Math.max(1, roundsFor(r)), history);
    const out: Round[] = [];
    for (const start of starts) {
      const words = await surahWords(start.surah).catch(() => []);
      const count = words.filter((w) => w.ayah === start.ayah).length;
      const next = count && count < SHORT_AYAH ? nextInRange(r, start) : null;
      const hint = words.filter((w) => w.ayah === start.ayah).slice(0, HINT).map((w) => w.text ?? w.heard).join(' ');
      out.push({ start, end: next ?? start, hint });
    }
    setResults([]);
    setIndex(0);
    setShowing(null);
    setRounds(out);
  }, []);

  useEffect(() => {
    if (!range) return;
    void storeLast(range);
    void plan(range);
    return () => void follow.stop();
  }, [range]); // eslint-disable-line react-hooks/exhaustive-deps

  // Each round listens from its first ayah to its last.
  useEffect(() => {
    if (!round || finished || showing) return;
    void follow.begin(round.start.surah, round.start.ayah, true, round.end.surah, { until: round.end, keepGoing: true, endCue: false });
  }, [round, finished]); // eslint-disable-line react-hooks/exhaustive-deps

  // The round being listened to: until it is, the follower's words are the last round's.
  const [live, setLive] = useState(-1);
  useEffect(() => {
    if (follow.phase.kind === 'listening') setLive(index);
  }, [follow.phase.kind, index]);

  // The round's words, from the follower's list.
  const card = live === index ? follow.card : null;
  const passage = useMemo(() => {
    if (!card || !round) return [];
    const inIt = (s: number, a: number) =>
      (s > round.start.surah || (s === round.start.surah && a >= round.start.ayah)) && (s < round.end.surah || (s === round.end.surah && a <= round.end.ayah));
    return card.words.map((w, i) => ({ w, i })).filter(({ w }) => inIt(w.surah ?? round.start.surah, w.ayah));
  }, [card, round]);

  const settle = useCallback(
    (skipped: boolean) => {
      if (!round) return;
      let missed = 0, wrong = 0, peeks = 0;
      if (!skipped && card) {
        let prev = '';
        for (const { i } of passage) {
          const st = card.status[i];
          if ((st === 'missed' || st === 'wrong') && prev !== st) st === 'missed' ? missed++ : wrong++;
          prev = st === 'missed' || st === 'wrong' ? st : '';
          if (card.peeked.has(i)) peeks++;
        }
      }
      const result: Result = skipped ? { kind: 'skipped', slips: 0, peeks: 0 } : { kind: wrong ? 'wrong' : missed ? 'missed' : 'clean', slips: missed + wrong, peeks };
      if (!skipped) (result.kind === 'clean' ? haptic.success : haptic.warning)();
      setShowing(result);
      setTimeout(() => {
        setResults((rs) => {
          const next = [...rs, result];
          if (next.length >= rounds.length) micCue('end');
          return next;
        });
        setShowing(null);
        setIndex((n) => n + 1);
      }, skipped ? 0 : RESULT_MS);
    },
    [round, card, passage, rounds.length],
  );

  // A round recited to its end.
  useEffect(() => {
    if (follow.phase.kind === 'done' && !showing) settle(false);
  }, [follow.phase.kind]); // eslint-disable-line react-hooks/exhaustive-deps

  const skip = useCallback(async () => {
    await follow.stop();
    settle(true);
  }, [follow, settle]);

  // The top card swipes away to skip.
  const dx = useRef(new Animated.Value(0)).current;
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
        onPanResponderMove: (_, g) => dx.setValue(g.dx),
        onPanResponderRelease: (_, g) => {
          if (Math.abs(g.dx) > width * 0.3) {
            Animated.timing(dx, { toValue: Math.sign(g.dx) * width, duration: 160, useNativeDriver: true }).start(() => {
              dx.setValue(0);
              void skip();
            });
          } else Animated.spring(dx, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
        },
      }),
    [dx, width, skip],
  );

  const status = (() => {
    if (showing) return resultLabel(showing);
    switch (follow.phase.kind) {
      case 'downloading':
        return `Downloading ${Math.round(follow.phase.progress * 100)}%`;
      case 'preparing':
        return 'Getting ready';
      case 'listening':
        return 'Listening';
      case 'denied':
        return 'Allow the microphone in Settings';
      case 'error':
        return "Couldn't listen. Skip to go on";
      default:
        return '';
    }
  })();

  const segColor = (i: number) => {
    const r = results[i];
    if (!r) return i === index ? t.c.text : t.c.hairline;
    return r.kind === 'wrong' ? t.c.danger : r.kind === 'missed' ? t.c.warning : r.kind === 'skipped' ? t.c.glyphQuiet : t.c.textSecondary;
  };

  const words = !passage.length ? (
    <RNText style={[arabicStyle('ayah'), { color: t.c.text, textAlign: 'right', writingDirection: 'rtl' }]}>{round?.hint ?? ''}</RNText>
  ) : (
    <RNText style={[arabicStyle('ayah'), { color: t.c.text, textAlign: 'right', writingDirection: 'rtl' }]}>
      {passage.map(({ w, i }, k) => {
        const st = card?.status[i];
        const slip = st === 'missed' || st === 'wrong';
        const shown = k < HINT || (card != null && i <= card.shown) || slip || !!card?.peeked.has(i);
        const color = !shown ? 'transparent' : st === 'wrong' ? t.c.danger : st === 'missed' ? t.c.warning : card?.peeked.has(i) ? t.c.textSecondary : t.c.text;
        return (
          <RNText key={i} style={{ color }}>
            {(w.text ?? w.heard) + ' '}
          </RNText>
        );
      })}
    </RNText>
  );

  const weak = rounds.filter((_, i) => results[i] && results[i].kind !== 'clean').map((r) => r.start);
  const clean = results.filter((r) => r.kind === 'clean').length;

  return (
    <Sheet visible={!!range} onClose={onClose} title={finished ? 'How it went' : 'Test'} subtitle={range ? rangeLabel(range) : undefined} size="large">
      {finished ? (
        <ScrollView contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingBottom: insets.bottom + t.spacing.xxl, gap: t.spacing.lg }}>
          <View style={{ alignItems: 'center', paddingVertical: t.spacing.lg, gap: t.spacing.xs }}>
            <Text variant="display">{`${clean} of ${rounds.length}`}</Text>
            <Text variant="subhead" color="textSecondary">
              {clean === rounds.length ? 'Every round clean' : 'Rounds recited clean'}
            </Text>
          </View>
          <ListGroup>
            {rounds.map((r, i) => (
              <ListRow key={i} title={placeOf(r)} value={results[i] ? resultLabel(results[i]) : ''} />
            ))}
          </ListGroup>
          <View style={{ gap: t.spacing.sm }}>
            {weak.length ? <Button label="Test the weak ones again" fullWidth onPress={() => range && void plan(range, weak)} /> : null}
            <Button label="Done" variant="secondary" fullWidth onPress={onClose} />
          </View>
        </ScrollView>
      ) : (
        <View style={{ flex: 1, paddingHorizontal: t.spacing.lg, paddingBottom: insets.bottom + t.spacing.md }}>
          {/* The rounds still to come, stacked behind the one being recited. */}
          <View style={{ flex: 1, marginTop: t.spacing.lg }}>
            {[2, 1].map((d) =>
              index + d < rounds.length ? (
                <View
                  key={d}
                  style={[StyleSheet.absoluteFill, { top: -d * space.sm, left: d * space.md, right: d * space.md, bottom: d * space.lg, borderRadius: radius.card, borderCurve: 'continuous', backgroundColor: t.c.surface1, opacity: 1 - d * 0.3 }]}
                />
              ) : null,
            )}
            {round ? (
              <Animated.View
                {...pan.panHandlers}
                style={[
                  StyleSheet.absoluteFill,
                  {
                    borderRadius: radius.card,
                    borderCurve: 'continuous',
                    backgroundColor: t.c.surface1,
                    padding: t.spacing.xl,
                    transform: [{ translateX: dx }, { rotate: dx.interpolate({ inputRange: [-width, width], outputRange: ['-8deg', '8deg'] }) }],
                  },
                ]}
              >
                <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1 }} showsVerticalScrollIndicator={false}>
                  {words}
                </ScrollView>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: t.spacing.sm }}>
                  <Text variant="subhead" color="textSecondary">
                    {placeHidden ? '' : placeOf(round)}
                  </Text>
                  <Pressable onPress={() => setPlaceHidden((h) => !h)} hitSlop={10} accessibilityRole="button" accessibilityLabel={placeHidden ? 'Show the surah and ayah' : 'Hide the surah and ayah'} style={{ width: TOUCH_TARGET, height: TOUCH_TARGET, alignItems: 'flex-end', justifyContent: 'center' }}>
                    <SymbolView name={placeHidden ? 'eye.slash' : 'eye'} size={17} tintColor={t.c.glyphQuiet} style={{ width: space.xl, height: space.xl }} />
                  </Pressable>
                </View>
              </Animated.View>
            ) : null}
          </View>

          {/* Where the test is: a segment a round, each in the colour of how it went. */}
          <View style={{ marginTop: t.spacing.xl, gap: t.spacing.sm }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text variant="footnote" color="textSecondary">
                {status}
              </Text>
              <Text variant="footnote" style={{ fontWeight: '600' }}>
                {rounds.length ? `Round ${Math.min(index + 1, rounds.length)} of ${rounds.length}` : ''}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', gap: space.xs }}>
              {rounds.map((_, i) => (
                <View key={i} style={{ flex: 1, height: space.xs, borderRadius: radius.pill, backgroundColor: segColor(i) }} />
              ))}
            </View>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: t.spacing.lg }}>
            <Pressable
              onPress={() => follow.peek('word')}
              onLongPress={() => follow.peek('ayah')}
              accessibilityRole="button"
              accessibilityLabel="Peek at the next word"
              accessibilityHint="Hold to see the rest of the ayah"
              style={{ width: 52, height: 52, borderRadius: radius.pill, backgroundColor: t.c.surface1, alignItems: 'center', justifyContent: 'center' }}
            >
              <SymbolView name="eye" size={18} weight="semibold" tintColor={t.c.text} style={{ width: space.xxl, height: space.xxl }} />
            </Pressable>
            <Pressable
              onPress={() => void skip()}
              accessibilityRole="button"
              accessibilityLabel="Skip this round"
              style={{ width: 52, height: 52, borderRadius: radius.pill, backgroundColor: t.c.surface1, alignItems: 'center', justifyContent: 'center' }}
            >
              <SymbolView name="forward.end.fill" size={18} weight="semibold" tintColor={t.c.text} style={{ width: space.xxl, height: space.xxl }} />
            </Pressable>
          </View>
        </View>
      )}
    </Sheet>
  );
}
