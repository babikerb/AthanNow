import { SymbolView } from 'expo-symbols';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { PanResponder, Pressable, ScrollView, StyleSheet, Text as RNText, useWindowDimensions, View } from 'react-native';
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
import { toArabicNumber } from '../../utils/quran';
import { arabicStyle, palette, radius, space, TOUCH_TARGET } from '../../theme/theme';
import { Glass } from '../../design/Glass';
import { Sheet } from '../Sheet';

/** The words given at the start of each round, to recite on from. */
const HINT = 3;
/** A round runs whole ayahs to about this many words: two or three lines of the mushaf. */
const ROUND_WORDS = 30;
/** An ayah isn't added past this many words, unless the round is still short of this. */
const ROUND_MAX = 55;
const ROUND_MIN = 15;
/** So few words left to the surah's end are recited with the round: it ends with the surah. */
const SURAH_TAIL = 12;
/** How long a round's result shows ("hasbuk" said) before the next card comes. */
const RESULT_MS = 2000;
/** The count before each round, in seconds, as Tarteel counts in a question. */
const COUNT_FROM = 3;
/** Each card's glass has its own tint. */
const tintOf = (i: number) => palette.testCards[i % palette.testCards.length];

type Result = { kind: 'clean' | 'missed' | 'wrong' | 'skipped'; slips: number; peeks: number };
/** A word of a round's passage, as printed. */
type CardWord = { surah: number; ayah: number; pos: number; text: string };
type Round = { start: AyahRef; end: AyahRef; words: CardWord[] };
const wordKey = (s: number, a: number, p: number) => s * 1_000_000 + a * 1000 + p;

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
  // The count before a round (3, 2, 1), and the round it has counted in: listening starts only then.
  const [count, setCount] = useState<number | null>(null);
  const [ready, setReady] = useState(-1);
  const counting = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const countIn = useCallback((round: number) => {
    if (counting.current) clearInterval(counting.current);
    setCount(COUNT_FROM);
    haptic.select();
    let n = COUNT_FROM;
    counting.current = setInterval(() => {
      n--;
      if (n > 0) {
        setCount(n);
        haptic.select();
        return;
      }
      if (counting.current) clearInterval(counting.current);
      counting.current = null;
      setCount(null);
      setReady(round);
    }, 1000);
  }, []);
  useEffect(() => () => void (counting.current && clearInterval(counting.current)), []);
  const finished = rounds.length > 0 && results.length >= rounds.length;
  const round = rounds[index];

  // A new test: its rounds, from the range and where the reciter has slipped before.
  const plan = useCallback(async (r: TestRange, only?: AyahRef[]) => {
    const history = await loadHistory().catch(() => []);
    const want = only ? only.length : Math.max(1, roundsFor(r));
    // More starts than rounds: one whose passage would overlap an earlier round's is passed over.
    const starts = only ?? pickRounds(r, want * 3, history);
    const within = (a: AyahRef, x: Round) => a.surah === x.start.surah && a.ayah >= x.start.ayah && a.ayah <= x.end.ayah;
    const overlaps = (x: Round) => out.some((o) => within(x.start, o) || within(x.end, o) || within(o.start, x));
    const out: Round[] = [];
    // Rounds that would overlap one already in: used only if the range is too small for the rounds.
    const spare: Round[] = [];
    for (const start of starts) {
      if (out.length >= want) break;
      const words = await surahWords(start.surah).catch(() => []);
      // Whole ayahs, in the range and in the surah, until there's a passage to recite: a stop that
      // makes sense, never one or two short ayahs, never running on for a page.
      const len = (a: number) => words.filter((w) => w.ayah === a).length;
      let end = start;
      let total = len(start.ayah);
      for (;;) {
        const next = nextInRange(r, end);
        if (!next || next.surah !== start.surah) break;
        const n = len(next.ayah);
        if (total >= ROUND_WORDS || (total + n > ROUND_MAX && total >= ROUND_MIN)) break;
        end = next;
        total += n;
      }
      // A few words short of the surah's end: on to it.
      const lastAyah = words.length ? words[words.length - 1].ayah : end.ayah;
      const left = words.filter((w) => w.ayah > end.ayah).length;
      if (left > 0 && left <= SURAH_TAIL) {
        let e = end;
        for (let next = nextInRange(r, e); next && next.surah === start.surah; next = nextInRange(r, e)) e = next;
        if (e.ayah === lastAyah) end = e;
      }
      // Every word of the passage, to lay the card out whole from the start: the words to come as boxes.
      const after = end.surah !== start.surah ? await surahWords(end.surah).catch(() => []) : [];
      const all = [...words.map((w) => ({ ...w, surah: start.surah })), ...after.map((w) => ({ ...w, surah: end.surah }))];
      const inIt = (w: { surah: number; ayah: number }) =>
        (w.surah > start.surah || w.ayah >= start.ayah) && (w.surah < end.surah || w.ayah <= end.ayah) && (w.surah === start.surah || w.surah === end.surah);
      const round: Round = { start, end, words: all.filter(inIt).map((w) => ({ surah: w.surah, ayah: w.ayah, pos: w.pos, text: w.text ?? w.heard })) };
      if (!only && overlaps(round)) {
        spare.push(round);
        continue;
      }
      out.push(round);
    }
    while (out.length < want && spare.length) out.push(spare.shift()!);
    setResults([]);
    setIndex(0);
    setShowing(null);
    setReady(-1);
    setRounds(out);
    if (out.length) countIn(0);
  }, [countIn]);

  useEffect(() => {
    if (!range) return;
    void storeLast(range);
    void plan(range);
    return () => void follow.stop();
  }, [range]); // eslint-disable-line react-hooks/exhaustive-deps

  // Each round listens from its first ayah to its last.
  useEffect(() => {
    if (!round || finished || showing || ready !== index) return;
    void follow.begin(round.start.surah, round.start.ayah, true, round.end.surah, { until: round.end, keepGoing: true, endCue: false });
  }, [round, finished, ready]); // eslint-disable-line react-hooks/exhaustive-deps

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
      // Every round ends as a teacher ends it: "hasbuk", then a pause before the next.
      micCue('end');
      setShowing(result);
      setTimeout(() => {
        setResults((rs) => [...rs, result]);
        setShowing(null);
        // The next card comes up and counts in.
        if (index + 1 < rounds.length) countIn(index + 1);
        setIndex(index + 1);
      }, skipped ? 0 : RESULT_MS);
    },
    [round, card, passage, index, rounds.length, countIn],
  );

  // A round recited to its end.
  useEffect(() => {
    if (follow.phase.kind === 'done' && !showing) settle(false);
  }, [follow.phase.kind]); // eslint-disable-line react-hooks/exhaustive-deps

  const skip = useCallback(async () => {
    if (showing || count != null) return;
    await follow.stop();
    settle(true);
  }, [follow, settle, showing, count]);

  // The top card swipes away to skip.
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
        // The glass isn't moved (glass that moves isn't drawn right): the words go, the next card comes.
        onPanResponderRelease: (_, g) => {
          if (Math.abs(g.dx) > width * 0.25) void skip();
        },
      }),
    [width, skip],
  );

  const status = (() => {
    if (showing) return resultLabel(showing);
    if (count != null) return 'Get ready';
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

  // The follower's index for each word of the card, to read its status.
  const indexOf = useMemo(() => {
    const m = new Map<number, number>();
    for (const { w, i } of passage) m.set(wordKey(w.surah ?? round?.start.surah ?? 0, w.ayah, w.pos), i);
    return m;
  }, [passage, round]);

  // The passage laid out whole, right to left: the first words given, the words said as they're said,
  // and what's still to come of each ayah as one box (so where each ayah ends is in view), then the
  // ayah's end marker.
  const ink = arabicStyle('ayah');
  const words = (() => {
    const list = round?.words ?? [];
    const out: React.ReactNode[] = [];
    let hidden: CardWord[] = [];
    const box = () => {
      if (!hidden.length) return;
      const first = hidden[0];
      out.push(
        <View key={`box${first.surah}:${first.ayah}:${first.pos}`} accessibilityElementsHidden style={{ maxWidth: '100%', flexDirection: 'row-reverse', flexWrap: 'wrap', columnGap: t.spacing.sm, borderRadius: radius.sm, backgroundColor: t.c.surface2, paddingHorizontal: t.spacing.xs }}>
          {hidden.map((h) => (
            <RNText key={h.pos} style={[ink, { color: 'transparent' }]}>
              {h.text}
            </RNText>
          ))}
        </View>,
      );
      hidden = [];
    };
    list.forEach((w, k) => {
      const i = indexOf.get(wordKey(w.surah, w.ayah, w.pos));
      const st = i != null ? card?.status[i] : undefined;
      const slip = st === 'missed' || st === 'wrong';
      const peeked = i != null && !!card?.peeked.has(i);
      // A round ended: the whole passage shows, to read over before the next card.
      const shown = k < HINT || showing != null || (i != null && card != null && i <= card.shown) || slip || peeked;
      if (shown) {
        box();
        const color = st === 'wrong' ? t.c.danger : st === 'missed' ? t.c.warning : peeked ? t.c.textSecondary : t.c.text;
        out.push(
          <RNText key={`${w.surah}:${w.ayah}:${w.pos}`} style={[ink, { color }]}>
            {w.text}
          </RNText>,
        );
      } else hidden.push(w);
      const last = k === list.length - 1 || list[k + 1].ayah !== w.ayah || list[k + 1].surah !== w.surah;
      if (last) {
        box();
        out.push(
          <RNText key={`end${w.surah}:${w.ayah}`} style={[ink, { color: t.c.textSecondary }]}>
            {toArabicNumber(w.ayah)}
          </RNText>,
        );
      }
    });
    return <View style={{ flexDirection: 'row-reverse', flexWrap: 'wrap', alignItems: 'center', rowGap: t.spacing.xs, columnGap: t.spacing.sm }}>{out}</View>;
  })();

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
                <View key={d} style={[StyleSheet.absoluteFill, { top: -d * space.sm, left: d * space.md, right: d * space.md, bottom: d * space.lg, opacity: 1 - d * 0.3 }]}>
                  <Glass tint={tintOf(index + d)} style={{ flex: 1, borderRadius: radius.card }} />
                </View>
              ) : null,
            )}
            {round ? (
              <View
                {...pan.panHandlers}
                style={StyleSheet.absoluteFill}
              >
                <Glass tint={tintOf(index)} style={{ flex: 1, borderRadius: radius.card, padding: t.spacing.xl }}>
                {count != null ? (
                  // The count in: the round's number, then 3, 2, 1, and the words come.
                  <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: t.spacing.xs }} accessible accessibilityLiveRegion="assertive" accessibilityLabel={`Round ${index + 1} in ${count}`}>
                    <Text variant="footnote" color="textSecondary">
                      {`Round ${index + 1}`}
                    </Text>
                    <Text variant="hero" style={{ fontVariant: ['tabular-nums'] }}>
                      {String(count)}
                    </Text>
                  </View>
                ) : (
                  <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }} showsVerticalScrollIndicator={false}>
                    {words}
                  </ScrollView>
                )}
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: t.spacing.sm }}>
                  <Text variant="subhead" color="textSecondary">
                    {placeHidden ? '' : placeOf(round)}
                  </Text>
                  <Pressable onPress={() => setPlaceHidden((h) => !h)} hitSlop={10} accessibilityRole="button" accessibilityLabel={placeHidden ? 'Show the surah and ayah' : 'Hide the surah and ayah'} style={{ width: TOUCH_TARGET, height: TOUCH_TARGET, alignItems: 'flex-end', justifyContent: 'center' }}>
                    <SymbolView name={placeHidden ? 'eye.slash' : 'eye'} size={17} tintColor={t.c.glyphQuiet} style={{ width: space.xl, height: space.xl }} />
                  </Pressable>
                </View>
                </Glass>
              </View>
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
