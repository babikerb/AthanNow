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

/**
 * A reciter's Al-Fatihah, from 1:1 to its end, for the onboarding's choice: the same recording the
 * Quran tab plays (quran.com's or the Quranic Universal Library's), on a light player of its own rather
 * than the Now Playing one. Stops any preview already going, the athan preview and the recitation.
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
      const p = audio.createAudioPlayer({ uri: a.url });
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
