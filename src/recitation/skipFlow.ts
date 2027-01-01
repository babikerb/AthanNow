import type { Said } from '../quran/rangeTest';

// What Skip does in a range test, the pure part (tests/skipFlow.test.ts): the words are all there the
// moment it's tapped, whatever the sheikh's voice does after; a second tap a moment later is the same
// tap; and how long the round stays before it moves on by itself.

/** A tap on Skip this soon after the last one let through is the same tap (a double tap). */
export const SKIP_REPEAT_MS = 450;

/** A guard for one control: true for a tap to act on, false for one that follows too close. */
export function createTapGuard(ms = SKIP_REPEAT_MS, now: () => number = () => Date.now()) {
  let last = -Infinity;
  return () => {
    const t = now();
    if (t - last < ms) return false;
    last = t;
    return true;
  };
}

type Word = { end: boolean };

/**
 * Which of a round's printed words show. An ayah's end marker always; the opening given and the words
 * said while the reciter recites; every word once the round is over (`showing`) or skipped. Skipped,
 * they show at once, before and whatever the sheikh's voice does.
 */
export function shownWords(words: Word[], s: { given: boolean[]; said: boolean[]; showing: boolean; skipped: boolean }): boolean[] {
  return words.map((w, k) => w.end || s.showing || s.skipped || !!s.given[k] || !!s.said[k]);
}

/** A skipped round stays this long after the sheikh has recited it, then moves on. */
export const AFTER_VOICE_MS = 1500;
/** Without the voice, long enough to read the words shown: this much a word, within these. */
export const READ_WORD_MS = 250;
export const READ_MIN_MS = 1500;
export const READ_MAX_MS = 12000;

/**
 * How long a skipped round stays before it moves on by itself, once its voice has ended: a moment after
 * the sheikh; without him (no recording, offline, the player stuck), a time to read the `words` it
 * wrote in. Stopped (a second tap, closing): null, whatever stopped it moves on.
 */
export function afterSkip(said: Said, words: number): number | null {
  if (said === 'stopped') return null;
  if (said === 'done') return AFTER_VOICE_MS;
  return Math.min(READ_MAX_MS, Math.max(READ_MIN_MS, Math.max(0, words) * READ_WORD_MS));
}

/** How the native clip player's ending reads for the round: a timeout is a failure like any other. */
export function saidOf(end: string): Said {
  return end === 'done' ? 'done' : end === 'stopped' ? 'stopped' : 'failed';
}
