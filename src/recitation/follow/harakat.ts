/**
 * The harakat said, checked against the mushaf's. The model that follows the reciter writes bare letters,
 * so a vowel said wrong (a fatha for a kasra, a shadda left off) never shows in its hearings. Once an ayah
 * is finished it is heard again whole by a model that writes every haraka (Tarteel's whisper-base-ar-
 * quran), and each word whose letters were heard as the mushaf has them is compared vowel by vowel.
 *
 * Plain TypeScript with no React Native imports: the same file runs in the app and in the Node tests.
 */
import { asHeard, skeleton } from './arabic';

const FATHA = 'َ', DAMMA = 'ُ', KASRA = 'ِ', SHADDA = 'ّ';
// The mushaf's own forms of the tanween (open tanween, written before a letter it merges into) as the
// ordinary ones; its small high head (ۡ) is its sukun.
const FORMS: Record<string, string> = { 'ࣰ': 'ً', 'ࣱ': 'ٌ', 'ࣲ': 'ٍ', 'ۡ': 'ْ' };
const VOWELS = new Set(['ً', 'ٌ', 'ٍ', FATHA, DAMMA, KASRA, SHADDA]);
const MARKS = new Set([...VOWELS, 'ْ']);
// Where the mushaf marks a pause: the word before may be stopped on, its last vowel not said.
const PAUSE = /[ۖ-ۜ]/;

type Unit = { letter: string; vowels: string; madd: boolean };

/** A word's letters that both spellings share (the skeleton's), each with the vowels on it, and
 *  whether a long vowel follows it (an alef, a dagger alef, و after a damma, ي after a kasra): there the
 *  long vowel decides the short one, and the model, writing it some other way, is only slipping. */
function units(word: string): Unit[] {
  const out: { letter: string; vowels: string; keep: boolean; madd: boolean }[] = [];
  // A tatweel carries a dagger alef (يَـٰتِ: the letter before is long) or a hamza (بِـَٔا: its vowels
  // are its own, not the letter before's). The small meem and noon are spelling, not vowels.
  const plain = word.replace(/\u0640\u0670/g, '\u0670').replace(/\u0640[\u064B-\u0655]*/g, '').replace(/[\u06E2\u06ED]/g, '');
  for (const raw of plain) {
    const ch = FORMS[raw] ?? raw;
    const prev = out[out.length - 1];
    if (ch === '\u0670') {
      if (prev) prev.madd = true;
    } else if (MARKS.has(ch)) {
      if (prev && VOWELS.has(ch)) prev.vowels += ch;
    } else if (ch >= 'ء' && ch <= 'ۓ') {
      if (prev && ('اٱآى'.includes(ch) || (ch === 'و' && prev.vowels.includes(DAMMA)) || (ch === 'ي' && prev.vowels.includes(KASRA)))) prev.madd = true;
      out.push({ letter: ch, vowels: '', keep: skeleton(ch).length > 0, madd: false });
    }
  }
  return out.filter((u) => u.keep).map((u) => ({ letter: skeleton(u.letter), vowels: [...u.vowels].sort().join(''), madd: u.madd }));
}

const said = (v: string) => v.replace(SHADDA, '');

export type HarakatSlip = {
  /** The word's place in the ayah's words. */
  index: number;
  /** The word as it was heard, with its harakat. */
  heardAs: string;
};

/**
 * The words said with a haraka other than the mushaf's: `expected` a stretch of words as the mushaf
 * writes them (an ayah, or a few of its words), `heard` the audio around them as the vowelled model wrote
 * it, `endsAyah` which of them end an ayah (the last, unless told). Only words heard with exactly the
 * mushaf's letters are compared (a word heard otherwise is the follower's to judge). A last vowel heard
 * as none is let be (the reciter may have stopped on the word), as is any letter heard with no vowel at
 * all: only a vowel heard as a different vowel, or a shadda left off, is a slip.
 */
export function harakatSlips(expected: string[], heard: string, endsAyah: (index: number) => boolean = (i) => i === expected.length - 1): HarakatSlip[] {
  const got = heard.split(/\s+/).filter((w) => skeleton(w).length > 0);
  const slips: HarakatSlip[] = [];
  let from = 0;
  expected.forEach((word, index) => {
    const key = skeleton(word);
    if (!key) return;
    // The next heard word with the same letters, not far from where the last one was found.
    let at = -1;
    // The ayah's first word may come after the end of the one before (the audio is taken from a little
    // before it began), so it is looked for further.
    for (let j = from; j < got.length && j <= from + (from === 0 ? 8 : 3); j++) {
      if (skeleton(got[j]) === key) {
        at = j;
        break;
      }
    }
    if (at < 0) return;
    from = at + 1;
    const want = units(asHeard(word));
    const have = units(got[at]);
    if (want.length !== have.length) return;
    const last = want.length - 1;
    const mayStop = endsAyah(index) || PAUSE.test(word);
    for (let k = 0; k <= last; k++) {
      const w = want[k].vowels, h = have[k].vowels;
      // A long vowel on either side: the mushaf's (the long vowel decides the short one), or the
      // model's, which hears a soft ay or aw as a long ee or oo (وَبَنَيْنَا as وَبَنِينَا).
      if (w === h || !h || want[k].madd || have[k].madd) continue;
      if (k === last && (mayStop || !said(h))) continue;
      const vowelDiffers = said(w) !== said(h) && said(w) !== '' && said(h) !== '';
      const shaddaLeftOff = w.includes(SHADDA) && !h.includes(SHADDA) && k > 0;
      if (vowelDiffers || shaddaLeftOff) {
        slips.push({ index, heardAs: got[at] });
        return;
      }
    }
  });
  return slips;
}
