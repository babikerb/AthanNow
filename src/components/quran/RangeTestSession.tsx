import AsyncStorage from '@react-native-async-storage/async-storage';
import { SymbolView } from 'expo-symbols';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, Pressable, ScrollView, StyleSheet, Text as RNText, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ayahText, HAFS_FONT, passageWords } from 'quran-reader';
import { micCue } from 'recitation-mic';
import { getSurah } from '../../data/surahs';
import { Button } from '../../design/Button';
import { haptic } from '../../design/haptics';
import { IconButton } from '../../design/IconButton';
import { ListGroup, ListRow } from '../../design/List';
import { Text } from '../../design/Text';
import { FadeIn, SkeletonGroup, SkeletonLines } from '../../design/Skeleton';
import { useTheme } from '../../design/theme';
import { inRange, nextInRange, pageOfAyah, pickRounds, rangeLabel, roundsFor, TOTAL_PAGES, type AyahRef, type TestRange } from '../../quran/ranges';
import { loadHistory } from '../../recitation/follow/history';
import { noteGoodMoment } from '../../utils/review';
import { useFollowAlong } from '../../recitation/follow/useFollowAlong';
import { surahWords } from '../../recitation/follow/words';
import { holdRecitation, useRecitation } from '../../recitation/RecitationProvider';
import { createTestVoice } from '../../recitation/testVoice';
import { ensureFont, fetchMushafPage, glyph } from '../../utils/mushaf';
import { arabicStyle, control, radius, space, type as typeScale } from '../../theme/theme';
import { EMPTY_GLYPH_SIZE } from '../BookmarkSheet';
import { GlassButton } from '../../design/Glass';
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
/** How long a round recited clean stays, its words all there to read over, before the next. */
const RESULT_MS = 2600;
/** How long a skipped round stays before it goes. */
const SKIP_MS = 1500;
/** After a slip: until the end chime has gone, and the ayah is heard as it should be; then a breath. */
const CORRECT_AFTER_MS = 1100;
const CORRECT_REST_MS = 900;
/** The count before each round, a number a second. */
const COUNT_FROM = 5;
const COUNT_STEP_MS = 1000;
/** The lead-in after it: the reciter starts the passage and the words are written in as
 *  they're said. Muted (or with no connection) they're written in silently, then a breath. */
const LEAD_FIRST_MS = 500;
const LEAD_WORD_MS = 380;
const LEAD_HOLD_MS = 550;
/** Between the voice stopping and listening. */
const VOICE_HOLD_MS = 150;
const PAGE_MS = 240;
/** Where a hidden word's ruled line runs: just under where its letters sit, as a part of the text's size. */
const RULE_AT = 0.45;
/** Whether the test is taken without the voice: harder, the words alone to go on from. */
const MUTED_KEY = 'athannow.test.muted.v1';
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

type Result = { kind: 'clean' | 'missed' | 'wrong' | 'skipped'; slips: number; peeks: number; /** The first word slipped on. */ at?: AyahRef & { word: number } };
/** A word of a round's passage, as printed. */
type CardWord = { surah: number; ayah: number; pos: number; glyph: string; font: string; end: boolean };
/** `missing`: its words couldn't be had (offline, on a build without the pages in it). */
type Round = { start: AyahRef; end: AyahRef; words: CardWord[]; missing?: boolean };
const wordKey = (s: number, a: number, p: number) => s * 1_000_000 + a * 1000 + p;

const placeOf = (r: Round) => {
  const name = getSurah(r.start.surah)?.transliteration ?? `Surah ${r.start.surah}`;
  if (r.end.surah !== r.start.surah) return `${name} ${r.start.ayah} on`;
  return r.end.ayah > r.start.ayah ? `${name} ${r.start.ayah} to ${r.end.ayah}` : `${name} ${r.start.ayah}`;
};
/** A round's end in a word or two. */
const resultLabel = (r: Result) =>
  r.kind === 'clean' ? (r.peeks ? `Clean, ${r.peeks} peeked` : 'Clean') : r.kind === 'skipped' ? 'Skipped' : r.kind === 'wrong' ? (r.slips > 1 ? `${r.slips} slips` : 'A word said differently') : r.slips > 1 ? `${r.slips} slips` : 'A word missed';

/**
 * The passage as the mushaf prints it: each word (and each ayah's end marker) as its glyph in its
 * page's QCF font, the reader's own faces. Its pages fetched, and their fonts loaded.
 */
