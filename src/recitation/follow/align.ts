/**
 * Lining up the words heard against the words expected. A local alignment (the best matching stretch,
 * anywhere in the two), which lets two heard words stand for one expected word and the other way
 * round, since the model and the mushaf split some words differently (يَا أَيُّهَا, يَـٰٓأَيُّهَا).
 */
import { similarity } from "./arabic";

/** How alike two skeletons must be to count as the same word (0 to 1). */
export const MATCH_AT = 0.6;
/** Stricter when two words are joined into one: a short word next to a long one is otherwise swallowed
 *  (heard "البصر" alone matches "البصر كرتين" at 0.62, which hid the skipped كرتين). */
export const MERGE_AT = 0.8;

/** [heard from, heard to), [expected from, expected to), similarity. */
export type Pair = { h0: number; h1: number; e0: number; e1: number; sim: number };

export function align(heard: string[], expected: string[]): Pair[] {
  const n = heard.length, m = expected.length;
  if (!n || !m) return [];
  const S = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  // How each cell was reached: previous cell and the similarity of the pair (null for a gap).
  const back: ([number, number, number | null] | null)[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(null));
  let best = 0;
  let at: [number, number] | null = null;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      let s = 0;
      let b: [number, number, number | null] | null = null;
      const consider = (v: number, from: [number, number, number | null]) => {
        if (v > s) {
          s = v;
          b = from;
        }
      };
      const sim = similarity(heard[i - 1], expected[j - 1]);
      consider(S[i - 1][j - 1] + (sim >= MATCH_AT ? 2 : -0.6), [i - 1, j - 1, sim]);
      // Two words for one only where the pair fits better than either word alone: otherwise a short
      // word beside a long one is swallowed (heard "ألفافا" matches "ألفافا إن" at 0.86, which hid
      // the skipped إن).
      if (i >= 2) {
        const s2 = similarity(heard[i - 2] + heard[i - 1], expected[j - 1]);
        if (s2 >= MERGE_AT && s2 > sim && s2 > similarity(heard[i - 2], expected[j - 1])) consider(S[i - 2][j - 1] + 2.2, [i - 2, j - 1, s2]);
      }
      if (j >= 2) {
        const s2 = similarity(heard[i - 1], expected[j - 2] + expected[j - 1]);
        if (s2 >= MERGE_AT && s2 > sim && s2 > similarity(heard[i - 1], expected[j - 2])) consider(S[i - 1][j - 2] + 3.2, [i - 1, j - 2, s2]);
      }
      consider(S[i - 1][j] - 1, [i - 1, j, null]); // an extra word heard
      consider(S[i][j - 1] - 1, [i, j - 1, null]); // an expected word not heard
      S[i][j] = s;
      back[i][j] = b;
      if (s > best + 1e-9) {
        // the first best, so the nearest stretch wins a tie
        best = s;
        at = [i, j];
      }
    }
  }
  const out: Pair[] = [];
  if (!at) return out;
  let [i, j] = at;
  while (S[i][j] > 0) {
    const b = back[i][j];
    if (!b) break;
    const [pi, pj, sim] = b;
    if (sim !== null) out.push({ h0: pi, h1: i, e0: pj, e1: j, sim });
    i = pi;
    j = pj;
  }
  return out.reverse();
}

/**
 * align(), then again on what was heard before the stretch it found, so that a hearing that runs across
 * a skipped ayah keeps the words before the gap too. What comes after the stretch is left to the next
 * hearings: matched here it could pull the reciter ahead onto a phrase that repeats.
 */
export function alignAll(heard: string[], expected: string[], minWords = 2): Pair[] {
  const got = align(heard, expected);
  if (got.filter((p) => p.sim >= MATCH_AT).length < minWords) return [];
  const { h0, e0 } = got[0];
  const left = h0 && e0 ? alignAll(heard.slice(0, h0), expected.slice(0, e0), minWords) : [];
  return [...left, ...got];
}
