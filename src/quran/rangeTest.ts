import type { AyahRef } from './ranges';

// The pure parts of a range test: what a round gives at its start, how a round is scored, and the
// test's steps as a reducer. No React, no native calls: tested on their own (tests/rangeTest.test.ts).

/** The words given at the start of each round, to recite on from. */
export const HINT = 3;
/** An ayah this short (in words) is given whole at a round's start: three words of five leave too
 *  little to go on from, and the next ayah is where the reciting starts. */
export const SHORT_AYAH = 5;

/** How many of a round's first ayah's words are given: all of a short one, the opening of a longer one.
 *  Never more than the ayah has: what's given never runs into the next ayah. Unknown length: the opening. */
export function givenCount(ayahWords: number): number {
  if (!(ayahWords > 0)) return HINT;
  return ayahWords <= SHORT_AYAH ? ayahWords : HINT;
}

/** Whether an ayah is short enough to be given whole. */
export const isShortAyah = (ayahWords: number) => ayahWords > 0 && ayahWords <= SHORT_AYAH;

type Word = { surah: number; ayah: number; pos: number; end: boolean };

/**
 * Which of a round's printed words are given at its start: the first `count` words of its first ayah
 * and no others. A word of the next ayah is never given, however short the first one is (Al-Buruj 3,
 * two words, used to give the first word of 4 with them). End markers aren't words: never counted.
 */
export function givenWords(words: Word[], start: AyahRef, count: number): boolean[] {
  let given = 0;
  return words.map((w) => !w.end && w.surah === start.surah && w.ayah === start.ayah && given++ < count);
}

/** How the sheikh's voice ended: said to its end, stopped, or given up on (no recording, no progress). */
export type Said = 'done' | 'stopped' | 'failed';

/** How a round went. `slips`: stretches of words missed or wrong; `at`: the first word slipped on. */
export type Result = {
  kind: 'clean' | 'missed' | 'wrong' | 'skipped';
  slips: number;
  missed: number;
  wrong: number;
  at?: AyahRef & { word: number };
  /** Marked by the reciter on the reveal (nothing was heard to score it from). */
  self?: boolean;
};
export const SKIPPED: Result = { kind: 'skipped', slips: 0, missed: 0, wrong: 0 };
/** Nothing heard (no microphone, or it heard nothing): the reciter marks the round on the reveal. */
export const SELF_CLEAN: Result = { kind: 'clean', slips: 0, missed: 0, wrong: 0, self: true };
export const SELF_SLIPPED: Result = { kind: 'missed', slips: 1, missed: 0, wrong: 0, self: true };

/** What the microphone made of one word of the passage, as the follower reports it. */
export type Heard = 'todo' | 'ok' | 'unsure' | 'missed' | 'wrong';
type HeardWord = { surah: number; ayah: number; pos: number; heard: Heard };

/**
 * A round scored once it's revealed, from the passage's words in order and what was heard of each.
 * Words never reached after the last one heard (revealed part way) count as missed; nothing heard at
 * all is a round not recited (`skipped`). `marked`: which words show as slips.
 */
export function scoreRound(words: HeardWord[]): { result: Result; marked: boolean[] } {
  let last = -1;
  words.forEach((w, k) => {
    if (w.heard !== 'todo') last = k;
  });
  if (last < 0) return { result: SKIPPED, marked: words.map(() => false) };
  const kinds = words.map((w, k): 'missed' | 'wrong' | null => (w.heard === 'missed' || w.heard === 'wrong' ? w.heard : w.heard === 'todo' && k > last ? 'missed' : null));
  let missed = 0, wrong = 0, slips = 0;
  let at: Result['at'];
  kinds.forEach((kind, k) => {
    if (!kind) return;
    if (kind === 'missed') missed++;
    else wrong++;
    if (kinds[k - 1] !== kind) slips++;
    if (!at) at = { surah: words[k].surah, ayah: words[k].ayah, word: words[k].pos };
  });
  return { result: { kind: wrong ? 'wrong' : missed ? 'missed' : 'clean', slips, missed, wrong, at }, marked: kinds.map(Boolean) };
}

/** A round's end in a word or two: "Clean", "2 missed", "2 missed, 1 wrong", "Skipped", "Didn't get it"
 *  (marked so by the reciter, nothing heard). */
export function resultLabel(r: Result): string {
  if (r.kind === 'skipped') return 'Skipped';
  if (r.kind === 'clean') return 'Clean';
  return [r.missed ? `${r.missed} missed` : '', r.wrong ? `${r.wrong} wrong` : ''].filter(Boolean).join(', ') || "Didn't get it";
}

/** How far into a round's words to recite the reciter has got: the words after the opening up to the
 *  word the microphone has reached. Never the words themselves: only how many. */
export function reachedOf(words: { index?: number }[], at: number | null): number {
  if (at == null) return 0;
  return words.filter((w) => w.index != null && w.index <= at).length;
}

// ---- What's kept of the tests taken: per range, the last and best score; the days tested. ----

