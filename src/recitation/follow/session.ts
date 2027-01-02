/**
 * A follow-along session: the tracker driven by hearings of the last few seconds of audio. The app
 * feeds it the microphone through quran-asr-tiny in the recitation-mic module (useFollowAlong); the Node tests feed it reciters'
 * recordings through the same model (tiny_server.py) or whisper.cpp. Same code either way.
 */
import { asHeard, skeleton } from "./arabic";
import { Tracker, type ExpectedWord, type Status } from "./tracker";

/** Transcribe a clip of 16 kHz mono audio; prompt is text taken as already said just before it. The
 *  clip is whatever the caller holds the audio as: base64 float32 from the microphone module in the app,
 *  a Float32Array in the tests. */
export type Hear<Clip> = (clip: Clip, prompt?: string) => Promise<string>;

export const SAMPLE_RATE = 16000;
/** How much audio each hearing takes in, and how often one is made. */
export const WINDOW_SECONDS = 8;
export const STEP_SECONDS = 0.5;
/** Below this loudness (RMS) the last second is taken as silence and not heard. */
export const QUIET = 0.004;

export type SessionState = {
  status: Status[];
  cursor: number;
  heardAs: Map<number, string>;
  /** The last thing heard, for the screen. */
  lastHeard: string;
};

export class FollowSession<Clip> {
  readonly tracker: Tracker;
  lastHeard = "";
  hearings = 0;
  seconds = 0;

  /** strict: in order only (a range test), see Tracker.strict; startSlack: the words past the start
   *  the reciter may begin at (those given to them). */
  constructor(words: ExpectedWord[], start: number, private hear: Hear<Clip>, { strict = false, startSlack = 0 }: { strict?: boolean; startSlack?: number } = {}) {
    // Held at a mistake: the reciter goes on only once the word is said right.
    this.tracker = new Tracker(words, start, { hold: true, strict, startSlack });
  }

  /**
   * One step: hear the clip (the last WINDOW_SECONDS of audio), and check any new flags. level: the
   * loudness (RMS) of its last STEP_SECONDS; a quiet second (a pause for breath) is not heard.
   * paused: the voice had just stopped as the clip ended (see Tracker.update).
   */
  async step(clip: Clip, level: number, final = false, paused = false): Promise<void> {
    if (!final && level < QUIET) return;
    const t = Date.now();
    const text = await this.hear(clip);
    this.hearings++;
    this.lastHeard = text;
    const check = this.tracker.update(text, final, paused);
    if (check) {
      const again = await this.hear(clip, this.tracker.promptBefore(check.from));
      this.hearings++;
      this.tracker.confirm(check.flagged, check.from, again);
    }
    this.seconds += (Date.now() - t) / 1000;
  }

  state(): SessionState {
    const t = this.tracker;
    return { status: [...t.status], cursor: t.cursor, heardAs: new Map(t.heardAs), lastHeard: this.lastHeard };
  }
}

export function rms(a: Float32Array): number {
  if (!a.length) return 0;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * a[i];
  return Math.sqrt(s / a.length);
}

/** A surah's words from quran.com's API (verses/by_chapter with words, text_uthmani and text_imlaei). */
export function expectedFromQuranCom(verses: { verse_number: number; words: { char_type_name: string; position: number; text_uthmani?: string; text_imlaei?: string; text?: string }[] }[]): ExpectedWord[] {
  const out: ExpectedWord[] = [];
  for (const v of verses) {
    for (const w of v.words) {
      if (w.char_type_name !== "word") continue;
      const uthmani = w.text_uthmani || w.text || "";
      const plain = w.text_imlaei || uthmani;
      out.push({ ayah: v.verse_number, pos: w.position, key: skeleton(uthmani) || skeleton(plain) || uthmani, heard: asHeard(plain), text: uthmani || undefined });
    }
  }
  return out;
}
