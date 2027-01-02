import { SymbolView } from 'expo-symbols';
import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, Linking, Pressable, ScrollView, Share, StyleSheet, Text as RNText, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ayahText, HAFS_FONT, passageWords } from 'quran-reader';
import { getSurah } from '../../data/surahs';
import { Button } from '../../design/Button';
import { ErrorState } from '../../design/EmptyState';
import { haptic } from '../../design/haptics';
import { ListGroup, ListRow, SectionHeader } from '../../design/List';
import { Text } from '../../design/Text';
import { FadeIn, SkeletonGroup, SkeletonLines } from '../../design/Skeleton';
import { useTheme } from '../../design/theme';
import { inRange, nextInRange, pageOfAyah, pickRounds, rangeLabel, roundsFor, TOTAL_PAGES, type AyahRef, type TestRange } from '../../quran/ranges';
import {
  actionsOf,
  autoNextMs,
  givenCount,
  givenWords,
  HINT,
  INITIAL,
  isFinished,
  later,
  resultLabel,
  scoreRound,
  SELF_CLEAN,
  SELF_SLIPPED,
  testStep,
  type Heard,
  type Result,
} from '../../quran/rangeTest';
import { diag, diagLog } from '../../recitation/diagLog';
import { loadHistory } from '../../recitation/follow/history';
import { noteGoodMoment } from '../../utils/review';
import { MIC_STOPPED } from '../../recitation/follow/followEvents';
import { downloadAmount, modelDownloaded, modelReady } from '../../recitation/follow/model';
import { canFollow, useFollowAlong } from '../../recitation/follow/useFollowAlong';
import { surahWords } from '../../recitation/follow/words';
import { holdRecitation } from '../../recitation/RecitationProvider';
import { ensureFont, fetchMushafPage, glyph } from '../../utils/mushaf';
import { arabicStyle, palette, radius, space, type as typeScale } from '../../theme/theme';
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
/** And above and below: the marks over and under the letters (a shaddah with its fathah, a madd) reach
 *  past the line's box too. Room a fraction of the size each way, given back by the margin. */
const GLYPH_BLEED_V = 0.4;
/** The reader's Test this page, copied: a hidden word's rule sits this far under the middle of its
 *  line, as a part of the text's size (the lower part of the ayah end markers, which sit on it). */
const RULE_AT = 0.5;
/** Lines as close as the reader's zoomed-in page sets them, and the room between words, as parts of
 *  the text's size. */
const LINE_PITCH = 1.75;
const WORD_GAP = 0.12;

type Box = { x: number; y: number; width: number; height: number };
/** One stretch of the writing line: where it runs in the passage. */
type Rule = { key: string; left: number; width: number; top: number };

/**
 * Where the writing line runs under the hidden words, as the reader draws it: one rule per run of
 * hidden words side by side on a laid-out line, unbroken across the room between them, stopping just
 * before an ayah's end marker and going on right after it, broken too by a word that shows or the
 * line's end.
 */
function rulesOf(list: CardWord[], isShown: boolean[], units: Map<number, Box>, words: Map<number, Box>, unitOf: number[], size: number): Rule[] {
  const out: Rule[] = [];
  const boxOf = (k: number) => {
    const u = units.get(unitOf[k]);
    const w = words.get(k);
    if (!u || !w) return null;
    return { left: u.x + w.x, right: u.x + w.x + w.width, mid: u.y + w.y + w.height / 2 };
  };
  let run: { left: number; right: number; mid: number; from: number } | null = null;
  const close = () => {
    if (run && run.right > run.left) out.push({ key: `r${run.from}`, left: run.left, width: run.right - run.left, top: run.mid + size * RULE_AT - space.xxs / 2 });
    run = null;
  };
  for (let k = 0; k < list.length; k++) {
    const b = boxOf(k);
    if (!b || list[k].end || isShown[k]) {
      close();
      continue;
    }
    if (run && Math.abs(run.mid - b.mid) >= size * 0.5) close();
    if (!run) run = { left: b.left, right: b.right, mid: b.mid, from: k };
    else {
      run.left = Math.min(run.left, b.left);
      run.right = Math.max(run.right, b.right);
    }
  }
  close();
  return out;
}

