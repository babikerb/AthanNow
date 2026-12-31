import { pauseRecitation } from '../../recitation/RecitationProvider';
import type { Reciter } from '../../recitation/reciters';
import { loadSurahAudio } from '../../recitation/surahAudio';
import { stopAthanPreview } from '../../utils/athanPreview';

type AudioPlayer = import('expo-audio').AudioPlayer;

/** What the preview is doing: on its way, being heard, over, or not to be had just now. */
export type FatihahEvent = 'loading' | 'playing' | 'ended' | 'failed';

// Given up on, quietly, if it hasn't started by then (a slow or missing connection).
const START_TIMEOUT_MS = 15000;

let player: AudioPlayer | null = null;
let sub: { remove: () => void } | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
// Each preview's own number: anything that comes back for an earlier one is let go.
let run = 0;

// Each reciter's Al-Fatihah kept in the app's cache, by reciter id, once it's there; and the ones on
// their way, so a tap or a second preload never fetches one twice.
const local = new Map<string, string>();
const fetching = new Map<string, Promise<void>>();
// Two at a time: the recordings come quickly without crowding the connection the screen needs.
const PRELOAD_AT_ONCE = 2;

type FS = typeof import('expo-file-system');
function fs(): FS | null {
  try {
    return require('expo-file-system') as FS;
  } catch {
    return null;
  }
}

/** The cached recording's file for a reciter: a name of its own, the source's extension. */
function cacheFile(f: FS, reciter: Reciter, url: string) {
  const ext = /\.(mp3|m4a|aac|ogg|opus|wav)(?:\?|$)/i.exec(url)?.[1]?.toLowerCase() ?? 'mp3';
  return new f.File(f.Paths.cache, `fatihah-${reciter.id.replace(/[^a-z0-9_-]/gi, '')}.${ext}`);
}

/** Fetches one reciter's Al-Fatihah into the cache, if it isn't there already. Never throws. */
function cacheFatihah(reciter: Reciter): Promise<void> {
  if (local.has(reciter.id)) return Promise.resolve();
  const going = fetching.get(reciter.id);
  if (going) return going;
  const job = (async () => {
    const f = fs();
    if (!f) return;
    const a = await loadSurahAudio(reciter, 1);
    const file = cacheFile(f, reciter, a.url);
    // The download lands in place only once it's whole, so a file that's there is a full one.
    if (!file.exists) await f.File.downloadFileAsync(a.url, file, { idempotent: true });
    if (file.exists) local.set(reciter.id, file.uri);
  })()
    .catch(() => {
      // left to stream, and tried again on its next tap
    })
    .finally(() => fetching.delete(reciter.id));
  fetching.set(reciter.id, job);
  return job;
}

/**
 * Gets every reciter's Al-Fatihah ready ahead of their step, quietly and in the background, so a tap
 * plays at once from the device. Those that fail simply stream when tapped.
 */
export function preloadFatihahs(reciters: readonly Reciter[]) {
  const queue = reciters.filter((r) => !local.has(r.id));
  const worker = async () => {
    for (let r = queue.shift(); r; r = queue.shift()) await cacheFatihah(r);
  };
  for (let i = 0; i < PRELOAD_AT_ONCE; i++) void worker();
}

/**
 * A reciter's Al-Fatihah, from 1:1 to its end, for the onboarding's choice: the same recording the
 * Quran tab plays (quran.com's or the Quranic Universal Library's), on a light player of its own rather
 * than the Now Playing one, from the cache where `preloadFatihahs` has it there. Stops any preview already going, the athan preview and the recitation.
 * `on` hears how it goes; nothing is said after `stopFatihah()`.
 */
export function playFatihah(reciter: Reciter, on: (e: FatihahEvent) => void) {
  stopFatihah();
  stopAthanPreview();
  pauseRecitation();
  const mine = run;
  const live = () => mine === run;
  const fail = () => {
    if (!live()) return;
    stopFatihah();
    on('failed');
  };
  on('loading');
  loadSurahAudio(reciter, 1)
    .then(async (a) => {
      if (!live()) return;
      // Loaded on first use, so a build without it simply has no previews.
      const audio = require('expo-audio') as typeof import('expo-audio');
      await audio.setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'doNotMix' }).catch(() => {});
      if (!live()) return;
      // 1:1 itself (past any isti'adha the recording opens with), to the last ayah's end.
      const from = a.intro ?? a.ayahs[0]?.[0] ?? 0;
      const to = a.ayahs[a.ayahs.length - 1]?.[1] ?? 0;
      // From the device where it's been fetched ahead; otherwise streamed, and fetched for next time.
      const uri = local.get(reciter.id);
      if (!uri) void cacheFatihah(reciter);
      const p = audio.createAudioPlayer({ uri: uri ?? a.url });
      player = p;
      let started = false;
      const done = () => {
        if (!live()) return;
        stopFatihah();
        on('ended');
      };
      sub = p.addListener('playbackStatusUpdate', (s) => {
        if (!live()) return;
        if (s.didJustFinish || (started && to > 0 && s.currentTime * 1000 >= to)) return done();
        if (!started && s.playing) {
          started = true;
          if (timer) clearTimeout(timer);
          timer = null;
          on('playing');
        }
      });
      timer = setTimeout(() => {
        if (!started) fail();
      }, START_TIMEOUT_MS);
      if (from > 0) await p.seekTo(from / 1000).catch(() => {});
      if (!live()) return;
      p.play();
    })
    .catch(fail);
}

/** Stops the preview, if one is going or on its way. */
export function stopFatihah() {
  run++;
  if (timer) clearTimeout(timer);
  timer = null;
  sub?.remove();
  sub = null;
  const p = player;
  player = null;
  if (!p) return;
  try {
    p.pause();
    p.remove();
  } catch {
    // already released
  }
}
