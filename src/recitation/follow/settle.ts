import type { Status } from './tracker';

/** Words said properly after a slip before it is shown: the same evidence a test waits for to stop. */
export const SHOW_AFTER = 3;

/**
 * What to show of a recitation's marks: a word missed or said differently shows only once the reciter
 * has gone on past it, SHOW_AFTER words said properly after it (or the recitation is over). Before that
 * it is still a guess: a hearing that runs ahead marks the words it jumped, a hesitation is heard as a
 * word changed, and the next hearings often put it right. Shown at once, those marks would flash on and
 * off, and buzz, for words said right. Unsettled slips read as unsure, which is left unmarked.
 */
export function settledStatus(status: Status[], final: boolean): Status[] {
  if (final) return status;
  const out = status.slice();
  for (let i = 0; i < out.length; i++) {
    if (out[i] !== 'missed' && out[i] !== 'wrong') continue;
    let end = i;
    while (end < out.length && (status[end] === 'missed' || status[end] === 'wrong')) end++;
    // Said after it: words heard (right, or not sure), up to where the reciter has reached. A slip
    // after those doesn't take it back: once a mark has shown, it stays (it flickered off and on again
    // when the next mistake came within three words of it).
    let ok = 0;
    for (let k = end; k < status.length && status[k] !== 'todo' && ok < SHOW_AFTER; k++) if (status[k] === 'ok' || status[k] === 'unsure') ok++;
    if (ok < SHOW_AFTER) for (let k = i; k < end; k++) out[k] = 'unsure';
    i = end - 1;
  }
  return out;
}
