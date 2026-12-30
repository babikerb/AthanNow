import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';

import type { AyahRef } from '../quran/ranges';
import type { Reciter } from './reciters';
import { loadSurahAudio, type SurahAudio } from './surahAudio';
import { ayahOf, openingOf, passageOf, type Span } from './testSpans';

// The voice of a range test: the chosen reciter's own recording, from the start of a round for its
// opening words, or an ayah slipped on. On players of its own, so the reader's recitation (its place,
// its lock screen controls) is left as it was. It always ends before the microphone opens.

/** Given up on after this long with nothing heard: the test goes on without the voice. */
const WAIT_MS = 6000;
/** And after one that couldn't be had (no connection), not tried again for this long: a test offline
 *  doesn't wait on it every round. */
const REST_MS = 60000;
const TICK_MS = 40;
/** Nothing moving this long after play (the audio session taken from under it as the microphone
 *  lets go): play is asked for again. */
const KICK_MS = 700;
/** The voice is let down over this long where it's cut, so it never clicks off mid-breath. */
const FADE_MS = 140;
/** The recordings kept ready: this round's and the next's. */
const KEEP = 2;

/** A native call waited on no longer than this: the audio session, or a seek, that never answers
 *  can't hold the test up. */
const CALL_MS = 1500;
/** Play is asked for again at most this many times when nothing moves. */
const KICKS = 2;
/** The microphone letting go of the audio session is waited on no longer than this before play (play
 *  takes the session on the JavaScript thread: asked for while the microphone still holds it, it waits,
 *  and so does everything on screen). Then a moment more, for its chime and the session to settle. */
const QUIET_MS = 2500;
const SETTLE_MS = 300;
/** A span is never played for longer than it lasts and this much more: a clock that runs slow, or a
 *  player that never reports its end, can't keep the test waiting. */
const OVER_MS = 4000;

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** A promise, or `fallback` once `ms` has gone by without it settling (or when it fails). */
export const within = <T,>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
  Promise.race([p.catch(() => fallback), wait(ms).then(() => fallback)]);

export function createTestVoice({ quiet }: { quiet?: () => Promise<unknown> } = {}) {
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
  const say = async (reciter: Reciter, surah: number, spanOf: (a: SurahAudio) => Span | null, on: { word?: (n: number) => void; at?: (r: { ayah: number; word: number }) => void; start?: () => void; span?: (s: Span) => void } = {}): Promise<boolean> => {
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
      on.span?.(span);
      // The microphone gone quiet first, whatever happens (it may have stopped long ago).
      if (quiet) {
        const was = Date.now();
        await within(quiet(), QUIET_MS, undefined);
        if (!live()) return false;
        if (Date.now() - was > TICK_MS) await wait(SETTLE_MS);
        if (!live()) return false;
      }
      const p = playerFor(audio.url);
      speaking = p;
      while (!p.isLoaded) {
        if (Date.now() > by) return gone();
        await wait(TICK_MS);
        if (!live()) return false;
      }
      await within(p.seekTo(span.from / 1000, 0, 0), CALL_MS, undefined);
      if (!live()) return false;
      const mode = () => within(setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' }), CALL_MS, undefined);
      await mode();
      if (!live()) return false;
      p.volume = 1;
      p.play();
      let kicked = Date.now();
      let kicks = 0;
      let said = 0;
      let last = -1;
      let heard = false;
      let moved = Date.now();
      const until = Date.now() + Math.max(0, span.to - span.from) + OVER_MS;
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
        } else if (Date.now() - moved > WAIT_MS || (kicks >= KICKS && Date.now() - moved > KICK_MS * (KICKS + 2))) {
          p.pause();
          return gone();
        } else if (kicks < KICKS && Date.now() - moved > KICK_MS && Date.now() - kicked > KICK_MS) {
          // Stalled: the session may have been let go of by the microphone just after play. Again, a
          // couple of times at most (play takes the audio session on this thread).
          kicked = Date.now();
          kicks++;
          await mode();
          if (!live()) return false;
          p.play();
        }
        while (said < span.words.length && at >= span.words[said]) {
          on.word?.(++said);
          const r = span.refs?.[said - 1];
          if (r) on.at?.(r);
        }
        if (at >= span.to - TICK_MS || (p.duration > 0 && at >= p.duration * 1000 - TICK_MS) || Date.now() > until) break;
        if (span.to - at < FADE_MS) p.volume = Math.max(0, (span.to - at) / FADE_MS);
      }
      p.volume = 0;
      p.pause();
      while (said < span.words.length) on.word?.(++said);
      const lastRef = span.refs?.[span.refs.length - 1];
      if (lastRef) on.at?.(lastRef);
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
    /** The round's first `count` words, `onWord` as each is said. */
    open: (reciter: Reciter, start: AyahRef, count: number, onWord: (n: number) => void) => say(reciter, start.surah, (a) => openingOf(a, start, count), { word: onWord }),
    /** Ayahs `from` to `to` of a surah whole (a round skipped, heard before it goes); `onAt` as each word
     *  is said (an ayah without word timing: its `wordsIn` words spread over it), `onTimed` before it
     *  plays: whether there are words to follow (without, the caller shows them all at once). Whether it
     *  was heard to its end. */
    passage: (reciter: Reciter, surah: number, from: number, to: number, onAt: (r: { ayah: number; word: number }) => void, onTimed?: (timed: boolean) => void, wordsIn?: (ayah: number) => number) =>
      say(reciter, surah, (a) => passageOf(a, from, to, wordsIn), { at: onAt, span: (s) => onTimed?.(s.words.length > 0) }),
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
