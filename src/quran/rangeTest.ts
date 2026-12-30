import type { AyahRef } from './ranges';

// The pure parts of a range test: what a round gives at its start, and what skip does.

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

/** The passage heard to its end, or shown whole at once (no word timing, or no recording). */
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
 * What a press of skip does. Nothing during the count (there's nothing to skip yet). Over (the words
 * being read over, the ayah heard), or the passage already being heard: on to the next round. In a
 * round: the passage is heard in the sheikh's voice first, or with the reciter muted, the round ends.
 */
export function skipAction(s: { counting: boolean; showing: boolean; hearing: boolean; muted: boolean; inRound: boolean }): 'none' | 'next' | 'hear' | 'end' {
  if (s.counting) return 'none';
  if (s.showing || s.hearing) return 'next';
  if (!s.inRound) return 'none';
  return s.muted ? 'end' : 'hear';
}
