/**
 * Following a recitation from the microphone: the reciter's place in the surah as they go, and the
 * words they missed or changed. Everything runs on the phone (quran-asr-tiny on sherpa-onnx, inside the
 * recitation-mic module); the audio is never kept.
 */
import {
  addMicStopListener,
  hear,
  hearingAvailable,
  micAvailable,
  micPermission,
  recentAudio,
  requestMicPermission,
  startMic,
  stopMic,
  type Heard,
} from 'recitation-mic';
import type { WordMark, WordRef } from 'quran-reader';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Application from 'expo-application';

import { downloadModel, loadModel, modelDownloaded } from './model';
import { FollowSession, QUIET, SAMPLE_RATE, STEP_SECONDS, WINDOW_SECONDS } from './session';
import type { ExpectedWord, Status } from './tracker';
import { surahWords } from './words';

export type FollowPhase =
  | { kind: 'off' }
  | { kind: 'downloading'; progress: number }
  | { kind: 'preparing' }
  | { kind: 'listening' }
  | { kind: 'denied' }
  | { kind: 'error'; message: string };

/** What the follower is doing, for the readout in development builds. */
export type FollowDebug = {
  /** Loudness of the last second, and the quiet line below which it isn't heard. */
  level: number;
  quiet: number;
  /** Seconds of audio the microphone has given since start. */
  seconds: number;
  hearings: number;
  /** How long the last hearing took, in ms. */
  ms: number;
  heard: string;
  cursor: number;
};

export type FollowView = {
  surah: number;
  /** The word the reciter has reached (the next one to say). */
  current: WordRef | null;
  /** Where following began. */
  from: WordRef | null;
  marks: WordMark[];
  /** Slips, not words: a skipped stretch counts once. */
  mistakes: number;
};

/** The test build (5.0.0, never released): it reports to the developer's computer on their Wi-Fi. */
const TEST_VERSION = '5.0.0';
const TEST_HOST = '192.168.1.79';

// Development builds, and the test build only: every hearing (what was heard, where the marker is, and
// the audio once a second) is also sent to poc/recitation/clip_server.py on the developer's computer,
// to be checked there. Nothing is sent from any released version.
const devHost: string | undefined = (() => {
  if (!__DEV__) return Application.nativeApplicationVersion === TEST_VERSION ? TEST_HOST : undefined;
  try {
    const mod = require('react-native/Libraries/Core/Devtools/getDevServer');
    const getDevServer = (mod.default ?? mod) as () => { url: string };
    return getDevServer().url.match(/^https?:\/\/([^:/]+)/)?.[1];
  } catch {
    return undefined;
  }
})();

function devSend(session: string, index: number, clip: string, heard: string, info: Record<string, unknown>) {
  if (!devHost) return;
  fetch(`http://${devHost}:4332/clip`, {
    method: 'POST',
    headers: {
      'X-Session': session,
      'X-Index': String(index),
      'X-Heard': encodeURIComponent(heard),
      'X-Info': encodeURIComponent(JSON.stringify(info)),
    },
    body: clip,
  }).catch(() => {});
}

/** Whether this build can follow along at all (the microphone module and the speech runtime came in with it). */
export const canFollow = micAvailable && hearingAvailable;

/** How long the reciter is quiet at the end of the surah before following stops. */
const END_QUIET_MS = 2000;
/** How long the marker takes per word when it catches up over several: it walks, never leaps. */
const GLIDE_MS = 90;
/** Further behind than this, it jumps to a few words short and walks the rest. */
const GLIDE_MAX = 4;

