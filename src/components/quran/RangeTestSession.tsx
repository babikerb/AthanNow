import { SymbolView } from 'expo-symbols';
import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, Linking, Pressable, ScrollView, Share, StyleSheet, Text as RNText, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ayahText, HAFS_FONT, passageWords } from 'quran-reader';
import { getSurah } from '../../data/surahs';
import { Button } from '../../design/Button';
import { haptic } from '../../design/haptics';
import { IconButton } from '../../design/IconButton';
import { ListGroup, ListRow } from '../../design/List';
import { Text } from '../../design/Text';
import { FadeIn, SkeletonGroup, SkeletonLines } from '../../design/Skeleton';
import { useTheme } from '../../design/theme';
import { inRange, nextInRange, pageOfAyah, pickRounds, rangeLabel, roundsFor, TOTAL_PAGES, type AyahRef, type TestRange } from '../../quran/ranges';
import { actionsOf, givenCount, givenWords, HINT, INITIAL, isFinished, resultLabel, scoreRound, testStep, type Heard, type Result } from '../../quran/rangeTest';
import { diag, diagLog } from '../../recitation/diagLog';
import { loadHistory } from '../../recitation/follow/history';
import { noteGoodMoment } from '../../utils/review';
import { MIC_STOPPED } from '../../recitation/follow/followEvents';
import { useFollowAlong } from '../../recitation/follow/useFollowAlong';
import { surahWords } from '../../recitation/follow/words';
import { holdRecitation, useRecitation } from '../../recitation/RecitationProvider';
import { createTestVoice } from '../../recitation/testVoice';
import { holdAudioSession } from 'recitation-mic';
import { ensureFont, fetchMushafPage, glyph } from '../../utils/mushaf';
import { arabicStyle, space, type as typeScale } from '../../theme/theme';
import { EMPTY_GLYPH_SIZE } from '../BookmarkSheet';
import { SheetHeader, SheetTitle } from '../Sheet';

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
/** The history of slips, a surah's words and a round's page are waited on no longer than these: a
 *  round whose page never comes says so, with a way to try again, instead of waiting for good. */
const HISTORY_MS = 1500;
const SURAH_WORDS_MS = 6000;
const PAGE_WORDS_MS = 12000;
/** How small a long passage may be set to fit the page, and the margin taken off each try. */
const MIN_FIT = 0.55;
const FIT_STEP = 0.02;
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
/** A promise waited on no longer than `ms`: past it (or failing), `fallback`. */
const capped = <T,>(p: Promise<T>, ms: number, fallback: T): Promise<T> => Promise.race([p.catch(() => fallback), wait(ms).then(() => fallback)]);

/** A word of a round's passage, as printed. */
type CardWord = { surah: number; ayah: number; pos: number; glyph: string; font: string; end: boolean };
/** `missing`: its words couldn't be had (offline, on a build without the pages in it).
 *  `given`: how many of its first ayah's words are given at its start (all of a short ayah). */
type Round = { start: AyahRef; end: AyahRef; given: number; words: CardWord[]; missing?: boolean };
const wordKey = (s: number, a: number, p: number) => s * 1_000_000 + a * 1000 + p;

const surahOf = (r: Round) => getSurah(r.start.surah)?.transliteration ?? `Surah ${r.start.surah}`;
/** A round's ayahs, under its surah's name: "Ayahs 3 to 9". */
const ayahsOf = (r: Round) => (r.end.surah !== r.start.surah ? `From ayah ${r.start.ayah}` : r.end.ayah > r.start.ayah ? `Ayahs ${r.start.ayah} to ${r.end.ayah}` : `Ayah ${r.start.ayah}`);
const placeOf = (r: Round) => {
  const name = surahOf(r);
  if (r.end.surah !== r.start.surah) return `${name} ${r.start.ayah} on`;
  return r.end.ayah > r.start.ayah ? `${name} ${r.start.ayah} to ${r.end.ayah}` : `${name} ${r.start.ayah}`;
};
/** How many words an ayah of a round has, as printed: an ayah without word timing has them spread over it. */
const wordsInOf = (r: Round) => (a: number) => r.words.filter((w) => !w.end && w.surah === r.start.surah && w.ayah === a).length;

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
 * The mushaf's word glyphs reach past the width iOS measures for them (the last letter's tail, the
 * marks over it), and a text view clips at its frame: room on both sides, a fraction of the size, given
 * back by the margin so the words keep their spacing.
 */
