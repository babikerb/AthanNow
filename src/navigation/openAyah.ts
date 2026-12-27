/**
 * An ayah to open in the Quran tab's reader, asked for from elsewhere (the Ayah of the day on Home).
 * The Quran tab may not be mounted yet, so the request waits until it listens.
 */
type Request = { surah: number; ayah: number };

let pending: Request | null = null;
let listener: ((r: Request) => void) | null = null;

export function requestOpenAyah(surah: number, ayah: number) {
  if (listener) listener({ surah, ayah });
  else pending = { surah, ayah };
}

/** The reader listens while it's mounted; a request made before that is handed over at once. */
export function listenForOpenAyah(fn: (r: Request) => void): () => void {
  listener = fn;
  if (pending) {
    const r = pending;
    pending = null;
    fn(r);
  }
  return () => {
    if (listener === fn) listener = null;
  };
}

/** Where a search from the Search tab leads: a surah, an ayah ("2:255") or a page, opened in the Quran tab. */
export type QuranTarget = { surah: number } | { verse: string } | { page: number };
let targetPending: QuranTarget | null = null;
let targetListener: ((t: QuranTarget) => void) | null = null;

export function requestOpenInQuran(target: QuranTarget) {
  if (targetListener) targetListener(target);
  else targetPending = target;
}

export function listenForOpenInQuran(fn: (t: QuranTarget) => void): () => void {
  targetListener = fn;
  if (targetPending) {
    const t = targetPending;
    targetPending = null;
    fn(t);
  }
  return () => {
    if (targetListener === fn) targetListener = null;
  };
}

/** The goal, asked for from its reminder: opened over the Quran tab once it listens. */
let goalsPending = false;
let goalsListener: (() => void) | null = null;

export function requestOpenGoals() {
  if (goalsListener) goalsListener();
  else goalsPending = true;
}

export function listenForOpenGoals(fn: () => void): () => void {
  goalsListener = fn;
  if (goalsPending) {
    goalsPending = false;
    fn();
  }
  return () => {
    if (goalsListener === fn) goalsListener = null;
  };
}

/** A memory test, asked for from elsewhere (a recitation in Explore): opened in the Quran tab. */
type TestRequest = { surahs: number[]; juz: number[]; pages: number[] };
let testPending: TestRequest | null = null;
let testListener: ((r: TestRequest) => void) | null = null;

export function requestTest(range: TestRequest) {
  if (testListener) testListener(range);
  else testPending = range;
}

export function listenForTest(fn: (r: TestRequest) => void): () => void {
  testListener = fn;
  if (testPending) {
    const r = testPending;
    testPending = null;
    fn(r);
  }
  return () => {
    if (testListener === fn) testListener = null;
  };
}
