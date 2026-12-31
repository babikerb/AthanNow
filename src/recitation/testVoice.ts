import { createAudioPlayer, type AudioPlayer, type AudioStatus } from 'expo-audio';

import type { AyahRef } from '../quran/ranges';
import { VOICE_WATCHDOG_MS, type Said } from '../quran/rangeTest';
import type { Reciter } from './reciters';
import { loadSurahAudio, type SurahAudio } from './surahAudio';
import { openingOf, passageOf, type Span } from './testSpans';

// The voice of a range test: the chosen reciter's own recording, for a round's opening words, the rest
// of a round skipped, and a round heard again on the results.
//
// It can't freeze the screen:
// - One player for the whole test, made the first time it's needed and let go as the test closes;
//   never one a word or a round. A new surah's recording replaces its source.
// - It never sets the audio mode: the session is set to play and record once, natively, as the test
//   opens (recitation-mic's holdAudioSession), and left so until it closes.
// - It plays only once the microphone has stopped (`quiet`, capped), and is paused before the
//   microphone starts again (the caller's stop()).
// - Every wait is capped, and a watchdog gives the round up if playback reports no progress for
//   VOICE_WATCHDOG_MS: the caller writes the words in without it.
// - Its progress comes from the player's status events, never a call made while drawing.

/** The recording's timings waited on no longer than this. */
const LOAD_MS = 4000;
/** Given up on (no connection, or a player that never moved): not tried again for this long, so a test
 *  offline doesn't wait on it every round. */
const REST_MS = 60000;
/** The watchdog giving up this many rounds running: the voice rests too (a player that never moves). */
const STRIKES = 2;
/** A native call (a seek) waited on no longer than this. */
const CALL_MS = 1500;
/** The microphone letting go waited on no longer than this before play. */
const QUIET_MS = 2500;
/** How often the player reports where it is, and the watchdog looks. */
const STATUS_MS = 50;
const DOG_MS = 250;
/** Within this of a span's end, it's at its end. */
const TICK_MS = 40;
/** The voice let down over this long where it's cut, so it never clicks off mid-breath. */
const FADE_MS = 140;
/** A span never plays longer than it lasts and this much more. */
const OVER_MS = 4000;

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** A promise, or `fallback` once `ms` has gone by without it settling (or when it fails). */
export const within = <T,>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
  Promise.race([p.catch(() => fallback), wait(ms).then(() => fallback)]);

type Hooks = { word?: (n: number) => void; at?: (r: { ayah: number; word: number }) => void };

