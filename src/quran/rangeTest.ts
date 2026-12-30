import type { AyahRef } from './ranges';

// The pure parts of a memorization quiz on a range: which questions it asks, and what each question
// does as it is answered. No React, no native calls: tested on their own (tests/rangeTest.test.ts).

/** Recite the next ayah from memory; pick the ayah that comes next; pick the word that's missing. */
export type QuestionKind = 'recite' | 'next' | 'missing';

export type Question =
  /** `prompt` is shown; `target`, the ayah after it, is recited. */
  | { kind: 'recite'; prompt: AyahRef; target: AyahRef }
  /** `prompt` is shown; `options` are ayahs, `answer` the index of the one that follows it. */
  | { kind: 'next'; prompt: AyahRef; options: AyahRef[]; answer: number }
  /** `ayah` is shown with word `blank` (from 0) left out; `options` are words, `answer` the right one. */
  | { kind: 'missing'; ayah: AyahRef; blank: number; options: string[]; answer: number };

/** Where a question is from, for its place line and the list to review. */
export const placeOf = (q: Question): AyahRef => (q.kind === 'recite' ? q.target : q.kind === 'next' ? q.prompt : q.ayah);

export const sameAyah = (a: AyahRef, b: AyahRef) => a.surah === b.surah && a.ayah === b.ayah;

/** A seeded random number generator (mulberry32), so a plan can be made again in tests. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = s;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(list: T[], rand: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** An ayah's printed text as its words: the end marker (its number) left off, a pause mark kept with
 *  the word it follows. */
export function splitAyah(arabic: string): string[] {
  const out: string[] = [];
  for (const tok of arabic.split(/\s+/)) {
    if (!tok) continue;
    if (/^[\u06DD\u0660-\u0669\u06F0-\u06F90-9]+$/.test(tok)) continue;
    if (/^[\u06D6-\u06ED\u0615-\u061A]+$/.test(tok) && out.length) {
      out[out.length - 1] += ` ${tok}`;
      continue;
    }
    out.push(tok);
  }
  return out;
}

/** A word's bare letters (no harakat, no marks), to tell words apart that only look alike. */
export const bare = (w: string) => w.replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0615-\u061A\u0640\s]/g, '');

/** How many words of an ayah an option shows: enough to know it by. */
export const OPTION_WORDS = 6;
export const optionText = (words: string[]) => (words.length > OPTION_WORDS ? `${words.slice(0, OPTION_WORDS).join(' ')} …` : words.join(' '));

export type PlanInput = {
  /** The range's ayahs, in order. */
  ayahs: AyahRef[];
  /** Ayahs to ask about first (spread over the range, the weak places a little more often). */
  picks: AyahRef[];
  /** An ayah's words ([] where it can't be had). */
  words: (a: AyahRef) => string[];
  /** How many surahs' ayahs there are, for an ayah after the range's last (a distractor). */
  versesOf: (surah: number) => number;
  count: number;
  /** Whether reciting from memory can be asked (the microphone and its model in this build). */
  canRecite: boolean;
  seed: number;
};

/** The order the kinds come in: reciting is the heart of it, the choices between keep it moving. */
const ORDER_RECITE: QuestionKind[] = ['next', 'recite', 'missing', 'recite'];
const ORDER_CHOICE: QuestionKind[] = ['next', 'missing'];

/**
 * The quiz's questions. Each ayah picked is asked about once (twice only where the range is too small
 * for the count), the kinds mixed. A question that can't be made from an ayah (no ayah after it, too
 * few others to choose from) is made as another kind. Nothing at all where the range has no words.
 */
