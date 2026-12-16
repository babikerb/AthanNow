import { SymbolView } from 'expo-symbols';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Animated, AppState, Easing, Pressable, ScrollView, StyleSheet, Text as RNText, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ayahText } from 'quran-reader';
import { micCue } from 'recitation-mic';
import { getSurah } from '../../data/surahs';
import { Button } from '../../design/Button';
import { haptic } from '../../design/haptics';
import { ListGroup, ListRow } from '../../design/List';
import { Text } from '../../design/Text';
import { FadeIn, Skeleton, SkeletonGroup, SkeletonLines } from '../../design/Skeleton';
import { useTheme } from '../../design/theme';
import { inRange, nextInRange, pageOfAyah, pickRounds, rangeLabel, roundsFor, TOTAL_PAGES, type AyahRef, type TestRange } from '../../quran/ranges';
import { loadHistory } from '../../recitation/follow/history';
import { noteGoodMoment } from '../../utils/review';
import { useFollowAlong } from '../../recitation/follow/useFollowAlong';
import { surahWords } from '../../recitation/follow/words';
import { ensureFont, fetchMushafPage, glyph } from '../../utils/mushaf';
import { arabicStyle, palette, radius, space, TOUCH_TARGET } from '../../theme/theme';
import { GlassButton } from '../../design/Glass';
import Svg, { Circle } from 'react-native-svg';
import { SheetHeader } from '../Sheet';

/** The words given at the start of each round, to recite on from. */
const HINT = 3;
/** A round runs whole ayahs to about this many words: two or three lines of the mushaf. */
const ROUND_WORDS = 30;
/** An ayah isn't added past this many words, unless the round is still short of this. */
const ROUND_MAX = 55;
const ROUND_MIN = 15;
/** So few words left to the surah's end are recited with the round: it ends with the surah. */
const SURAH_TAIL = 12;
/** How many ayahs back a round may open to start at the beginning of a thought. */
const THOUGHT_BACK = 3;

/** Whether an ayah ends its sentence (its translation ends on a full stop, a question or an
 *  exclamation, maybe closing a quote), so the next one begins a thought. Unknown: taken as ending. */
