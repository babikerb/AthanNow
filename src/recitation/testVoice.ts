import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';

import type { AyahRef } from '../quran/ranges';
import type { Reciter } from './reciters';
import { loadSurahAudio, type SurahAudio } from './surahAudio';

// The voice of a range test: the chosen reciter's own recording, from the start of a round for its
// opening words, or an ayah slipped on. On players of its own, so the reader's recitation (its place,
// its lock screen controls) is left as it was. It always ends before the microphone opens.

/** A stretch of a recording (ms), and when each word to be written in with it is said. */
interface Span {
  from: number;
  to: number;
  words: number[];
}

/** Given up on after this long with nothing heard: the test goes on without the voice. */
const WAIT_MS = 6000;
/** And after one that couldn't be had (no connection), not tried again for this long: a test offline
 *  doesn't wait on it every round. */
const REST_MS = 60000;
const TICK_MS = 40;
/** The voice is let down over this long where it's cut, so it never clicks off mid-breath. */
const FADE_MS = 140;
/** An ayah longer than this is heard only around the slip. */
const LONG_MS = 20000;
const AROUND = 4;
/** The recordings kept ready: the Bismillah's, this round's and the next's. */
const KEEP = 3;

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Where an ayah is heard to begin. Some timings (Mishary's) have its first word begin up to half a
 *  second before the ayah does: from the word, or its first letter would be cut. A recording that opens
 *  with its own Bismillah: from ayah 1 itself. */
function beginsAt(audio: SurahAudio, ayah: number): number {
  const from = ayah === 1 ? (audio.intro ?? audio.ayahs[0][0]) : audio.ayahs[ayah - 1][0];
  return Math.max(0, Math.min(from, audio.words[ayah - 1]?.[0] ?? from));
}
/** And to end: never into the next one's first word. */
const endsAt = (audio: SurahAudio, ayah: number): number =>
  ayah < audio.ayahs.length ? Math.min(audio.ayahs[ayah - 1][1], beginsAt(audio, ayah + 1)) : audio.ayahs[ayah - 1][1];

/** The first `count` words of a passage, as its recording has them; null without word timing. */
function openingOf(audio: SurahAudio, start: AyahRef, count: number): Span | null {
  if (!audio.ayahs[start.ayah - 1]) return null;
  const from = beginsAt(audio, start.ayah);
  const words: number[] = [];
  for (let a = start.ayah; a <= audio.ayahs.length; a++) {
    const starts = audio.words[a - 1] ?? [];
    if (!starts.length) return null;
    for (let w = 0; w < starts.length; w++) {
      if (words.length === count) return { from, to: w === 0 ? endsAt(audio, a - 1) : starts[w], words };
      if (starts[w] == null) return null;
      words.push(starts[w]);
    }
  }
  return words.length === count ? { from, to: endsAt(audio, audio.ayahs.length), words } : null;
}

/** The Bismillah: Al-Fatihah's first ayah, its words spread evenly where the recording doesn't time them. */
function bismillahOf(audio: SurahAudio, count: number): Span | null {
  const timed = openingOf(audio, { surah: 1, ayah: 1 }, count);
  if (timed || !audio.ayahs.length) return timed;
  const from = beginsAt(audio, 1);
  const to = endsAt(audio, 1);
  return { from, to, words: Array.from({ length: count }, (_, k) => from + ((to - from) * k) / count) };
}

/** An ayah, or the words around one of its words where the ayah is long. */
function ayahOf(audio: SurahAudio, ayah: number, word: number): Span | null {
  if (!audio.ayahs[ayah - 1]) return null;
  const from = beginsAt(audio, ayah);
  const to = endsAt(audio, ayah);
  const starts = audio.words[ayah - 1] ?? [];
  if (to - from <= LONG_MS || !starts.length) return { from, to, words: [] };
  return { from: starts[Math.max(0, word - 1 - AROUND)] ?? from, to: starts[word + AROUND] ?? to, words: [] };
}

export function createTestVoice() {
  const players = new Map<string, AudioPlayer>();
  // Bumped to end whatever is being said.
  let turn = 0;
  let speaking: AudioPlayer | null = null;
  let restUntil = 0;
  // Bumped as the test closes: a recording that comes after it isn't kept.
  let test = 0;

  const playerFor = (url: string): AudioPlayer => {
    let p = players.get(url);
    if (!p) {
      p = createAudioPlayer({ uri: url }, { keepAudioSessionActive: true });
      for (const [old, x] of players) {
        if (players.size < KEEP) break;
        if (x === speaking) continue;
        players.delete(old);
        x.remove();
      }
    }
    // Last used, last let go.
    players.delete(url);
    players.set(url, p);
    return p;
  };

  const stop = () => {
    turn++;
    try {
      speaking?.pause();
    } catch {
      // already gone
    }
    speaking = null;
  };

  /** Says a span; whether it was said to its end (false: stopped, or it couldn't be had). */
  const say = async (reciter: Reciter, surah: number, spanOf: (a: SurahAudio) => Span | null, on: { word?: (n: number) => void; start?: () => void } = {}): Promise<boolean> => {
    stop();
    if (Date.now() < restUntil) return false;
    const gone = () => {
      restUntil = Date.now() + REST_MS;
      return false;
    };
    const mine = turn;
    const live = () => turn === mine;
    const by = Date.now() + WAIT_MS;
    try {
      const audio = await Promise.race([loadSurahAudio(reciter, surah).catch(() => null), wait(WAIT_MS).then(() => null)]);
      const span = audio && spanOf(audio);
      if (!live()) return false;
      if (!audio) return gone();
      if (!span) return false;
      const p = playerFor(audio.url);
      speaking = p;
      while (!p.isLoaded) {
        if (Date.now() > by) return gone();
        await wait(TICK_MS);
        if (!live()) return false;
      }
      await p.seekTo(span.from / 1000, 0, 0);
      if (!live()) return false;
      await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' });
      if (!live()) return false;
      p.volume = 1;
      p.play();
      let said = 0;
      let last = -1;
      let heard = false;
      let moved = Date.now();
      for (;;) {
        await wait(TICK_MS);
        if (!live()) return false;
        const at = p.currentTime * 1000;
        if (at !== last) {
          if (last >= 0 && !heard) {
            heard = true;
            on.start?.();
          }
          last = at;
          moved = Date.now();
        } else if (Date.now() - moved > WAIT_MS) {
          p.pause();
          return gone();
        }
        while (said < span.words.length && at >= span.words[said]) on.word?.(++said);
        if (at >= span.to - TICK_MS || (p.duration > 0 && at >= p.duration * 1000 - TICK_MS)) break;
        p.volume = Math.min(1, Math.max(0, (span.to - at) / FADE_MS));
      }
      p.pause();
      while (said < span.words.length) on.word?.(++said);
      return true;
    } catch {
      return false;
    } finally {
      if (live()) speaking = null;
    }
  };

  return {
    stop,
    /** A round's recording made ready while the one before is recited, so its voice comes at once. */
    prepare: (reciter: Reciter, surah: number) => {
      const mine = test;
      loadSurahAudio(reciter, surah)
        .then((a) => void (test === mine && playerFor(a.url)))
        .catch(() => {});
    },
    /** The Bismillah, `onWord` as each of its `count` words is said. */
    bismillah: (reciter: Reciter, count: number, onWord: (n: number) => void) => say(reciter, 1, (a) => bismillahOf(a, count), { word: onWord }),
    /** The round's first `count` words, `onWord` as each is said. */
    open: (reciter: Reciter, start: AyahRef, count: number, onWord: (n: number) => void) => say(reciter, start.surah, (a) => openingOf(a, start, count), { word: onWord }),
    /** The ayah slipped on, as it should be; `onStart` once it's heard. */
    correct: (reciter: Reciter, at: AyahRef, word: number, onStart: () => void) => say(reciter, at.surah, (a) => ayahOf(a, at.ayah, word), { start: onStart }),
    /** The test is over: everything let go. */
    close: () => {
      stop();
      restUntil = 0;
      test++;
      for (const p of players.values()) p.remove();
      players.clear();
    },
  };
}
