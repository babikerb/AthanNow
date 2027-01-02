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

/** How long a round recited to its end shows whole before going on by itself: a moment when clean, a
 *  little longer with mistakes, to see them. Never a wait before a tap is answered: Next goes at once. */
export const autoNextMs = (clean: boolean) => (clean ? 1800 : 3500);

/** `go` once `ms` have passed, unless the returned cancel comes first. */
export function later(ms: number, go: () => void): () => void {
  const id = setTimeout(go, ms);
  return () => clearTimeout(id);
}