function endsThought(surah: number, ayah: number): boolean {
  try {
    const t = ayahText(surah, ayah).translation.trim();
    return !t || /[.!?]["”’\])]*\s*$/.test(t);
  } catch {
    return true;
  }
}
/** How long a round's result shows ("hasbuk" said) before the next card comes. */
const RESULT_MS = 2000;
// A card thrown off the stack (a count, a round done, a round skipped).
const THROW_MS = 420;
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
// The count's ring.
const RING = space.giant * 2 + space.xxxl;
const RING_R = RING / 2 - space.xs;
const RING_C = 2 * Math.PI * RING_R;
/** The count before each round, in seconds, as Tarteel counts in a question. */
const COUNT_FROM = 3;
/** Each card's glass has its own tint. */
const tintOf = (i: number) => palette.testCards[i % palette.testCards.length];

type Result = { kind: 'clean' | 'missed' | 'wrong' | 'skipped'; slips: number; peeks: number };
/** A word of a round's passage, as printed. */
type CardWord = { surah: number; ayah: number; pos: number; glyph: string; font: string; end: boolean };
type Round = { start: AyahRef; end: AyahRef; words: CardWord[] };
const wordKey = (s: number, a: number, p: number) => s * 1_000_000 + a * 1000 + p;

const placeOf = (r: Round) => {
  const name = getSurah(r.start.surah)?.transliteration ?? `Surah ${r.start.surah}`;
  if (r.end.surah !== r.start.surah) return `${name} ${r.start.ayah} on`;
  return r.end.ayah > r.start.ayah ? `${name} ${r.start.ayah} to ${r.end.ayah}` : `${name} ${r.start.ayah}`;
};
/** A round's end in a word or two, and what's worth knowing beside it. */
const resultTitle = (r: Result) =>
  r.kind === 'clean' ? 'Clean' : r.kind === 'skipped' ? 'Skipped' : r.slips > 1 ? `${r.slips} slips` : r.kind === 'wrong' ? 'A word said differently' : 'A word missed';
const resultDetail = (r: Result) =>
  r.peeks ? (r.peeks === 1 ? 'One word peeked' : `${r.peeks} words peeked`) : r.kind === 'clean' ? 'All from memory' : 'Marked on the page';
const resultLabel = (r: Result) =>
  r.kind === 'clean' ? (r.peeks ? `Clean, ${r.peeks} peeked` : 'Clean') : r.kind === 'skipped' ? 'Skipped' : r.kind === 'wrong' ? (r.slips > 1 ? `${r.slips} slips` : 'A word said differently') : r.slips > 1 ? `${r.slips} slips` : 'A word missed';

/**
 * The passage as the mushaf prints it: each word (and each ayah's end marker) as its glyph in its
 * page's QCF font, the reader's own faces. Its pages fetched, and their fonts loaded.
 */
async function mushafWords(start: AyahRef, end: AyahRef): Promise<CardWord[]> {
  const from = pageOfAyah(start.surah, start.ayah);
  const to = Math.min(TOTAL_PAGES, pageOfAyah(end.surah, end.ayah) + 1);
  const key = (s: number, a: number) => s * 1000 + a;
  const lo = key(start.surah, start.ayah);
  const hi = key(end.surah, end.ayah);
  const out: CardWord[] = [];
  for (let p = from; p <= to; p++) {
    const page = await fetchMushafPage(p).catch(() => null);
    if (!page) continue;
    for (const line of page.lines)
      for (const w of line.words) {
        if ((w.type !== 'word' && w.type !== 'end') || !w.verse_key) continue;
        const [s, a] = w.verse_key.split(':').map(Number);
        const k = key(s, a);
        if (k < lo || k > hi) continue;
        out.push({ surah: s, ayah: a, pos: w.position ?? 0, glyph: glyph(w), font: w.font, end: w.type === 'end' });
      }
  }
  await Promise.all([...new Set(out.map((w) => w.font))].map((f) => ensureFont(f).catch(() => {})));
  return out;
}

/**
 * A test on a range, a round at a time, as a sheikh tests: each round gives the first words of a
 * passage from somewhere in the range, and the reciter goes on from memory. The words show as they're
 * said; a slip is marked in its colour and the round goes on to its end. Then the rounds at a glance.
 */
function RangeTestSessionBody({ range, onClose }: { range: TestRange | null; onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const follow = useFollowAlong();
  const [rounds, setRounds] = useState<Round[]>([]);
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<Result[]>([]);
  const [placeHidden, setPlaceHidden] = useState(false);
  const [showing, setShowing] = useState<Result | null>(null);
  // A round's end on the card: its mark comes in, then what's on the card slides away (inside the
  // glass, on the native driver: the glass itself never moves or fades).
  const markIn = React.useRef(new Animated.Value(0)).current;
  // The cards are solid (glass can't be turned or thrown and still be drawn), so a card leaves as
  // a whole, on the native driver: thrown when a count or a round is over.
  const fly = React.useRef(new Animated.Value(0)).current;
  const arrive = React.useRef(new Animated.Value(1)).current;
  const ring = React.useRef(new Animated.Value(0)).current;
  const [leaving, setLeaving] = useState<{ id: number; tint: string; face: React.ReactNode; dir: number; from: number; skip: boolean } | null>(null);
  // The card on top as it is now, and the way to throw it: read from the count's timer and the
  // round's end, which outlive the render they were made in.
  const faceNow = React.useRef<{ face: React.ReactNode; tint: string } | null>(null);
  const throwCard = React.useRef<(dir: number, from: number, skip: boolean) => void>(() => {});
  // The count before a round (3, 2, 1), and the round it has counted in: listening starts only then.
  const [count, setCount] = useState<number | null>(null);
  const [ready, setReady] = useState(-1);
  const counting = React.useRef<ReturnType<typeof setInterval> | null>(null);
  // This test, while it's open: bumped when it closes, so nothing left waiting (the count, the pause
  // after a round, rounds still loading) starts listening again after it.
  const open = React.useRef(0);
  const countIn = useCallback((round: number) => {
    if (counting.current) clearInterval(counting.current);
    const id = open.current;
    setCount(COUNT_FROM);
    haptic.select();
    const fill = () => {
      ring.setValue(0);
      Animated.timing(ring, { toValue: 1, duration: 1000, easing: Easing.linear, useNativeDriver: false }).start();
    };
    fill();
    let n = COUNT_FROM;
    counting.current = setInterval(() => {
      n--;
      // Each number on a card of its own, thrown as the next comes.
      throwCard.current(1, 0, false);
      if (n > 0) {
        setCount(n);
        haptic.select();
        fill();
        return;
      }
      if (counting.current) clearInterval(counting.current);
      counting.current = null;
      setCount(null);
      if (open.current === id) setReady(round);
    }, 1000);
  }, [ring]);
  useEffect(() => () => void (counting.current && clearInterval(counting.current)), []);
  const finished = rounds.length > 0 && results.length >= rounds.length;
  // A test gone well (at least half its rounds clean) is a good moment to ask for a rating.
  useEffect(() => {
    if (finished && results.filter((r) => r.kind === 'clean').length * 2 >= rounds.length) noteGoodMoment().catch(() => {});
  }, [finished]); // eslint-disable-line react-hooks/exhaustive-deps
  // Where the test is, for the app coming back from the background: a round under way is begun again.
  const where = React.useRef({ index: 0, midRound: false });
  const paused = React.useRef(false);
  where.current = { index, midRound: rounds.length > 0 && !finished && !showing };
  const round = rounds[index];

  // A new test: its rounds, from the range and where the reciter has slipped before.
  const plan = useCallback(async (r: TestRange, only?: AyahRef[]) => {
    const id = open.current;
    const history = await loadHistory().catch(() => []);
    const want = only ? only.length : Math.max(1, roundsFor(r));
    // One start from each stretch of the range first; more after them, only to stand in for a start
    // that can't be used (it would overlap another round, or give too little to recite).
    const starts = only ?? [...pickRounds(r, want, history), ...pickRounds(r, want * 2, history)];
    const within = (a: AyahRef, x: Round) => a.surah === x.start.surah && a.ayah >= x.start.ayah && a.ayah <= x.end.ayah;
    const overlaps = (x: Round) => out.some((o) => within(x.start, o) || within(x.end, o) || within(o.start, x));
    const out: Round[] = [];
    // Rounds that would overlap one already in: used only if the range is too small for the rounds.
    const spare: Round[] = [];
    // The surahs' words all at once (kept on the device after the first time), not one after another.
    const bySurah = new Map<number, Awaited<ReturnType<typeof surahWords>>>();
    await Promise.all(
      [...new Set(starts.map((x) => x.surah))].map(async (n) => bySurah.set(n, await surahWords(n).catch(() => []))),
    );
    if (open.current !== id) return;
    for (const picked of starts) {
      if (out.length >= want) break;
      const words = bySurah.get(picked.surah) ?? [];
      // A round never opens on words that open another ayah of the surah too (Ar-Rahman's "Which of
      // the favours", Al-Mursalat's "Woe that day"): the words shown can't tell which one it is, so
      // it opens on the ayah before, back until it is one of a kind. Where the range allows none, it
      // is used only if the range is too small for the rounds.
      const opening = (a: number) => words.filter((w) => w.ayah === a).slice(0, HINT).map((w) => w.key).join(' ');
      const openings = new Map<string, number>();
      for (const w of words) if (w.pos === 1) openings.set(opening(w.ayah), (openings.get(opening(w.ayah)) ?? 0) + 1);
      const shared = (a: number) => (openings.get(opening(a)) ?? 0) > 1;
      let start = picked;
      // At the start of a thought: back (a few ayahs at most, within the range) while the ayah before
      // runs on into it, so a round never opens in the middle of a sentence.
      for (let k = 0; k < THOUGHT_BACK && start.ayah > 1 && !endsThought(start.surah, start.ayah - 1); k++) {
        const before: AyahRef = { surah: start.surah, ayah: start.ayah - 1 };
        if (!inRange(r, before)) break;
        start = before;
      }
      let clear = !words.length || !shared(start.ayah);
      while (!clear && start.ayah > 1) {
        const before: AyahRef = { surah: start.surah, ayah: start.ayah - 1 };
        if (!inRange(r, before)) break;
        start = before;
        clear = !shared(start.ayah);
      }
      // Whole ayahs, in the range and in the surah, until there's a passage to recite: a stop that
      // makes sense, never one or two short ayahs, never running on for a page.
      const len = (a: number) => words.filter((w) => w.ayah === a).length;
      let end = start;
      let total = len(start.ayah);
      for (;;) {
        const next = nextInRange(r, end);
        if (!next || next.surah !== start.surah) break;
        const n = len(next.ayah);
        // Enough words, and the thought ends here: a stop that makes sense. Past enough, on to the end of
        // the thought, but never so far it runs on for a page.
        if (total >= ROUND_WORDS && endsThought(end.surah, end.ayah)) break;
        if (total + n > ROUND_MAX && total >= ROUND_MIN) break;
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
      // Too little left to recite (a start at the surah's last ayah or two, or at the range's end): the
      // round opens earlier instead, back until there's a passage to go on from memory, its opening one
      // of a kind. A round can't open on the last ayah and have nothing after its first words.
      total = words.filter((w) => w.ayah >= start.ayah && w.ayah <= end.ayah).length;
      while (total < ROUND_MIN || (start.ayah === end.ayah && start.ayah === lastAyah)) {
        const before: AyahRef = { surah: start.surah, ayah: start.ayah - 1 };
        if (before.ayah < 1 || !inRange(r, before)) break;
        start = before;
        total += len(start.ayah);
      }
      while (words.length && shared(start.ayah)) {
        const before: AyahRef = { surah: start.surah, ayah: start.ayah - 1 };
        if (before.ayah < 1 || !inRange(r, before)) break;
        start = before;
        total += len(start.ayah);
      }
      clear = !words.length || !shared(start.ayah);
      // Still nothing much to recite (the range itself is a short surah's end): kept only if the range
      // is too small for the rounds.
      const thin = total < ROUND_MIN && total - Math.min(HINT, len(start.ayah)) < HINT * 2;
      const round: Round = { start, end, words: [] };
      if (!only && (overlaps(round) || !clear || thin)) {
        spare.push(round);
        continue;
      }
      out.push(round);
    }
    while (out.length < want && spare.length) out.push(spare.shift()!);
    if (open.current !== id) return;
    // The test starts now: the count runs while the first round's page comes. The rest follow in the
    // background, in order, each well before its round (a round reached before its words shows their
    // shape until they come).
    setResults([]);
    setIndex(0);
    setShowing(null);
    setReady(-1);
    setRounds(out);
    if (out.length) countIn(0);
    for (let k = 0; k < out.length; k++) {
      const got = await mushafWords(out[k].start, out[k].end).catch(() => [] as CardWord[]);
      if (open.current !== id) return;
      setRounds((rs) => (rs[k] && rs[k].start === out[k].start ? rs.map((x, j) => (j === k ? { ...x, words: got } : x)) : rs));
    }
  }, [countIn]);

  useEffect(() => {
    if (!range) return;
    void plan(range);
    return () => {
      // Closed: everything stops, the microphone first.
      open.current++;
      if (counting.current) clearInterval(counting.current);
      counting.current = null;
      void follow.stop();
      setCount(null);
      setReady(-1);
      setShowing(null);
      setRounds([]);
      setResults([]);
      setIndex(0);
    };
  }, [range]); // eslint-disable-line react-hooks/exhaustive-deps

  // The app to the background: listening stops (the follower stops itself); back, the round counts
  // in again from its start.
  useEffect(() => {
    if (!range) return;
    const sub = AppState.addEventListener('change', (state) => {
      const at = where.current;
      if (state === 'background') {
        if (counting.current) clearInterval(counting.current);
        counting.current = null;
        setCount(null);
        setReady(-1);
        paused.current = at.midRound;
      } else if (state === 'active' && paused.current) {
        paused.current = false;
        countIn(at.index);
      }
    });
    return () => sub.remove();
  }, [range, countIn]);

  // Each round listens from its first ayah to its last.
  useEffect(() => {
    if (!range || !round || finished || showing || ready !== index) return;
    void follow.begin(round.start.surah, round.start.ayah, true, round.end.surah, { until: round.end, keepGoing: true, endCue: true });
  }, [round, finished, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // The round being listened to: until it is, the follower's words are the last round's.
  const [live, setLive] = useState(-1);
  // Where the card's words sit, to scroll along as they're said.
  const scroller = React.useRef<ScrollView>(null);
  const layout = React.useRef({ box: 0, view: 0, rows: new Map<number, number>() });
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
      // Every round ends as a teacher ends it: "hasbuk" (said by the follower the moment the round's
      // end is reached; here for a round skipped), then a pause before the next.
      if (skipped) micCue('end');
      setShowing(result);
      const id = open.current;
      if (!skipped) {
        markIn.setValue(0);
        Animated.spring(markIn, { toValue: 1, damping: 14, stiffness: 180, mass: 1, useNativeDriver: true }).start();
      }
      setTimeout(() => {
        if (open.current !== id) return;
        // The round's card, with its tick or cross, thrown off the stack; the next is under it.
        if (!skipped) throwCard.current(-1, 0, false);
        setResults((rs) => [...rs, result]);
        setShowing(null);
        // The next card comes up and counts in.
        if (index + 1 < rounds.length) countIn(index + 1);
        setIndex(index + 1);
      }, skipped ? 0 : RESULT_MS);
    },
    [round, card, passage, index, rounds.length, countIn, markIn],
  );

  // A round recited to its end.
  useEffect(() => {
    if (follow.phase.kind === 'done' && !showing) settle(false);
  }, [follow.phase.kind]); // eslint-disable-line react-hooks/exhaustive-deps

  const skip = useCallback(async (from = 0) => {
    if (showing || count != null) return;
    throwCard.current(from < 0 ? -1 : 1, from, true);
    await follow.stop();
    settle(true);
  }, [follow, settle, showing, count]);

  const status = (() => {
    if (!rounds.length) return '';
    // A round's end is told on the card itself.
    if (showing) return showing.kind === 'skipped' ? resultLabel(showing) : '';
    if (count != null) return 'Get ready';
    switch (follow.phase.kind) {
      case 'downloading':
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

  // The last of the opening words given (the follower's index), so a peek starts after them.
  const hintEnd = passage.filter(({ w }) => w.pos > 0).slice(0, HINT).pop()?.i ?? -1;

  // The passage as the mushaf prints it, laid out whole from the start, right to left, every word in
  // its place: the words given and the words said show; each word still to come sits under a bar, the
  // bars of an ayah's words run together, and each ayah's end marker shows. Nothing moves as words come.
  const size = arabicStyle('ayah').fontSize ?? 24;
  const words = (() => {
    const list = round?.words ?? [];
    // The round's page still coming: its lines' shape, the words fading in over it when they arrive.
    if (round && !list.length)
      return {
        laid: (
          <SkeletonGroup label="Getting the page ready" style={{ gap: t.spacing.lg }}>
            <SkeletonLines lines={5} height={t.spacing.lg} gap={t.spacing.lg} on="surface1" align="right" />
          </SkeletonGroup>
        ),
        here: -1,
      };
    let given = 0;
    const isShown = list.map((w) => {
      if (w.end) return true;
      const i = indexOf.get(wordKey(w.surah, w.ayah, w.pos));
      const st = i != null ? card?.status[i] : undefined;
      const peeked = i != null && !!card?.peeked.has(i);
      // A round ended: the whole passage shows, to read over before the next card.
      // Only up to the word reached: a slip past it is a hearing running ahead, not yet the reciter's.
      return given++ < HINT || showing != null || (i != null && card != null && i <= card.shown) || peeked;
    });
    let here = -1;
    const laid = (
      <View onLayout={(e) => (layout.current.box = e.nativeEvent.layout.y)} style={{ flexDirection: 'row-reverse', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', rowGap: t.spacing.sm }}>
        {list.map((w, k) => {
          const shown = isShown[k];
          const i = indexOf.get(wordKey(w.surah, w.ayah, w.pos));
          const st = i != null ? card?.status[i] : undefined;
          const peeked = i != null && !!card?.peeked.has(i);
          if (i != null && card != null && i === card.shown) here = k;
          const color = w.end ? t.c.textSecondary : st === 'wrong' ? t.c.danger : st === 'missed' ? t.c.warning : peeked ? t.c.textSecondary : t.c.text;
          // A bar's rounded ends: where the hidden words before or after it stop.
          const runStart = !shown && (k === 0 || isShown[k - 1]);
          const runEnd = !shown && (k === list.length - 1 || isShown[k + 1]);
          return (
            <View
              key={`${w.surah}:${w.ayah}:${w.pos}:${w.end ? 'e' : 'w'}`}
              onLayout={(e) => layout.current.rows.set(k, e.nativeEvent.layout.y)}
              accessibilityElementsHidden={!shown}
              style={{
                paddingHorizontal: t.spacing.xs,
                backgroundColor: shown ? undefined : t.c.surface2,
                borderTopRightRadius: runStart ? radius.sm : 0,
                borderBottomRightRadius: runStart ? radius.sm : 0,
                borderTopLeftRadius: runEnd ? radius.sm : 0,
                borderBottomLeftRadius: runEnd ? radius.sm : 0,
              }}
            >
              <RNText allowFontScaling={false} style={{ fontFamily: w.font, fontSize: size, lineHeight: size * 1.9, color: shown ? color : 'transparent' }}>
                {w.glyph}
              </RNText>
            </View>
          );
        })}
      </View>
    );
    return { laid, here };
  })();

  // Following the reciter down the card: the line being said kept a third of the way down.
  useEffect(() => {
    if (words.here < 0) return;
    const y = layout.current.rows.get(words.here);
    if (y == null) return;
    scroller.current?.scrollTo({ y: Math.max(0, layout.current.box + y - layout.current.view / 3), animated: !t.reduceMotion });
  }, [words.here]); // eslint-disable-line react-hooks/exhaustive-deps
  // A new card starts at its top.
  useEffect(() => {
    layout.current.rows.clear();
    scroller.current?.scrollTo({ y: 0, animated: false });
  }, [index]);

  // What the top card shows: a round's end, a count, or the round's words; and its place at the foot.
  // `frozen` is the same as a still picture, for a card on its way off.
  const faceFor = (frozen: boolean): React.ReactNode => {
    if (!round) return null;
    let body: React.ReactNode;
    if (showing && showing.kind !== 'skipped') {
      // The round's end, in the count's own shape: its ring drawn round in the result's colour with a
      // tick or a cross inside, what happened in the display face, and hasbuk quietly beneath.
      const good = showing.kind === 'clean';
      const tone = good ? t.c.success : t.c.danger;
      body = (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: t.spacing.md }} accessible accessibilityLiveRegion="assertive" accessibilityLabel={`Hasbuk. ${resultLabel(showing)}`}>
          <Text variant="footnote" color="textSecondary">
            {`Round ${index + 1}`}
          </Text>
          <View style={{ width: RING, height: RING, alignItems: 'center', justifyContent: 'center' }}>
            <Svg width={RING} height={RING} style={StyleSheet.absoluteFill}>
              <Circle cx={RING / 2} cy={RING / 2} r={RING_R} stroke={t.c.text} strokeOpacity={0.12} strokeWidth={space.xs} fill="none" />
              <AnimatedCircle
                cx={RING / 2}
                cy={RING / 2}
                r={RING_R}
                stroke={tone}
                strokeWidth={space.xs}
                strokeLinecap="round"
                fill="none"
                strokeDasharray={`${RING_C} ${RING_C}`}
                strokeDashoffset={frozen ? 0 : markIn.interpolate({ inputRange: [0, 1], outputRange: [RING_C, 0] })}
                rotation={-90}
                origin={`${RING / 2}, ${RING / 2}`}
              />
            </Svg>
            <Animated.View style={{ opacity: frozen ? 1 : markIn, transform: [{ scale: frozen ? 1 : markIn.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }] }}>
              <SymbolView
                name={good ? 'checkmark' : 'xmark'}
                weight="semibold"
                size={space.xxxl}
                tintColor={tone}
                animationSpec={frozen ? undefined : { effect: { type: 'bounce', wholeSymbol: true }, repeatCount: 1 }}
                style={{ width: space.huge, height: space.huge }}
              />
            </Animated.View>
          </View>
          <View style={{ alignItems: 'center', gap: t.spacing.xxs }}>
            <Text variant="title2" style={{ fontFamily: t.type('display').fontFamily }}>
              {resultTitle(showing)}
            </Text>
            <Text variant="subhead" color="textSecondary">
              {resultDetail(showing)}
            </Text>
          </View>
          <RNText style={{ ...arabicStyle('name'), color: t.c.textSecondary }}>حَسْبُك</RNText>
        </View>
      );
    } else if (count != null) {
      // The count in: a card for each number, its ring filling over the second.
      body = (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: t.spacing.md }} accessible accessibilityLiveRegion="assertive" accessibilityLabel={`Round ${index + 1} in ${count}`}>
          <Text variant="footnote" color="textSecondary">
            {`Round ${index + 1}`}
          </Text>
          <View style={{ width: RING, height: RING, alignItems: 'center', justifyContent: 'center' }}>
            <Svg width={RING} height={RING} style={StyleSheet.absoluteFill}>
              <Circle cx={RING / 2} cy={RING / 2} r={RING_R} stroke={t.c.text} strokeOpacity={0.12} strokeWidth={space.xs} fill="none" />
              <AnimatedCircle
                cx={RING / 2}
                cy={RING / 2}
                r={RING_R}
                stroke={t.c.text}
                strokeWidth={space.xs}
                strokeLinecap="round"
                fill="none"
                strokeDasharray={`${RING_C} ${RING_C}`}
                strokeDashoffset={frozen ? 0 : ring.interpolate({ inputRange: [0, 1], outputRange: [RING_C, 0] })}
                rotation={-90}
                origin={`${RING / 2}, ${RING / 2}`}
              />
            </Svg>
            <Text variant="hero" style={{ fontVariant: ['tabular-nums'] }}>
              {String(count)}
            </Text>
          </View>
        </View>
      );
    } else if (frozen) {
      body = <View style={{ flex: 1, justifyContent: 'center' }}>{words.laid}</View>;
    } else {
      body = (
        <ScrollView ref={scroller} onLayout={(e) => (layout.current.view = e.nativeEvent.layout.height)} style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }} showsVerticalScrollIndicator={false}>
          {/* The words fade in over their skeleton when the page comes (the card thrown away keeps them still). */}
          {round?.words.length ? <FadeIn>{words.laid}</FadeIn> : words.laid}
        </ScrollView>
      );
    }
    return (
      <>
        {body}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: t.spacing.sm }}>
          <Text variant="subhead" color="textSecondary">
            {placeHidden ? '' : placeOf(round)}
          </Text>
          <Pressable onPress={() => setPlaceHidden((h) => !h)} hitSlop={10} accessibilityRole="button" accessibilityLabel={placeHidden ? 'Show the surah and ayah' : 'Hide the surah and ayah'} style={{ width: TOUCH_TARGET, height: TOUCH_TARGET, alignItems: 'flex-end', justifyContent: 'center' }}>
            <SymbolView name={placeHidden ? 'eye.slash.fill' : 'eye.fill'} size={17} tintColor={t.c.glyphQuiet} style={{ width: space.xl, height: space.xl }} />
          </Pressable>
        </View>
      </>
    );
  };
  // Each number of the count on a card of its own colour; then the round's.
  const topTint = tintOf(count != null ? index + count : index);
  const topFace = faceFor(false);
  faceNow.current = round ? { face: faceFor(true), tint: topTint } : null;
  throwCard.current = (dir, from, skip) => {
    const now = faceNow.current;
    if (!now) return;
    fly.setValue(0);
    setLeaving({ id: Date.now(), tint: now.tint, face: now.face, dir, from, skip });
    Animated.timing(fly, { toValue: 1, duration: t.reduceMotion ? 0 : THROW_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(({ finished }) => {
      if (finished) setLeaving(null);
    });
  };
  // A new card on top (the next number, or the round's words) settles in.
  useEffect(() => {
    arrive.setValue(t.reduceMotion ? 1 : 0);
    Animated.timing(arrive, { toValue: 1, duration: 260, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [index, count == null]); // eslint-disable-line react-hooks/exhaustive-deps

  // The screen coming up, and going: the cover fades away from over it, and back before it closes.
  const cover = React.useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!range) return;
    cover.setValue(1);
    Animated.timing(cover, { toValue: 0, duration: t.reduceMotion ? 0 : 240, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [range]); // eslint-disable-line react-hooks/exhaustive-deps
  const leave = useCallback(() => {
    Animated.timing(cover, { toValue: 1, duration: t.reduceMotion ? 0 : 180, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => onClose());
  }, [cover, onClose, t.reduceMotion]);

  const weak = rounds.filter((_, i) => results[i] && results[i].kind !== 'clean').map((r) => r.start);
  const clean = results.filter((r) => r.kind === 'clean').length;
  if (!range) return null;

  return (
    // A screen of its own over the tab, as the reader is: its header at the top, the cards filling the rest.
    <View style={[StyleSheet.absoluteFill, { zIndex: 30, backgroundColor: t.c.bg }]}>
      <SheetHeader title={finished ? 'How it went' : 'Test'} subtitle={rangeLabel(range)} onClose={leave} closeLabel="End the test" top={insets.top + t.spacing.sm} />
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
            <Button label="Done" variant="secondary" fullWidth onPress={leave} />
          </View>
        </ScrollView>
      ) : (
        <View style={{ flex: 1, paddingHorizontal: t.spacing.lg, paddingBottom: insets.bottom + t.spacing.md }}>
          {/* The rounds still to come, stacked behind the one being recited. */}
          <View style={{ flex: 1, marginTop: t.spacing.lg }}>
            {[2, 1].map((d) =>
              index + d < rounds.length ? (
                <View key={d} style={[StyleSheet.absoluteFill, { top: -d * space.sm, left: d * space.md, right: d * space.md, bottom: d * space.lg, opacity: 1 - d * 0.3 }]}>
                  <CardFace tint={tintOf(index + d)} />
                </View>
              ) : null,
            )}
            {round ? (
              <View style={StyleSheet.absoluteFill}>
                <CardFace tint={topTint}>
                  <Animated.View style={{ flex: 1, padding: t.spacing.xl, opacity: arrive, transform: [{ scale: arrive.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) }] }}>
                    {topFace}
                  </Animated.View>
                </CardFace>
              </View>
            ) : (
              // While the rounds' pages come: the card already in place, the shape of its lines.
              <View style={StyleSheet.absoluteFill}>
                <CardFace tint={tintOf(0)}>
                  <SkeletonGroup label="Getting the pages ready" style={{ flex: 1, padding: t.spacing.xl, gap: t.spacing.xl }}>
                    <SkeletonLines lines={5} height={t.spacing.lg} gap={t.spacing.lg} on="surface1" align="right" />
                    <View style={{ flex: 1 }} />
                    <Skeleton width="35%" height={t.spacing.md} on="surface1" />
                  </SkeletonGroup>
                </CardFace>
              </View>
            )}
            {/* The card just done with, on its way off the stack. */}
            {leaving ? (
              <Animated.View
                key={leaving.id}
                pointerEvents="none"
                style={[
                  StyleSheet.absoluteFill,
                  {
                    transform: [
                      { translateX: fly.interpolate({ inputRange: [0, 1], outputRange: [leaving.from, leaving.dir * width * 1.3] }) },
                      { translateY: fly.interpolate({ inputRange: [0, 1], outputRange: [0, -space.giant] }) },
                      { rotate: fly.interpolate({ inputRange: [0, 1], outputRange: [`${(leaving.from / width) * 14}deg`, `${leaving.dir * 24}deg`] }) },
                    ],
                  },
                ]}
              >
                <CardFace tint={leaving.tint}>
                  <View style={{ flex: 1, padding: t.spacing.xl }}>{leaving.face}</View>
                  {leaving.skip ? <SkipFace opacity={1} /> : null}
                </CardFace>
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
            {/* The reader's own round glass buttons: peek (hold for the ayah), and skip. */}
            <GlassButton
              // From the word after those already showing (the opening words given), never from the ayah's first.
              onPress={() => follow.peek('word', hintEnd)}
              onLongPress={() => follow.peek('ayah', hintEnd)}
              label="Peek at the next word"
              longPressLabel="Peek at the rest of the ayah"
              style={{ width: 52, height: 52, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' }}
            >
              <SymbolView name="eye.fill" size={18} weight="semibold" tintColor={t.c.text} style={{ width: space.xxl, height: space.xxl }} />
            </GlassButton>
            <GlassButton onPress={() => void skip(0)} label="Skip this round" style={{ width: 52, height: 52, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' }}>
              <SymbolView name="forward.end.fill" size={18} weight="semibold" tintColor={t.c.text} style={{ width: space.xxl, height: space.xxl }} />
            </GlassButton>
          </View>
        </View>
      )}
      {/* Comes and goes through the page's own colour: a solid cover over it fades (the glass buttons
          themselves never fade or move). */}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: t.c.bg, opacity: cover }]} />
    </View>
  );
}

/** A test card: solid, the app's raised surface with the round's colour over it. */
function CardFace({ tint, children }: { tint: string; children?: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flex: 1, borderRadius: radius.card, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: t.c.surface1 }}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: tint }]} />
      {children}
    </View>
  );
}

/** The card turning red as it's pushed away: skipped. */
function SkipFace({ opacity }: { opacity: Animated.AnimatedInterpolation<number> | number }) {
  const t = useTheme();
  // A skipped card, calm as it goes: the count's ring, empty, with the skip glyph, on the screen's own surface.
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity, backgroundColor: t.c.surface2, alignItems: 'center', justifyContent: 'center', gap: t.spacing.md }]}>
      <View style={{ width: RING, height: RING, alignItems: 'center', justifyContent: 'center' }}>
        <Svg width={RING} height={RING} style={StyleSheet.absoluteFill}>
          <Circle cx={RING / 2} cy={RING / 2} r={RING_R} stroke={t.c.text} strokeOpacity={0.12} strokeWidth={space.xs} fill="none" />
        </Svg>
        <SymbolView name="forward.end.fill" size={space.xxl} tintColor={t.c.glyphQuiet} style={{ width: space.xxxl, height: space.xxxl }} />
      </View>
      <Text variant="title2" style={{ fontFamily: t.type('display').fontFamily }}>
        Skipped
      </Text>
    </Animated.View>
  );
}

/** Redrawn only when what it's given changes (the reader redraws often while a recitation is followed). */
export const RangeTestSession = React.memo(RangeTestSessionBody);
