/**
 * Following a recitation from the microphone: the reciter's place in the surah as they go, and the
 * words they missed or changed. Everything runs on the phone (quran-asr-tiny on sherpa-onnx, inside the
 * recitation-mic module); the audio is never kept.
 *
 * The listening loop is native: the module hears the last few seconds at a steady cadence on a queue
 * of its own and sends each hearing as an event (onHeard). Nothing here asks it or waits on it: each
 * event is matched against the words, one at a time, and the screen is told only when a word is reached
 * or a mark changes.
 */
import {
  addHeardListener,
  addMicErrorListener,
  addMicStateListener,
  addStalledListener,
  canListenNatively,
  hear,
  hearingAvailable,
  hearVowels,
  listenMic,
  micAvailable,
  micCue,
  micPermission,
  pauseMic,
  recentAudio,
  requestMicPermission,
  stopMic,
  type HeardEvent,
} from 'recitation-mic';
import type { WordMark, WordRef } from 'quran-reader';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { haptic } from '../../design/haptics';
import { diag } from '../diagLog';
import { attachNativeDiag } from '../nativeDiag';
import { recordRecitation, type Slip } from './history';
import { Locator, warmLocator } from './locate';
import { settledStatus } from './settle';
import { harakatSlips } from './harakat';
import { downloadModel, loadModel, loadVowelModel, modelDownloaded, vowelModelDownloaded } from './model';
import { MIC_STOPPED, nextProgress, orFail, serialHandler, slipCount, timeout, watchdog, type Progress } from './followEvents';
import { FollowSession, QUIET, SAMPLE_RATE, WINDOW_SECONDS } from './session';
import type { ExpectedWord, LetterSlip, Status } from './tracker';
import { surahWords } from './words';

export type FollowPhase =
  | { kind: 'off' }
  | { kind: 'downloading'; progress: number }
  | { kind: 'preparing' }
  | { kind: 'listening' }
  | { kind: 'denied' }
  /** A passage with an end (a round of a range test) recited to its end. */
  | { kind: 'done' }
  | { kind: 'error'; message: string };

/** How a recitation runs, beyond where it starts. */
export type BeginOptions = {
  /** The passage ends with this ayah: following stops once it's recited (a round of a range test). */
  until?: { surah: number; ayah: number };
  /** "Hasbuk" spoken as it ends (the start tone always plays from memory). */
  endCue?: boolean;
  /**
   * The reciter began somewhere else: heard, but found nowhere among the words, before any have
   * settled. Called with where in the Quran they are (see Locator), for the reader to go there and
   * follow from it. Only at the start: once following has settled, going off is the reciter's slip.
   */
  onElsewhere?: (at: { surah: number; ayah: number }) => void;
  /**
   * In order only (a range test): the reciter goes on only over the next word said, never ahead to a
   * later word or ayah, and a word is taken as said only once it's heard whole (see Tracker.strict).
   * slack: how many words past the start ayah's first word they may begin at (the words given them).
   */
  strict?: { slack: number };
};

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
  /** The slips themselves, in order: each a stretch of words in one ayah. */
  slips: Slip[];
  /** This recitation, as kept in the history (once it has ended). */
  id: string;
};