/**
 * A passage laid out as the mushaf prints it, whole from the start, right to left, every word in its
 * place and the lines as close as a page's: the words that show, each ayah's end marker always, and
 * under the words still hidden the reader's ruled line, the markers sitting on it. Revealed, the words
 * write in over the line, and nothing moves.
 */
function PassageLines({ list, isShown, size, colorOf }: { list: CardWord[]; isShown: boolean[]; size: number; colorOf: (k: number) => string }) {
  const t = useTheme();
  // Each unit's place in the passage and each word's within its unit, as laid out: the lines are drawn
  // from them, and drawn again when the layout changes (the passage shrunk to fit the page).
  const units = useRef(new Map<number, Box>()).current;
  const words = useRef(new Map<number, Box>()).current;
  const [, relaid] = useReducer((n: number) => n + 1, 0);
  const pending = useRef(false);
  const measured = useCallback(
    (into: Map<number, Box>, at: number, box: Box) => {
      const was = into.get(at);
      if (was && was.x === box.x && was.y === box.y && was.width === box.width && was.height === box.height) return;
      into.set(at, box);
      if (pending.current) return;
      pending.current = true;
      requestAnimationFrame(() => {
        pending.current = false;
        relaid();
      });
    },
    [],
  );
  const unitOf = useMemo(() => {
    const of: number[] = [];
    list.forEach((w, at) => {
      of[at] = w.end && at > 0 && !list[at - 1].end ? at - 1 : at;
    });
    return of;
  }, [list]);
  const rules = rulesOf(list, isShown, units, words, unitOf, size);
  const gap = size * WORD_GAP;
  // The reader's rule: its press grey, soft.
  const ruleOpacity = t.scheme === 'dark' ? 0.36 : 0.32;
  return (
    <View style={{ flexDirection: 'row-reverse', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', columnGap: gap }}>
      {rules.map((r) => (
        <View key={r.key} pointerEvents="none" style={{ position: 'absolute', left: r.left, width: r.width, top: r.top, height: space.xxs, borderRadius: radius.pill, backgroundColor: palette.reader.pressBand, opacity: ruleOpacity }} />
      ))}
      {list.map((first, at) => {
        // An ayah's end marker stays with the word before it, as in the reader zoomed in: never first on a line.
        if (first.end && at > 0 && !list[at - 1].end) return null;
        const unit = !first.end && list[at + 1]?.end ? [at, at + 1] : [at];
        return (
          <View key={`${first.surah}:${first.ayah}:${first.pos}:${first.end ? 'e' : 'w'}`} onLayout={(e) => measured(units, at, e.nativeEvent.layout)} style={{ flexDirection: 'row-reverse', alignItems: 'center', columnGap: gap }}>
            {unit.map((k) => {
              const w = list[k];
              const shown = isShown[k];
              return (
                <View key={k} accessibilityElementsHidden={!shown} onLayout={(e) => measured(words, k, e.nativeEvent.layout)}>
                  <FadeIn when={shown}>
                    <RNText allowFontScaling={false} style={{ fontFamily: w.font, fontSize: size, lineHeight: size * LINE_PITCH, paddingHorizontal: size * GLYPH_BLEED, marginHorizontal: -size * GLYPH_BLEED, paddingVertical: size * GLYPH_BLEED_V, marginVertical: -size * GLYPH_BLEED_V, color: shown ? colorOf(k) : 'transparent' }}>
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
 * listens, each word written in over its line as it's heard, in order only. Recited to the end, the
 * round reveals itself and goes on after a moment; Reveal is for when the student is stuck, then Next
 * goes on. Skip moves on at once. Nothing heard (no microphone, or it heard nothing): the student marks
 * the round themselves. The results are this session's alone: go again, redo the mistakes, or change
 * the range.
 *
 * Every tap is a plain state change (testStep in quran/rangeTest), with nothing that waits or locks;
 * the one thing that moves on by itself is a round recited to its end. What happens is written to the
 * diagnostics log (a long press on the title shares it).
 */
function RangeTestSessionBody({ range, onClose, onChangeRange }: { range: TestRange | null; onClose: () => void; onChangeRange: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const follow = useFollowAlong();
  const followNow = useRef(follow);
  followNow.current = follow;
  const [rounds, setRounds] = useState<Round[]>([]);
  const [test, dispatch] = useReducer(testStep, INITIAL);
  const [placeHidden, setPlaceHidden] = useState(false);
  // The test's rounds couldn't be had at all: said so, with a way to try again.
  const [stuck, setStuck] = useState(false);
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

  // A new test: its rounds, from the range and where the reciter has slipped before. `avoid`: the
  // rounds just done (Go again), whose starts are used only where the range has no others.
  const plan = useCallback(async (r: TestRange, avoid: Round[] = []) => {
    const id = ++planRun.current;
    setStuck(false);
    const history = await capped(loadHistory(), HISTORY_MS, []);
    const want = Math.max(1, roundsFor(r));
    // One start from each stretch of the range first; more after them, only to stand in for a start
    // that can't be used (it would overlap another round, or give too little to recite).
    const picked = [...pickRounds(r, want, history), ...pickRounds(r, want * 2, history)];
    const before = (a: AyahRef) => avoid.some((x) => a.surah === x.start.surah && a.ayah >= x.start.ayah && a.ayah <= x.end.ayah);
    const starts = [...picked.filter((a) => !before(a)), ...picked.filter(before)];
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
      if (overlaps(candidate) || !clear || thin) {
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
    setRounds(out);
    dispatch({ type: 'start', total: out.length });
    for (let k = 0; k < out.length; k++) {
      const got = await capped(mushafWords(out[k].start, out[k].end), PAGE_WORDS_MS, [] as CardWord[]);
      if (planRun.current !== id) return;
      if (!got.length) diag(`round ${k + 1}: page not had`);
      setRounds((rs) => (rs[k] && rs[k].start === out[k].start ? rs.map((x, j) => (j === k ? { ...x, words: got, missing: !got.length } : x)) : rs));
    }
  }, []);

  // The rounds with mistakes again, as they were, in a new order: nothing to plan or fetch.
  const redo = useCallback((again: Round[]) => {
    planRun.current++;
    setStuck(false);
    const list = again.slice();
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    setRounds(list);
    dispatch({ type: 'start', total: list.length });
  }, []);

  useEffect(() => {
    if (!range) return;
    diag(`test: open (${rangeLabel(range)})`);
    void plan(range);
    return () => {
      // Closed: everything stops, the microphone first.
      planRun.current++;
      void followNow.current.stop();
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

  // Listening while a round is being recited: stopped as the round is revealed or left.
  useEffect(() => {
    if (!range || !round || test.phase !== 'reciting' || !canFollow) return;
    // In order only, from the round's start: the reciter may begin at its first word or just past the
    // words given. Listening again part way (Try again, back from the background), from the first word
    // not yet written in, so the reciter goes on from where they were.
    const givenNow = givenWords(round.words, round.start, round.given);
    const hidden = round.words.map((w, k) => !w.end && !givenNow[k]);
    const firstHidden = hidden.indexOf(true);
    let resume = hidden.findIndex((h, k) => h && !written.current.has(k));
    if (resume < 0) resume = hidden.lastIndexOf(true);
    const from = resume >= 0 && resume !== firstHidden ? round.words[resume] : null;
    const at = from ? { surah: from.surah, ayah: from.ayah } : round.start;
    const slack = from ? from.pos - 1 : givenNow.filter(Boolean).length;
    diag(`round ${n}: listen from ${at.surah}:${at.ayah} (${slack} in)`);
    void followNow.current.begin(at.surah, at.ayah, true, round.end.surah, { until: round.end, endCue: false, strict: { slack } });
    return () => {
      diag(`round ${n}: mic off`);
      void followNow.current.stop();
    };
  }, [range, roundKey, test.phase, attempt, hasWords]); // eslint-disable-line react-hooks/exhaustive-deps

  // The microphone's state, to the log.
  useEffect(() => {
    if (range) diag(`mic: ${follow.phase.kind} (round ${n}, ${test.phase})`);
  }, [follow.phase.kind]); // eslint-disable-line react-hooks/exhaustive-deps

  // The app to the background: the follower stops itself; back, listening starts again if the round
  // is still being recited.
  useEffect(() => {
    if (!range) return;
    let away = false;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') away = true;
      else if (state === 'active' && away) {
        away = false;
        setAttempt((a) => a + 1);
      }
    });
    return () => sub.remove();
  }, [range]);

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
  // The words written in this round so far: once written, a word stays (a later hearing that takes the
  // follower back a word never blanks it again).
  const written = useRef<Set<number>>(new Set());
  const writtenFor = useRef('');
  if (writtenFor.current !== roundKey) {
    writtenFor.current = roundKey;
    written.current = new Set();
  }
  const given = useMemo(() => (round ? givenWords(round.words, round.start, round.given) : []), [round]);
  // How the round went: the words after the opening, in order, each as heard.
  const scored = useMemo(() => {
    const words: { k: number; index?: number; surah: number; ayah: number; pos: number; heard: Heard }[] = [];
    list.forEach((w, k) => {
      if (w.end || given[k]) return;
      const i = indexOf.get(wordKey(w.surah, w.ayah, w.pos));
      words.push({ k, index: i, surah: w.surah, ayah: w.ayah, pos: w.pos, heard: i != null && card ? card.status[i] : 'todo' });
    });
    const { result, marked } = scoreRound(words);
    const slip = new Set(words.filter((_, j) => marked[j]).map((w) => w.k));
    // Written in as they're heard: each word up to the one reached, heard said (right, or near enough).
    // A word missed or said differently stays a line until the reveal, marked then; one jumped by a
    // hearing running ahead is missed as heard, so it never shows before it's said. Heard said means
    // settled by the strict follower: the next word heard after it, or the voice stopped on the whole
    // word (Tracker.strict), never its first letters.
    if (card) {
      for (const w of words) {
        if (w.index == null || w.index > card.shown) continue;
        const h = card.heard[w.index];
        if (h === 'ok' || h === 'unsure') written.current.add(w.k);
      }
    }
    return { result, slip };
  }, [list, given, indexOf, card]);

  // The rounds over: the microphone off. Only this session counts: nothing is kept to compare.
  useEffect(() => {
    if (!finished || !range) return;
    diag('test: results');
    void followNow.current.stop(true);
    // A test gone well (at least half its rounds clean) is a good moment to ask for a rating.
    const clean = test.results.filter((r) => r.kind === 'clean').length;
    if (clean * 2 >= test.total) noteGoodMoment().catch(() => {});
  }, [finished]); // eslint-disable-line react-hooks/exhaustive-deps

  // The controls: each a plain state change, always answering.
  const reveal = () => {
    diag(`round ${n}: reveal (${scored.result.kind}, ${scored.result.slips} slips)`);
    if (scored.result.kind !== 'skipped') (scored.result.kind === 'clean' ? haptic.success : haptic.warning)();
    dispatch({ type: 'reveal' });
  };
  const next = () => {
    diag(`round ${n}: next (${scored.result.kind})`);
    dispatch({ type: 'next', result: scored.result });
  };
  // Nothing heard to score the round from: the reciter says how it went.
  const mark = (got: boolean) => {
    diag(`round ${n}: marked ${got ? 'got it' : "didn't get it"}`);
    (got ? haptic.success : haptic.light)();
    dispatch({ type: 'next', result: got ? SELF_CLEAN : SELF_SLIPPED });
  };
  const skip = () => {
    diag(`round ${n}: skip (${test.phase})`);
    dispatch({ type: 'skip' });
  };
  const leave = () => {
    diag('test: closed');
    planRun.current++;
    void followNow.current.stop();
    onClose();
  };
  const retry = (weak: Round[]) => {
    diag(`test: redo ${weak.length}`);
    redo(weak);
  };
  // Tried again after a page couldn't be had: the same range, planned afresh.
  const again = () => {
    diag('test: plan again');
    void plan(range!);
  };
  // The same range, new rounds: away from the ones just done where the range has room.
  const goAgain = () => {
    diag('test: go again');
    void plan(range!, rounds);
  };
  // Recited to the end (every word heard, or settled as a mistake): the round reveals itself, as Reveal
  // does, and goes on a moment later, as Next does. Not with VoiceOver on: Next waits for a tap there.
  const [autoDone, setAutoDone] = useState('');
  const revealNow = useRef(reveal);
  revealNow.current = reveal;
  const nextNow = useRef(next);
  nextNow.current = next;
  useEffect(() => {
    if (!range || test.phase !== 'reciting' || heard !== roundKey || follow.phase.kind !== 'done') return;
    diag(`round ${n}: recited to the end`);
    setAutoDone(roundKey);
    revealNow.current();
  }, [range, test.phase, heard, roundKey, follow.phase.kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const autoClean = scored.result.kind === 'clean';
  useEffect(() => {
    if (test.phase !== 'revealed' || autoDone !== roundKey) return;
    let gone = false;
    let cancel = () => {};
    AccessibilityInfo.isScreenReaderEnabled()
      .catch(() => false)
      .then((reader) => {
        if (gone || reader) return;
        cancel = later(autoNextMs(autoClean), () => nextNow.current());
      });
    return () => {
      gone = true;
      cancel();
    };
  }, [test.phase, autoDone, roundKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const changeRange = () => {
    diag('test: change range');
    planRun.current++;
    void followNow.current.stop();
    onChangeRange();
  };

  const revealed = test.phase === 'revealed';
  // The first time, the model that listens is downloaded and loaded: the round waits for it, the page
  // saying so, its passage not shown (it would be read before the microphone could hear it).
  const starting = follow.phase.kind === 'off' || follow.phase.kind === 'downloading' || follow.phase.kind === 'preparing';
  const waiting = !!range && !finished && !revealed && canFollow && !modelReady() && starting;
  const modelWait = waiting
    ? follow.phase.kind === 'downloading' || (follow.phase.kind === 'off' && !modelDownloaded())
      ? { title: 'Downloading the recitation model', amount: downloadAmount(follow.phase.kind === 'downloading' ? follow.phase.progress : 0) }
      : { title: 'Loading', amount: '' }
    : null;

  // How it's going, in a word or two.
  const status = (() => {
    if (waiting || !round || !round.words.length || revealed) return '';
    if (!canFollow) return 'Mic not available';
    switch (follow.phase.kind) {
      case 'off':
      case 'downloading':
      case 'preparing':
        return 'Loading';
      case 'listening':
        return 'Listening';
      case 'done':
        // The last round's end, still showing as this one starts: not this round's.
        return heard === roundKey ? 'All words heard' : 'Loading';
      case 'denied':
        return 'Microphone is off';
      case 'error':
        if (follow.phase.message === MIC_STOPPED) return 'Mic stopped';
        return modelDownloaded() ? "Couldn't hear you" : 'Needs the internet once';
      default:
        return '';
    }
  })();
  const verdict = revealed ? (scored.result.kind === 'skipped' ? 'Nothing heard' : resultLabel(scored.result)) : '';
  const waitTitle = modelWait?.title ?? '';
  useEffect(() => {
    if (range && (verdict || status || waitTitle)) AccessibilityInfo.announceForAccessibility(verdict || status || waitTitle);
  }, [range, status, verdict, waitTitle]);

  // A long passage is set smaller until it fits the page, never scrolled part out of sight.
  const [fit, setFit] = useState(1);
  useEffect(() => setFit(1), [roundKey]);
  const view = useRef(0);
  const size = (arabicStyle('ayahLarge').fontSize as number) * fit;

  // The screen coming up: a cover fades away from over it. Each round's passage fades in as it comes.
  const cover = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!range) return;
    cover.setValue(1);
    Animated.timing(cover, { toValue: 0, duration: t.reduceMotion ? 0 : 240, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [range]); // eslint-disable-line react-hooks/exhaustive-deps
  const enter = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!hasWords || waiting) return;
    enter.setValue(t.reduceMotion ? 1 : 0);
    Animated.timing(enter, { toValue: 1, duration: t.reduceMotion ? 0 : 260, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [roundKey, hasWords, waiting]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!range) return null;
  const can = actionsOf(test);
  const last = test.round + 1 >= test.total;
  const weak = rounds.filter((_, i) => test.results[i] && test.results[i].kind !== 'clean');
  const clean = test.results.filter((r) => r.kind === 'clean').length;
  const nothingHeard = revealed && scored.result.kind === 'skipped';
  // The opening and every ayah's end marker show while reciting, each word written in as it's heard,
  // the words still to say a line each; revealed, every word.
  const isShown = list.map((w, k) => revealed || w.end || !!given[k] || written.current.has(k));
  const micTrouble = !revealed && canFollow && (follow.phase.kind === 'denied' || follow.phase.kind === 'error');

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
      {stuck ? (
        // No rounds could be had at all.
        <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: t.spacing.xl, paddingBottom: insets.bottom }}>
          <ErrorState glyph="wifi.slash" title="Couldn't get the pages" line="Needs the internet the first time" onRetry={again} />
        </View>
      ) : finished ? (
        // How this session went, and only this one: the rounds clean out of all of them, the rounds
        // with mistakes (where each went wrong), the clean ones. Then again, the mistakes again, or
        // another range.
        <View style={{ flex: 1 }}>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.xl, paddingBottom: t.spacing.xl }}>
            <View accessible accessibilityRole="header" accessibilityLabel={`${clean} of ${test.total} clean`} style={{ paddingHorizontal: t.spacing.lg }}>
              <Text variant="hero" style={{ fontVariant: ['tabular-nums'] }}>{`${clean}/${test.total}`}</Text>
              <Text variant="subhead" color="textSecondary">
                Clean
              </Text>
            </View>
            {weak.length ? (
              <>
                <SectionHeader title="Mistakes" />
                <ListGroup>
                  {rounds.map((r, i) => {
                    const res: Result | undefined = test.results[i];
                    if (!res || res.kind === 'clean') return null;
                    return <ListRow key={i} title={surahOf(r)} subtitle={ayahsOf(r)} detail={res.at ? `Mistake at ayah ${res.at.ayah}` : undefined} value={resultLabel(res)} />;
                  })}
                </ListGroup>
              </>
            ) : null}
            {clean ? (
              <>
                <SectionHeader title="Clean" />
                <ListGroup>
                  {rounds.map((r, i) => (test.results[i]?.kind === 'clean' ? <ListRow key={i} title={surahOf(r)} subtitle={ayahsOf(r)} /> : null))}
                </ListGroup>
              </>
            ) : null}
          </ScrollView>
          <View style={{ gap: t.spacing.sm, paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.md, paddingBottom: insets.bottom + t.spacing.md }}>
            <Button label="Go again" solid fullWidth onPress={goAgain} accessibilityHint="Same range, new rounds" />
            {weak.length ? <Button label="Redo mistakes" variant="secondary" solid fullWidth onPress={() => retry(weak)} accessibilityHint={weak.length === 1 ? 'The round with mistakes again' : `The ${weak.length} rounds with mistakes again, shuffled`} /> : null}
            <Button label="Change range" variant="ghost" fullWidth onPress={changeRange} />
          </View>
        </View>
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
            {round?.missing ? (
              <ErrorState glyph="wifi.slash" title="Couldn't get this page" line="Needs the internet the first time" onRetry={again} />
            ) : modelWait ? (
              // The model the first time: front and centre, nothing of the passage yet.
              <View accessible accessibilityLabel={modelWait.amount ? `${modelWait.title}, ${modelWait.amount}` : modelWait.title} style={{ alignItems: 'center', gap: t.spacing.xs, paddingHorizontal: t.spacing.xl }}>
                <Text variant="title3" style={{ textAlign: 'center' }}>
                  {modelWait.title}
                </Text>
                {modelWait.amount ? (
                  <Text variant="subhead" color="textSecondary" style={{ fontVariant: ['tabular-nums'] }}>
                    {modelWait.amount}
                  </Text>
                ) : null}
              </View>
            ) : round && round.words.length ? (
              <Animated.View style={{ opacity: enter }}>
                <PassageLines key={roundKey} list={list} isShown={isShown} size={size} colorOf={(k) => (revealed && scored.slip.has(k) ? t.c.danger : t.c.text)} />
              </Animated.View>
            ) : (
              <SkeletonGroup label="Getting the page ready">
                <SkeletonLines lines={5} height={t.spacing.lg} gap={t.spacing.lg} on="bg" align="right" />
              </SkeletonGroup>
            )}
          </ScrollView>

          {/* Reciting: how far in, and what the microphone is doing. Revealed: how the round went. */}
          <View style={{ minHeight: space.huge + space.md, justifyContent: 'center', marginTop: t.spacing.md, gap: t.spacing.sm }}>
            {revealed ? (
              <FadeIn>
                <View accessible accessibilityLabel={verdict} style={{ alignItems: 'center', gap: t.spacing.xxs }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
                    <Text variant="title3" numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ color: nothingHeard ? t.c.textSecondary : scored.result.kind === 'clean' ? t.c.success : t.c.danger }}>
                      {verdict}
                    </Text>
                  </View>
                  {!nothingHeard && scored.result.at ? (
                    <Text variant="footnote" color="textSecondary">{`Mistake at ayah ${scored.result.at.ayah}`}</Text>
                  ) : null}
                </View>
              </FadeIn>
            ) : !modelWait && round && round.words.length && !round.missing ? (
              <>
                <View accessible accessibilityLabel={status} style={{ alignItems: 'center' }}>
                  <Text variant="subhead" color="textSecondary" numberOfLines={1} maxFontSizeMultiplier={1.3}>
                    {status}
                  </Text>
                </View>
                {micTrouble ? (
                  <View style={{ alignItems: 'center' }}>
                    {follow.phase.kind === 'denied' ? (
                      <Button label="Open Settings" variant="ghost" compact onPress={() => Linking.openSettings().catch(() => {})} accessibilityHint="Opens the iOS Settings app" />
                    ) : (
                      <Button label="Try again" variant="ghost" compact onPress={() => setAttempt((a) => a + 1)} />
                    )}
                  </View>
                ) : null}
              </>
            ) : null}
          </View>

          {/* The one thing to do: Reveal (or Skip), then Next; nothing heard, how it went. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm, marginTop: t.spacing.md }}>
            {revealed ? (
              nothingHeard ? (
                <>
                  <Button label="I didn't get it" variant="secondary" solid onPress={() => mark(false)} disabled={!can.next} style={{ flex: 1 }} />
                  <Button label="I got it" solid onPress={() => mark(true)} disabled={!can.next} style={{ flex: 1 }} />
                </>
              ) : (
                <Button label={last ? 'See results' : 'Next'} solid onPress={next} disabled={!can.next} style={{ flex: 1 }} />
              )
            ) : (
              <>
                <Button label="Skip" variant="secondary" solid onPress={skip} disabled={!can.skip} accessibilityHint="Counts this round as skipped and moves on" style={modelWait ? { flex: 1 } : undefined} />
                {modelWait ? null : <Button label="Reveal" solid onPress={reveal} disabled={!can.reveal} style={{ flex: 1 }} />}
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