export function createTestVoice({ quiet }: { quiet?: () => Promise<unknown> } = {}) {
  let player: AudioPlayer | null = null;
  let url = '';
  // Bumped to end whatever is being said.
  let turn = 0;
  // Ends what's being said, from stop().
  let cut: (() => void) | null = null;
  let restUntil = 0;
  let strikes = 0;
  let closed = false;

  /** The test's one player, on this recording. */
  const playerOn = (to: string): AudioPlayer => {
    if (!player) {
      player = createAudioPlayer({ uri: to }, { updateInterval: STATUS_MS, keepAudioSessionActive: true });
      url = to;
    } else if (url !== to) {
      player.replace({ uri: to });
      url = to;
    }
    return player;
  };

  const stop = () => {
    turn++;
    const c = cut;
    cut = null;
    c?.();
    try {
      player?.pause();
    } catch {
      // already gone
    }
  };

  const say = async (reciter: Reciter, surah: number, spanOf: (a: SurahAudio) => Span | null, on: Hooks): Promise<Said> => {
    stop();
    const mine = turn;
    const live = () => turn === mine && !closed;
    if (Date.now() < restUntil) return 'failed';
    const audio = await within(loadSurahAudio(reciter, surah), LOAD_MS, null);
    if (!live()) return 'stopped';
    if (!audio) {
      restUntil = Date.now() + REST_MS;
      return 'failed';
    }
    const span = spanOf(audio);
    if (!span) return 'failed';
    // The microphone stopped first, whatever happens (it may have stopped long ago).
    if (quiet) await within(quiet(), QUIET_MS, undefined);
    if (!live()) return 'stopped';
    let p: AudioPlayer;
    try {
      p = playerOn(audio.url);
    } catch {
      return 'failed';
    }
    return new Promise<Said>((resolve) => {
      let done = false;
      let seeking = false;
      let playing = false;
      let said = 0;
      let last = -1;
      const asked = Date.now();
      let moved = asked;
      const until = asked + Math.max(0, span.to - span.from) + OVER_MS + VOICE_WATCHDOG_MS;
      const words = (at: number) => {
        while (said < span.words.length && at >= span.words[said]) {
          on.word?.(++said);
          const r = span.refs?.[said - 1];
          if (r) on.at?.(r);
        }
      };
      const finish = (how: Said) => {
        if (done) return;
        done = true;
        clearInterval(dog);
        sub?.remove();
        if (cut === stopIt) cut = null;
        try {
          p.volume = 0;
          p.pause();
        } catch {
          // already gone
        }
        if (how === 'done') {
          while (said < span.words.length) on.word?.(++said);
          const end = span.refs?.[span.refs.length - 1];
          if (end) on.at?.(end);
        }
        // Gone quiet for this round only; a second round running, for a while.
        if (how === 'failed' && ++strikes >= STRIKES) {
          strikes = 0;
          restUntil = Date.now() + REST_MS;
        } else if (how === 'done') strikes = 0;
        resolve(how);
      };
      const stopIt = () => finish('stopped');
      cut = stopIt;
      const begin = async () => {
        if (seeking || done) return;
        seeking = true;
        await within(p.seekTo(span.from / 1000, 0, 0), CALL_MS, undefined);
        if (done) return;
        if (!live()) return finish('stopped');
        try {
          p.volume = 1;
          p.play();
        } catch {
          return finish('failed');
        }
        playing = true;
        moved = Date.now();
      };
      const onStatus = (st: AudioStatus) => {
        if (done) return;
        if (!live()) return finish('stopped');
        if (!st.isLoaded) return;
        if (!playing) return void begin();
        const at = st.currentTime * 1000;
        if (at > last + 1) {
          last = at;
          moved = Date.now();
        }
        words(at);
        if (at >= span.to - TICK_MS || st.didJustFinish || (st.duration > 0 && at >= st.duration * 1000 - TICK_MS)) return finish('done');
        if (span.to - at < FADE_MS) {
          try {
            p.volume = Math.max(0, (span.to - at) / FADE_MS);
          } catch {
            // set as it plays
          }
        }
      };
      const sub = (() => {
        try {
          return p.addListener('playbackStatusUpdate', onStatus);
        } catch {
          return null;
        }
      })();
      // The watchdog: no progress for a while (the recording never loads, or the player never moves),
      // and the round goes on without the voice. Past its length and more, it's over.
      const dog = setInterval(() => {
        if (done) return;
        if (!live()) return finish('stopped');
        if (Date.now() > until) return finish('done');
        if (Date.now() - moved > VOICE_WATCHDOG_MS) return finish('failed');
        // Already loaded (the same recording as the last round): it reports nothing until it plays.
        if (!playing && !seeking) {
          let loaded = false;
          try {
            loaded = p.isLoaded;
          } catch {
            loaded = false;
          }
          if (loaded) void begin();
        }
      }, DOG_MS);
    });
  };

  return {
    stop,
    /** The next round's recording made ready while this one is recited, so its voice comes at once:
     *  its timings, and the player on it if nothing is playing. */
    prepare: (reciter: Reciter, surah: number) => {
      loadSurahAudio(reciter, surah)
        .then((a) => {
          if (closed || cut || url === a.url) return;
          try {
            playerOn(a.url);
          } catch {
            // made ready when it plays
          }
        })
        .catch(() => {});
    },
    /** The round's first `count` words, `onWord` as each is said. */
    open: (reciter: Reciter, start: AyahRef, count: number, onWord: (n: number) => void) => say(reciter, start.surah, (a) => openingOf(a, start, count), { word: onWord }),
    /** Ayahs `from` to `to` of a surah whole, `onAt` as each word is said (an ayah without word
     *  timing: its `wordsIn` words spread over it). */
    passage: (reciter: Reciter, surah: number, from: number, to: number, onAt: (r: { ayah: number; word: number }) => void, wordsIn?: (ayah: number) => number) =>
      say(reciter, surah, (a) => passageOf(a, from, to, wordsIn), { at: onAt }),
    /** The test is open again (a new one, or the weak rounds again): the voice tried afresh. */
    reset: () => {
      closed = false;
      restUntil = 0;
      strikes = 0;
    },
    /** The test is over: the player let go. */
    close: () => {
      stop();
      closed = true;
      restUntil = 0;
      try {
        player?.remove();
      } catch {
        // already gone
      }
      player = null;
      url = '';
    },
  };
}

export type TestVoice = ReturnType<typeof createTestVoice>;
