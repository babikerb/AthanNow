import AsyncStorage from '@react-native-async-storage/async-storage';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus, type AudioPlayer } from 'expo-audio';
import { addRemoteCommandListener, clearNowPlaying, disableRemoteCommands, enableRemoteCommands, setNowPlaying } from 'lock-screen-track-controls';
import { Image } from 'react-native';
import { micSessionActive } from 'recitation-mic';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { getSurah } from '../data/surahs';
import { juzOf } from '../quran/ranges';
import { getReciter, type Reciter } from './reciters';
import { ayahIndexAt, loadSurahAudio, opensWithBismillah, wordAt, type SurahAudio } from './surahAudio';

export type RepeatMode = 'off' | 'ayah' | 'surah';

const STATE_KEY = 'athannow.recitation.state.v1';

interface Saved {
  surahId: number | null;
  ayahIndex: number;
  reciterId: string;
  repeat: RepeatMode;
  autoplay: boolean;
}

const DEFAULTS: Saved = { surahId: null, ayahIndex: 0, reciterId: 'mishary', repeat: 'off', autoplay: true };

export interface Recitation {
  ready: boolean;
  surahId: number | null;
  /** The ayah being recited, by index in its surah. */
  ayahIndex: number;
  /** True while a surah's Bismillah is recited, before its first ayah. */
  inBismillah: boolean;
  /** Always null: recordings stream, nothing is downloaded first. Kept for the screens. */
  preparing: { done: number; total: number } | null;
  /** True while a surah's recording is being found and opened. */
  loading: boolean;
  error: string | null;
  isPlaying: boolean;
  reciter: Reciter;
  repeat: RepeatMode;
  autoplay: boolean;
  /** Plays a surah from an ayah (index in the surah). */
  playSurah: (surahId: number, ayahIndex?: number) => void;
  goToAyah: (index: number) => void;
  next: () => void;
  previous: () => void;
  togglePlay: () => void;
  pause: () => void;
  /** Stops and clears the player, including the lock screen. */
  stop: () => void;
  setReciter: (id: string) => void;
  cycleRepeat: () => void;
  setRepeat: (mode: RepeatMode) => void;
  setAutoplay: (on: boolean) => void;
}

export interface RecitationProgress {
  /** Seconds into the current ayah. */
  currentTime: number;
  /** Length of the current ayah in seconds. */
  duration: number;
  buffering: boolean;
  /** The word (from 1) of the current ayah being recited, or 0 without word timing. */
  word: number;
  /** Seeks within the current ayah. */
  seekTo: (fraction: number) => void;
}

const Ctx = createContext<Recitation | null>(null);
const ProgressCtx = createContext<RecitationProgress | null>(null);
/** The word being recited and whether it's buffering: changes a few times a second at most. */
export interface RecitationWord {
  word: number;
  buffering: boolean;
}
const WordCtx = createContext<RecitationWord>({ word: 0, buffering: false });

// Lets other audio in the app (the athan preview in Settings) pause the recitation first.
let pauseHandler: (() => void) | null = null;
export function pauseRecitation() {
  pauseHandler?.();
}

// Held while a memory test is open: the test plays its own ayahs, and the recitation stays paused under
// it, whatever would start it again (the audio session coming back after the microphone, the lock
// screen, headphones). Let go as the test closes; it stays paused until it's played.
let holding = false;
let holdHandler: (() => void) | null = null;
export function holdRecitation(on: boolean) {
  holding = on;
  if (on) holdHandler?.();
}

