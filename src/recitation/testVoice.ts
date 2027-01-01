import { addClipProgressListener, canPlayClips, playClip, prefetchClip, stopClip } from 'recitation-mic';

import type { AyahRef } from '../quran/ranges';
import type { Said } from '../quran/rangeTest';
import { diag } from './diagLog';
import { attachNativeDiag } from './nativeDiag';
import type { Reciter } from './reciters';
import { saidOf } from './skipFlow';
import { loadSurahAudio, type SurahAudio } from './surahAudio';
import { openingOf, passageOf, type Span } from './testSpans';

// The voice of a range test: the chosen reciter's own recording, for a round's opening words, the rest
// of a round skipped, and a round heard again on the results.
//
// It can't freeze the screen:
// - It plays natively (recitation-mic's playClip): the recording fetched once and kept on the device
//   on a background queue, then an AVAudioPlayer in the session the test holds, on a queue of its own.
//   No JavaScript audio player, so no audio call on the JavaScript thread (the old player's play() set the session
//   active there, synchronously), and never the audio mode.
// - While it plays, the microphone's feed is shut natively, so the sheikh is never heard as the
//   reciter; the microphone's pause is asked for too, never waited on.
// - Every wait has an end: the timings (4 s), the file (natively, 8 s), the clip itself (its length and
//   more). stop() ends what's being said at once, here, without waiting on the native side.
// - Its progress comes from the clip's events, never a call made while drawing.

/** The recording's timings waited on no longer than this. */
const LOAD_MS = 4000;
/** The recording's file fetched (or found) natively within this, in seconds, or the clip fails. */
const CLIP_WAIT_S = 8;
/** A clip is given up on here after the wait for its file, its length and this much more. */
const OVER_MS = 5000;
/** Given up on (no connection, or a player that never moved): not tried again for this long, so a test
 *  offline doesn't wait on it every round. */
const REST_MS = 60000;
/** The voice failing this many rounds running: it rests too. */
const STRIKES = 2;

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** A promise, or `fallback` once `ms` has gone by without it settling (or when it fails). */
export const within = <T,>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
  Promise.race([p.catch(() => fallback), wait(ms).then(() => fallback)]);

type Hooks = { word?: (n: number) => void; at?: (r: { ayah: number; word: number }) => void };

export function createTestVoice({ quiet }: { quiet?: () => Promise<unknown> } = {}) {
  attachNativeDiag();
  // Bumped to end whatever is being said.
  let turn = 0;
  // Ends what's being said, from stop().
  let cut: ((how: Said) => void) | null = null;
  // The last clip asked of the native player.
  let clipId = 0;
  let restUntil = 0;
  let strikes = 0;
  let closed = false;

  const stop = () => {
    turn++;
    const c = cut;
    cut = null;
    c?.('stopped');
    // Natively too, never waited on: only this clip and those before it (a later one plays on).
    if (clipId) stopClip(clipId).catch(() => {});
  };

  const say = async (reciter: Reciter, surah: number, spanOf: (a: SurahAudio) => Span | null, on: Hooks, what: string): Promise<Said> => {
    stop();
    const mine = turn;
    const live = () => turn === mine && !closed;
    if (!canPlayClips) {
      diag(`voice ${what}: this build has no native clip player`);
      return 'failed';
    }
    if (Date.now() < restUntil) {
      diag(`voice ${what}: resting after failures`);
      return 'failed';
    }
    const audio = await within(loadSurahAudio(reciter, surah), LOAD_MS, null);
    if (!live()) return 'stopped';
    if (!audio) {
      restUntil = Date.now() + REST_MS;
      diag(`voice ${what}: timings for surah ${surah} not had in ${LOAD_MS} ms`);
      return 'failed';
    }
    const span = spanOf(audio);
    if (!span) {
      diag(`voice ${what}: no span in surah ${surah}`);
      return 'failed';
    }
    // The microphone paused; never waited on (its feed is shut natively while the clip plays).
    if (quiet) void within(quiet(), 3000, undefined);
    const id = ++clipId;
    let said = 0;
    const words = (at: number) => {
      while (said < span.words.length && at >= span.words[said]) {
        on.word?.(++said);
        const r = span.refs?.[said - 1];
        if (r) on.at?.(r);
      }
    };
    const off = addClipProgressListener((e) => {
      if (e.id !== id || !live()) return;
      words(e.ms);
    });
    diag(`voice ${what}: clip ${id} surah ${surah} ${Math.round(span.from)} to ${Math.round(span.to)} ms, ${span.words.length} words`);
    const cap = CLIP_WAIT_S * 1000 + Math.max(0, span.to - span.from) + OVER_MS;
    const how = await new Promise<Said>((resolve) => {
      let done = false;
      const end = (h: Said) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (cut === end) cut = null;
        resolve(h);
      };
      cut = end;
      const timer = setTimeout(() => {
        diag(`voice ${what}: clip ${id} past its cap (${cap} ms)`);
        stopClip(id).catch(() => {});
        end('failed');
      }, cap);
      playClip(id, audio.url, span.from / 1000, span.to / 1000, CLIP_WAIT_S).then(
        (r) => {
          if (r !== 'done') diag(`voice ${what}: clip ${id} ended ${r}`);
          end(saidOf(r));
        },
        (e) => {
          diag(`voice ${what}: clip ${id} error ${e instanceof Error ? e.message : String(e)}`);
          end('failed');
        },
      );
    });
    off();
    if (how === 'done') {
      while (said < span.words.length) on.word?.(++said);
      const last = span.refs?.[span.refs.length - 1];
      if (last) on.at?.(last);
      strikes = 0;
    } else if (how === 'failed' && ++strikes >= STRIKES) {
      // Gone quiet for this round only; a second round running, for a while.
      strikes = 0;
      restUntil = Date.now() + REST_MS;
    }
    diag(`voice ${what}: ${how}`);
    return how;
  };

  return {
    stop,
    /** The next round's recording made ready while this one is recited, so its voice comes at once:
     *  its timings, and its file fetched and kept natively. */
    prepare: (reciter: Reciter, surah: number) => {
      if (!canPlayClips) return;
      loadSurahAudio(reciter, surah)
        .then((a) => {
          if (!closed) prefetchClip(a.url);
        })
        .catch(() => {});
    },
    /** The round's first `count` words, `onWord` as each is said. */
    open: (reciter: Reciter, start: AyahRef, count: number, onWord: (n: number) => void) => say(reciter, start.surah, (a) => openingOf(a, start, count), { word: onWord }, 'opening'),
    /** Ayahs `from` to `to` of a surah whole, `onAt` as each word is said (an ayah without word
     *  timing: its `wordsIn` words spread over it). */
    passage: (reciter: Reciter, surah: number, from: number, to: number, onAt: (r: { ayah: number; word: number }) => void, wordsIn?: (ayah: number) => number) =>
      say(reciter, surah, (a) => passageOf(a, from, to, wordsIn), { at: onAt }, 'passage'),
    /** The test is open again (a new one, or the weak rounds again): the voice tried afresh. */
    reset: () => {
      closed = false;
      restUntil = 0;
      strikes = 0;
    },
    /** The test is over: the native player let go. */
    close: () => {
      stop();
      closed = true;
      restUntil = 0;
      stopClip(clipId, true).catch(() => {});
    },
  };
}

export type TestVoice = ReturnType<typeof createTestVoice>;
