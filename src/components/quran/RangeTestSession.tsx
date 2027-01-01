import { SymbolView } from 'expo-symbols';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, Linking, Pressable, ScrollView, Share, StyleSheet, Text as RNText, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ayahText, HAFS_FONT, passageWords } from 'quran-reader';
import { getSurah } from '../../data/surahs';
import { Button } from '../../design/Button';
import { haptic } from '../../design/haptics';
import { ListGroup, ListRow } from '../../design/List';
import { Text } from '../../design/Text';
import { FadeIn, SkeletonGroup, SkeletonLines } from '../../design/Skeleton';
import { useTheme } from '../../design/theme';
import { inRange, nextInRange, pageOfAyah, pickRounds, rangeLabel, roundsFor, TOTAL_PAGES, type AyahRef, type TestRange } from '../../quran/ranges';
import { afterVoice, givenCount, givenWords, HINT, LEAD_WORD_MS, REVEAL_WORD_MS, revealDone, revealed, revealTo, roundPhase, skipAction, startReveal, stepOpening, stepReveal, type Reveal, type Said } from '../../quran/rangeTest';
import { diag, diagLog } from '../../recitation/diagLog';
import { afterSkip, createTapGuard, READ_MIN_MS, shownWords } from '../../recitation/skipFlow';
import { loadHistory } from '../../recitation/follow/history';
import { noteGoodMoment } from '../../utils/review';
import { MIC_STOPPED } from '../../recitation/follow/followEvents';
import { useFollowAlong } from '../../recitation/follow/useFollowAlong';
import { surahWords } from '../../recitation/follow/words';
import { holdRecitation, useRecitation } from '../../recitation/RecitationProvider';
import { createTestVoice } from '../../recitation/testVoice';
import { holdAudioSession } from 'recitation-mic';
import { ensureFont, fetchMushafPage, glyph } from '../../utils/mushaf';
import { arabicStyle, control, radius, space, type as typeScale } from '../../theme/theme';
import { EMPTY_GLYPH_SIZE } from '../BookmarkSheet';
import { GlassButton } from '../../design/Glass';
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
/** How long a round recited clean stays, its words all there to read over, before the next. */
const RESULT_MS = 2600;
/** The history of slips, a surah's words and a round's page are waited on no longer than these: a
 *  round whose page never comes says so, with a way to try again, instead of waiting for good. */
const HISTORY_MS = 1500;
const SURAH_WORDS_MS = 6000;
const PAGE_WORDS_MS = 12000;
/** The page's fade between rounds, and a moment after it: on to the next even if it never reports back. */
const GO_ON_SPARE_MS = 300;
/** Closing: the cover's fade, then closed whether or not it reports back. */
const LEAVE_MS = 180;
const LEAVE_SPARE_MS = 220;
/** The watchdog's limits: the results shown past this, or a skipped round recited past this, move on. */
const STUCK_SHOWING_MS = 9000;
/** How small a long passage may be set to fit the page, and the margin taken off each try. */
const MIN_FIT = 0.55;
const FIT_STEP = 0.02;
const STUCK_REVEAL_MS = 150000;
/** The count before each round, a number a second. */
const COUNT_FROM = 5;
const COUNT_STEP_MS = 1000;
/** The lead-in after it: the passage's lines come in, then its opening words, one by one in the
 *  sheikh's voice (or by themselves), and a breath to read them. */
const LEAD_FIRST_MS = 500;
const LEAD_HOLD_MS = 900;
/** "Listen" on the results, its words all written in: this long to read them over, then back. */
const REVEALED_MS = 1500;
const PAGE_MS = 240;
/** "Listen" on the results: its screen's fade in and out, and a moment more to be sure it's gone. */
const REPLAY_FADE_MS = 240;
/** Where a hidden word's ruled line runs: just under where its letters sit, as a part of the text's size. */
const RULE_AT = 0.45;
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
/** A promise waited on no longer than `ms`: past it (or failing), `fallback`. */
const capped = <T,>(p: Promise<T>, ms: number, fallback: T): Promise<T> => Promise.race([p.catch(() => fallback), wait(ms).then(() => fallback)]);

