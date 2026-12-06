/**
 * Arabic text made comparable. What the model hears and what the mushaf says are written differently
 * (Uthmani spelling, vowel marks, small letters, alef forms, hamza seats), so both are brought to one
 * plain skeleton before they are matched.
 *
 * Plain TypeScript with no React Native imports: the same file runs in the app and in the Node tests
 * (poc/recitation/node).
 */

// Vowel marks, shadda, sukun, the dagger alef, tatweel, and the Quran's small letters and pause marks.
const MARKS = /[ؐ-ًؚ-ٰٟۖ-ۭ࣓-ࣿـ]/g;
const MAP: Record<string, string> = {
  "أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ٲ": "ا", "ٳ": "ا",
  "ى": "ي", "ی": "ي",
  "ئ": "", "ؤ": "", // a hamza's seat is spelt differently in the mushaf (often none at all)
  "ة": "ه",
  "ء": "",
  "ک": "ك",
};

/** The word with its marks taken off and its letters reduced to one form each. Alef is dropped
 *  altogether: the Uthmani spelling leaves out many alefs that ordinary spelling writes. */
export function skeleton(word: string): string {
  let w = word.replace(MARKS, "");
  let out = "";
  for (const ch of w) {
    const m = MAP[ch];
    const c = m === undefined ? ch : m;
    if (c && c >= "ء" && c <= "ي" && c !== "ا") out += c;
  }
  return out;
}

/** The skeletons of the words in a piece of text, leaving out any that come to nothing. */
export function words(text: string): string[] {
  return text.split(/\s+/).map(skeleton).filter(Boolean);
}

/** The words of a piece of text as heard (vowelled), one for each entry of words(text). */
export function rawWords(text: string): string[] {
  return text.split(/\s+/).filter((t) => skeleton(t).length > 0);
}

/** How alike two skeletons are, 0 to 1: Python's difflib SequenceMatcher ratio, which the engine was
 *  tuned with (2 x matching letters / all letters, matching blocks found longest first). */
export function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  return (2 * matching(a, 0, a.length, b, 0, b.length)) / (a.length + b.length);
}

function matching(a: string, alo: number, ahi: number, b: string, blo: number, bhi: number): number {
  // The longest common run, earliest in a then in b, as difflib finds it (no junk: the words are short).
  let bestI = alo, bestJ = blo, bestK = 0;
  let prev = new Map<number, number>();
  for (let i = alo; i < ahi; i++) {
    const cur = new Map<number, number>();
    for (let j = blo; j < bhi; j++) {
      if (a[i] !== b[j]) continue;
      const k = (prev.get(j - 1) ?? 0) + 1;
      cur.set(j, k);
      if (k > bestK) {
        bestI = i - k + 1;
        bestJ = j - k + 1;
        bestK = k;
      }
    }
    prev = cur;
  }
  if (!bestK) return 0;
  return (
    bestK +
    matching(a, alo, bestI, b, blo, bestJ) +
    matching(a, bestI + bestK, ahi, b, bestJ + bestK, bhi)
  );
}

// ------------------------------------------------------------------ as the model writes it

const PAUSE = /[ۖ-ۭ]/g;
const HARAKAT = new Set(["ً", "ٌ", "ٍ", "َ", "ُ", "ِ", "ّ", "ْ"]);
const SUN = new Set([..."تثدذرزسشصضطظلن"]);

/**
 * A word in the plain (imlaei) spelling, written the way the model writes it: no pause marks, no
 * dagger alef (هَذَا, عَلَى), no shadda on the first letter (the mushaf carries it over from the word
 * before: لَّا is written لَا), and a sukun on every letter with no vowel (جُنْدٌ, أَمِنْتُمْ, مَنْ).
 * Used for the expected text given to the model as a prompt.
 */
export function asHeard(word: string): string {
  let w = word.replace(PAUSE, "").replace(/ٰ/g, "").replace(/ـ/g, "").trim();
  const m = /^(.)([ً-ْ]*)/.exec(w);
  if (m && m[2].includes("ّ")) w = m[1] + m[2].replace(/ّ/g, "") + w.slice(m[0].length);
  return addSukun(w);
}

function addSukun(w: string): string {
  const units: [string, string][] = [];
  for (const ch of w) {
    if (HARAKAT.has(ch) && units.length) units[units.length - 1][1] += ch;
    else units.push([ch, ""]);
  }
  return units
    .map(([ch, marks], k) => {
      const prev = k ? units[k - 1] : null;
      const next = k + 1 < units.length ? units[k + 1] : null;
      const bare = ![...marks].some((c) => HARAKAT.has(c));
      if (bare && ch >= "ء" && ch <= "ي" && !"اآىء".includes(ch)) {
        const longVowel = !!prev && ((ch === "و" && prev[1].includes("ُ")) || (ch === "ي" && prev[1].includes("ِ")));
        const sunLam = ch === "ل" && !!prev && "اٱ".includes(prev[0]) && k <= 2 && !!next && (SUN.has(next[0]) || next[1].includes("ّ"));
        const pluralWaw = ch === "و" && !!next && next[0] === "ا" && k + 2 === units.length;
        if (!(longVowel || sunLam || pluralWaw)) marks += "ْ";
      }
      return ch + marks;
    })
    .join("");
}
