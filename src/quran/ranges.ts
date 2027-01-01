// A range to be tested on: any mix of surahs, juz and pages, as one set of ayahs. How many rounds it
// gets, where each round starts (more often where the reciter has slipped before), and the ranges
// kept to test again. Pure but for the saved ranges, which live on the phone.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getSurah, SURAHS } from '../data/surahs';
import { JUZ_START, juzForPage } from '../utils/mushaf';
import type { Recitation } from '../recitation/follow/history';

export type RangeKind = 'surah' | 'juz' | 'page';

export interface TestRange {
  surahs: number[];
  juz: number[];
  pages: number[];
}

export interface SavedRange extends TestRange {
  id: string;
  name: string;
}

export interface AyahRef {
  surah: number;
  ayah: number;
}

export const EMPTY_RANGE: TestRange = { surahs: [], juz: [], pages: [] };
export const TOTAL_PAGES = 604;

// [surah, ayah, word] where each page starts.
const STARTS: [number, number, number][] = require('../data/mushafIndex.json').pageStarts;

/** Every ayah in order, and where each surah's first one is in that order. */
const FIRST: number[] = [];
let TOTAL = 0;
for (const s of SURAHS) {
  FIRST[s.id] = TOTAL;
  TOTAL += s.totalVerses;
}
const indexOf = (surah: number, ayah: number) => FIRST[surah] + ayah - 1;
function refOf(i: number): AyahRef {
  let s = 114;
  while (s > 1 && FIRST[s] > i) s--;
  return { surah: s, ayah: i - FIRST[s] + 1 };
}

/** The ayahs whose first word is on page p (none for a page that is all one ayah's middle). */
function pageAyahs(p: number): [number, number] {
  const [s, a, w] = STARTS[p - 1];
  const from = indexOf(s, a) + (w > 1 ? 1 : 0);
  const to = p < TOTAL_PAGES ? indexOf(STARTS[p][0], STARTS[p][1]) - 1 + (STARTS[p][2] > 1 ? 1 : 0) : TOTAL - 1;
  return [from, Math.max(from - 1, to)];
}

