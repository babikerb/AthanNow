import type { AyahRef } from '../quran/ranges';
import type { SurahAudio } from './surahAudio';

// The stretches of a recording a range test plays: pure, so they can be tested without a player.

/** A stretch of a recording (ms), and when each word to be written in with it is said (and which word
 *  of which ayah it is, where that's wanted). */
export interface Span {
  from: number;
  to: number;
  words: number[];
  refs?: { ayah: number; word: number }[];
}

/** Cut between two words, it's silent this much before the next one: the timings run one word straight
 *  into the next (and can be a little late), and the pause itself takes a moment. A part of the last
 *  word's length, so a short one isn't lost. */
const CLEAR_PART = 0.25;
const CLEAR_MIN_MS = 60;
const CLEAR_MAX_MS = 200;
/** An ayah longer than this is heard only around the slip. */
const LONG_MS = 20000;
const AROUND = 4;

/** Where an ayah is heard to begin. Some timings (Mishary's) have its first word begin up to half a
 *  second before the ayah does: from the word, or its first letter would be cut. A recording that opens
 *  with its own Bismillah: from ayah 1 itself. */
export function beginsAt(audio: SurahAudio, ayah: number): number {
  const from = ayah === 1 ? (audio.intro ?? audio.ayahs[0][0]) : audio.ayahs[ayah - 1][0];
  return Math.max(0, Math.min(from, audio.words[ayah - 1]?.[0] ?? from));
}
/** And to end: never into the next one's first word. */
export const endsAt = (audio: SurahAudio, ayah: number): number =>
  ayah < audio.ayahs.length ? Math.min(audio.ayahs[ayah - 1][1], beginsAt(audio, ayah + 1)) : audio.ayahs[ayah - 1][1];

/** Where to stop so the word beginning at `next` isn't heard, the one before it begun at `last`. */
const clearOf = (last: number, next: number): number =>
  next - Math.min(CLEAR_MAX_MS, Math.max(CLEAR_MIN_MS, (next - last) * CLEAR_PART));

/**
 * The first `count` words of a round, as its recording has them; null without word timing. Only ever
 * its first ayah's: asked for more than it has, the whole ayah, to its end. It used to run on into the
 * next ayah, and stopping just before a word there let its first sound be heard.
 */
export function openingOf(audio: SurahAudio, start: AyahRef, count: number): Span | null {
  const starts = audio.words[start.ayah - 1];
  if (!audio.ayahs[start.ayah - 1] || !starts?.length) return null;
  const n = Math.min(count, starts.length);
  const words = starts.slice(0, n);
  if (words.some((w) => w == null)) return null;
  const from = beginsAt(audio, start.ayah);
  if (n >= starts.length) return { from, to: endsAt(audio, start.ayah), words };
  const next = starts[n];
  if (next == null) return null;
  return { from, to: clearOf(words[n - 1], next), words };
}

/** An ayah, or the words around one of its words where the ayah is long. */
export function ayahOf(audio: SurahAudio, ayah: number, word: number): Span | null {
  if (!audio.ayahs[ayah - 1]) return null;
  const from = beginsAt(audio, ayah);
  const to = endsAt(audio, ayah);
  const starts = audio.words[ayah - 1] ?? [];
  if (to - from <= LONG_MS || !starts.length) return { from, to, words: [] };
  const next = starts[word + AROUND];
  const last = starts[word + AROUND - 1];
  return { from: starts[Math.max(0, word - 1 - AROUND)] ?? from, to: next == null ? to : clearOf(last ?? next, next), words: [] };
}

/** In a passage's refs: the whole ayah at once (an ayah the timing has no words for). */
export const WHOLE_AYAH = 999;

/**
 * Ayahs `from` to `to` whole, each word as it's said. An ayah the timing has no words for: with its
 * word count (`wordsIn`), its words spread evenly over the time the ayah takes, so they're still written
 * in one by one with the voice; without it, the ayah comes whole as it begins. With no word timing and
 * no counts at all, there are no words to follow (`words` empty), and the caller shows the passage at once.
 */
export function passageOf(audio: SurahAudio, from: number, to: number, wordsIn?: (ayah: number) => number): Span | null {
  if (!audio.ayahs[from - 1]) return null;
  const last = Math.max(from, Math.min(to, audio.ayahs.length));
  const words: number[] = [];
  const refs: { ayah: number; word: number }[] = [];
  const timed = (a: number) => (audio.words[a - 1] ?? []).some((ms) => ms != null);
  const counted = (a: number) => Math.max(0, Math.floor(wordsIn?.(a) ?? 0));
  let any = false;
  for (let a = from; a <= last && !any; a++) any = timed(a) || counted(a) > 0;
  if (!any) return { from: beginsAt(audio, from), to: endsAt(audio, last), words, refs };
  // In order only: a timing out of step would hold every word after it back.
  const add = (ms: number, ayah: number, word: number) => {
    if (words.length && ms < words[words.length - 1]) return;
    words.push(ms);
    refs.push({ ayah, word });
  };
  for (let a = from; a <= last; a++) {
    if (!timed(a)) {
      const n = counted(a);
      const b = beginsAt(audio, a);
      if (!n) {
        add(b, a, WHOLE_AYAH);
        continue;
      }
      const e = Math.max(b, endsAt(audio, a));
      for (let w = 0; w < n; w++) add(b + ((e - b) * w) / n, a, w + 1);
      continue;
    }
    (audio.words[a - 1] ?? []).forEach((ms, w) => {
      if (ms != null) add(ms, a, w + 1);
    });
  }
  return { from: beginsAt(audio, from), to: endsAt(audio, last), words, refs };
}