type Result = { kind: 'clean' | 'missed' | 'wrong' | 'skipped'; slips: number; peeks: number; /** The first word slipped on. */ at?: AyahRef & { word: number } };
/** A word of a round's passage, as printed. */
type CardWord = { surah: number; ayah: number; pos: number; glyph: string; font: string; end: boolean };
/** `missing`: its words couldn't be had (offline, on a build without the pages in it). */
/** `given`: how many of its first ayah's words are given at its start (all of a short ayah). */
type Round = { start: AyahRef; end: AyahRef; given: number; words: CardWord[]; missing?: boolean };
const SKIPPED: Result = { kind: 'skipped', slips: 0, peeks: 0 };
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
/** A round's end in a word or two. */
const resultLabel = (r: Result) =>
  r.kind === 'clean' ? (r.peeks ? `Clean, ${r.peeks} ${r.peeks === 1 ? 'peek' : 'peeks'}` : 'Clean') : r.kind === 'skipped' ? 'Skipped' : r.kind === 'wrong' ? (r.slips > 1 ? `${r.slips} slips` : '1 word wrong') : r.slips > 1 ? `${r.slips} slips` : '1 word missed';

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
 * A passage laid out as the mushaf prints it, whole from the start, right to left, every word in its
 * place: the words that show, each ayah's end marker always, and the words still to come a ruled line
 * to write on (the next word's a little stronger). Nothing moves as words come. The test's page, and
 * "Listen" on the results.
 */
/**
 * The mushaf's word glyphs reach past the width iOS measures for them (the last letter's tail, the
 * marks over it), and a text view clips at its frame: room on both sides, a fraction of the size, given
 * back by the margin so the words keep their spacing.
 */
const GLYPH_BLEED = 0.25;

function PassageLines({ list, isShown, next, size, colorOf, fades, onBox, onRow }: { list: CardWord[]; isShown: boolean[]; next: number; size: number; colorOf: (k: number) => string; fades: (k: number) => boolean; onBox?: (y: number) => void; onRow?: (at: number, y: number) => void }) {
  const t = useTheme();
  return (
    <View onLayout={(e) => onBox?.(e.nativeEvent.layout.y)} style={{ flexDirection: 'row-reverse', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', rowGap: t.spacing.sm }}>
      {list.map((first, at) => {
        // An ayah's end marker stays with the word before it, as in the reader zoomed in: never first on a line.
        if (first.end && at > 0 && !list[at - 1].end) return null;
        const unit = !first.end && list[at + 1]?.end ? [at, at + 1] : [at];
        return (
          <View key={`${first.surah}:${first.ayah}:${first.pos}:${first.end ? 'e' : 'w'}`} onLayout={(e) => onRow?.(at, e.nativeEvent.layout.y)} style={{ flexDirection: 'row-reverse', alignItems: 'center' }}>
            {unit.map((k) => {
              const w = list[k];
              const shown = isShown[k];
              return (
                <View key={k} accessibilityElementsHidden={!shown} style={{ paddingHorizontal: t.spacing.xs }}>
                  {shown ? null : <View style={{ position: 'absolute', left: 0, right: 0, bottom: size * RULE_AT, height: space.xxs, borderRadius: radius.pill, backgroundColor: k === next ? t.c.textTertiary : t.c.surface3 }} />}
                  <FadeIn when={shown} duration={fades(k) ? 320 : 0}>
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
 * A test on a range, a round at a time, as a sheikh tests: a passage from somewhere in the range opens
 * with its first words, and the student goes on from memory, on an empty page where the words come
 * as they're said. A slip is marked in red and the round goes on to its end. Then the rounds at a
 * glance, each one to listen to in the reciter's voice.
 *
 * The sheikh and the microphone take turns, never at once, and nothing here can freeze the screen:
 * - The session is set to play and record once as the test opens, natively off the main thread
 *   (holdAudioSession), and held until it closes: nothing changes it between the voice and the mic.
 * - The sheikh plays natively (testVoice, recitation-mic's playClip): the recording fetched and kept
 *   on a background queue, played by an AVAudioPlayer in that held session, with the microphone's feed
 *   shut while he plays. No JavaScript audio player at all: no audio call on the JavaScript thread.
 * - Skip shows every word of the round at once, before the voice and whatever it does; the page follows
 *   him down as he recites, and a second tap (never a double tap) moves on.
 * - The microphone's loop is native and sends what it hears as events: nothing here polls it or waits
 *   on it, and a microphone that stops on its own says "Mic stopped", with Try again.
 * - Every wait is capped. What happens is written to the diagnostics log (Settings, a long press on
 *   the version), for a test on a device to give facts.
 */
function RangeTestSessionBody({ range, onClose }: { range: TestRange | null; onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { reciter } = useRecitation();
  const reciterNow = React.useRef(reciter);
  reciterNow.current = reciter;
  const follow = useFollowAlong();
  const followNow = React.useRef(follow);
  followNow.current = follow;
  const reduceNow = React.useRef(t.reduceMotion);
  reduceNow.current = t.reduceMotion;
  // The sheikh's voice: one player for the test, played only once the microphone has stopped.
  const [voice] = useState(() => createTestVoice({ quiet: () => followNow.current.stop() }));
  const [rounds, setRounds] = useState<Round[]>([]);
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<Result[]>([]);
  const [placeHidden, setPlaceHidden] = useState(false);
  const [showing, setShowing] = useState<Result | null>(null);
  // The page between rounds: the words fade out, and the next come on an empty one.
  const page = React.useRef(new Animated.Value(1)).current;
  const going = React.useRef(false);
  // How much a long passage is set down to fit the page, anew each round.
  const [fit, setFit] = React.useState(1);
  useEffect(() => setFit(1), [index]);
  // The round's words couldn't be had: said so, with a way to try again.
  const [stuck, setStuck] = useState(false);
  // A round skipped: the rest of its words being written in by themselves.
  const [reveal, setReveal] = useState<Reveal | null>(null);
  // The lead-in before a round (how many of its opening words show), and the round it has led in:
  // listening starts only then.
  const [count, setCount] = useState<number | null>(null);
  const [ready, setReady] = useState(-1);
  // This test, while it's open: bumped when it closes, so nothing left waiting (the count, the pause
  // after a round, rounds still loading) starts listening again after it.
  const open = React.useRef(0);
  // What the test is in the middle of on its own (a lead-in, a reveal, the pause after a round):
  // bumped to drop it.
  const turn = React.useRef(0);
  // The count before a round: the number showing.
  const [counting, setCounting] = useState<number | null>(null);
  const roundsNow = React.useRef<Round[]>([]);
  roundsNow.current = rounds;
  const finished = rounds.length > 0 && results.length >= rounds.length;

  // The results' "Listen": a round heard again in the sheikh's voice on a screen of its own, its words
  // written in as they're recited; back to the results at its end.
  const [replay, setReplay] = useState<{ i: number; reveal: Reveal; failed?: boolean } | null>(null);
  const replayFade = React.useRef(new Animated.Value(0)).current;
  const replayTurn = React.useRef(0);
  const stopListen = useCallback(() => {
    replayTurn.current++;
    voice.stop();
    setReplay(null);
  }, [voice]);
  // The recitation the reader was listening to stays paused while the test is open: nothing of its
  // plays under the microphone or the sheikh.
  const on = !!range;
  useEffect(() => {
    if (!on) return;
    holdRecitation(true);
    return () => holdRecitation(false);
  }, [on]);

  const lead = useCallback(async (at: number) => {
    const id = open.current;
    const mine = ++turn.current;
    const live = () => open.current === id && turn.current === mine;
    // Reached with the app in the background: begun when it's back.
    if (AppState.currentState === 'background') return void (paused.current = true);
    diag(`round ${at + 1}: count`);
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
    // Its page still coming: waited for, but never for good.
    const by = Date.now() + PAGE_WORDS_MS;
    while (live() && !roundsNow.current[at]?.words.length && !roundsNow.current[at]?.missing && Date.now() < by) await wait(120);
    if (!live()) return;
    if (!roundsNow.current[at]?.words.length) {
      setCount(null);
      setStuck(true);
      return;
    }
    // The round's opening, never past its first ayah (a short ayah whole), a word at a time as the
    // sheikh recites it. Without the voice (no recording, or the watchdog gave up), a word at a steady
    // pace; with Reduce Motion, all at once.
    const r = roundsNow.current[at];
    const given = r.given;
    let n = reduceNow.current ? given : 0;
    const write = (k: number) => {
      if (live() && k > n) setCount((n = Math.min(given, k)));
    };
    setCount(n);
    const said = await voice.open(reciterNow.current, r.start, given, write);
    if (!live()) return;
    diag(`round ${at + 1}: opening ${said}`);
    if (afterVoice(said) === 'all') write(given);
    while (n < given) {
      write(stepOpening(n, given, reduceNow.current));
      await wait(n < given ? LEAD_WORD_MS : 0);
      if (!live()) return;
    }
    await wait(LEAD_HOLD_MS);
    if (!live()) return;
    voice.stop();
    setCount(null);
    setReady(at);
  }, [voice]);
  useEffect(() => () => {
    turn.current++;
    voice.close();
  }, [voice]);
  // The rounds over: the microphone off altogether (it stays on, paused, between rounds), well before
  // any "Listen" on the results plays.
  useEffect(() => {
    if (finished) void followNow.current.stop(true);
  }, [finished]);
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
      [...new Set(starts.map((x) => x.surah))].map(async (n) => bySurah.set(n, await capped(surahWords(n), SURAH_WORDS_MS, []))),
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
      const given = givenCount(len(start.ayah));
      const thin = total < ROUND_MIN && total - Math.min(given, len(start.ayah)) < HINT * 2;
      const round: Round = { start, end, given, words: [] };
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
    setReveal(null);
    stopListen();
    setIndex(0);
    setShowing(null);
    setReady(-1);
    setStuck(false);
    setRounds(out);
    page.setValue(1);
    roundsNow.current = out;
    // The first round's recording made ready while the count runs.
    if (out.length) voice.prepare(reciterNow.current, out[0].start.surah);
    if (out.length) void lead(0);
    for (let k = 0; k < out.length; k++) {
      const got = await capped(mushafWords(out[k].start, out[k].end), PAGE_WORDS_MS, [] as CardWord[]);
      if (open.current !== id) return;
      if (!got.length) roundsNow.current = roundsNow.current.map((x, j) => (j === k ? { ...x, missing: true } : x));
      setRounds((rs) => (rs[k] && rs[k].start === out[k].start ? rs.map((x, j) => (j === k ? { ...x, words: got, missing: !got.length } : x)) : rs));
    }
  }, [lead, page, stopListen, voice]);

  useEffect(() => {
    if (!range) return;
    // The audio session set to play and record once, natively, and held for the whole test.
    voice.reset();
    void holdAudioSession(true).catch(() => {});
    void plan(range);
    return () => {
      // Closed: everything stops, the microphone first, then the voice; the session let go after them
      // (on the microphone's own queue, in order).
      open.current++;
      turn.current++;
      going.current = false;
      paused.current = false;
      void follow.stop();
      stopListen();
      voice.close();
      void holdAudioSession(false).catch(() => {});
      setReveal(null);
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
        setReveal(null);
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
  // The voice is paused first: the microphone never opens while it plays. The next round's recording
  // is made ready meanwhile.
  useEffect(() => {
    if (!range || !round || finished || showing || ready !== index) return;
    voice.stop();
    diag(`round ${index + 1}: listen`);
    void follow.begin(round.start.surah, round.start.ayah, true, round.end.surah, { until: round.end, endCue: false });
    const next = rounds[index + 1];
    if (next) voice.prepare(reciterNow.current, next.start.surah);
  }, [round, finished, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // The round being listened to: until it is, the follower's words are the last round's.
  const [live, setLive] = useState(-1);
  // Where the passage's words sit, to scroll along as they're said.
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

  // On to the next round: this one's words fade away, and the next one's count begins.
  const goOn = useCallback(
    (result: Result) => {
      if (going.current) return;
      going.current = true;
      diag(`round ${index + 1}: on (${result.kind})`);
      turn.current++;
      voice.stop();
      setCounting(null);
      setCount(null);
      setReady(-1);
      revealingNow.current = false;
      const id = open.current;
      let moved = false;
      const move = () => {
        if (moved || open.current !== id) return;
        moved = true;
        going.current = false;
        setResults((rs) => [...rs.slice(0, index), result]);
        setShowing(null);
        setReveal(null);
        setIndex(index + 1);
        if (index + 1 < rounds.length) void lead(index + 1);
      };
      Animated.timing(page, { toValue: 0, duration: t.reduceMotion ? 0 : PAGE_MS, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(move);
      // On even if the fade never reports back.
      setTimeout(move, PAGE_MS + GO_ON_SPARE_MS);
    },
    [index, rounds.length, lead, page, t.reduceMotion, voice],
  );
  goOnNow.current = goOn;

  // A round recited to its end: how it went, a moment to read it over, then on.
  const settle = useCallback(async () => {
    if (!round) return;
    let missed = 0, wrong = 0, peeks = 0;
    let at: Result['at'];
    if (card) {
      let prev = '';
      for (const { w, i } of passage) {
        const st = card.status[i];
        if ((st === 'missed' || st === 'wrong') && prev !== st) st === 'missed' ? missed++ : wrong++;
        prev = st === 'missed' || st === 'wrong' ? st : '';
        if (prev && !at) at = { surah: w.surah ?? round.start.surah, ayah: w.ayah, word: w.pos };
        if (card.peeked.has(i)) peeks++;
      }
    }
    const result: Result = { kind: wrong ? 'wrong' : missed ? 'missed' : 'clean', slips: missed + wrong, peeks, at };
    diag(`round: recited to its end, ${result.kind}`);
    (result.kind === 'clean' ? haptic.success : haptic.warning)();
    const id = open.current;
    const mine = ++turn.current;
    const live = () => open.current === id && turn.current === mine;
    setCounting(null);
    setCount(null);
    setShowing(result);
    await wait(RESULT_MS);
    if (live()) goOnNow.current(result);
  }, [round, card, passage]);

  // A round recited to its end.
  useEffect(() => {
    if (follow.phase.kind === 'done' && !showing && !revealingNow.current && !going.current) void settle();
  }, [follow.phase.kind]); // eslint-disable-line react-hooks/exhaustive-deps

  // Skip, once: the microphone pauses and every word of the round shows at once, before the voice and
  // whatever it does; the sheikh recites them and the page follows him down; a moment after him, on to
  // the next round. Without the voice (no recording, offline, the player stuck), a time to read them,
  // then on. Again (a real second tap, not a double tap): on at once. Nothing here waits on the
  // microphone or the voice before the screen answers.
  const revealingNow = React.useRef(false);
  revealingNow.current = reveal != null;
  const phase = roundPhase({
    stuck,
    hasRound: !!round,
    counting: counting != null,
    showing: showing != null,
    revealing: reveal != null,
    leading: count != null || ready !== index,
  });
  const phaseNow = React.useRef(phase);
  phaseNow.current = phase;
  useEffect(() => {
    if (range) diag(`phase: ${phase} (round ${index + 1}, follow ${follow.phase.kind}${going.current ? ', moving on' : ''})`);
  }, [phase, follow.phase.kind]); // eslint-disable-line react-hooks/exhaustive-deps
  // A watchdog: a round left in one step far longer than that step can take (the results shown past
  // their moment, a skipped round past its longest recitation, moving on that never finished) is logged
  // and moved on, so the test can never stay frozen whatever held it up.
  useEffect(() => {
    if (!range || finished) return;
    const limit = phase === 'showing' ? STUCK_SHOWING_MS : phase === 'revealing' ? STUCK_REVEAL_MS : 0;
    if (!limit) return;
    const timer = setTimeout(() => {
      diag(`watchdog: ${phase} for ${limit} ms (round ${index + 1}${going.current ? ', moving on' : ''}), on to the next`);
      going.current = false;
      goOnNow.current(showing ?? SKIPPED);
    }, limit);
    return () => clearTimeout(timer);
  }, [phase, index, range, finished]); // eslint-disable-line react-hooks/exhaustive-deps
  // What shows of the round right now (worked out with its words below): where a reveal starts from.
  const shownNow = React.useRef<boolean[]>([]);
  // A double tap is one tap: the second would skip the round's words before they're read.
  const tapOk = React.useRef(createTapGuard()).current;
  const skip = useCallback(() => {
    if (!tapOk()) return diag('skip: double tap, ignored');
    if (!round || going.current) return diag(`skip: ignored (${round ? 'already moving on' : 'no round yet'})`);
    const action = skipAction(phaseNow.current);
    diag(`skip tapped: round ${index + 1}, ${phaseNow.current}, ${action}`);
    if (action === 'none') return;
    if (action === 'next') return goOn(showing ?? SKIPPED);
    const mine = ++turn.current;
    const id = open.current;
    const live = () => open.current === id && turn.current === mine;
    setCount(null);
    setReady(-1);
    voice.stop();
    // The microphone paused, never waited on (its feed is shut natively while the sheikh plays).
    void follow.stop();
    // Marked at once, so a second tap is already "on".
    revealingNow.current = true;
    // Every word there now, before the voice: `n` only follows him down the page.
    let r = startReveal(round.words, shownNow.current);
    setReveal(r);
    diag(`reveal: ${r.order.length} words shown at once (${r.kept.size} already there)`);
    const words = round.words;
    void (async () => {
      let said: Said = 'done';
      if (!revealDone(r)) {
        const from = words[r.order[0]].ayah;
        said = await voice.passage(reciterNow.current, round.start.surah, from, round.end.ayah, (at) => {
          if (!live()) return;
          r = revealTo(r, words, at.ayah, at.word);
          setReveal(r);
        }, wordsInOf(round));
      }
      if (!live()) return;
      // Whatever the voice did, the page stops following and the round moves on after a moment.
      r = { ...r, n: r.order.length };
      setReveal(r);
      const rest = afterSkip(said, r.order.length) ?? READ_MIN_MS;
      diag(`reveal: voice ${said}, on in ${rest} ms`);
      await wait(rest);
      if (live()) goOnNow.current(SKIPPED);
    })().catch((e) => diag(`skip: ${e instanceof Error ? e.message : String(e)}`));
  }, [follow, showing, round, goOn, voice, index, tapOk]);

  // "Listen" on the results: a screen of its own fades in over them, the sheikh recites the round and
  // its words are written in as he says them (by themselves, if the voice can't be had or stalls);
  // a moment after the last it fades back to the results. Close does the same at once.
  const closeReplay = useCallback(() => {
    replayTurn.current++;
    voice.stop();
    let gone = false;
    const go = () => {
      if (gone) return;
      gone = true;
      setReplay(null);
    };
    Animated.timing(replayFade, { toValue: 0, duration: reduceNow.current ? 0 : REPLAY_FADE_MS, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(go);
    setTimeout(go, REPLAY_FADE_MS + GO_ON_SPARE_MS);
  }, [voice, replayFade]);
  const listen = useCallback(
    async (i: number) => {
      const r = rounds[i];
      if (!r || !r.words.length) return;
      const mine = ++replayTurn.current;
      const id = open.current;
      const live = () => open.current === id && replayTurn.current === mine;
      voice.stop();
      let rv = startReveal(r.words, r.words.map((w) => w.end));
      setReplay({ i, reveal: rv });
      replayFade.setValue(0);
      Animated.timing(replayFade, { toValue: 1, duration: reduceNow.current ? 0 : REPLAY_FADE_MS, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
      // The voice waits (capped) for the microphone to have stopped before it plays.
      const said = await voice.passage(reciterNow.current, r.start.surah, r.start.ayah, r.end.ayah, (at) => {
        if (!live()) return;
        rv = revealTo(rv, r.words, at.ayah, at.word);
        setReplay({ i, reveal: rv });
      }, wordsInOf(r));
      if (!live()) return;
      const failed = afterVoice(said) !== 'all';
      if (!failed) rv = { ...rv, n: rv.order.length };
      setReplay({ i, reveal: rv, failed });
      while (!revealDone(rv)) {
        await wait(reduceNow.current ? 0 : REVEAL_WORD_MS);
        if (!live()) return;
        rv = stepReveal(rv, reduceNow.current);
        setReplay({ i, reveal: rv, failed });
      }
      await wait(REVEALED_MS);
      if (live()) closeReplay();
    },
    [rounds, voice, replayFade, closeReplay],
  );

  // How it's going, in a word or two (the buttons under it say what to do).
  const status = (() => {
    if (!rounds.length) return '';
    if (reveal && !showing) return 'Skipped';
    if (showing) return resultLabel(showing);
    if (counting != null) return 'Get ready';
    if (count != null) return 'Get ready';
    switch (follow.phase.kind) {
      case 'downloading':
      case 'preparing':
        return 'Getting ready';
      case 'listening':
        return 'Your turn';
      case 'denied':
        return 'Microphone is off';
      case 'error':
        // The microphone stopped on its own (and a restart didn't bring it back), or never started.
        return follow.phase.message === MIC_STOPPED ? 'Mic stopped' : "Couldn't hear you";
      default:
        return '';
    }
  })();
  const note = (() => {
    if (!rounds.length || showing) return '';
    if (reveal) return '';
    if (counting != null || count != null) return '';
    switch (follow.phase.kind) {
      case 'listening':
        return '';
      case 'denied':
        return '';
      case 'error':
        return '';
      default:
        return '';
    }
  })();

  const statusColor = !showing || showing.kind === 'skipped' ? t.c.text : showing.kind === 'clean' ? t.c.success : t.c.danger;

  // VoiceOver hears how it's going and the count as they change (live regions are Android's alone).
  useEffect(() => {
    if (range && status) AccessibilityInfo.announceForAccessibility(note ? `${status}. ${note}` : status);
  }, [range, status, note]);
  useEffect(() => {
    if (range && counting != null) AccessibilityInfo.announceForAccessibility(String(counting));
  }, [range, counting]);

  // The follower's index for each word of the card, to read its status.
  const indexOf = useMemo(() => {
    const m = new Map<number, number>();
    for (const { w, i } of passage) m.set(wordKey(w.surah ?? round?.start.surah ?? 0, w.ayah, w.pos), i);
    return m;
  }, [passage, round]);

  // The last of the opening words given (the follower's index), so a peek starts after them: only the
  // first ayah's.
  const hintEnd = round
    ? (passage.filter(({ w }) => w.pos > 0 && (w.surah ?? round.start.surah) === round.start.surah && w.ayah === round.start.ayah).slice(0, round.given).pop()?.i ?? -1)
    : -1;
  // A peek: the next word, one a tap, past the opening words given.
  const peek = () => follow.peek('word', hintEnd);

  // The passage as the mushaf prints it, laid out whole from the start, right to left, every word in
  // its place: the words given and the words said show, each ayah's end marker always, and the words still to
  // come are a ruled line to write on. Nothing moves as words come. Every word is the same colour,
  // whoever said it; a slip is red; the line of the next word to say is a little stronger than the rest.
  const size = (arabicStyle('ayahLarge').fontSize as number) * fit;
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
    // The opening given: its first ayah's first words, up to as many as have been said in the lead-in.
    const given = round ? givenWords(list, round.start, count ?? round.given) : [];
    const said = list.map((w) => {
      const i = indexOf.get(wordKey(w.surah, w.ayah, w.pos));
      // Only up to the word reached: a slip past it is a hearing running ahead, not yet the reciter's.
      return i != null && card != null && (i <= card.shown || card.peeked.has(i));
    });
    // A round skipped: every word at once. A round ended: the whole passage, to read over before the next.
    const isShown = shownWords(list, { given, said, showing: showing != null, skipped: reveal != null });
    // Where a reveal starts from, if skip is tapped now (never what a reveal itself shows).
    if (!reveal) shownNow.current = isShown;
    // The next word to say, while the reciter is reciting.
    const reciting = follow.phase.kind === 'listening' && !showing && !reveal && count == null;
    const next = reciting ? isShown.findIndex((x) => !x) : -1;
    let here = -1;
    // Following the words down the page as they're written in; all at once, the page stays where it is.
    if (reveal && !t.reduceMotion && reveal.n > 0 && !revealDone(reveal)) here = reveal.order[reveal.n - 1];
    else if (!reveal && card) here = list.findIndex((w) => !w.end && indexOf.get(wordKey(w.surah, w.ayah, w.pos)) === card.shown);
    const laid = (
      <PassageLines
        list={list}
        isShown={isShown}
        next={next}
        size={size}
        // One colour for every word (and the ayah's end), whoever said it; a slip in red.
        colorOf={(k) => {
          const w = list[k];
          const i = indexOf.get(wordKey(w.surah, w.ayah, w.pos));
          const st = i != null ? card?.status[i] : undefined;
          return !w.end && (st === 'wrong' || st === 'missed') ? t.c.danger : t.c.text;
        }}
        // The opening words, and the rest of the passage at its end, fade up; a word said is there at once.
        fades={() => count != null || showing != null || reveal != null}
        onBox={(y) => (layout.current.box = y)}
        onRow={(at, y) => layout.current.rows.set(at, y)}
      />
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
  // "Listen" follows the sheikh down its page the same way.
  const replayScroller = React.useRef<ScrollView>(null);
  const replayLayout = React.useRef({ box: 0, view: 0, rows: new Map<number, number>() });
  const replayHere = replay && !t.reduceMotion && replay.reveal.n > 0 && !revealDone(replay.reveal) ? replay.reveal.order[replay.reveal.n - 1] : -1;
  useEffect(() => {
    if (replayHere < 0) return;
    const y = replayLayout.current.rows.get(replayHere);
    if (y == null) return;
    replayScroller.current?.scrollTo({ y: Math.max(0, replayLayout.current.box + y - replayLayout.current.view / 3), animated: true });
  }, [replayHere]);
  const replayOf = replay?.i ?? -1;
  useEffect(() => {
    replayLayout.current.rows.clear();
  }, [replayOf]);

  // The screen coming up, and going: the cover fades away from over it, and back before it closes.
  const cover = React.useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!range) return;
    cover.setValue(1);
    Animated.timing(cover, { toValue: 0, duration: t.reduceMotion ? 0 : 240, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [range]); // eslint-disable-line react-hooks/exhaustive-deps
  const leaving = React.useRef(false);
  const leave = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    // Everything stops at once, the microphone first; closing never waits on either.
    turn.current++;
    void follow.stop();
    stopListen();
    let gone = false;
    const go = () => {
      if (gone) return;
      gone = true;
      leaving.current = false;
      onClose();
    };
    Animated.timing(cover, { toValue: 1, duration: t.reduceMotion ? 0 : LEAVE_MS, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(go);
    setTimeout(go, LEAVE_MS + LEAVE_SPARE_MS);
  }, [cover, onClose, t.reduceMotion, follow, stopListen]);

  const weak = rounds.filter((_, i) => results[i] && results[i].kind !== 'clean').map((r) => r.start);
  const clean = results.filter((r) => r.kind === 'clean').length;
  if (!range) return null;

  // Nothing to skip while the count runs; nothing to peek at until the reciter's turn.
  const canSkip = skipAction(phase) !== 'none';
  const canPeek = !!card && counting == null && count == null && !reveal && !showing && follow.phase.kind === 'listening';
  const controlGlyph = (name: React.ComponentProps<typeof SymbolView>['name'], on: boolean) => (
    <SymbolView name={name} size={space.lg + space.xxs} weight="semibold" tintColor={on ? t.c.text : t.c.textTertiary} style={{ width: space.xxl, height: space.xxl }} />
  );
  const roundControl = { width: control.roundLarge, height: control.roundLarge, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' } as const;

  return (
    // A screen of its own over the tab, as the reader is: its header at the top, the page filling the rest.
    <View style={[StyleSheet.absoluteFill, { zIndex: 30, backgroundColor: t.c.bg }]}>
      <SheetHeader
        title={
          // A long press shares the diagnostics log, from inside the test.
          <Pressable onLongPress={() => Share.share({ message: diagLog.text(`MyDeen range test log, ${new Date().toISOString()}`) }).catch(() => {})} delayLongPress={600} accessibilityRole="header">
            <SheetTitle>{finished ? 'Results' : rounds.length ? `Round ${Math.min(index + 1, rounds.length)} of ${rounds.length}` : 'Test'}</SheetTitle>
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
              const res = results[i];
              return (
                // The surah, its ayahs under it, and how the round went under them.
                <ListRow
                  key={i}
                  icon={!res ? 'circle' : res.kind === 'clean' ? 'circle.fill' : res.kind === 'skipped' ? 'forward.end' : 'exclamationmark.circle'}
                  title={surahOf(r)}
                  subtitle={ayahsOf(r)}
                  detail={res ? (res.at ? `${resultLabel(res)}, ayah ${res.at.ayah}` : resultLabel(res)) : undefined}
                  accessory={
                    // The round in the sheikh's voice, as it should be recited, on a screen of its own.
                    r.words.length ? <Button label="Listen" icon="play.fill" variant="ghost" compact onPress={() => void listen(i)} accessibilityHint={`Plays ${placeOf(r)}`} /> : undefined
                  }
                />
              );
            })}
          </ListGroup>
          <View style={{ gap: t.spacing.sm }}>
            {weak.length ? <Button label="Retry missed rounds" fullWidth onPress={() => {
                  stopListen();
                  if (range) void plan(range, weak);
                }} /> : null}
            <Button label="Done" variant="secondary" fullWidth onPress={leave} />
          </View>
        </ScrollView>
      ) : (
        <View style={{ flex: 1, paddingHorizontal: t.spacing.lg, paddingBottom: insets.bottom + t.spacing.md }}>
          <Animated.View style={{ flex: 1, opacity: page }}>
            <ScrollView
              ref={scroller}
              onLayout={(e) => (layout.current.view = e.nativeEvent.layout.height)}
              // A passage taller than the page is set smaller until it fits, never scrolled part out of sight.
              onContentSizeChange={(_, h) => {
                const view = layout.current.view;
                if (view > 0 && h > view + 1) setFit((f) => (f <= MIN_FIT ? f : Math.max(MIN_FIT, (f * view) / h - FIT_STEP)));
              }}
              style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingVertical: t.spacing.lg }} showsVerticalScrollIndicator={false}>
              {stuck ? (
                <View style={{ alignItems: 'center', gap: t.spacing.lg, paddingHorizontal: t.spacing.xl }}>
                  <SymbolView name="wifi.slash" size={EMPTY_GLYPH_SIZE} tintColor={t.c.textSecondary} style={{ width: space.xxxl, height: space.xxxl }} />
                  <Text variant="body" color="textSecondary" style={{ textAlign: 'center' }}>
                    Needs the internet the first time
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
                  <Text variant="display">{String(counting)}</Text>
                </FadeIn>
              </View>
            ) : null}
          </Animated.View>

          {/* The reader's own round glass buttons: peek (a word a tap) and skip, how it's going
              between them, and under that what to do, where there's something. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.spacing.sm, marginTop: t.spacing.lg }}>
            <GlassButton
              // One word a tap, from the word after those already showing (the opening words given).
              onPress={peek}
              eager
              disabled={!canPeek}
              label="Peek at the next word"
              style={roundControl}
            >
              {controlGlyph('eye.fill', canPeek)}
            </GlassButton>
            <View accessible accessibilityLabel={note ? `${status}. ${note}` : status} style={{ flex: 1, alignItems: 'center', gap: t.spacing.xxs }}>
              <Text variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ color: statusColor, textAlign: 'center' }}>
                {status}
              </Text>
              {note ? (
                <FadeIn key={note}>
                  <Text variant="footnote" color="textSecondary" numberOfLines={2} maxFontSizeMultiplier={1.3} style={{ textAlign: 'center' }}>
                    {note}
                  </Text>
                </FadeIn>
              ) : null}
            </View>
            <GlassButton
              onPress={skip}
              eager
              disabled={!canSkip}
              label={reveal || showing ? 'On to the next round' : 'Skip this round'}
              hint={reveal || showing ? undefined : 'Writes in the rest of the round first. Tap again to move on.'}
              style={roundControl}
            >
              {controlGlyph('forward.end.fill', canSkip)}
            </GlassButton>
          </View>
          {/* Where the microphone stopped it, the way on: to Settings, or listening again. */}
          {!showing && !reveal && (follow.phase.kind === 'denied' || follow.phase.kind === 'error') ? (
            <View style={{ alignItems: 'center', marginTop: t.spacing.sm }}>
              {follow.phase.kind === 'denied' ? (
                <Button label="Open Settings" variant="ghost" compact onPress={() => Linking.openSettings().catch(() => {})} accessibilityHint="Opens the iOS Settings app" />
              ) : (
                <Button
                  label="Try again"
                  variant="ghost"
                  compact
                  onPress={() => round && void follow.begin(round.start.surah, round.start.ayah, true, round.end.surah, { until: round.end, endCue: false })}
                />
              )}
            </View>
          ) : null}
        </View>
      )}
      {replay && rounds[replay.i] ? (
        // "Listen": the round heard again, its words written in as the sheikh recites them, over the
        // results; it fades back to them at its end, or on close.
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: t.c.bg, opacity: replayFade }]}>
          <SheetHeader title={surahOf(rounds[replay.i])} subtitle={ayahsOf(rounds[replay.i])} onClose={closeReplay} closeLabel="Back to the results" top={insets.top + t.spacing.sm} />
          <View style={{ flex: 1, paddingHorizontal: t.spacing.lg, paddingBottom: insets.bottom + t.spacing.md }}>
            <ScrollView ref={replayScroller} onLayout={(e) => (replayLayout.current.view = e.nativeEvent.layout.height)} style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingVertical: t.spacing.lg }} showsVerticalScrollIndicator={false}>
              <PassageLines
                list={rounds[replay.i].words}
                isShown={rounds[replay.i].words.map((w, k) => w.end || revealed(replay.reveal, k))}
                next={-1}
                size={size}
                colorOf={() => t.c.text}
                fades={() => true}
                onBox={(y) => (replayLayout.current.box = y)}
                onRow={(at, y) => replayLayout.current.rows.set(at, y)}
              />
            </ScrollView>
            <View accessible style={{ alignItems: 'center', justifyContent: 'center', minHeight: control.roundLarge, marginTop: t.spacing.lg }}>
              <Text variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ textAlign: 'center' }}>
                {replay.failed ? "Couldn't play the recitation" : revealDone(replay.reveal) ? '' : 'Listen'}
              </Text>
            </View>
          </View>
        </Animated.View>
      ) : null}
      {/* Comes and goes through the page's own colour: a solid cover over it fades (the glass buttons
          themselves never fade or move). */}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: t.c.bg, opacity: cover }]} />
    </View>
  );
}

/** Redrawn only when what it's given changes (the reader redraws often while a recitation is followed). */
export const RangeTestSession = React.memo(RangeTestSessionBody);