export function planQuiz(input: PlanInput): Question[] {
  const rand = rng(input.seed);
  const { ayahs, words } = input;
  const order = input.canRecite ? ORDER_RECITE : ORDER_CHOICE;
  const pos = new Map(ayahs.map((a, i) => [`${a.surah}:${a.ayah}`, i]));
  const inRange = (a: AyahRef) => pos.has(`${a.surah}:${a.ayah}`);
  const after = (a: AyahRef): AyahRef | null => {
    const n = { surah: a.surah, ayah: a.ayah + 1 };
    return inRange(n) && words(n).length ? n : null;
  };
  // Every ayah with words, ask-able, the picks first.
  const seen = new Set<string>();
  const queue: AyahRef[] = [];
  for (const a of [...input.picks, ...shuffle(ayahs, rand)]) {
    const k = `${a.surah}:${a.ayah}`;
    if (seen.has(k) || !inRange(a) || !words(a).length) continue;
    seen.add(k);
    queue.push(a);
  }
  if (!queue.length) return [];

  const make = (kind: QuestionKind, a: AyahRef): Question | null => {
    if (kind === 'recite') {
      const t = after(a);
      return t ? { kind, prompt: a, target: t } : null;
    }
    if (kind === 'next') {
      const t = after(a);
      if (!t) return null;
      const opening = (x: AyahRef) => bare(words(x).slice(0, OPTION_WORDS).join(''));
      const answerOpening = opening(t);
      // Others from the same surah, the nearest first (they're the ones that could be confused), in the
      // range where it has enough, then the rest of the surah.
      const near: AyahRef[] = [];
      const total = input.versesOf(a.surah);
      for (let d = 1; d <= total && near.length < 12; d++) {
        for (const n of [t.ayah + d, a.ayah - d]) {
          if (n < 1 || n > total) continue;
          const x = { surah: a.surah, ayah: n };
          if (sameAyah(x, a) || sameAyah(x, t) || near.some((y) => sameAyah(y, x))) continue;
          if (!words(x).length || opening(x) === answerOpening) continue;
          if (near.some((y) => opening(y) === opening(x))) continue;
          near.push(x);
        }
      }
      const ranked = [...near.filter(inRange), ...near.filter((x) => !inRange(x))];
      const others = shuffle(ranked.slice(0, 5), rand).slice(0, 3);
      if (others.length < 2) return null;
      const options = shuffle([t, ...others], rand);
      return { kind, prompt: a, options, answer: options.findIndex((x) => sameAyah(x, t)) };
    }
    const list = words(a);
    if (list.length < 2) return null;
    // A word worth asking for: not a particle (three letters or more), not the ayah's first word.
    const candidates = list.map((w, i) => ({ w, i })).filter(({ w, i }) => i > 0 && bare(w).length >= 3);
    if (!candidates.length) return null;
    const { w: right, i: blank } = candidates[Math.floor(rand() * candidates.length)];
    // Words from nearby ayahs, of about its length, none that is the same word.
    const pool: string[] = [];
    const at = pos.get(`${a.surah}:${a.ayah}`) ?? 0;
    for (let d = 0; d < ayahs.length && pool.length < 30; d++) {
      for (const j of d ? [at + d, at - d] : [at]) {
        const x = ayahs[j];
        if (!x) continue;
        for (const w of words(x)) {
          const b = bare(w);
          if (b === bare(right) || b.length < 2 || pool.some((p) => bare(p) === b)) continue;
          pool.push(w);
        }
      }
    }
    const len = bare(right).length;
    const close = pool.sort((p, q) => Math.abs(bare(p).length - len) - Math.abs(bare(q).length - len)).slice(0, 8);
    const others = shuffle(close, rand).slice(0, 3);
    if (others.length < 2) return null;
    const options = shuffle([right, ...others], rand);
    return { kind: 'missing', ayah: a, blank, options, answer: options.indexOf(right) };
  };

  const want = Math.max(1, Math.min(input.count, queue.length * 2));
  const out: Question[] = [];
  const asked = new Map<string, QuestionKind[]>();
  for (let round = 0; out.length < want && round < 2; round++) {
    for (const a of queue) {
      if (out.length >= want) break;
      const k = `${a.surah}:${a.ayah}`;
      const done = asked.get(k) ?? [];
      if (done.length > round) continue;
      // The kind due next, or the next one after it that can be made here.
      const due = order[out.length % order.length];
      const kinds = [due, ...order.filter((x) => x !== due), ...(['next', 'missing'] as QuestionKind[])].filter((x, i, l) => l.indexOf(x) === i && !done.includes(x));
      for (const kind of kinds) {
        const q = make(kind, a);
        if (!q) continue;
        out.push(q);
        asked.set(k, [...done, kind]);
        break;
      }
    }
  }
  return out;
}

/** The same question asked again, its choices in a new order (reviewing the ones missed). */
export function reshuffle(q: Question, seed: number): Question {
  if (q.kind === 'recite') return q;
  const rand = rng(seed);
  if (q.kind === 'next') {
    const right = q.options[q.answer];
    const options = shuffle(q.options, rand);
    return { ...q, options, answer: options.findIndex((x) => sameAyah(x, right)) };
  }
  const right = q.options[q.answer];
  const options = shuffle(q.options, rand);
  return { ...q, options, answer: options.indexOf(right) };
}

// ---------------------------------------------------------------- a question as it's answered

/** right: answered, first time. wrong: a wrong choice, or a slip reciting. shown: given up on ("Show me"). */
export type Outcome = 'right' | 'wrong' | 'shown';

export type Step =
  /** A choice waiting to be made; a recitation waiting for the microphone. */
  | { kind: 'asking' }
  /** The microphone on: reciting. */
  | { kind: 'listening' }
  /** The answer being written in, word by word, the sheikh reciting it. */
  | { kind: 'revealing' }
  /** Without the microphone: the answer shown, "Did you have it?" */
  | { kind: 'checking' }
  | { kind: 'answered'; outcome: Outcome; chosen?: number };

export type QState = {
  step: Step;
  /** Reciting without the microphone (denied, failed, not in this build): the reciter checks themself. */
  self: boolean;
  hints: number;
};

