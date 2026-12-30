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

/** Where the sheikh has reached in a passage being heard (after skip), and from which ayah it began.
 *  `failed`: the recording couldn't be had or stopped, so the words show and wait for a tap. */
export type Hearing = { from: number; ayah: number; word: number; failed?: boolean };

/** The passage heard to its end, or shown whole at once (no recording). */
export const heardAll = (from: number, failed = false): Hearing => ({ from, ayah: Number.MAX_SAFE_INTEGER, word: Number.MAX_SAFE_INTEGER, ...(failed ? { failed } : {}) });

/** After a skipped round's passage: heard to its end, it goes on after a moment; not heard, it
 *  stays, every word showing, until skip is tapped again. Never on before the voice has finished. */
export const afterHearing = (said: boolean): 'pause' | 'wait' => (said ? 'pause' : 'wait');

/** Whether a word shows while a passage is heard: every ayah before the one it began on, and from that
 *  one, each word once it has been said. */
export function heardYet(w: { ayah: number; pos: number }, h: Hearing): boolean {
  if (w.ayah < h.from) return true;
  return w.ayah < h.ayah || (w.ayah === h.ayah && w.pos <= h.word);
}

/**
 * Where a round is.
 * - `loading`: its passage still coming (or the test's rounds).
 * - `counting`: the count before it, 5 to 1.
 * - `leading`: the reciter giving its opening words.
 * - `listening`: the reciter's turn (the microphone starting, on, or failed: skip is the way on).
 * - `hearing`: skipped, the rest heard in the sheikh's voice, its words written in as he says them.
 * - `waiting`: the sheikh's voice couldn't be had: every word shows, and skip moves on.
 * - `showing`: over, its words all there to read over before the next.
 * - `stuck`: its words couldn't be had at all: try again, or close.
 */
export type RoundPhase = 'loading' | 'counting' | 'leading' | 'listening' | 'hearing' | 'waiting' | 'showing' | 'stuck';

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
  /** The sheikh's voice reached the end of the passage. */
  | 'heard'
  /** The sheikh's voice couldn't be had, or stopped. */
  | 'notHeard'
  /** The pause after a round is over. */
  | 'rested';

/**
 * What a press of skip does. Nothing during the count (there's nothing to skip yet) or while the
 * page is still coming. In a round: its passage heard in the sheikh's voice first, or muted, the round
 * ends. Already being heard, waiting, or over: on to the next round, at once.
 */
export function skipAction(phase: RoundPhase, muted: boolean): 'none' | 'next' | 'hear' | 'end' {
  switch (phase) {
    case 'counting':
    case 'loading':
    case 'stuck':
      return 'none';
    case 'hearing':
    case 'waiting':
    case 'showing':
      return 'next';
    case 'leading':
    case 'listening':
      return muted ? 'end' : 'hear';
  }
}

/** Where a round goes from where it is, or `next` (on to the next round, or the end). Anything that
 *  doesn't apply leaves it where it is. Closing the test is always open, from every phase. */
export function roundStep(phase: RoundPhase, event: RoundEvent, muted: boolean): RoundPhase | 'next' {
  if (event === 'skip') {
    const a = skipAction(phase, muted);
    return a === 'next' ? 'next' : a === 'hear' ? 'hearing' : a === 'end' ? 'showing' : phase;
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
    case 'hearing':
      return event === 'heard' ? 'showing' : event === 'notHeard' ? 'waiting' : phase;
    case 'waiting':
      return phase;
    case 'showing':
      return event === 'rested' ? 'next' : phase;
  }
}

/** The phase a round is in, from what the screen holds. */
export function roundPhase(s: { stuck: boolean; hasRound: boolean; counting: boolean; showing: boolean; hearing: boolean; failed: boolean; leading: boolean }): RoundPhase {
  if (s.stuck) return 'stuck';
  if (!s.hasRound) return 'loading';
  if (s.counting) return 'counting';
  if (s.showing) return 'showing';
  if (s.hearing) return s.failed ? 'waiting' : 'hearing';
  if (s.leading) return 'leading';
  return 'listening';
}