export function useFollowAlong() {
  const [phase, setPhase] = useState<FollowPhase>({ kind: 'off' });
  const [words, setWords] = useState<ExpectedWord[] | null>(null);
  const [surah, setSurah] = useState(0);
  const [start, setStart] = useState(0);
  // cursor: settled (two hearings agree); lead: where the latest hearing puts the reciter; at: the word
  // to show, the one being said while the voice goes on, the next one once it stops.
  const [progress, setProgress] = useState<{ status: Status[]; cursor: number; lead: number; at: number } | null>(null);
  /** The word the marker is on: walks to progress.lead a word at a time. */
  const [shown, setShown] = useState(0);
  const [debug, setDebug] = useState<FollowDebug | null>(null);
  const run = useRef(0); // bumped to end the running loop
  const abort = useRef<AbortController | null>(null);

  const stop = useCallback(async () => {
    run.current++;
    abort.current?.abort();
    abort.current = null;
    await stopMic().catch(() => {});
    setPhase((p) => (p.kind === 'listening' || p.kind === 'preparing' || p.kind === 'downloading' ? { kind: 'off' } : p));
  }, []);

  /** Starts following at an ayah (from its first word). memory: reciting from memory on a blank page,
   *  so the marker never moves ahead of what was said (a pause doesn't show the next word). */
  const begin = useCallback(
    async (atSurah: number, atAyah: number, memory = false) => {
      const id = ++run.current;
      const live = () => run.current === id;
      try {
        let allowed = (await micPermission()) === 'granted';
        if (!allowed) allowed = await requestMicPermission();
        if (!live()) return;
        if (!allowed) return setPhase({ kind: 'denied' });

        if (!modelDownloaded()) {
          setPhase({ kind: 'downloading', progress: 0 });
          abort.current = new AbortController();
          await downloadModel((f) => live() && setPhase({ kind: 'downloading', progress: f }), abort.current.signal);
          if (!live()) return;
        }
        setPhase({ kind: 'preparing' });
        const [, list] = await Promise.all([loadModel(), surahWords(atSurah)]);
        if (!live()) return;
        const first = Math.max(0, list.findIndex((w) => w.ayah >= atAyah));
        setWords(list);
        setSurah(atSurah);
        setStart(first);

        // Each step's hearing is made natively before the step (see the loop), so the session only reads
        // its text. The model takes no prompt, so a second hearing to check a flag is the same text: the
        // Node tests (poc/recitation/node/run.ts, HEAR=tiny) behave the same way.
        const session = new FollowSession<Heard>(list, first, async (heard) => heard.text);
        if (__DEV__) console.log(`[follow] surah ${atSurah} ayah ${atAyah}: ${list.length} words, starting at word ${first}; clips to ${devHost ?? 'nowhere'}:4332`);
        let devSent = 0, devLast = 0;
        const devSession = `${new Date().toISOString().replace(/[:.]/g, '-')}-s${atSurah}a${atAyah}`;
        devSend(devSession, devSent++, '', '', { start: true, surah: atSurah, ayah: atAyah, first, words: list.map((w) => w.heard) });
        setProgress({ status: [...session.tracker.status], cursor: first, lead: first, at: first });
        setShown(first);
        await startMic();
        if (!live()) return void stopMic();
        setPhase({ kind: 'listening' });

        let seen = 0;
        let quietSince = 0;
        // From memory, a word once shown stays shown: a hearing that takes the marker back a word would
        // otherwise blank the words after it again, and the page would flicker.
        let reached = first;
        while (live()) {
          const t = Date.now();
          const got = await hear(WINDOW_SECONDS);
          if (!live()) break;
          if (got.total > seen) {
            seen = got.total;
            const before = session.hearings;
            await session.step(got, got.level);
            if (devHost && session.hearings > before) {
              if (__DEV__) console.log(`[hear] ${Math.round(got.ms)}ms, level ${got.level.toFixed(4)}: ${got.text}`);
              // Every hearing with where the marker is; the audio with it at most once a second.
              const tr = session.tracker;
              const info = {
                ms: got.ms, level: got.level, total: got.total, cursor: tr.cursor, lead: tr.lead, model: 'quran-asr-tiny',
                marks: tr.status.map((st, i) => (st === 'missed' || st === 'wrong' ? `${i}:${st}` : '')).filter(Boolean),
              };
              const i = devSent++;
              if (Date.now() - devLast >= 1000) {
                devLast = Date.now();
                recentAudio(WINDOW_SECONDS).then((r) => devSend(devSession, i, r.audio, got.text, info), () => devSend(devSession, i, '', got.text, info));
              } else devSend(devSession, i, '', got.text, info);
            }
            const tr = session.tracker;
            const at = memory ? (reached = Math.max(reached, tr.saying)) : got.level < QUIET ? tr.lead : tr.saying;
            setProgress({ status: [...tr.status], cursor: tr.cursor, lead: tr.lead, at });
            if (__DEV__) {
              const ms = session.hearings > before ? got.ms : 0;
              setDebug({ level: got.level, quiet: QUIET, seconds: got.total / SAMPLE_RATE, hearings: session.hearings, ms, heard: session.lastHeard, cursor: tr.cursor });
              const next = list.slice(tr.cursor, tr.cursor + 6).map((w) => w.heard).join(' ');
              console.log(`[follow] at word ${tr.cursor}, showing ${tr.lead} (${list[tr.cursor]?.ayah}:${list[tr.cursor]?.pos}), expecting: ${next}`);
              const marked = tr.status.map((st, i) => (st === 'missed' || st === 'wrong' || st === 'unsure' ? `${i}:${st}` : '')).filter(Boolean);
              if (marked.length) console.log(`[follow] marked: ${marked.join(', ')}`);
            }
            // The end of the surah reached (or nearly), and the reciter quiet for a while: hear the end
            // once more as final, and stop listening. Never sooner: a reciter still going can put right
            // a word the model got wrong near the end.
            quietSince = got.level < QUIET ? quietSince || Date.now() : 0;
            const nearEnd = tr.cursor >= list.length || tr.lead >= list.length - 2;
            if (nearEnd && quietSince && Date.now() - quietSince >= END_QUIET_MS) {
              const last = await hear(WINDOW_SECONDS);
              await session.step(last, last.level, true);
              setProgress({ status: [...tr.status], cursor: tr.cursor, lead: tr.cursor, at: tr.cursor });
              await stop();
              break;
            }
          } else if (__DEV__) {
            setDebug((d) => ({ ...(d ?? { hearings: 0, ms: 0, heard: '', cursor: 0 }), level: got.level, quiet: QUIET, seconds: got.total / SAMPLE_RATE }));
          }
          await new Promise((r) => setTimeout(r, Math.max(20, STEP_SECONDS * 1000 - (Date.now() - t))));
        }
      } catch (e) {
        if (!live()) return;
        run.current++;
        await stopMic().catch(() => {});
        const aborted = e instanceof Error && e.name === 'AbortError';
        setPhase(aborted ? { kind: 'off' } : { kind: 'error', message: e instanceof Error ? e.message : String(e) });
      }
    },
    [stop],
  );

  // A call or Siri taking the microphone, or a change of input, ends following.
  useEffect(() => addMicStopListener(() => void stop()), [stop]);
  useEffect(() => () => void stop(), [stop]);

  // The marker walks to where the reciter is a word at a time, so the page's lozenge glides along with
  // the voice instead of leaping a few words each hearing. Back (a hearing taken back) it goes at once.
  const target = progress?.at ?? 0;
  useEffect(() => {
    if (shown === target) return;
    if (shown > target || !progress) return setShown(target);
    const id = setTimeout(() => setShown((s) => (s < target - GLIDE_MAX ? target - GLIDE_MAX : Math.min(target, s + 1))), shown < target - GLIDE_MAX ? 0 : GLIDE_MS);
    return () => clearTimeout(id);
  }, [shown, target, progress]);

  const view: FollowView | null = useMemo(() => {
    if (!words || !progress) return null;
    const ref = (i: number): WordRef => {
      const w = words[Math.min(i, words.length - 1)];
      return { surah, ayah: w.ayah, word: w.pos };
    };
    const marks: WordMark[] = [];
    progress.status.forEach((s, i) => {
      // Words it wasn't sure of stay unmarked: only what it is sure was missed or changed shows.
      if (s === 'missed' || s === 'wrong') marks.push({ ...ref(i), kind: s });
    });
    return {
      surah,
      current: ref(shown),
      from: ref(start),
      marks,
      // A mistake is one slip: a skipped stretch, however long, or a word said differently. Marks next
      // to each other are one.
      mistakes: progress.status.filter((st, i) => (st === 'missed' || st === 'wrong') && !(i > 0 && (progress.status[i - 1] === 'missed' || progress.status[i - 1] === 'wrong'))).length,
    };
  }, [words, progress, surah, start, shown]);

  const clear = useCallback(() => {
    setProgress(null);
    setWords(null);
    setPhase({ kind: 'off' });
  }, []);

  return { phase, view, begin, stop, clear, debug };
}