// Development builds only: every hearing (what was heard, where the marker is, and the audio once a
// second) is also sent to poc/recitation/clip_server.py on the developer's computer, the one serving
// the JavaScript, to be checked there. A release build sends nothing: the audio never leaves the phone.
const devHost: string | undefined = (() => {
  if (!__DEV__) return undefined;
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

/** Whether this build can follow along at all (the microphone module, its listening loop and the speech
 *  runtime came in with it). */
export const canFollow = micAvailable && hearingAvailable && canListenNatively;

/** How often the last few seconds are heard while following: quicker than the tests' half second, so
 *  the page keeps up with the voice (a hearing takes tens of milliseconds). */
const HEAR_EVERY_S = 0.3;
/** Hearings of a voice found nowhere among the words before the reciter is taken to have gone off. */
const OFF_AFTER = 5;

/** How long the reciter is quiet at the end of the surah before following stops. */
const END_QUIET_MS = 2000;
/** The end reached but the voice never quiet (a noisy room): ended after this long. */
const END_HOLD_MS = 4000;
/** How far back a word's audio is taken from, from the hearing that first reached it: the hearing
 *  comes a little after the word was begun. */
const WORD_LEAD_S = 3;
/** The harakat are checked when the reciter pauses (between ayahs, for breath), when the follower has
 *  least to do; with no pause, once this many settled words are waiting. */
const HARAKAT_EVERY = 8;
/** A vowel heard wrong is heard again (just its words, a short clip) before it's marked: only what
 *  both hearings agree on is the reciter's, the model slips differently each time. */
const CONFIRM_AROUND = 3;
/** Where the second clip starts: this far after the word's recorded position (WORD_LEAD_S before the
 *  follower reached it), about a second before the word itself, so the context before it is gone. */
const CONFIRM_SKIP_S = 1.5;
/** The second clip's length when the words after aren't reached yet. */
const CONFIRM_MAX_S = 5;
/** At the end, how long the last ayahs' harakat are waited for before following stops anyway. */
const HARAKAT_WAIT_MS = 8000;
/** The microphone's stop is waited on no longer than this (its queue wedged by the audio session):
 *  nothing that follows it is left waiting for good. The phase never waits on it. */
const STOP_MS = 3000;
/** And its start: one that never answers is an error to skip past, not "Getting ready" for good. */
const START_MS = 10000;
/** The final hearing at a passage's end, waited on no longer than this (the last event stands in). */
const FINAL_MS = 4000;
/** Nothing at all from the listening loop for this long (not even a quiet report): it's gone, an error
 *  with a way to try again rather than a page that waits for good. The module restarts a stalled
 *  microphone itself well before this. */
const SILENT_LOOP_MS = 8000;
/** While iOS has the microphone (a call, Siri), the loop is quiet by design: given this long to come
 *  back (the module says when it does, or fails) before it's taken as gone. */
const INTERRUPTED_MS = 60000;
/** The readout in development builds, at most this often. */
const DEBUG_EVERY_MS = 500;
/** Hearings in the diagnostics log at most this often (quiet ones, less), so 200 lines cover a test. */
const DIAG_HEAR_MS = 1000;
const DIAG_QUIET_MS = 4000;

/** The words missed or said differently, as slips: words next to each other in one ayah together. */
function slipsOf(words: ExpectedWord[], status: Status[], surah: number, letters?: Map<number, LetterSlip>, peeked?: Set<number>, vowels?: Map<number, string>): Slip[] {
  const out: Slip[] = [];
  // A mistake first; a word peeked at and then said right still wants reviewing.
  const kindAt = (i: number) => (status[i] === 'missed' || status[i] === 'wrong' ? status[i] : peeked?.has(i) ? 'peeked' : null);
  status.forEach((_, i) => {
    const kind = kindAt(i);
    if (!kind) return;
    const w = words[i];
    const s = w.surah ?? surah;
    const last = out[out.length - 1];
    const letter = kind === 'wrong' ? letters?.get(i) : undefined;
    const said = kind === 'wrong' ? vowels?.get(i) : undefined;
    const word = { word: w.pos, kind, text: w.text, ...(letter ? { letter } : {}), ...(said ? { vowels: said } : {}) } as Slip['words'][number];
    if (last && i > 0 && kindAt(i - 1) && last.surah === s && last.ayah === w.ayah) last.words.push(word);
    else out.push({ surah: s, ayah: w.ayah, words: [word] });
  });
  return out;
}

export function useFollowAlong({ vibrateOnMistakes = true }: { vibrateOnMistakes?: boolean } = {}) {
  // Read inside the running loop, so turning it off or on takes effect at once.
  const vibrate = useRef(vibrateOnMistakes);
  vibrate.current = vibrateOnMistakes;
  useEffect(attachNativeDiag, []);
  const [phase, setPhase] = useState<FollowPhase>({ kind: 'off' });
  const [words, setWords] = useState<ExpectedWord[] | null>(null);
  // Reciting from memory: the words shown because the reciter peeked, by index.
  const [peeked, setPeeked] = useState<Set<number>>(() => new Set());
  const [surah, setSurah] = useState(0);
  const [start, setStart] = useState(0);
  // cursor: settled (two hearings agree); lead: where the latest hearing puts the reciter; at: the word
  // to show, the one being said while the voice goes on, the next one once it stops.
  const [progress, setProgress] = useState<Progress | null>(null);
  // Set only when something shows differently: a hearing that changes nothing never redraws the page.
  const show = useCallback((p: Progress) => setProgress((prev) => nextProgress(prev, p)), []);
  const [debug, setDebug] = useState<FollowDebug | null>(null);
  // This recitation, for the history: its id, and whether it's from memory.
  const [sessionId, setSessionId] = useState('');
  const [fromMemory, setFromMemory] = useState(false);
  const run = useRef(0); // bumped to end the running recitation
  const abort = useRef<AbortController | null>(null);
  // The running recitation's event listeners and watchdog, let go of as it ends.
  const detach = useRef<() => void>(() => {});
  // The microphone's last pause, settled once it has (or been given up on): for audio of the caller's
  // own (a test's sheikh) to wait on before it plays. Paused, not stopped: in a test the engine keeps
  // running, so the voice plays with nothing changing in the audio session under it.
  const stopping = useRef<Promise<void>>(Promise.resolve());
  const stopNow = useCallback((full = false) => {
    diag(`mic ${full ? 'stop' : 'pause'} asked`);
    const p = timeout(full ? stopMic() : pauseMic(), STOP_MS, undefined);
    stopping.current = p;
    return p;
  }, []);
  const settled = useCallback(() => stopping.current, []);

  const stop = useCallback((full = false) => {
    ++run.current;
    abort.current?.abort();
    abort.current = null;
    detach.current();
    detach.current = () => {};
    // Off at once: the screen never waits on the microphone.
    setPhase((p) => (p.kind === 'listening' || p.kind === 'preparing' || p.kind === 'downloading' ? { kind: 'off' } : p));
    return stopNow(full);
  }, [stopNow]);

  // The microphone is never left on: the app going to the background (home, another app, the screen
  // locked) stops listening altogether, as does whatever was following going away.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') void stop(true);
    });
    return () => {
      sub.remove();
      void stop();
    };
  }, [stop]);

  /** Starts following at an ayah (from its first word). memory: reciting from memory on a blank page,
   *  so the marker never moves ahead of what was said (a pause doesn't show the next word).
   *  throughSurah: the words run on to the end of this surah, for a page holding the end of one surah
   *  and the start of the next (or several, as the last page), where the reciter may begin in any. */
  const begin = useCallback(
    async (atSurah: number, atAyah: number, memory = false, throughSurah = atSurah, opts: BeginOptions = {}) => {
      const until = opts.until;
      if (until) throughSurah = Math.max(throughSurah, until.surah);
      const endCue = opts.endCue ?? true;
      // A new recitation: whatever the last one left listening goes first.
      detach.current();
      detach.current = () => {};
      const id = ++run.current;
      const live = () => run.current === id;
      // Something that ends this recitation on its own (the microphone stopping, the loop going
      // silent): an error with a way to try again, never a page left waiting.
      const failNow = (message: string) => {
        if (!live()) return;
        diag(`follow: error ${message}`);
        run.current++;
        detach.current();
        detach.current = () => {};
        void stopNow();
        setPhase({ kind: 'error', message });
      };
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
        const surahs = Array.from({ length: Math.max(1, throughSurah - atSurah + 1) }, (_, i) => atSurah + i);
        // The model and the words together; listening starts once the model is there to hear with
        // (loaded once a launch, so after the first time it's at once).
        const [, lists] = await Promise.all([orFail(loadModel(), START_MS, "The listener didn't load"), Promise.all(surahs.map((n) => surahWords(n)))]);
        if (!live()) return;
        const list: ExpectedWord[] = lists.flatMap((l, i) => l.map((w) => ({ ...w, surah: surahs[i] })));
        const first = Math.max(0, list.findIndex((w) => w.surah === atSurah && w.ayah >= atAyah));
        // The passage's last word, for a passage with an end.
        let endIdx = -1;
        if (until) list.forEach((w, i) => w.surah === until.surah && w.ayah === until.ayah && (endIdx = i));

        // Each hearing is made natively before it arrives, so the session only reads its text. The
        // model takes no prompt, so a second hearing to check a flag is the same text: the Node tests
        // (poc/recitation/node/run.ts, HEAR=tiny) behave the same way.
        const session = new FollowSession<HeardEvent>(list, first, async (heard) => heard.text, opts.strict ? { strict: true, startSlack: opts.strict.slack } : {});
        // The harakat: every few words, once settled, heard again by the model that writes them (on the
        // module's one model queue, between the follower's hearings, never at once with them), and
        // checked against the mushaf's. Where in the microphone's audio each word began (a little
        // before the hearing that first reached it), as samples since listening began.
        const vowels = vowelModelDownloaded() ? loadVowelModel().then(() => true, () => false) : Promise.resolve(false);
        const endsAyah = (i: number) => i + 1 >= list.length || list[i + 1].ayah !== list[i].ayah || list[i + 1].surah !== list[i].surah;
        const wordFrom = new Map<number, number>();
        let checkedTo = first;
        let busy = false;
        const checking: Promise<void>[] = [];
        const checkTo = (end: number, to: number, paused: boolean, final = false) => {
          const tr = session.tracker;
          const start = Math.max(checkedTo, tr.begun);
          if (tr.begun < 0 || end <= start || (busy && !final)) return;
          if (!final && !paused && end - start < HARAKAT_EVERY) return;
          const from = wordFrom.get(start);
          checkedTo = end;
          if (from == null) return;
          const at = Array.from({ length: end - start }, (_, k) => start + k).filter((i) => list[i].text);
          if (!at.length) return;
          busy = true;
          checking.push(
            vowels
              .then(async (ready) => {
                if (!ready || !live()) return;
                const heard = await hearVowels(from, to);
                if (!live() || !heard.text) return;
                const suspects = harakatSlips(at.map((i) => list[i].text!), heard.text, (k) => endsAyah(at[k]));
                if (__DEV__) console.log(`[harakat] words ${start} to ${end - 1} in ${Math.round(heard.ms)}ms (${heard.seconds.toFixed(1)}s): ${heard.text}`);
                for (const s of suspects) {
                  // Heard again on other audio: a short clip that starts just before the word and ends
                  // a word or two after it. The same audio would only give the same hearing back.
                  const i = at[s.index];
                  const reached = wordFrom.get(i);
                  if (reached == null) continue;
                  const lo = Math.max(tr.begun, i - 1), hi = Math.min(list.length - 1, i + CONFIRM_AROUND);
                  const near = Array.from({ length: hi - lo + 1 }, (_, k) => lo + k).filter((j) => list[j].text);
                  const startAt = Math.max(from, reached + CONFIRM_SKIP_S * SAMPLE_RATE);
                  const after = wordFrom.get(Math.min(i + 2, list.length - 1));
                  const endAt = Math.min(to, after != null ? after + WORD_LEAD_S * SAMPLE_RATE : startAt + CONFIRM_MAX_S * SAMPLE_RATE);
                  if (endAt - startAt < SAMPLE_RATE) continue;
                  const again = await hearVowels(startAt, endAt);
                  if (!live()) return;
                  const k = near.indexOf(i);
                  const agreed = harakatSlips(near.map((j) => list[j].text!), again.text, (n) => endsAyah(near[n])).some((x) => x.index === k);
                  if (__DEV__) console.log(`[harakat] ${list[i].text} heard ${s.heardAs}; again ${again.text}: ${agreed ? 'marked' : 'let be'}`);
                  if (agreed) tr.harakatSlip(i, s.heardAs);
                }
              })
              .catch(() => {})
              .finally(() => {
                busy = false;
              }),
          );
        };
        if (__DEV__) console.log(`[follow] surah ${atSurah} ayah ${atAyah}: ${list.length} words, starting at word ${first}; clips to ${devHost ?? 'nowhere'}:4332`);
        let devSent = 0, devLast = 0, debugLast = 0;
        const devSession = `${new Date().toISOString().replace(/[:.]/g, '-')}-s${atSurah}a${atAyah}`;
        devSend(devSession, devSent++, '', '', { start: true, surah: atSurah, ayah: atAyah, first, words: list.map((w) => w.heard) });

        let seen = 0;
        let quietSince = 0;
        let endSince = 0;
        // From memory, a word once shown stays shown: a hearing that takes the marker back a word would
        // otherwise blank the words after it again, and the page would flicker. And only words heard:
        // never the next one while the reciter pauses before it (that would give it away).
        let reached = first - 1;
        // Felt as well as seen: a tap when a mistake is marked, and when the reciter has gone off
        // the words (heard, but found nowhere near), once until they're found again.
        let slipsFelt = 0;
        let harakatFelt = 0;
        // The next surah's words, loaded while the reciter is still in the last one, so going on from
        // the end of a surah into the next is followed (and a pause between them doesn't end it).
        let lastSurah = surahs[surahs.length - 1];
        let extending = false;
        const keepAhead = () => {
          const tr = session.tracker;
          if (until || extending || lastSurah >= 114 || (list[Math.min(tr.cursor, list.length - 1)]?.surah ?? lastSurah) < lastSurah) return;
          extending = true;
          const next = lastSurah + 1;
          surahWords(next)
            .then((more) => {
              if (!live()) return;
              tr.extend(more.map((w) => ({ ...w, surah: next })));
              lastSurah = next;
              setWords([...list]);
            })
            .catch(() => {})
            .finally(() => {
              extending = false;
            });
        };
        keepAhead();
        let offFor = 0;
        // Where in the Quran a reciter is who began off these words (see BeginOptions.onElsewhere).
        const locator = opts.onElsewhere ? new Locator() : null;
        if (locator) warmLocator();
        let locating = false;
        // Ended (the passage recited to its end, or the surah): nothing more is handled.
        let ending = false;
        const progressOf = (at: number, lead: number): Progress => {
          const tr = session.tracker;
          return { status: tr.status, cursor: tr.cursor, lead, at, begun: tr.begun, letters: tr.letters, vowels: tr.harakat };
        };
        /** The end: heard once more as final (capped), shown, and listening paused. */
        const finish = async (got: HeardEvent, done: boolean) => {
          ending = true;
          handler.close();
          dog?.stop();
          if (memory && endCue) micCue('end');
          const last = await timeout(hear(WINDOW_SECONDS), FINAL_MS, { text: got.text, level: got.level, tail: got.tail, total: got.total, ms: 0 });
          if (!live()) return;
          await session.step({ ...got, text: last.text }, last.level, true);
          const tr = session.tracker;
          if (!done) {
            // The last words' harakat too, before the microphone (and the audio it keeps) goes.
            checkTo(tr.cursor, last.total, true, true);
            await Promise.race([Promise.all(checking), new Promise((r) => setTimeout(r, HARAKAT_WAIT_MS))]);
            if (!live()) return;
          }
          show(progressOf(done ? endIdx : memory ? tr.cursor - 1 : tr.cursor, tr.cursor));
          if (!live()) return;
          diag(`follow: ended (${done ? 'passage recited' : 'surah end'})`);
          void stop();
          if (done) setPhase({ kind: 'done' });
        };
        const onHeard = async (got: HeardEvent) => {
          if (!live() || ending) return;
          if (got.total <= seen) return;
          seen = got.total;
          const before = session.hearings;
          // The voice stopped as this hearing ended (its last 0.3 s quiet): its last word was said whole.
          await session.step(got, got.level, false, got.tail < QUIET);
          if (!live() || ending) return;
          const heardNow = session.hearings > before;
          if (devHost && heardNow) {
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
          if (locator && !locating && tr.begun < 0 && tr.placed === false && heardNow && got.text) {
            locating = true;
            locator
              .hear(got.text)
              .then((at) => {
                if (at && live() && session.tracker.begun < 0) opts.onElsewhere?.(at);
              })
              .catch(() => {})
              .finally(() => {
                locating = false;
              });
          }
          // Words reached: where their audio starts. Words settled: their harakat, a few at a time.
          for (let i = Math.max(0, tr.begun); i <= Math.min(tr.saying, list.length - 1); i++) {
            if (!wordFrom.has(i)) wordFrom.set(i, Math.max(0, got.total - WORD_LEAD_S * SAMPLE_RATE));
          }
          checkTo(tr.cursor, got.total, got.level < QUIET);
          if (vibrate.current && heardNow) {
            // A word missed or changed: the warning. A haraka said wrong: a lighter tap of its own.
            // Felt when it shows (settled), not before: a tap for a mark that isn't there yet reads as a glitch.
            const settled = settledStatus(tr.status, false);
            const slips = slipCount(settled.map((x, i) => (tr.harakat.has(i) ? 'ok' : x)));
            const vowelsShown = [...tr.harakat.keys()].filter((i) => settled[i] === 'wrong').length;
            if (slips > slipsFelt) haptic.warning();
            else if (vowelsShown > harakatFelt) haptic.medium();
            slipsFelt = slips;
            harakatFelt = vowelsShown;
            if (tr.begun >= 0 && tr.placed === false && got.level >= QUIET) {
              if (++offFor === OFF_AFTER) haptic.warning();
            } else if (tr.placed) offFor = 0;
          }
          // Paused at the end of an ayah, the marker stays on its last word (its end marker lit with it),
          // not on the first word of the next ayah before the reciter has begun it.
          const paused = got.level < QUIET ? (tr.lead > 0 && list[tr.lead]?.pos === 1 ? tr.lead - 1 : tr.lead) : tr.saying;
          // From memory, never past the words two hearings agree on (and the one after): a single
          // hearing can run ahead, and would show words before they're said.
          const at = memory ? (reached = Math.max(reached, Math.min(tr.lead - 1, tr.cursor))) : paused;
          keepAhead();
          show(progressOf(at, tr.lead));
          if (__DEV__ && Date.now() - debugLast >= DEBUG_EVERY_MS) {
            debugLast = Date.now();
            const ms = heardNow ? got.ms : 0;
            setDebug({ level: got.level, quiet: QUIET, seconds: got.total / SAMPLE_RATE, hearings: session.hearings, ms, heard: session.lastHeard, cursor: tr.cursor });
          }
          // A passage with an end, recited to it: heard once more as final, then done.
          // Settled there (two hearings agree), not one hearing running ahead to it.
          // The last word heard, but its voice maybe still going (a madd held long): the end waits for
          // the voice to stop (its last 0.3 s quiet), never cutting in mid-stretch; noise that never
          // stops ends it after END_HOLD_MS.
          const atEnd = endIdx >= 0 && (tr.cursor > endIdx || (tr.cursor >= endIdx && tr.lead > endIdx));
          endSince = atEnd ? endSince || Date.now() : 0;
          const stillSaying = got.tail >= QUIET;
          if (atEnd && (!stillSaying || Date.now() - endSince >= END_HOLD_MS)) return finish(got, true);
          // The end of the surah reached (or nearly), and the reciter quiet for a while: hear the end
          // once more as final, and stop listening. Never sooner: a reciter still going can put right
          // a word the model got wrong near the end.
          quietSince = got.level < QUIET ? quietSince || Date.now() : 0;
          const nearEnd = tr.cursor >= list.length || tr.lead >= list.length - 2;
          if (nearEnd && quietSince && Date.now() - quietSince >= END_QUIET_MS) return finish(got, false);
        };
        // Hearings one at a time, in order: a burst never piles up.
        const handler = serialHandler<HeardEvent>(onHeard);
        // The last resort: nothing from the loop for a long while is an error, never a page left waiting.
        // Started once listening has (a slow start is START_MS's to judge, not this).
        let dog: ReturnType<typeof watchdog> | null = null;
        const watch = (ms: number) => {
          dog?.stop();
          dog = watchdog(ms, () => failNow(MIC_STOPPED));
        };
        // Only hearings of this recitation's listening: none left over from the last one, still on
        // their way as it began again (a reciter found elsewhere, the next round).
        let armed = false;
        let diagAt = 0, diagHeard = 0;
        const offHeard = addHeardListener((e) => {
          if (!live() || !armed) return;
          dog?.pet();
          diagHeard++;
          const now = Date.now();
          if (now - diagAt >= (e.quiet ? DIAG_QUIET_MS : DIAG_HEAR_MS)) {
            diagAt = now;
            diag(`hear x${diagHeard}: ${e.quiet ? 'quiet' : `"${e.text.slice(-32)}"`} level ${e.level.toFixed(3)} ${Math.round(e.ms)} ms`);
            diagHeard = 0;
          }
          handler.push(e);
        });
        // The microphone stopped on its own and couldn't be brought back (the module restarts a stall
        // once itself): said so, with Try again.
        const offError = addMicErrorListener(() => failNow(MIC_STOPPED));
        // A call or Siri has the microphone: no hearings for a while is expected, not a loop gone.
        const offState = addMicStateListener(({ state }) => {
          if (!live() || !armed || ending) return;
          diag(`follow: mic ${state}`);
          watch(state === 'interrupted' ? INTERRUPTED_MS : SILENT_LOOP_MS);
        });
        const offStalled = addStalledListener(() => {
          dog?.pet();
          if (__DEV__) console.log('[follow] microphone stalled: restarting it');
        });
        detach.current = () => {
          handler.close();
          dog?.stop();
          offHeard();
          offError();
          offState();
          offStalled();
        };

        setWords(list);
        setPeeked(new Set());
        setSurah(atSurah);
        setStart(first);
        setSessionId(`${Date.now()}`);
        setFromMemory(memory);
        // From memory nothing shows until it's said: the marker starts just before the first word.
        show(progressOf(memory ? first - 1 : first, first));
        diag(`follow: listen from ${atSurah}:${atAyah}${until ? ` to ${until.surah}:${until.ayah}` : ''}`);
        await orFail(listenMic(WINDOW_SECONDS, HEAR_EVERY_S, QUIET), START_MS);
        if (!live()) return;
        diag('follow: listening');
        armed = true;
        watch(SILENT_LOOP_MS);
        setPhase({ kind: 'listening' });
        // The test begins with a tone, as a teacher's nod to start.
        if (memory) micCue('start');
      } catch (e) {
        if (!live()) return;
        diag(`follow: failed to start: ${e instanceof Error ? e.message : String(e)}`);
        run.current++;
        detach.current();
        detach.current = () => {};
        void stopNow();
        const aborted = e instanceof Error && e.name === 'AbortError';
        setPhase(aborted ? { kind: 'off' } : { kind: 'error', message: e instanceof Error ? e.message : String(e) });
      }
    },
    [stop, stopNow],
  );

  useEffect(() => () => void stop(), [stop]);

  // The word the marker is on. It moves once a hearing, never on a timer of its own: the native page
  // springs its lozenge from word to word (QuranReaderView, `currentOrder`), so nothing here redraws the
  // page between hearings.
  const shown = progress?.at ?? 0;

  // What shows of the marks: a slip once the reciter has gone on past it, all of them once it's over.
  const over = phase.kind !== 'listening';
  const status = useMemo(() => (progress ? settledStatus(progress.status, over) : null), [progress, over]);

  const view: FollowView | null = useMemo(() => {
    if (!words || !progress || !status) return null;
    const ref = (i: number): WordRef => {
      const w = words[Math.min(i, words.length - 1)];
      return { surah: w.surah ?? surah, ayah: w.ayah, word: w.pos };
    };
    // From memory, nothing past the word reached shows: a hearing that runs ahead marks the words it
    // jumped as missed until the next hearings take it back, and those words aren't said yet.
    const ahead = (i: number) => fromMemory && i > shown;
    const slipAt = (i: number) => !ahead(i) && (status[i] === 'missed' || status[i] === 'wrong' || peeked.has(i));
    const marks: WordMark[] = [];
    status.forEach((s, i) => {
      if (ahead(i) && !peeked.has(i)) return;
      // Words it wasn't sure of stay unmarked: only what it is sure was missed or changed shows, and
      // from memory, the words peeked at.
      if (s === 'missed' || s === 'wrong') marks.push({ ...ref(i), kind: s });
      else if (peeked.has(i)) marks.push({ ...ref(i), kind: 'peeked' });
    });
    // Where the reciter really began (they may start lower on the page than following did).
    const began = progress.begun != null && progress.begun >= 0 ? progress.begun : start;
    return {
      surah,
      // Before the first word (from memory, nothing said yet): just before it, so it stays blank.
      current: shown >= began ? ref(shown) : { ...ref(began), word: -1 },
      from: ref(began),
      marks,
      // A mistake is one slip: a skipped stretch, however long, a word said differently, or words
      // peeked at. Marks next to each other are one.
      mistakes: status.filter((_, i) => slipAt(i) && !(i > 0 && slipAt(i - 1))).length,
      slips: slipsOf(words, status, surah, progress.letters, peeked, progress.vowels),
      id: sessionId,
    };
  }, [words, progress, status, surah, start, shown, sessionId, peeked, fromMemory]);

  // A recitation ended (stopped, or the end reached): kept in the history, once, if anything was
  // recited. Words before where the reciter began aren't theirs.
  const recorded = useRef('');
  useEffect(() => {
    if (phase.kind === 'listening' || phase.kind === 'preparing' || phase.kind === 'downloading') return;
    if (!words || !progress || !sessionId || recorded.current === sessionId) return;
    const began = progress.begun != null && progress.begun >= 0 ? progress.begun : -1;
    const end = Math.min(progress.cursor, words.length);
    if (began < 0 || end - began < 3) return;
    recorded.current = sessionId;
    const key = (i: number) => (words[i].surah ?? surah) * 1000 + words[i].ayah;
    const recited = progress.status.slice(began, end);
    void recordRecitation({
      id: sessionId,
      at: Date.now(),
      from: key(began),
      to: key(end - 1),
      words: recited.length,
      right: recited.filter((st) => st === 'ok' || st === 'unsure').length,
      memory: fromMemory,
      slips: slipsOf(words, progress.status, surah, progress.letters, peeked, progress.vowels),
    });
  }, [phase, words, progress, sessionId, surah, fromMemory, peeked]);

  const clear = useCallback(() => {
    setProgress(null);
    setWords(null);
    setPeeked(new Set());
    setPhase({ kind: 'off' });
  }, []);

  /**
   * Stuck reciting from memory: show the next word still hidden, or the rest of its ayah from there. The words
   * shown are kept with the recitation's slips, as words to review.
   */
  const peek = useCallback(
    /** `after`: words up to this one already show (a test card's opening words), so the peek starts past them. */
    (what: 'word' | 'ayah', after = -1) => {
      if (!words || !progress) return;
      const began = progress.begun != null && progress.begun >= 0 ? progress.begun : start;
      // The first word still hidden: past the words shown (the word reached is on screen), past any
      // the caller shows itself, never before where the recitation began.
      let i = Math.max(shown + 1, began, after + 1);
      while (i < words.length && (peeked.has(i) || progress.status[i] === 'missed' || progress.status[i] === 'wrong')) i++;
      if (i >= words.length) return;
      const next = new Set(peeked);
      if (what === 'word') next.add(i);
      else {
        const at = words[i];
        for (let j = i; j < words.length && words[j].ayah === at.ayah && words[j].surah === at.surah; j++) next.add(j);
      }
      setPeeked(next);
    },
    [words, progress, start, shown, peeked],
  );

  /** For a card that draws the words itself (a range test): the words, how far they show, each one's
   *  status (settled, as marked), each one's status as last heard (`heard`: a word jumped is missed
   *  there at once, before it settles), and those peeked at. */
  const card = useMemo(() => (words && progress && status ? { words, shown, status, heard: progress.status, peeked } : null), [words, progress, status, shown, peeked]);

  return { phase, view, begin, stop, settled, clear, peek, debug, card };
}