const ARTWORK = Image.resolveAssetSource(require('../../assets/icon.png')).uri;
const AUDIO_MODE = { playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' } as const;
// A repeated ayah's loop is timed once it's this close to its end (statuses arrive every 100 ms, too
// coarse to catch the end itself), and fires this far before it, so the next ayah never slips in.
const LOOP_LEAD_MS = 300;
const LOOP_EARLY_MS = 40;

/**
 * iOS's media server can restart under pressure, and native calls made in that window throw instead
 * of waiting. Those are transient, so retry with backoff, and give up once the request is stale.
 */
async function retry(fn: () => unknown, aborted: () => boolean, attempts = 4): Promise<boolean> {
  for (let n = 1; n <= attempts; n++) {
    if (aborted()) return false;
    try {
      await fn();
      return true;
    } catch (err) {
      if (n === attempts) {
        console.warn('[recitation] native call failed', err);
        return false;
      }
      await new Promise((r) => setTimeout(r, 250 * 2 ** (n - 1)));
    }
  }
  return false;
}

async function startPlayback(player: AudioPlayer, aborted: () => boolean) {
  if (holding) return;
  // Heard again (the Bismillah's end silences it before the surah starts).
  try {
    player.volume = 1;
  } catch {
    // set once it's ready
  }
  // Re-applied each time (the athan preview sets its own foreground mode), but only while no microphone
  // session exists: switching to playback-only would tear the running microphone's session down. The
  // microphone's play-and-record session plays through the speaker just as well.
  const setMode = () => (micSessionActive() ? Promise.resolve() : setAudioModeAsync(AUDIO_MODE).catch(() => {}));
  await setMode();
  if (await retry(() => player.play(), aborted)) return;
  await setMode();
  await retry(() => player.play(), aborted, 2);
}

/**
 * The recitation. A surah played from its start opens with the Bismillah: from the reciter's own
 * Al-Fatihah where their surah recordings begin at ayah 1 (quran.com's), or from the recording itself
 * where it's there before ayah 1 (mp3quran.net's). Each surah is one continuous recording, so it runs from ayah to ayah exactly as the
 * reciter recorded it, with nothing joined, faded or cut. Its ayah timings say which ayah is playing,
 * where to jump for an ayah, and where a repeated ayah loops.
 */
export function RecitationProvider({ children }: { children: React.ReactNode }) {
  const [saved, setSaved] = useState<Saved>(DEFAULTS);
  const [ready, setReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { surahId, ayahIndex, reciterId, repeat, autoplay } = saved;
  const reciter = getReciter(reciterId);
  const patch = useCallback((p: Partial<Saved>) => setSaved((s) => ({ ...s, ...p })), []);

  useEffect(() => {
    AsyncStorage.getItem(STATE_KEY)
      .then((raw) => {
        if (!raw) return;
        const restored = { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Saved>) };
        // Repeating one ayah is for the moment it's chosen, not something to wake up to.
        if (restored.repeat === 'ayah') restored.repeat = 'off';
        setSaved(restored);
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);
  useEffect(() => {
    if (ready) AsyncStorage.setItem(STATE_KEY, JSON.stringify(saved)).catch(() => {});
  }, [saved, ready]);

  // Created once with no source; sources change only through replace(), as Expo documents.
  // keepAudioSessionActive keeps the lock screen controls answering after an in-app pause.
  const player = useAudioPlayer(null, { updateInterval: 100, keepAudioSessionActive: true });
  const status = useAudioPlayerStatus(player);

  // The recording on the player, and a position waiting for it to be ready. `then` marks the
  // Bismillah taken from Al-Fatihah: when it ends, the surah it opens starts at ayah 1.
  const loaded = useRef<{ key: string; audio: SurahAudio; then?: { surah: number; who: Reciter; handed?: boolean } } | null>(null);
  const pendingSeek = useRef<{ seconds: number; since: number } | null>(null);
  // Just after a new recording goes on, statuses can still describe the last one (its position, its
  // end): they're set aside until one describes the new recording.
  const settling = useRef<{ since: number; expected: number } | null>(null);
  // The recording last asked for. Until it's on, the one before still reports where it is; those
  // reports are set aside (they switched the Bismillah off the moment it was asked for).
  const wanted = useRef<string | null>(null);
  const request = useRef(0);
  const playingRef = useRef(isPlaying);
  playingRef.current = isPlaying;
  const [loadedTick, setLoadedTick] = useState(0);
  const [inBismillah, setInBismillahState] = useState(false);
  const bismillahRef = useRef(false);
  const setInBismillah = useCallback((on: boolean) => {
    if (bismillahRef.current === on) return;
    bismillahRef.current = on;
    setInBismillahState(on);
  }, []);
  // When a repeated ayah last looped, so the statuses that arrive mid-seek don't loop it again.
  const loopedAt = useRef(0);
  const loopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The Bismillah's end, timed exactly (see the status listener).
  const handTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelLoop = () => {
    if (loopTimer.current) clearTimeout(loopTimer.current);
    loopTimer.current = null;
  };

  // What the status listener needs, without waiting for a render.
  const live = useRef({ surahId, ayahIndex, repeat, autoplay });
  live.current = { surahId, ayahIndex, repeat, autoplay };

  const seek = useCallback(
    (seconds: number) => {
      const n = request.current;
      return retry(() => player.seekTo(seconds), () => request.current !== n);
    },
    [player],
  );

  /**
   * Plays `surah` from ayah `index`: a seek if its recording is already on the player, else it loads.
   * From the start of a surah whose recordings begin at ayah 1, the Bismillah plays first.
   */
  const start = useCallback(
    (surah: number, index: number, who: Reciter = reciter, afterBismillah = false) => {
      const n = ++request.current;
      const aborted = () => request.current !== n;
      setError(null);
      setIsPlaying(true);
      patch({ surahId: surah, ayahIndex: index });
      // Nothing playing now is what was asked for: its reports are set aside until the new one is on.
      wanted.current = `pending:${n}`;
      const fail = () => {
        if (aborted()) return;
        loaded.current = null;
        pendingSeek.current = null;
        setInBismillah(false);
        setError("Couldn't load this recitation. Check your connection.");
        setIsPlaying(false);
        setLoading(false);
      };

      /** Puts `source` on the player from ayah `at` (a seek if it's already there). */
      const play = (source: number, at: number, then?: { surah: number; who: Reciter }) => {
        const key = then ? `${who.id}:1:bismillah` : `${who.id}:${source}`;
        wanted.current = key;
        const have = loaded.current;
        if (have && have.key === key && !pendingSeek.current) {
          have.then = then;
          setLoading(false);
          seek((have.audio.ayahs[at]?.[0] ?? 0) / 1000).then((ok) => {
            if (ok) startPlayback(player, aborted);
          });
          return;
        }
        setLoading(true);
        loadSurahAudio(who, source)
          .then((audio) => {
            if (aborted()) return;
            loaded.current = { key, audio, then };
            const seconds = (audio.ayahs[at]?.[0] ?? 0) / 1000;
            // From the very start (a surah's opening, the Bismillah), the recording just plays from
            // 0:00: a playing player carries straight on into a new source, so waiting to seek to 0:00
            // once it had loaded jumped it back a second in. Anywhere else it's paused first, so it
            // doesn't start from 0:00 before the seek to its ayah.
            const fromStart = seconds < 0.05;
            pendingSeek.current = fromStart ? null : { seconds, since: Date.now() };
            settling.current = { since: Date.now(), expected: audio.ayahs[audio.ayahs.length - 1][1] / 1000 };
            const prepare = fromStart ? Promise.resolve(true) : retry(() => player.pause(), aborted);
            return prepare
              .then(() => retry(() => player.replace({ uri: audio.url }), aborted))
              .then((ok) => {
                if (!ok) throw new Error('replace');
                setLoadedTick((x) => x + 1);
                if (fromStart) {
                  setLoading(false);
                  if (playingRef.current) startPlayback(player, aborted);
                }
              });
          })
          .catch(fail);
      };

      // From a surah's start, its Bismillah first: the reciter's own, where the recording opens with
      // it (lit until ayah 1 begins), or else theirs from Al-Fatihah, played before the surah.
      const wantsBismillah = index === 0 && !afterBismillah && opensWithBismillah(surah);
      if (!afterBismillah) setInBismillah(wantsBismillah);
      if (!wantsBismillah) {
        play(surah, index);
        return;
      }
      setLoading(true);
      loadSurahAudio(who, surah)
        .then((audio) => {
          if (aborted()) return;
          if (audio.intro != null) play(surah, 0);
          else play(1, 0, { surah, who });
        })
        .catch(fail);
    },
    [reciter, patch, seek, player, setInBismillah],
  );
  const startRef = useRef(start);
  startRef.current = start;

  // Follows the recording: once it's ready, the waiting position; then which ayah is playing, a
  // repeated ayah's loop, and what happens at the end.
  useEffect(() => {
    const sub = player.addListener('playbackStatusUpdate', (st) => {
      if (holding) {
        if (st.playing) {
          try {
            player.pause();
          } catch {
            // already stopped
          }
        }
        return;
      }
      const have = loaded.current;
      if (!have || (wanted.current && have.key !== wanted.current)) return;
      const L = live.current;
      const pending = pendingSeek.current;
      if (pending) {
        // Statuses right after replace() can still describe the last recording: wait for one this long.
        const expected = have.audio.ayahs[have.audio.ayahs.length - 1][1] / 1000;
        const ours = st.isLoaded && st.duration > 0 && Math.abs(st.duration - expected) < 15;
        if (!ours && Date.now() - pending.since < 4000) return;
        pendingSeek.current = null;
        const n = request.current;
        if (!have.then) setInBismillah(false);
        seek(pending.seconds).then((ok) => {
          setLoading(false);
          if (ok && playingRef.current) startPlayback(player, () => request.current !== n);
        });
        return;
      }

      const fresh = settling.current;
      if (fresh) {
        const ours = st.isLoaded && st.duration > 0 && Math.abs(st.duration - fresh.expected) < 15;
        if (!ours && Date.now() - fresh.since < 4000) return;
        settling.current = null;
      }
      const ms = st.currentTime * 1000;
      // The Bismillah from Al-Fatihah: at its end, on into the surah it opens.
      if (have.then) {
        const then = have.then;
        if (then.handed) return;
        setInBismillah(true);
        // It ends where the Bismillah does: the end of 1:1, or sooner where 1:2's first word starts
        // (some timings run 1:1 into it). Statuses come a tenth of a second apart, and Al-Fatihah
        // would play on while the surah loads, so it's paused on a timer at that exact point.
        const a = have.audio;
        // Where its last word ends, where the timing knows: the ayah's recorded end, and even a
        // breath after the word, can hold the start of Al-hamdu.
        const lastWord = a.lastWordEnd?.[0];
        const end = Math.min(a.ayahs[0][1] - 30, lastWord ?? Infinity, (a.words[1]?.[0] ?? Infinity) - 60);
        const hand = () => {
          if (handTimer.current) clearTimeout(handTimer.current);
          handTimer.current = null;
          // Gone stale: something else is playing now, or it was paused meanwhile (it's timed
          // again when it resumes).
          if (then.handed || loaded.current?.then !== then || !playingRef.current) return;
          then.handed = true;
          // Silenced at once, then paused: nothing of the next ayah slips out in between.
          try {
            player.volume = 0;
          } catch {
            // no player
          }
          try {
            player.pause();
          } catch {
            // already stopped
          }
          startRef.current(then.surah, 0, then.who, true);
        };
        if (st.didJustFinish || ms >= end) hand();
        else if (st.playing && end - ms < 450 && !handTimer.current) {
          handTimer.current = setTimeout(hand, Math.max(0, end - ms));
        }
        return;
      }
      // A recording with the Bismillah inside ayah 1: lit until ayah 1 itself begins.
      const intro = have.audio.intro;
      setInBismillah(!!L.surahId && opensWithBismillah(L.surahId) && intro != null && L.ayahIndex === 0 && ms < intro);
      if (st.didJustFinish) {
        if (L.repeat === 'ayah') {
          seek(have.audio.ayahs[L.ayahIndex][0] / 1000).then((ok) => {
          if (ok) startPlayback(player, () => false);
        });
        } else if (L.repeat === 'surah' && L.surahId) {
          // From the top again, Bismillah and all.
          startRef.current(L.surahId, 0);
        } else if (L.autoplay && L.surahId && L.surahId < 114) {
          startRef.current(L.surahId + 1, 0);
        } else {
          setIsPlaying(false);
        }
        return;
      }
      if (!st.playing) return;
      if (L.repeat === 'ayah') {
        const [from, to] = have.audio.ayahs[L.ayahIndex] ?? [0, 0];
        const left = to - ms;
        if (left <= LOOP_LEAD_MS && !loopTimer.current && Date.now() - loopedAt.current > 600) {
          const index = L.ayahIndex;
          loopTimer.current = setTimeout(() => {
            loopTimer.current = null;
            if (live.current.repeat !== 'ayah' || live.current.ayahIndex !== index) return;
            loopedAt.current = Date.now();
            seek(from / 1000);
          }, Math.max(0, left - LOOP_EARLY_MS));
        }
        return;
      }
      cancelLoop();
      const index = ayahIndexAt(have.audio, ms);
      if (index !== L.ayahIndex) patch({ ayahIndex: index });
    });
    return () => sub.remove();
  }, [player, patch, seek, setInBismillah]);

  // A new reciter picks up the same ayah in their recording.
  const lastReciter = useRef(reciter.id);
  useEffect(() => {
    if (lastReciter.current === reciter.id) return;
    lastReciter.current = reciter.id;
    if (loaded.current && surahId) {
      const wasPlaying = playingRef.current;
      start(surahId, ayahIndex, reciter);
      if (!wasPlaying) setIsPlaying(false);
    }
  }, [reciter.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Play/pause intent -> player.
  useEffect(() => {
    if (holding && isPlaying) return void setIsPlaying(false);
    if (!loaded.current || pendingSeek.current) return;
    const n = request.current;
    if (isPlaying && !status.playing) startPlayback(player, () => request.current !== n);
    if (!isPlaying && status.playing) retry(() => player.pause(), () => request.current !== n);
  }, [isPlaying]); // eslint-disable-line react-hooks/exhaustive-deps

  // Player -> intent, for pauses that didn't come from the app (the lock screen, a call, headphones).
  useEffect(() => {
    if (holding || !loaded.current || pendingSeek.current || settling.current || loading || !status.isLoaded || status.isBuffering || status.didJustFinish) return;
    if (status.playing !== isPlaying) setIsPlaying(status.playing);
  }, [status.playing]); // eslint-disable-line react-hooks/exhaustive-deps

  // Lock screen and Control Center: the current ayah with its own length. Sent on each change only;
  // iOS runs the bar itself in between.
  const surah = surahId ? getSurah(surahId) : undefined;
  const [seekTick, setSeekTick] = useState(0);
  const lockScreenOn = useRef(false);
  useEffect(() => {
    const audio = loaded.current?.audio;
    const span = audio?.ayahs[ayahIndex];
    if (!surah || !span || (!lockScreenOn.current && !isPlaying)) return;
    lockScreenOn.current = true;
    const seconds = (span[1] - span[0]) / 1000;
    const elapsed = Math.min(seconds, Math.max(0, player.currentTime - span[0] / 1000));
    setNowPlaying({ title: `${surah.transliteration}: Ayah ${ayahIndex + 1}`, artist: reciter.name, album: `Juz ${juzOf(surah.id, ayahIndex + 1)}`, duration: seconds, elapsed, rate: isPlaying ? 1 : 0, artwork: ARTWORK });
  }, [surah, ayahIndex, reciter.name, isPlaying, seekTick, loadedTick, player]);

  const goToAyah = useCallback(
    (index: number) => {
      const s = live.current.surahId;
      if (!s) return;
      const total = getSurah(s)?.totalVerses ?? 0;
      const i = Math.min(Math.max(0, index), total - 1);
      const have = loaded.current;
      if (have && !pendingSeek.current && have.key.endsWith(`:${s}`)) {
        patch({ ayahIndex: i });
        seek(have.audio.ayahs[i][0] / 1000).then(() => setSeekTick((x) => x + 1));
      } else start(s, i);
    },
    [patch, seek, start],
  );
  const next = useCallback(() => goToAyah(live.current.ayahIndex + 1), [goToAyah]);
  const previous = useCallback(() => goToAyah(live.current.ayahIndex - 1), [goToAyah]);

  useEffect(() => {
    enableRemoteCommands();
    const off = addRemoteCommandListener((command) => {
      if (command.type === 'next') next();
      else if (command.type === 'previous') previous();
      else if (command.type === 'play') setIsPlaying(true);
      else if (command.type === 'pause') setIsPlaying(false);
      else if (command.type === 'toggle') setIsPlaying((p) => !p);
      else if (command.type === 'seek') {
        // The lock screen's bar is one ayah long, so its position is within the current ayah.
        const span = loaded.current?.audio.ayahs[live.current.ayahIndex];
        if (span) seek(span[0] / 1000 + Math.min(command.position, (span[1] - span[0]) / 1000)).then(() => setSeekTick((x) => x + 1));
      }
    });
    return () => {
      off();
      disableRemoteCommands();
    };
  }, [next, previous, seek]);

  const pause = useCallback(() => setIsPlaying(false), []);
  useEffect(() => {
    pauseHandler = pause;
    holdHandler = () => {
      request.current += 1;
      setIsPlaying(false);
      try {
        player.pause();
      } catch {
        // already stopped
      }
    };
    return () => {
      pauseHandler = null;
      holdHandler = null;
    };
  }, [pause, player]);

  const stop = useCallback(() => {
    request.current += 1;
    setIsPlaying(false);
    try {
      player.pause();
    } catch {
      // already stopped
    }
    clearNowPlaying();
    lockScreenOn.current = false;
    pendingSeek.current = null;
    setLoading(false);
    setInBismillah(false);
    patch({ surahId: null, ayahIndex: 0 });
  }, [player, patch, setInBismillah]);

  const value = useMemo<Recitation>(
    () => ({
      ready,
      surahId,
      ayahIndex,
      inBismillah,
      preparing: null,
      loading,
      error,
      isPlaying,
      reciter,
      repeat,
      autoplay,
      playSurah: (id, index = 0) => start(id, index),
      goToAyah,
      next,
      previous,
      togglePlay: () => {
        // Nothing on the player yet (a fresh launch, or after an error): open where it left off.
        if (surahId && (!loaded.current || error)) {
          if (isPlaying && !error) setIsPlaying(false);
          else start(surahId, ayahIndex);
          return;
        }
        setIsPlaying((p) => !p);
      },
      pause,
      stop,
      setReciter: (id) => patch({ reciterId: id }),
      cycleRepeat: () => patch({ repeat: repeat === 'off' ? 'ayah' : repeat === 'ayah' ? 'surah' : 'off' }),
      setRepeat: (mode) => patch({ repeat: mode }),
      setAutoplay: (on) => patch({ autoplay: on }),
    }),
    [ready, surahId, ayahIndex, inBismillah, loading, error, isPlaying, reciter, repeat, autoplay, start, goToAyah, next, previous, pause, stop, patch],
  );

  const audioNow = loaded.current?.audio;
  const span = audioNow?.ayahs[ayahIndex];
  const progress = useMemo<RecitationProgress>(() => {
    const from = span ? span[0] / 1000 : 0;
    const seconds = span ? (span[1] - span[0]) / 1000 : 0;
    return {
      currentTime: span ? Math.min(seconds, Math.max(0, status.currentTime - from)) : 0,
      duration: seconds,
      buffering: loading || status.isBuffering,
      word: audioNow && span && !inBismillah ? wordAt(audioNow, ayahIndex, status.currentTime * 1000) : 0,
      seekTo: (fraction) => {
        if (span) seek(from + fraction * seconds).then(() => setSeekTick((x) => x + 1));
      },
    };
  }, [status.currentTime, status.isBuffering, loading, span, seek, audioNow, ayahIndex, inBismillah]);

  // The word and buffering on their own, so what shows only those (the page, the play buttons, the
  // home's preview) redraws when they change, not with every position update ten times a second.
  const wordValue = useMemo<RecitationWord>(() => ({ word: progress.word, buffering: progress.buffering }), [progress.word, progress.buffering]);

  return (
    <Ctx.Provider value={value}>
      <WordCtx.Provider value={wordValue}>
        <ProgressCtx.Provider value={progress}>{children}</ProgressCtx.Provider>
      </WordCtx.Provider>
    </Ctx.Provider>
  );
}

/** The word being recited and whether it's buffering, without the position's constant updates. */
export function useRecitationWord(): RecitationWord {
  return useContext(WordCtx);
}

export function useRecitation(): Recitation {
  const v = useContext(Ctx);
  if (!v) throw new Error('useRecitation must be used inside RecitationProvider');
  return v;
}

export function useRecitationProgress(): RecitationProgress {
  const v = useContext(ProgressCtx);
  if (!v) throw new Error('useRecitationProgress must be used inside RecitationProvider');
  return v;
}
