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

/** Rounds by the size of the range: two a page, at least 3 and at most 20, never more than its ayahs. */
export function roundsFor(r: TestRange): number {
  const ayahs = ayahsOf(r);
  if (!ayahs.length) return 0;
  const pages = new Set(ayahs.map(pageOf)).size;
  return Math.min(ayahs.length, Math.max(3, Math.min(20, pages * 2)));
}

/** "Al-Mulk, An-Naba", "Juz 30", "Page 582", "Al-Mulk and 3 more". */
export function rangeLabel(r: TestRange): string {
  const parts = [
    ...r.surahs.map((s) => getSurah(s)?.transliteration ?? `Surah ${s}`),
    ...r.juz.map((j) => `Juz ${j}`),
    ...(r.pages.length > 1 ? [`${r.pages.length} pages`] : r.pages.map((p) => `Page ${p}`)),
  ];
  if (parts.length <= 2) return parts.join(', ');
  return `${parts[0]} and ${parts.length - 1} more`;
}

/**
 * Where each round starts: ayahs of the range at random, none twice and none right after another
 * round's, each as likely again for every recitation that slipped in it before. A round recites from
 * its ayah on: that ayah, and the next too when the first is short, so there is something to recite.
 */
export function pickRounds(r: TestRange, count: number, history: Recitation[] = []): AyahRef[] {
  const ayahs = ayahsOf(r);
  const weak = new Map<number, number>();
  for (const rec of history) for (const s of rec.slips) weak.set(indexOf(s.surah, s.ayah), (weak.get(indexOf(s.surah, s.ayah)) ?? 0) + 1);
  const pool = ayahs.map((i) => ({ i, w: 1 + Math.min(4, weak.get(i) ?? 0) }));
  const chosen: number[] = [];
  while (chosen.length < count && pool.length) {
    const free = pool.filter((x) => !chosen.some((c) => Math.abs(c - x.i) <= 1));
    const from = free.length ? free : pool;
    let k = Math.random() * from.reduce((n, x) => n + x.w, 0);
    let pick = from[0];
    for (const x of from) if ((k -= x.w) <= 0) { pick = x; break; }
    chosen.push(pick.i);
    pool.splice(pool.indexOf(pick), 1);
  }
  return chosen.map(refOf);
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

/** The last range tested, else the last pages of Juz 30 (Az-Zalzalah to An-Nas), as Tarteel starts. */
export async function loadLast(): Promise<TestRange> {
  try {
    const raw = await AsyncStorage.getItem(LAST_KEY);
    if (raw) return JSON.parse(raw) as TestRange;
  } catch {}
  return { surahs: Array.from({ length: 16 }, (_, i) => 99 + i), juz: [], pages: [] };
}

export async function storeLast(r: TestRange): Promise<void> {
  await AsyncStorage.setItem(LAST_KEY, JSON.stringify(r)).catch(() => {});
}
