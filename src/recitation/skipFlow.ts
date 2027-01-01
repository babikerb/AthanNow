import type { Said } from '../quran/rangeTest';

// The range test's voice, the pure part (tests/skipFlow.test.ts).

/** How the native clip player's ending reads for the round: a timeout is a failure like any other. */
export function saidOf(end: string): Said {
  return end === 'done' ? 'done' : end === 'stopped' ? 'stopped' : 'failed';
}