/** A range's tests: the last one's score and when, the best score, how many times. */
export type TestRecord = { at: number; clean: number; total: number; bestClean: number; bestTotal: number; times: number };
export type TestBook = { ranges: Record<string, TestRecord>; days: string[] };
export const EMPTY_BOOK: TestBook = { ranges: {}, days: [] };

/** A range's key, the same however its surahs, juz and pages were picked. */
export function rangeKey(r: { surahs: number[]; juz: number[]; pages: number[] }): string {
  const sorted = (a: number[]) => [...new Set(a)].sort((x, y) => x - y).join(',');
  return `s${sorted(r.surahs)}|j${sorted(r.juz)}|p${sorted(r.pages)}`;
}

/** A day as the phone's calendar has it: "2027-01-01". */
export function dayOf(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const better = (c: number, t: number, bc: number, bt: number) => (t > 0 ? c / t : 0) > (bt > 0 ? bc / bt : 0) || (c / Math.max(1, t) === bc / Math.max(1, bt) && t > bt);

/** The book with a test taken: its range's last score, the best kept, the day added. */
export function withTest(book: TestBook, key: string, clean: number, total: number, now: number): TestBook {
  const was = book.ranges[key];
  const best = !was || better(clean, total, was.bestClean, was.bestTotal);
  const record: TestRecord = {
    at: now,
    clean,
    total,
    bestClean: best ? clean : was.bestClean,
    bestTotal: best ? total : was.bestTotal,
    times: (was?.times ?? 0) + 1,
  };
  const day = dayOf(now);
  const days = book.days.includes(day) ? book.days : [...book.days, day].slice(-400);
  return { ranges: { ...book.ranges, [key]: record }, days };
}

/** The days tested in a row, up to today (or up to yesterday, today not yet tested). */
export function streakOf(days: string[], now: number): number {
  const set = new Set(days);
  const d = new Date(now);
  if (!set.has(dayOf(d.getTime()))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (set.has(dayOf(d.getTime()))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

/** When a test was taken, short: "Today", "Yesterday", "Dec 28", "Dec 28, 2025" in another year. */
export function whenLabel(at: number, now: number): string {
  const day = dayOf(at);
  if (day === dayOf(now)) return 'Today';
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  if (day === dayOf(y.getTime())) return 'Yesterday';
  const d = new Date(at);
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
  return d.getFullYear() === new Date(now).getFullYear() ? `${month} ${d.getDate()}` : `${month} ${d.getDate()}, ${d.getFullYear()}`;
}

/**
 * Where the test is. A round is `loading` (its passage still coming), `reciting` (its opening shown,
 * the rest hidden, the microphone listening) or `revealed` (the whole passage shown, marked). `id`
 * names this run of the test, bumped by `start`, so a late answer for an earlier run is ignored.
 * The test is over once `round` reaches `total`.
 */
export type TestState = { id: number; total: number; round: number; phase: 'loading' | 'reciting' | 'revealed'; results: Result[] };

export type TestEvent =
  | { type: 'start'; total: number }
  | { type: 'loaded'; id: number; round: number }
  | { type: 'reveal' }
  /** On from a round revealed, with how it went (scored from the hearing once the microphone has
   *  stopped, its marks final). */
  | { type: 'next'; result: Result }
  | { type: 'skip' };

export const INITIAL: TestState = { id: 0, total: 0, round: 0, phase: 'loading', results: [] };

export const isFinished = (s: TestState) => s.total > 0 && s.round >= s.total;

const onward = (s: TestState, result: Result): TestState => ({ ...s, results: [...s.results.slice(0, s.round), result], round: s.round + 1, phase: 'loading' });

/**
 * The test a step on. Nothing here waits or locks: each event applies to the state as it is, and one
 * that doesn't apply (a late `loaded`, `next` before the reveal) leaves it as it was. Every round can
 * always move on: Skip before the reveal, Next after it.
 */
export function testStep(s: TestState, e: TestEvent): TestState {
  if (e.type === 'start') return { id: s.id + 1, total: Math.max(0, e.total), round: 0, phase: 'loading', results: [] };
  if (isFinished(s)) return s;
  switch (e.type) {
    case 'loaded':
      return e.id === s.id && e.round === s.round && s.phase === 'loading' ? { ...s, phase: 'reciting' } : s;
    case 'reveal':
      return s.phase === 'reciting' ? { ...s, phase: 'revealed' } : s;
    case 'next':
      return s.phase === 'revealed' ? onward(s, e.result) : s;
    case 'skip':
      return s.phase === 'revealed' ? s : onward(s, SKIPPED);
  }
}

/** What can be tapped now: never nothing while a round is open. */
export function actionsOf(s: TestState): { reveal: boolean; skip: boolean; next: boolean } {
  if (isFinished(s) || s.total === 0) return { reveal: false, skip: false, next: false };
  return { reveal: s.phase === 'reciting', skip: s.phase !== 'revealed', next: s.phase === 'revealed' };
}