export type QEvent =
  | { type: 'choose'; index: number; correct: boolean }
  /** The microphone is listening. */
  | { type: 'listening' }
  /** The microphone can't be had (denied, an error, or it never started). */
  | { type: 'micFailed' }
  /** Recited to the end of the ayah, with this many slips. */
  | { type: 'heard'; slips: number }
  | { type: 'hint' }
  | { type: 'show' }
  /** Every word of the answer is in (or Continue was tapped while they were coming). */
  | { type: 'revealed' }
  | { type: 'grade'; had: boolean };

export const startQuestion = (q: Question, self: boolean): QState => ({ step: { kind: 'asking' }, self: q.kind === 'recite' && self, hints: 0 });

/**
 * A question's next step. Anything that doesn't fit the step it's in is let be. From every step but
 * the last there's always a way on (see `actions`), whatever the microphone or the voice do.
 */
export function stepQuestion(q: Question, s: QState, e: QEvent): QState {
  const step = s.step;
  if (step.kind === 'answered') return s;
  switch (e.type) {
    case 'choose':
      if (q.kind === 'recite' || step.kind !== 'asking') return s;
      return { ...s, step: { kind: 'answered', outcome: e.correct ? 'right' : 'wrong', chosen: e.index } };
    case 'listening':
      return q.kind === 'recite' && !s.self && step.kind === 'asking' ? { ...s, step: { kind: 'listening' } } : s;
    case 'micFailed':
      if (q.kind !== 'recite' || s.self) return s;
      return step.kind === 'asking' || step.kind === 'listening' ? { ...s, self: true, step: { kind: 'asking' } } : { ...s, self: true };
    case 'heard':
      if (q.kind !== 'recite' || step.kind !== 'listening') return s;
      return { ...s, step: { kind: 'answered', outcome: e.slips > 0 ? 'wrong' : 'right' } };
    case 'hint':
      return q.kind === 'recite' && (step.kind === 'listening' || (s.self && step.kind === 'asking')) ? { ...s, hints: s.hints + 1 } : s;
    case 'show':
      if (step.kind !== 'asking' && step.kind !== 'listening') return s;
      return q.kind === 'recite' ? { ...s, step: { kind: 'revealing' } } : { ...s, step: { kind: 'answered', outcome: 'shown' } };
    case 'revealed':
      if (step.kind !== 'revealing') return s;
      return s.self ? { ...s, step: { kind: 'checking' } } : { ...s, step: { kind: 'answered', outcome: 'shown' } };
    case 'grade':
      return step.kind === 'checking' ? { ...s, step: { kind: 'answered', outcome: e.had ? 'right' : 'wrong' } } : s;
  }
}

/** What can be tapped in a step (closing the quiz always can). `next` moves on to the next question. */
export type Action = 'choose' | 'hint' | 'show' | 'finish' | 'grade' | 'next';
export function actions(q: Question, s: QState): Action[] {
  switch (s.step.kind) {
    case 'asking':
      return q.kind === 'recite' ? (s.self ? ['hint', 'show'] : ['show']) : ['choose', 'show'];
    case 'listening':
      return ['hint', 'show'];
    case 'revealing':
      return ['finish'];
    case 'checking':
      return ['grade'];
    case 'answered':
      return ['next'];
  }
}

// ---------------------------------------------------------------- the score

export type Tally = { right: number; best: number; streak: number; missed: number[] };

/** The score after each question: right first time, the run of them, and those to review. */
export function tally(outcomes: Outcome[]): Tally {
  let right = 0, streak = 0, best = 0;
  const missed: number[] = [];
  outcomes.forEach((o, i) => {
    if (o === 'right') {
      right++;
      best = Math.max(best, ++streak);
    } else {
      streak = 0;
      missed.push(i);
    }
  });
  return { right, best, streak, missed };
}

/** The end screen's line, by how it went. */
export function verdict(right: number, total: number): string {
  if (!total) return '';
  if (right === total) return 'Every one, masha Allah';
  if (right / total >= 0.8) return 'Well remembered';
  if (right / total >= 0.5) return 'Getting there';
  return 'Worth another go';
}

/** The word under the question, as it goes: "3 in a row" from three. */
export const streakLabel = (streak: number) => (streak >= 3 ? `${streak} in a row` : '');

// ---------------------------------------------------------------- writing the answer in

/** How long each word takes to be written in when the sheikh can't be heard (muted, offline). */
export const WRITE_MS = 340;
/** With the sheikh: how long the words wait for his voice before they're written in anyway, and how
 *  long a pause in it is waited out. */
export const VOICE_GRACE_MS = 2600;
export const VOICE_PAUSE_MS = 1600;

/** How many words of the answer show: as far as the sheikh has said, or the words' own clock has
 *  got (it moves only while his voice isn't moving them on), never more than there are. */
export const written = (total: number, voiced: number, clock: number) => Math.min(total, Math.max(voiced, clock));

/** One tick of the words' own clock: whether it moves a word on now. */
export function clockMoves(o: { now: number; lastVoiceAt: number | null; muted: boolean }): boolean {
  if (o.muted) return true;
  if (o.lastVoiceAt == null) return o.now >= VOICE_GRACE_MS;
  return o.now - o.lastVoiceAt >= VOICE_PAUSE_MS;
}
