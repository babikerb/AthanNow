// The range tests taken, kept on the phone: each range's last and best score, and the days tested
// (for the streak). The pure parts are in rangeTest.ts.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { EMPTY_BOOK, rangeKey, withTest, type TestBook } from './rangeTest';
import type { TestRange } from './ranges';

const KEY = 'athannow_test_book.v1';

let cache: TestBook | null = null;

export async function loadBook(): Promise<TestBook> {
  if (cache) return cache;
  const raw = await AsyncStorage.getItem(KEY).catch(() => null);
  try {
    const got = raw ? (JSON.parse(raw) as TestBook) : EMPTY_BOOK;
    cache = { ranges: got.ranges ?? {}, days: got.days ?? [] };
  } catch {
    cache = EMPTY_BOOK;
  }
  return cache;
}

/** A whole test of a range taken: kept, and the book as it is now. */
export async function recordTest(range: TestRange, clean: number, total: number, now = Date.now()): Promise<TestBook> {
  const next = withTest(await loadBook(), rangeKey(range), clean, total, now);
  cache = next;
  await AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
  return next;
}

/** The ranges tested, most recent first, as ranges again (the key names their surahs, juz and pages). */
export function recentRanges(book: TestBook, count: number): TestRange[] {
  return Object.entries(book.ranges)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, count)
    .map(([key]) => rangeOfKey(key))
    .filter((r): r is TestRange => !!r);
}

function rangeOfKey(key: string): TestRange | null {
  const m = /^s([\d,]*)\|j([\d,]*)\|p([\d,]*)$/.exec(key);
  if (!m) return null;
  const list = (s: string) => (s ? s.split(',').map(Number).filter((n) => n > 0) : []);
  const r = { surahs: list(m[1]), juz: list(m[2]), pages: list(m[3]) };
  return r.surahs.length || r.juz.length || r.pages.length ? r : null;
}
