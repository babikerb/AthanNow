/**
 * The follower's plumbing that doesn't touch the microphone: hearings handled one at a time as they
 * arrive from the native listening loop, progress set only when it changes (so the page redraws only
 * for a word reached or a mark), and what a microphone that stopped on its own says. Pure, so the Node
 * tests run it.
 */
import type { LetterSlip, Status } from './tracker';

/** Where following is, as the screen draws it. */
export type Progress = {
  status: Status[];
  cursor: number;
  lead: number;
  /** The word to show. */
  at: number;
  begun?: number;
  letters?: Map<number, LetterSlip>;
  vowels?: Map<number, string>;
};

/** What the microphone stopping on its own says, in the reader and in a test. */
export const MIC_STOPPED = 'Mic stopped. Tap to try again';

function sameMap<K, V>(a: Map<K, V> | undefined, b: Map<K, V> | undefined): boolean {
  const x = a?.size ?? 0;
  const y = b?.size ?? 0;
  if (x !== y) return false;
  if (!x || !a || !b) return true;
  for (const [k, v] of a) {
    if (!b.has(k)) return false;
    const w = b.get(k);
    if (w !== v && JSON.stringify(w) !== JSON.stringify(v)) return false;
  }
  return true;
}

/** Whether `next` (read straight from the tracker, its arrays live) says nothing `prev` doesn't. */
export function sameProgress(prev: Progress | null, next: Progress): boolean {
  if (!prev) return false;
  if (prev.cursor !== next.cursor || prev.lead !== next.lead || prev.at !== next.at || (prev.begun ?? -1) !== (next.begun ?? -1)) return false;
  if (prev.status.length !== next.status.length) return false;
  for (let i = 0; i < next.status.length; i++) if (prev.status[i] !== next.status[i]) return false;
  return sameMap(prev.letters, next.letters) && sameMap(prev.vowels, next.vowels);
}

/**
 * The progress to set: `prev` itself when nothing changed (React then skips the render), else a copy
 * of `next` (the tracker's arrays and maps go on changing under it).
 */
export function nextProgress(prev: Progress | null, next: Progress): Progress {
  if (prev && sameProgress(prev, next)) return prev;
  return {
    ...next,
    status: next.status.slice(),
    letters: next.letters ? new Map(next.letters) : undefined,
    vowels: next.vowels ? new Map(next.vowels) : undefined,
  };
}

/** Slips, not words: marks next to each other are one. */
export function slipCount(st: Status[]): number {
  let n = 0;
  for (let i = 0; i < st.length; i++) {
    const slip = st[i] === 'missed' || st[i] === 'wrong';
    const before = i > 0 && (st[i - 1] === 'missed' || st[i - 1] === 'wrong');
    if (slip && !before) n++;
  }
  return n;
}

/**
 * Events handled one at a time, in the order they came. A handler still busy when more arrive lets
 * them wait; past `max` waiting, the oldest go (a burst after a stall never builds up a backlog the
 * screen has to work through). Nothing after close() is handled.
 */
export function serialHandler<E>(handle: (e: E) => Promise<void> | void, max = 4) {
  const waiting: E[] = [];
  let busy = false;
  let closed = false;
  let idle: Promise<void> = Promise.resolve();
  let settle: (() => void) | null = null;
  const run = async () => {
    busy = true;
    while (waiting.length && !closed) {
      const e = waiting.shift() as E;
      try {
        await handle(e);
      } catch {
        // one hearing gone wrong never stops the next
      }
    }
    busy = false;
    settle?.();
    settle = null;
  };
  return {
    push(e: E) {
      if (closed) return;
      waiting.push(e);
      while (waiting.length > max) waiting.shift();
      if (!busy) {
        idle = new Promise<void>((r) => (settle = r));
        void run();
      }
    },
    /** Settles once everything waiting has been handled. */
    idle: () => (busy ? idle : Promise.resolve()),
    close() {
      closed = true;
      waiting.length = 0;
    },
    get closed() {
      return closed;
    },
  };
}

/** A promise, or `fallback` once `ms` has gone by without it settling (or when it fails). */
export const timeout = <T,>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
  Promise.race([p.catch(() => fallback), new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);

/** A promise, or an error once `ms` has gone by without it settling. */
export const orFail = <T,>(p: Promise<T>, ms: number, message = "The microphone didn't start"): Promise<T> =>
  Promise.race([p, new Promise<T>((_, no) => setTimeout(() => no(new Error(message)), ms))]);

/**
 * A watchdog for the listening loop: `bark` once nothing has come for `ms` (no hearing, not even a
 * quiet one). `pet` on each event; `stop` when listening ends.
 */
export function watchdog(ms: number, bark: () => void, now: () => number = Date.now, every = Math.min(1000, ms)) {
  let last = now();
  let done = false;
  const id = setInterval(() => {
    if (done) return;
    if (now() - last >= ms) {
      done = true;
      clearInterval(id);
      bark();
    }
  }, every);
  return {
    pet() {
      last = now();
    },
    stop() {
      done = true;
      clearInterval(id);
    },
  };
}