async function mushafWords(start: AyahRef, end: AyahRef): Promise<CardWord[]> {
  // The reader's own pages, in the app: no connection needed (the page's font, where it's never been
  // had, gives way to KFGQPC Hafs).
  const own = await passageWords(start, end);
  if (own) {
    return own.map((w) => ({ surah: w.surah, ayah: w.ayah, pos: w.word, glyph: w.font ? w.glyph : w.text, font: w.font || HAFS_FONT, end: w.word === 0 }));
  }
  // Builds before it: the pages online.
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
 * A test on a range, a round at a time, as a sheikh tests: the reciter starts a passage from somewhere
 * in the range and stops, and the student goes on from memory, on an empty page where the words come
 * as they're said. A slip is marked in red and the round goes on to its end; then the ayah is
 * heard as it should be, and the next begins. Then the rounds at a glance.
 */
function RangeTestSessionBody({ range, onClose }: { range: TestRange | null; onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { reciter } = useRecitation();
  const follow = useFollowAlong();
  const [rounds, setRounds] = useState<Round[]>([]);
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<Result[]>([]);
  const [placeHidden, setPlaceHidden] = useState(false);
  const [showing, setShowing] = useState<Result | null>(null);
  // The page between rounds: the words fade out, and the next come on an empty one.
  const page = React.useRef(new Animated.Value(1)).current;
  const going = React.useRef(false);
  const [voice] = useState(createTestVoice);
  // The round's words couldn't be had: said so, with a way to try again.
  const [stuck, setStuck] = useState(false);
  // The recitation the reader was listening to stays paused for the whole test: only the test's own
  // ayahs are heard.
  const on = !!range;
  useEffect(() => {
    if (!on) return;
    holdRecitation(true);
    return () => holdRecitation(false);
  }, [on]);
  const [muted, setMuted] = useState(false);
  const mutedNow = React.useRef(muted);
  useEffect(() => {
    AsyncStorage.getItem(MUTED_KEY)
      .then((v) => setMuted((mutedNow.current = v === '1')))
      .catch(() => {});
  }, []);
  const toggleMute = () => {
    const next = !mutedNow.current;
    mutedNow.current = next;
    setMuted(next);
    // In the middle of a word: it stops, and the test goes on as it does without it.
    if (next) voice.stop();
    AsyncStorage.setItem(MUTED_KEY, next ? '1' : '0').catch(() => {});
  };
  // The ayah slipped on being heard.
  const [correcting, setCorrecting] = useState(false);
  // The lead-in before a round (how many of its opening words are written in so far), and the round it
  // has led in: listening starts only then.
  const [count, setCount] = useState<number | null>(null);
  const [ready, setReady] = useState(-1);
  // This test, while it's open: bumped when it closes, so nothing left waiting (the count, the pause
  // after a round, rounds still loading) starts listening again after it.
  const open = React.useRef(0);
  // What the test is in the middle of on its own (a lead-in, the pause after a round): bumped to drop it.
  const turn = React.useRef(0);
  // The count before a round: the number showing.
  const [counting, setCounting] = useState<number | null>(null);
  const roundsNow = React.useRef<Round[]>([]);
  roundsNow.current = rounds;
  const reciterNow = React.useRef(reciter);
  reciterNow.current = reciter;
  const lead = useCallback(async (at: number) => {
    const id = open.current;
    const mine = ++turn.current;
    const live = () => open.current === id && turn.current === mine;
    // Reached with the app in the background: begun when it's back.
    if (AppState.currentState === 'background') return void (paused.current = true);
    setCount(0);
    for (let k = COUNT_FROM; k > 0; k--) {
      setCounting(k);
      haptic.select();
      await wait(COUNT_STEP_MS);
      if (!live()) return;
    }
    setCounting(null);
    // The passage's lines come in, then its opening.
    await wait(LEAD_FIRST_MS);
    while (live() && !roundsNow.current[at]?.words.length && !roundsNow.current[at]?.missing) await wait(120);
    if (!live()) return;
    if (!roundsNow.current[at]?.words.length) {
      setCount(null);
      setStuck(true);
      return;
    }
    let n = 0;
    const write = (k: number) => {
      if (live()) setCount((n = k));
    };
    const said = !mutedNow.current && (await voice.open(reciterNow.current, roundsNow.current[at].start, HINT, write));
    if (!live()) return;
    if (said) await wait(VOICE_HOLD_MS);
    else {
      while (n < HINT) {
        write(n + 1);
        haptic.select();
        await wait(n < HINT ? LEAD_WORD_MS : LEAD_HOLD_MS);
        if (!live()) return;
      }
    }
    if (!live()) return;
    setCount(null);
    setReady(at);
  }, [voice]);
  useEffect(() => () => {
    turn.current++;
    voice.close();
  }, [voice]);
  const finished = rounds.length > 0 && results.length >= rounds.length;
  // A test gone well (at least half its rounds clean) is a good moment to ask for a rating.
  useEffect(() => {
    if (finished && results.filter((r) => r.kind === 'clean').length * 2 >= rounds.length) noteGoodMoment().catch(() => {});
  }, [finished]); // eslint-disable-line react-hooks/exhaustive-deps
  // Where the test is, for the app coming back from the background: a round under way is begun again.
  const where = React.useRef<{ index: number; midRound: boolean; showing: Result | null }>({ index: 0, midRound: false, showing: null });
  const goOnNow = React.useRef<(r: Result) => void>(() => {});
  const paused = React.useRef(false);
  where.current = { index, midRound: rounds.length > 0 && !finished && !showing, showing };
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
    // Stand-ins for a range too small for its rounds: never one that repeats a passage already in
    // (fewer rounds rather than the same one twice), and one at least so there is a test.
    for (const s of spare) {
      if (out.length >= want) break;
      if (!out.length || !overlaps(s)) out.push(s);
    }
    if (open.current !== id) return;
    // The test starts now: the count runs while the first round's page comes. The rest follow in the
    // background, in order, each well before its round (a round reached before its words shows their
    // shape until they come).
    setResults([]);
    setIndex(0);
    setShowing(null);
    setReady(-1);
    setStuck(false);
    setRounds(out);
    page.setValue(1);
    if (out.length && !mutedNow.current) voice.prepare(reciterNow.current, out[0].start.surah);
    roundsNow.current = out;
    if (out.length) void lead(0);
    for (let k = 0; k < out.length; k++) {
      const got = await mushafWords(out[k].start, out[k].end).catch(() => [] as CardWord[]);
      if (open.current !== id) return;
      if (!got.length) roundsNow.current = roundsNow.current.map((x, j) => (j === k ? { ...x, missing: true } : x));
      setRounds((rs) => (rs[k] && rs[k].start === out[k].start ? rs.map((x, j) => (j === k ? { ...x, words: got, missing: !got.length } : x)) : rs));
    }
  }, [lead, page, voice]);

  useEffect(() => {
    if (!range) return;
    void plan(range);
    return () => {
      // Closed: everything stops, the microphone first.
      open.current++;
      turn.current++;
      going.current = false;
      paused.current = false;
      voice.close();
      void follow.stop();
      setCorrecting(false);
      setCounting(null);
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
        turn.current++;
        voice.stop();
        setCorrecting(false);
        setCounting(null);
        setCount(null);
        setReady(-1);
        paused.current = at.midRound || at.showing != null;
      } else if (state === 'active' && paused.current) {
        paused.current = false;
        // A round that had ended goes on to the next; one under way is begun again.
        if (at.showing) goOnNow.current(at.showing);
        else void lead(at.index);
      }
    });
    return () => sub.remove();
  }, [range, lead, voice]);

  // Each round listens from its first ayah to its last.
  useEffect(() => {
    if (!range || !round || finished || showing || ready !== index) return;
    void follow.begin(round.start.surah, round.start.ayah, true, round.end.surah, { until: round.end, endCue: true });
  }, [round, finished, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // The round being listened to: until it is, the follower's words are the last round's.
  const [live, setLive] = useState(-1);
  // Where the passage's words sit, to scroll along as they're said.
  const scroller = React.useRef<ScrollView>(null);
  const layout = React.useRef({ box: 0, view: 0, rows: new Map<number, number>() });
  useEffect(() => {
    if (follow.phase.kind !== 'listening') return;
    setLive(index);
    // The next round's recording made ready meanwhile.
    const next = roundsNow.current[index + 1];
    if (next && !mutedNow.current) voice.prepare(reciterNow.current, next.start.surah);
  }, [follow.phase.kind, index, voice]);

  // The round's words, from the follower's list.
  const card = live === index ? follow.card : null;
  const passage = useMemo(() => {
    if (!card || !round) return [];
    const inIt = (s: number, a: number) =>
      (s > round.start.surah || (s === round.start.surah && a >= round.start.ayah)) && (s < round.end.surah || (s === round.end.surah && a <= round.end.ayah));
    return card.words.map((w, i) => ({ w, i })).filter(({ w }) => inIt(w.surah ?? round.start.surah, w.ayah));
  }, [card, round]);

  // On to the next round: this one's words fade away, and the reciter starts the next.
  const goOn = useCallback(
    (result: Result) => {
      if (going.current) return;
      going.current = true;
      turn.current++;
      voice.stop();
      setCorrecting(false);
      const id = open.current;
      Animated.timing(page, { toValue: 0, duration: t.reduceMotion ? 0 : PAGE_MS, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => {
        if (open.current !== id) return;
        going.current = false;
        setResults((rs) => [...rs, result]);
        setShowing(null);
        setIndex(index + 1);
        if (index + 1 < rounds.length) void lead(index + 1);
      });
    },
    [index, rounds.length, lead, page, t.reduceMotion, voice],
  );
  goOnNow.current = goOn;

  const settle = useCallback(
    async (skipped: boolean) => {
      if (!round) return;
      let missed = 0, wrong = 0, peeks = 0;
      let at: Result['at'];
      if (!skipped && card) {
        let prev = '';
        for (const { w, i } of passage) {
          const st = card.status[i];
          if ((st === 'missed' || st === 'wrong') && prev !== st) st === 'missed' ? missed++ : wrong++;
          prev = st === 'missed' || st === 'wrong' ? st : '';
          if (prev && !at) at = { surah: w.surah ?? round.start.surah, ayah: w.ayah, word: w.pos };
          if (card.peeked.has(i)) peeks++;
        }
      }
      const result: Result = skipped ? { kind: 'skipped', slips: 0, peeks: 0 } : { kind: wrong ? 'wrong' : missed ? 'missed' : 'clean', slips: missed + wrong, peeks, at };
      if (!skipped) (result.kind === 'clean' ? haptic.success : haptic.warning)();
      // The end chime (played by the follower the moment a round's end is reached; here for one skipped).
      if (skipped) micCue('end');
      const id = open.current;
      const mine = ++turn.current;
      const live = () => open.current === id && turn.current === mine;
      setCounting(null);
      setCount(null);
      setShowing(result);
      if (at && !mutedNow.current) {
        await wait(CORRECT_AFTER_MS);
        if (!live()) return;
        if (!mutedNow.current) {
          await voice.correct(reciterNow.current, at, at.word, () => live() && setCorrecting(true));
          if (!live()) return;
          setCorrecting(false);
        }
        await wait(CORRECT_REST_MS);
      } else await wait(skipped ? SKIP_MS : RESULT_MS);
      if (live()) goOnNow.current(result);
    },
    [round, card, passage, voice],
  );

  // A round recited to its end.
  useEffect(() => {
    if (follow.phase.kind === 'done' && !showing) void settle(false);
  }, [follow.phase.kind]); // eslint-disable-line react-hooks/exhaustive-deps

  const skip = useCallback(async () => {
    // Already over (its words being read over, or the ayah heard): straight on.
    if (showing) return goOn(showing);
    if (!round || going.current) return;
    turn.current++;
    voice.stop();
    await follow.stop();
    void settle(true);
  }, [follow, settle, showing, round, goOn, voice]);

  const status = (() => {
    if (!rounds.length) return '';
    if (correcting) return 'The ayah you slipped on';
    if (showing) return resultLabel(showing);
    if (count != null) return muted || counting != null ? 'Get ready' : 'Listen';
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

  const statusColor = !showing || showing.kind === 'skipped' ? t.c.textSecondary : showing.kind === 'clean' ? t.c.success : t.c.danger;

  // VoiceOver hears how it's going and the count as they change (live regions are Android's alone).
  useEffect(() => {
    if (range && status) AccessibilityInfo.announceForAccessibility(status);
  }, [range, status]);
  useEffect(() => {
    if (range && counting != null) AccessibilityInfo.announceForAccessibility(String(counting));
  }, [range, counting]);

  // The follower's index for each word of the card, to read its status.
  const indexOf = useMemo(() => {
    const m = new Map<number, number>();
    for (const { w, i } of passage) m.set(wordKey(w.surah ?? round?.start.surah ?? 0, w.ayah, w.pos), i);
    return m;
  }, [passage, round]);

  // The last of the opening words given (the follower's index), so a peek starts after them.
  const hintEnd = passage.filter(({ w }) => w.pos > 0).slice(0, HINT).pop()?.i ?? -1;

  // The passage as the mushaf prints it, laid out whole from the start, right to left, every word in
  // its place: the words given and the words said show, each ayah's end marker always, and the words still to
  // come are a ruled line to write on. Nothing moves as words come.
  const size = arabicStyle('ayahLarge').fontSize ?? 26;
  const words = (() => {
    const list = round?.words ?? [];
    // The round's page still coming: its lines' shape, the words fading in over it when they arrive.
    if (round && !list.length)
      return {
        laid: (
          <SkeletonGroup label="Getting the page ready" style={{ gap: t.spacing.lg }}>
            <SkeletonLines lines={5} height={t.spacing.lg} gap={t.spacing.lg} on="bg" align="right" />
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
      // A round ended: the whole passage shows, to read over before the next.
      // Only up to the word reached: a slip past it is a hearing running ahead, not yet the reciter's.
      return given++ < (count ?? HINT) || showing != null || (i != null && card != null && i <= card.shown) || peeked;
    });
    let here = -1;
    const laid = (
      <View onLayout={(e) => (layout.current.box = e.nativeEvent.layout.y)} style={{ flexDirection: 'row-reverse', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', rowGap: t.spacing.sm }}>
        {list.map((first, at) => {
          // An ayah's end marker stays with the word before it, as in the reader zoomed in: never first on a line.
          if (first.end && at > 0 && !list[at - 1].end) return null;
          const unit = !first.end && list[at + 1]?.end ? [at, at + 1] : [at];
          return (
            <View
              key={`${first.surah}:${first.ayah}:${first.pos}:${first.end ? 'e' : 'w'}`}
              onLayout={(e) => layout.current.rows.set(at, e.nativeEvent.layout.y)}
              style={{ flexDirection: 'row-reverse', alignItems: 'center' }}
            >
              {unit.map((k) => {
                const w = list[k];
                const shown = isShown[k];
                const i = indexOf.get(wordKey(w.surah, w.ayah, w.pos));
                const st = i != null ? card?.status[i] : undefined;
                if (!w.end && i != null && card != null && i === card.shown) here = k;
                const color = w.end ? t.c.textSecondary : st === 'wrong' || st === 'missed' ? t.c.danger : t.c.text;
                return (
                  <View key={k} accessibilityElementsHidden={!shown} style={{ paddingHorizontal: t.spacing.xs }}>
                    {shown ? null : <View style={{ position: 'absolute', left: 0, right: 0, bottom: size * RULE_AT, height: space.xxs, backgroundColor: t.c.surface3 }} />}
                    {/* The opening words, and the rest of the passage at its end, fade up; a word said is there at once. */}
                    <FadeIn when={shown} duration={count != null || showing ? 320 : 0}>
                      <RNText allowFontScaling={false} style={{ fontFamily: w.font, fontSize: size, lineHeight: size * 1.9, color: shown ? color : 'transparent' }}>
                        {w.glyph}
                      </RNText>
                    </FadeIn>
                  </View>
                );
              })}
            </View>
          );
        })}
      </View>
    );
    return { laid, here };
  })();

  // Following the reciter down the passage: the line being said kept a third of the way down.
  useEffect(() => {
    if (words.here < 0) return;
    const y = layout.current.rows.get(words.here);
    if (y == null) return;
    scroller.current?.scrollTo({ y: Math.max(0, layout.current.box + y - layout.current.view / 3), animated: !t.reduceMotion });
  }, [words.here]); // eslint-disable-line react-hooks/exhaustive-deps
  // A new round starts at its top, on an empty page.
  useEffect(() => {
    layout.current.rows.clear();
    scroller.current?.scrollTo({ y: 0, animated: false });
    page.setValue(1);
  }, [index, page]);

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
    // A screen of its own over the tab, as the reader is: its header at the top, the page filling the rest.
    <View style={[StyleSheet.absoluteFill, { zIndex: 30, backgroundColor: t.c.bg }]}>
      <SheetHeader
        title={finished ? 'How it went' : rounds.length ? `Round ${Math.min(index + 1, rounds.length)} of ${rounds.length}` : 'Test'}
        subtitle={
          finished || !round ? (
            rangeLabel(range)
          ) : (
            // Where the passage is from: touched, it's hidden, if that gives too much away.
            <Pressable onPress={() => setPlaceHidden((h) => !h)} hitSlop={{ top: space.sm, bottom: space.lg, right: space.lg }} accessibilityRole="button" accessibilityLabel={placeHidden ? 'Show the surah and ayah' : `${placeOf(round)}. Hide the surah and ayah`} style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: t.spacing.xs }}>
              <Text variant="footnote" color="textSecondary" numberOfLines={1} style={{ flexShrink: 1 }}>
                {placeHidden ? 'Surah hidden' : placeOf(round)}
              </Text>
              <SymbolView name={placeHidden ? 'eye.slash.fill' : 'eye.fill'} size={typeScale.scale.footnote.size} tintColor={t.c.glyphQuiet} style={{ width: space.lg, height: space.lg }} />
            </Pressable>
          )
        }
        right={finished ? null : <IconButton name={muted ? 'speaker.slash.fill' : 'speaker.wave.2.fill'} onPress={toggleMute} label={muted ? 'Turn the reciter on' : 'Mute the reciter'} hint={muted ? 'Each round starts with the reciter' : 'Harder: each round starts with the words alone'} />}
        onClose={leave}
        closeLabel="End the test"
        top={insets.top + t.spacing.sm}
      />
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
          <Animated.View style={{ flex: 1, opacity: page }}>
            <ScrollView ref={scroller} onLayout={(e) => (layout.current.view = e.nativeEvent.layout.height)} style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingVertical: t.spacing.lg }} showsVerticalScrollIndicator={false}>
              {stuck ? (
                <View style={{ alignItems: 'center', gap: t.spacing.lg, paddingHorizontal: t.spacing.xl }}>
                  <SymbolView name="wifi.slash" size={EMPTY_GLYPH_SIZE} tintColor={t.c.textSecondary} style={{ width: space.xxxl, height: space.xxxl }} />
                  <Text variant="body" color="textSecondary" style={{ textAlign: 'center' }}>
                    This passage needs a connection the first time. Check you're online and try again.
                  </Text>
                  <Button label="Try again" onPress={() => range && void plan(range)} />
                </View>
              ) : round ? (
                // The passage fades in once the count has gone (over its skeleton, if its page is still coming).
                <FadeIn key={round.words.length ? 'words' : 'coming'} when={counting == null}>
                  {words.laid}
                </FadeIn>
              ) : (
                <SkeletonGroup label="Getting the pages ready">
                  <SkeletonLines lines={5} height={t.spacing.lg} gap={t.spacing.lg} on="bg" align="right" />
                </SkeletonGroup>
              )}
            </ScrollView>
            {counting != null ? (
              <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
                <FadeIn key={counting}>
                  <Text variant="display">
                    {String(counting)}
                  </Text>
                </FadeIn>
              </View>
            ) : null}
          </Animated.View>

          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.spacing.sm, marginTop: t.spacing.lg }}>
            {/* The reader's own round glass buttons: peek (hold for the ayah) and skip, how it's going between them. */}
            <GlassButton
              // From the word after those already showing (the opening words given), never from the ayah's first.
              onPress={() => follow.peek('word', hintEnd)}
              onLongPress={() => follow.peek('ayah', hintEnd)}
              label="Peek at the next word"
              longPressLabel="Peek at the rest of the ayah"
              style={{ width: control.roundLarge, height: control.roundLarge, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' }}
            >
              <SymbolView name="eye.fill" size={space.lg + space.xxs} weight="semibold" tintColor={t.c.text} style={{ width: space.xxl, height: space.xxl }} />
            </GlassButton>
            <View accessible accessibilityLabel={status} style={{ flex: 1, alignItems: 'center' }}>
              <Text variant="headline" numberOfLines={2} maxFontSizeMultiplier={1.3} style={{ color: statusColor, textAlign: 'center' }}>
                {status}
              </Text>
            </View>
            <GlassButton onPress={() => void skip()} label={showing ? 'On to the next round' : 'Skip this round'} style={{ width: control.roundLarge, height: control.roundLarge, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' }}>
              <SymbolView name="forward.end.fill" size={space.lg + space.xxs} weight="semibold" tintColor={t.c.text} style={{ width: space.xxl, height: space.xxl }} />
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

/** Redrawn only when what it's given changes (the reader redraws often while a recitation is followed). */
export const RangeTestSession = React.memo(RangeTestSessionBody);
