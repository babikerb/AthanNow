import type { AyahRef } from './ranges';

// The pure parts of a range test: what a round gives at its start, what skip does, and the round's
// states and their ways out. No React, no native calls: tested on their own (tests/rangeTest.test.ts).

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

/** Whether a word is a short ayah's, to be shown whole when peeked at rather than a word at a time. */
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

/** How long each word of a skipped round takes to be written in: steady, and slow enough to read. */
export const REVEAL_WORD_MS = 350;

/**
 * A skipped round's words written in by themselves, one at a time (no voice: the test never plays
 * audio). `kept`: what already showed when skip was tapped (the opening given, the words said, the
 * words peeked at); `order`: the rest, in the order they're printed; `n`: how many of those are in.
 */
export type Reveal = { kept: Set<number>; order: number[]; n: number };

/** A reveal begun from the words of a round and which of them already show. End markers aren't
 *  words: they always show, and are never written in. */
export function startReveal(words: Word[], shown: boolean[]): Reveal {
  const kept = new Set<number>();
  const order: number[] = [];
  words.forEach((w, k) => {
    if (w.end) return;
    if (shown[k]) kept.add(k);
    else order.push(k);
  });
  return { kept, order, n: 0 };
}

/** The reveal a step on: a word more, or with Reduce Motion every word at once. Never past its end. */
export const stepReveal = (r: Reveal, reduceMotion: boolean): Reveal => ({ ...r, n: reduceMotion ? r.order.length : Math.min(r.order.length, r.n + 1) });

/** Whether every word of the round is in. */
export const revealDone = (r: Reveal) => r.n >= r.order.length;

/** Whether a word of the round shows in the reveal. */
export function revealed(r: Reveal, k: number): boolean {
  if (r.kept.has(k)) return true;
  const at = r.order.indexOf(k);
  return at >= 0 && at < r.n;
}

/**
 * Where a round is.
 * - `loading`: its passage still coming (or the test's rounds).
 * - `counting`: the count before it, 5 to 1.
 * - `leading`: its opening words being given, as text.
 * - `listening`: the reciter's turn (the microphone starting, on, or failed: skip is the way on).
 * - `revealing`: skipped, the microphone off, the rest of its words written in by themselves.
 * - `showing`: over, its words all there to read over before the next.
 * - `stuck`: its words couldn't be had at all: try again, or close.
 */
export type RoundPhase = 'loading' | 'counting' | 'leading' | 'listening' | 'revealing' | 'showing' | 'stuck';

/** What happens to a round: the user's skip, or what the round itself comes to. */
export type RoundEvent =
  | 'skip'
  | 'loaded'
  | 'failedToLoad'
  | 'retry'
  | 'counted'
  | 'ledIn'
  /** The reciter recited to the passage's end. */
  | 'recited'
  /** A skipped round's words are all written in. */
  | 'revealed'
  /** The pause after a round is over. */
  | 'rested';

/**
 * What a press of skip does. Nothing during the count (there's nothing to skip yet) or while the
 * page is still coming. In a round: listening stops and its words are written in. Already being
 * written in, or over: on to the next round, at once.
 */
export function skipAction(phase: RoundPhase): 'none' | 'next' | 'reveal' {
  switch (phase) {
    case 'counting':
    case 'loading':
    case 'stuck':
      return 'none';
    case 'revealing':
    case 'showing':
      return 'next';
    case 'leading':
    case 'listening':
      return 'reveal';
  }
}

/** Where a round goes from where it is, or `next` (on to the next round, or the end). Anything that
 *  doesn't apply leaves it where it is. Closing the test is always open, from every phase. */
export function roundStep(phase: RoundPhase, event: RoundEvent): RoundPhase | 'next' {
  if (event === 'skip') {
    const a = skipAction(phase);
    return a === 'next' ? 'next' : a === 'reveal' ? 'revealing' : phase;
  }
  switch (phase) {
    case 'loading':
      return event === 'loaded' ? 'counting' : event === 'failedToLoad' ? 'stuck' : phase;
    case 'stuck':
      return event === 'retry' ? 'loading' : phase;
    case 'counting':
      return event === 'counted' ? 'leading' : phase;
    case 'leading':
      return event === 'ledIn' ? 'listening' : phase;
    case 'listening':
      return event === 'recited' ? 'showing' : phase;
    case 'revealing':
      return event === 'revealed' ? 'showing' : phase;
    case 'showing':
      return event === 'rested' ? 'next' : phase;
  }
}

/** The phase a round is in, from what the screen holds. */
export function roundPhase(s: { stuck: boolean; hasRound: boolean; counting: boolean; showing: boolean; revealing: boolean; leading: boolean }): RoundPhase {
  if (s.stuck) return 'stuck';
  if (!s.hasRound) return 'loading';
  if (s.counting) return 'counting';
  if (s.showing) return 'showing';
  if (s.revealing) return 'revealing';
  if (s.leading) return 'leading';
  return 'listening';
}