/** The page an ayah starts on. */
export function pageOf(i: number): number {
  let lo = 1, hi = TOTAL_PAGES;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    const [s, a] = STARTS[mid - 1];
    if (indexOf(s, a) <= i) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** The page an ayah starts on. */
export const pageOfAyah = (surah: number, ayah: number): number => pageOf(indexOf(surah, ayah));

/** The juz an ayah is in. */
export const juzOf = (surah: number, ayah: number): number => juzForPage(pageOf(indexOf(surah, ayah)));

export const juzPages = (j: number): [number, number] => [JUZ_START[j - 1], j < 30 ? JUZ_START[j] - 1 : TOTAL_PAGES];

/** The range's ayahs, in order, as indices into the whole Quran. */
export function ayahsOf(r: TestRange): number[] {
  const set = new Set<number>();
  const addPage = (p: number) => {
    const [from, to] = pageAyahs(p);
    for (let i = from; i <= to; i++) set.add(i);
  };
  for (const s of r.surahs) for (let a = 1; a <= (getSurah(s)?.totalVerses ?? 0); a++) set.add(indexOf(s, a));
  for (const j of r.juz) {
    const [a, b] = juzPages(j);
    for (let p = a; p <= b; p++) addPage(p);
  }
  for (const p of r.pages) addPage(p);
  return [...set].sort((a, b) => a - b);
}

export const isEmpty = (r: TestRange) => !r.surahs.length && !r.juz.length && !r.pages.length;

export const fieldOf = (k: RangeKind): keyof TestRange => (k === 'surah' ? 'surahs' : k === 'juz' ? 'juz' : 'pages');
export const countOf = (k: RangeKind) => (k === 'surah' ? 114 : k === 'juz' ? 30 : TOTAL_PAGES);

/** One run of a range: surahs, juz or pages, from one to another. */
export interface RangePart {
  kind: RangeKind;
  from: number;
  to: number;
}

/** "An-Naba", "An-Naba to An-Nas", "Juz 30", "Pages 582 to 590". */
export function partLabel(p: RangePart): string {
  const one = (n: number) => (p.kind === 'surah' ? getSurah(n)?.transliteration ?? `Surah ${n}` : p.kind === 'juz' ? `Juz ${n}` : `Page ${n}`);
  if (p.from === p.to) return one(p.from);
  if (p.kind === 'page') return `Pages ${p.from} to ${p.to}`;
  if (p.kind === 'juz') return `Juz ${p.from} to ${p.to}`;
  return `${one(p.from)} to ${one(p.to)}`;
}

/** The range as runs, each of surahs, juz or pages next to each other. */
export function partsOf(r: TestRange): RangePart[] {
  const out: RangePart[] = [];
  for (const kind of ['surah', 'juz', 'page'] as RangeKind[]) {
    const list = [...r[fieldOf(kind)]].sort((a, b) => a - b);
    for (const n of list) {
      const last = out[out.length - 1];
      if (last && last.kind === kind && last.to === n - 1) last.to = n;
      else out.push({ kind, from: n, to: n });
    }
  }
  return out;
}

export function withPart(r: TestRange, p: RangePart): TestRange {
  const f = fieldOf(p.kind);
  const set = new Set(r[f]);
  for (let n = p.from; n <= p.to; n++) set.add(n);
  return { ...r, [f]: [...set].sort((a, b) => a - b) };
}

export function withoutPart(r: TestRange, p: RangePart): TestRange {
  const f = fieldOf(p.kind);
  return { ...r, [f]: r[f].filter((n) => n < p.from || n > p.to) };
}

/** Rounds by the size of the range: two a page, at least 3 and at most 20, never more than its ayahs. */
export function roundsFor(r: TestRange): number {
  const ayahs = ayahsOf(r);
  if (!ayahs.length) return 0;
  const pages = new Set(ayahs.map(pageOf)).size;
  return Math.min(ayahs.length, Math.max(3, Math.min(20, pages * 2)));
}

/** "Al-Mulk, An-Naba", "Juz 30", "Page 582", "Al-Mulk and 3 more". */
export function rangeLabel(r: TestRange): string {
  const parts = partsOf(r).map(partLabel);
  if (parts.length <= 2) return parts.join(', ');
  return `${parts[0]} and ${parts.length - 1} more`;
}

/**
 * Where each round starts, as a teacher would choose: spread over the whole range (it's cut into as
 * many stretches as rounds, one start from each, so no part is left out and none is asked twice), in
 * each stretch a little more often where the reciter has slipped before (gently), never on a
 * surah's last ayah (nothing would follow its first words), and asked in no set order.
 */
export function pickRounds(r: TestRange, count: number, history: Recitation[] = []): AyahRef[] {
  const ayahs = ayahsOf(r);
  if (!ayahs.length || count <= 0) return [];
  // Slips weigh more the more recent the recitation (history is newest first): a slip from today
  // counts fully, one from long ago barely.
  const weak = new Map<number, number>();
  history.forEach((rec, n) => {
    const fade = 1 / (1 + n / 5);
    for (const sl of rec.slips) weak.set(indexOf(sl.surah, sl.ayah), (weak.get(indexOf(sl.surah, sl.ayah)) ?? 0) + fade);
  });
  const lastOfSurah = (i: number) => {
    const { surah, ayah } = refOf(i);
    return ayah >= (getSurah(surah)?.totalVerses ?? 0);
  };
  // A surah's last ayah only where the range is nothing but last ayahs.
  const startable = ayahs.filter((i) => !lastOfSurah(i));
  const pool = startable.length ? startable : ayahs;
  // Only a nudge: a place slipped before comes up at most half as often again, never so much that the
  // test keeps returning to it.
  const weight = (i: number) => 1 + Math.min(0.5, (weak.get(i) ?? 0) * 0.25);
  const take = (from: number[]) => {
    let k = Math.random() * from.reduce((n, i) => n + weight(i), 0);
    for (const i of from) if ((k -= weight(i)) <= 0) return i;
    return from[from.length - 1];
  };
  const stretches = Math.min(count, pool.length);
  const chosen: number[] = [];
  for (let k = 0; k < stretches; k++) {
    const part = pool.slice(Math.floor((k * pool.length) / stretches), Math.floor(((k + 1) * pool.length) / stretches));
    // Not next to a start already chosen (the stretches' edges meet).
    const free = part.filter((i) => !chosen.some((c) => Math.abs(c - i) <= 1));
    const from = free.length ? free : part;
    if (from.length) chosen.push(take(from));
  }
  // In no set order: the reciter can't tell what comes next from where the last one was.
  for (let i = chosen.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [chosen[i], chosen[j]] = [chosen[j], chosen[i]];
  }
  return chosen.map(refOf);
}

/** Whether this ayah is in the range. */
export function inRange(r: TestRange, at: AyahRef): boolean {
  return ayahsOf(r).includes(indexOf(at.surah, at.ayah));
}

/** The ayah after this one in the range, if it is in the range. */
export function nextInRange(r: TestRange, at: AyahRef): AyahRef | null {
  const i = indexOf(at.surah, at.ayah) + 1;
  return i < TOTAL && ayahsOf(r).includes(i) ? refOf(i) : null;
}

// Saved ranges, and the last one tested.
const SAVED_KEY = 'athannow_test_ranges';
const LAST_KEY = 'athannow_test_last';

export async function loadSaved(): Promise<SavedRange[]> {
  try {
    const raw = await AsyncStorage.getItem(SAVED_KEY);
    return raw ? (JSON.parse(raw) as SavedRange[]) : [];
  } catch {
    return [];
  }
}

export async function storeSaved(list: SavedRange[]): Promise<void> {
  await AsyncStorage.setItem(SAVED_KEY, JSON.stringify(list)).catch(() => {});
}

/** The last range chosen to be tested, if there is one. */
export async function loadLast(): Promise<TestRange | null> {
  try {
    const raw = await AsyncStorage.getItem(LAST_KEY);
    if (raw) {
      const r = JSON.parse(raw) as TestRange;
      if (r && Array.isArray(r.surahs) && Array.isArray(r.juz) && Array.isArray(r.pages) && !isEmpty(r)) return r;
    }
  } catch {}
  return null;
}

export async function storeLast(r: TestRange): Promise<void> {
  await AsyncStorage.setItem(LAST_KEY, JSON.stringify(r)).catch(() => {});
}

/** The surah a page opens in. */
export const surahOfPage = (p: number): number => STARTS[Math.min(TOTAL_PAGES, Math.max(1, p)) - 1][0];

/** The surah a juz opens in. */
export const surahOfJuz = (j: number): number => surahOfPage(juzPages(j)[0]);

/** How many ayahs the range holds. */
export const ayahCount = (r: TestRange): number => ayahsOf(r).length;