const GLYPH_BLEED = 0.25;

/**
 * A passage laid out as the mushaf prints it, whole from the start, right to left, every word in its
 * place: the words that show, and the rest held in their places unseen, so nothing moves when they come.
 */
function PassageLines({ list, isShown, size, colorOf }: { list: CardWord[]; isShown: boolean[]; size: number; colorOf: (k: number) => string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row-reverse', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', rowGap: t.spacing.sm }}>
      {list.map((first, at) => {
        // An ayah's end marker stays with the word before it, as in the reader zoomed in: never first on a line.
        if (first.end && at > 0 && !list[at - 1].end) return null;
        const unit = !first.end && list[at + 1]?.end ? [at, at + 1] : [at];
        return (
          <View key={`${first.surah}:${first.ayah}:${first.pos}:${first.end ? 'e' : 'w'}`} style={{ flexDirection: 'row-reverse', alignItems: 'center' }}>
            {unit.map((k) => {
              const w = list[k];
              const shown = isShown[k];
              return (
                <View key={k} accessibilityElementsHidden={!shown} style={{ paddingHorizontal: t.spacing.xs }}>
                  <FadeIn when={shown}>
                    <RNText allowFontScaling={false} style={{ fontFamily: w.font, fontSize: size, lineHeight: size * 1.9, paddingHorizontal: size * GLYPH_BLEED, marginHorizontal: -size * GLYPH_BLEED, color: shown ? colorOf(k) : 'transparent' }}>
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
}

/**
 * A test on a range, a round at a time, as flashcards: a passage from somewhere in the range opens
 * with its first words, the rest hidden, and the student recites on from memory while the microphone
 * listens. Reveal shows the whole passage, the slips marked; Next goes on. Skip moves on at once. The
 * sheikh recites the round only when asked, with the microphone paused while he does.
 *
 * Every tap is a plain state change (testStep in quran/rangeTest), with nothing that waits, locks or
 * moves on by itself: no count, no timers, no watchdog. What happens is written to the diagnostics
 * log (a long press on the title shares it).
 */
function RangeTestSessionBody({ range, onClose }: { range: TestRange | null; onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { reciter } = useRecitation();
  const reciterNow = useRef(reciter);
  reciterNow.current = reciter;
  const follow = useFollowAlong();
  const followNow = useRef(follow);
  followNow.current = follow;
  // The sheikh's voice: one player for the test. It pauses the microphone as it starts.
  const [voice] = useState(() => createTestVoice({ quiet: () => followNow.current.stop() }));
  const [rounds, setRounds] = useState<Round[]>([]);
  const [test, dispatch] = useReducer(testStep, INITIAL);
  const [placeHidden, setPlaceHidden] = useState(false);
  // The test's rounds couldn't be had at all: said so, with a way to try again.
  const [stuck, setStuck] = useState(false);
  // The sheikh reciting: the number of this play, so a late end of an earlier one is ignored.
  const [playing, setPlaying] = useState<number | null>(null);
  const plays = useRef(0);
  // Bumped to start listening again (Try again, back from the background).
  const [attempt, setAttempt] = useState(0);
  // Bumped by each plan (and on close), so a plan still loading pages drops what it gets.
  const planRun = useRef(0);
  const finished = isFinished(test);
  const round = finished ? undefined : rounds[test.round];
  const roundKey = `${test.id}:${test.round}`;
  const n = test.round + 1;

  // The recitation the reader was listening to stays paused while the test is open.
  const on = !!range;
  useEffect(() => {
    if (!on) return;
    holdRecitation(true);
    return () => holdRecitation(false);
  }, [on]);

  // A new test: its rounds, from the range and where the reciter has slipped before.
  const plan = useCallback(async (r: TestRange, only?: AyahRef[]) => {
    const id = ++planRun.current;
    setStuck(false);
    const history = await capped(loadHistory(), HISTORY_MS, []);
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
      [...new Set(starts.map((x) => x.surah))].map(async (s) => bySurah.set(s, await capped(surahWords(s), SURAH_WORDS_MS, []))),
    );
    if (planRun.current !== id) return;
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
        const count = len(next.ayah);
        // Enough words, and the thought ends here: a stop that makes sense. Past enough, on to the end of
        // the thought, but never so far it runs on for a page.
        if (total >= ROUND_WORDS && endsThought(end.surah, end.ayah)) break;
        if (total + count > ROUND_MAX && total >= ROUND_MIN) break;
        end = next;
        total += count;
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
      const given = givenCount(len(start.ayah));
      const thin = total < ROUND_MIN && total - Math.min(given, len(start.ayah)) < HINT * 2;
      const candidate: Round = { start, end, given, words: [] };
      if (!only && (overlaps(candidate) || !clear || thin)) {
        spare.push(candidate);
        continue;
      }
      out.push(candidate);
    }
    // Stand-ins for a range too small for its rounds: never one that repeats a passage already in
    // (fewer rounds rather than the same one twice), and one at least so there is a test.
    for (const s of spare) {
      if (out.length >= want) break;
      if (!out.length || !overlaps(s)) out.push(s);
    }
    if (planRun.current !== id) return;
    diag(`test: ${out.length} rounds planned`);
    if (!out.length) return setStuck(true);
    // The test starts now, its first round's page coming; the rest follow in the background, in order.
    voice.stop();
    setPlaying(null);
    setRounds(out);
    dispatch({ type: 'start', total: out.length });
    voice.prepare(reciterNow.current, out[0].start.surah);
    for (let k = 0; k < out.length; k++) {
      const got = await capped(mushafWords(out[k].start, out[k].end), PAGE_WORDS_MS, [] as CardWord[]);
      if (planRun.current !== id) return;
      if (!got.length) diag(`round ${k + 1}: page not had`);
      setRounds((rs) => (rs[k] && rs[k].start === out[k].start ? rs.map((x, j) => (j === k ? { ...x, words: got, missing: !got.length } : x)) : rs));
    }
  }, [voice]);

  useEffect(() => {
    if (!range) return;
    // The audio session set to play and record once, natively, and held for the whole test.
    voice.reset();
    void holdAudioSession(true).catch(() => {});
    void plan(range);
    return () => {
      // Closed: everything stops, the microphone first, then the voice; the session let go after them.
      planRun.current++;
      void followNow.current.stop();
      voice.close();
      void holdAudioSession(false).catch(() => {});
      setPlaying(null);
      setRounds([]);
      setStuck(false);
    };
  }, [range]); // eslint-disable-line react-hooks/exhaustive-deps

  // The round's page come: its opening shows and the microphone listens.
  const hasWords = !!round?.words.length;
  useEffect(() => {
    if (test.phase === 'loading' && hasWords) {
      diag(`round ${n}: start`);
      dispatch({ type: 'loaded', id: test.id, round: test.round });
    }
  }, [test.phase, test.id, test.round, hasWords]); // eslint-disable-line react-hooks/exhaustive-deps

  // Listening, while a round is being recited and the sheikh isn't reciting: stopped as the round is
  // revealed or left, or as he starts (the microphone never runs while he recites).
  useEffect(() => {
    if (!range || !round || test.phase !== 'reciting' || playing != null) return;
    voice.stop();
    diag(`round ${n}: listen`);
    void followNow.current.begin(round.start.surah, round.start.ayah, true, round.end.surah, { until: round.end, endCue: false });
    const next = rounds[test.round + 1];
    if (next) voice.prepare(reciterNow.current, next.start.surah);
    return () => {
      diag(`round ${n}: mic off`);
      void followNow.current.stop();
    };
  }, [range, roundKey, test.phase, playing, attempt, hasWords]); // eslint-disable-line react-hooks/exhaustive-deps

  // The microphone's state, to the log.
  useEffect(() => {
    if (range) diag(`mic: ${follow.phase.kind} (round ${n}, ${test.phase})`);
  }, [follow.phase.kind]); // eslint-disable-line react-hooks/exhaustive-deps

  // The app to the background: the follower stops itself, and the voice stops here; back, listening
  // starts again if the round is still being recited.
  useEffect(() => {
    if (!range) return;
    let away = false;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        away = true;
        voice.stop();
        setPlaying(null);
      } else if (state === 'active' && away) {
        away = false;
        setAttempt((a) => a + 1);
      }
    });
    return () => sub.remove();
  }, [range, voice]);

  // The rounds over: the microphone and the voice off altogether.
  useEffect(() => {
    if (!finished) return;
    diag('test: results');
    voice.stop();
    setPlaying(null);
    void followNow.current.stop(true);
    // A test gone well (at least half its rounds clean) is a good moment to ask for a rating.
    if (test.results.filter((r) => r.kind === 'clean').length * 2 >= test.total) noteGoodMoment().catch(() => {});
  }, [finished]); // eslint-disable-line react-hooks/exhaustive-deps

  // The round whose words the follower holds: until it has listened in this one, its words are the
  // last round's.
  const [heard, setHeard] = useState('');
  useEffect(() => {
    if (follow.phase.kind === 'listening' && test.phase === 'reciting') setHeard(roundKey);
  }, [follow.phase.kind, roundKey, test.phase]);
  const card = heard === roundKey ? follow.card : null;

  // The follower's index for each word of the round, to read what it heard.
  const indexOf = useMemo(() => {
    const m = new Map<number, number>();
    if (!card || !round) return m;
    card.words.forEach((w, i) => m.set(wordKey(w.surah ?? round.start.surah, w.ayah, w.pos), i));
    return m;
  }, [card, round]);

  const list = round?.words ?? [];
  const given = useMemo(() => (round ? givenWords(round.words, round.start, round.given) : []), [round]);
  // How the round went: the words after the opening, in order, each as heard.
  const scored = useMemo(() => {
    const words: { k: number; surah: number; ayah: number; pos: number; heard: Heard }[] = [];
    list.forEach((w, k) => {
      if (w.end || given[k]) return;
      const i = indexOf.get(wordKey(w.surah, w.ayah, w.pos));
      words.push({ k, surah: w.surah, ayah: w.ayah, pos: w.pos, heard: i != null && card ? card.status[i] : 'todo' });
    });
    const { result, marked } = scoreRound(words);
    const slip = new Set(words.filter((_, j) => marked[j]).map((w) => w.k));
    return { result, slip };
  }, [list, given, indexOf, card]);

  // The controls: each a plain state change, always answering.
  const stopVoice = () => {
    voice.stop();
    setPlaying(null);
  };
  const reveal = () => {
    diag(`round ${n}: reveal (${scored.result.kind}, ${scored.result.slips} slips)`);
    if (scored.result.kind !== 'skipped') (scored.result.kind === 'clean' ? haptic.success : haptic.warning)();
    dispatch({ type: 'reveal' });
  };
  const next = () => {
    diag(`round ${n}: next (${scored.result.kind})`);
    stopVoice();
    dispatch({ type: 'next', result: scored.result });
  };
  const skip = () => {
    diag(`round ${n}: skip (${test.phase})`);
    stopVoice();
    dispatch({ type: 'skip' });
  };
  const play = () => {
    if (!round?.words.length) return;
    if (playing != null) {
      diag(`round ${n}: play stopped`);
      return stopVoice();
    }
    const id = ++plays.current;
    diag(`round ${n}: play`);
    setPlaying(id);
    void voice.passage(reciterNow.current, round.start.surah, round.start.ayah, round.end.ayah, () => {}, wordsInOf(round)).then((said) => {
      diag(`round ${n}: play ${said}`);
      setPlaying((p) => (p === id ? null : p));
    });
  };
  const leave = () => {
    diag('test: closed');
    planRun.current++;
    void followNow.current.stop();
    stopVoice();
    onClose();
  };

  // How it's going, in a word or two.
  const status = (() => {
    if (!round || !round.words.length) return '';
    if (test.phase === 'revealed') return scored.result.kind === 'skipped' ? 'Nothing heard' : resultLabel(scored.result);
    if (playing != null) return 'Sheikh reciting';
    switch (follow.phase.kind) {
      case 'downloading':
      case 'preparing':
        return 'Getting ready';
      case 'listening':
        return 'Listening';
      case 'done':
        return 'Finished';
      case 'denied':
        return 'Microphone is off';
      case 'error':
        return follow.phase.message === MIC_STOPPED ? 'Mic stopped' : "Couldn't hear you";
      default:
        return '';
    }
  })();
  const statusColor = test.phase !== 'revealed' || scored.result.kind === 'skipped' ? t.c.textSecondary : scored.result.kind === 'clean' ? t.c.success : t.c.danger;
  useEffect(() => {
    if (range && status) AccessibilityInfo.announceForAccessibility(status);
  }, [range, status]);

  // A long passage is set smaller until it fits the page, never scrolled part out of sight.
  const [fit, setFit] = useState(1);
  useEffect(() => setFit(1), [roundKey]);
  const view = useRef(0);
  const size = (arabicStyle('ayahLarge').fontSize as number) * fit;

  // The screen coming up: a cover fades away from over it.
  const cover = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!range) return;
    cover.setValue(1);
    Animated.timing(cover, { toValue: 0, duration: t.reduceMotion ? 0 : 240, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [range]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!range) return null;
  const revealed = test.phase === 'revealed';
  const can = actionsOf(test);
  const last = test.round + 1 >= test.total;
  const weak = rounds.filter((_, i) => test.results[i] && test.results[i].kind !== 'clean').map((r) => r.start);
  const clean = test.results.filter((r) => r.kind === 'clean').length;
  // The opening shows while reciting (its ayah's end marker with it, if the whole ayah is given);
  // revealed, every word.
  const isShown = list.map((w, k) => revealed || !!given[k] || (w.end && k > 0 && !!given[k - 1]));

  return (
    // A screen of its own over the tab, as the reader is: its header at the top, the page filling the rest.
    <View style={[StyleSheet.absoluteFill, { zIndex: 30, backgroundColor: t.c.bg }]}>
      <SheetHeader
        title={
          // A long press shares the diagnostics log, from inside the test.
          <Pressable onLongPress={() => Share.share({ message: diagLog.text(`MyDeen range test log, ${new Date().toISOString()}`) }).catch(() => {})} delayLongPress={600} accessibilityRole="header">
            <SheetTitle>{finished ? 'Results' : rounds.length ? `Round ${n} of ${rounds.length}` : 'Test'}</SheetTitle>
          </Pressable>
        }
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
        onClose={leave}
        closeLabel="End the test"
        top={insets.top + t.spacing.sm}
      />
      {finished ? (
        // How it went: the rounds clean out of all of them, then each round in a row, where it slipped.
        <ScrollView contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingBottom: insets.bottom + t.spacing.xxl, gap: t.spacing.xl }}>
          <View accessible accessibilityRole="header" accessibilityLabel={`${clean} of ${rounds.length} clean`} style={{ flexDirection: 'row', alignItems: 'baseline', gap: t.spacing.xs, paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.lg }}>
            <Text variant="title1" style={{ fontVariant: ['tabular-nums'] }}>{`${clean}/${rounds.length}`}</Text>
            <Text variant="subhead" color="textSecondary">clean</Text>
          </View>
          <ListGroup>
            {rounds.map((r, i) => {
              const res: Result | undefined = test.results[i];
              return (
                // The surah, its ayahs under it, and how the round went.
                <ListRow
                  key={i}
                  icon={!res ? 'circle' : res.kind === 'clean' ? 'circle.fill' : res.kind === 'skipped' ? 'forward.end' : 'exclamationmark.circle'}
                  title={surahOf(r)}
                  subtitle={ayahsOf(r)}
                  detail={res ? (res.at ? `${resultLabel(res)}, ayah ${res.at.ayah}` : resultLabel(res)) : undefined}
                />
              );
            })}
          </ListGroup>
          <View style={{ gap: t.spacing.sm }}>
            {weak.length ? <Button label="Retry missed rounds" solid fullWidth onPress={() => void plan(range, weak)} /> : null}
            <Button label="Done" variant="secondary" solid fullWidth onPress={leave} />
          </View>
        </ScrollView>
      ) : (
        <View style={{ flex: 1, paddingHorizontal: t.spacing.lg, paddingBottom: insets.bottom + t.spacing.md }}>
          <ScrollView
            onLayout={(e) => (view.current = e.nativeEvent.layout.height)}
            // A passage taller than the page is set smaller until it fits, never scrolled part out of sight.
            onContentSizeChange={(_, h) => {
              const v = view.current;
              if (v > 0 && h > v + 1) setFit((f) => (f <= MIN_FIT ? f : Math.max(MIN_FIT, (f * v) / h - FIT_STEP)));
            }}
            style={{ flex: 1 }}
            contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingVertical: t.spacing.lg }}
            showsVerticalScrollIndicator={false}
          >
            {stuck || round?.missing ? (
              <View style={{ alignItems: 'center', gap: t.spacing.lg, paddingHorizontal: t.spacing.xl }}>
                <SymbolView name="wifi.slash" size={EMPTY_GLYPH_SIZE} tintColor={t.c.textSecondary} style={{ width: space.xxxl, height: space.xxxl }} />
                <Text variant="body" color="textSecondary" style={{ textAlign: 'center' }}>
                  Needs the internet the first time
                </Text>
                <Button label="Try again" solid onPress={() => void plan(range)} />
              </View>
            ) : round && round.words.length ? (
              <PassageLines key={roundKey} list={list} isShown={isShown} size={size} colorOf={(k) => (revealed && scored.slip.has(k) ? t.c.danger : t.c.text)} />
            ) : (
              <SkeletonGroup label="Getting the page ready">
                <SkeletonLines lines={5} height={t.spacing.lg} gap={t.spacing.lg} on="bg" align="right" />
              </SkeletonGroup>
            )}
          </ScrollView>

          {/* How it's going, and where the microphone stopped it, the way on. */}
          <View accessible accessibilityLabel={status} style={{ alignItems: 'center', justifyContent: 'center', minHeight: space.xxxl, marginTop: t.spacing.md }}>
            <Text variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ color: statusColor, textAlign: 'center' }}>
              {status}
            </Text>
          </View>
          {!revealed && playing == null && (follow.phase.kind === 'denied' || follow.phase.kind === 'error') ? (
            <View style={{ alignItems: 'center' }}>
              {follow.phase.kind === 'denied' ? (
                <Button label="Open Settings" variant="ghost" compact onPress={() => Linking.openSettings().catch(() => {})} accessibilityHint="Opens the iOS Settings app" />
              ) : (
                <Button label="Try again" variant="ghost" compact onPress={() => setAttempt((a) => a + 1)} />
              )}
            </View>
          ) : null}

          {/* The sheikh on request, then the one thing to do: Reveal (or Skip), then Next. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm, marginTop: t.spacing.md }}>
            <IconButton
              plain
              name={playing != null ? 'stop.fill' : 'play.fill'}
              label={playing != null ? 'Stop the recitation' : 'Hear the sheikh recite this round'}
              disabled={!round?.words.length}
              onPress={play}
            />
            {revealed ? (
              <Button label={last ? 'Results' : 'Next'} solid onPress={next} disabled={!can.next} style={{ flex: 1 }} />
            ) : (
              <>
                <Button label="Reveal" solid onPress={reveal} disabled={!can.reveal} style={{ flex: 1 }} />
                <Button label="Skip" variant="secondary" solid onPress={skip} disabled={!can.skip} accessibilityHint="Counts this round as skipped and moves on" />
              </>
            )}
          </View>
        </View>
      )}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: t.c.bg, opacity: cover }]} />
    </View>
  );
}

/** Redrawn only when what it's given changes (the reader redraws often while a recitation is followed). */
export const RangeTestSession = React.memo(RangeTestSessionBody);
