/**
 * A surah's words for following along, from quran.com (the same source the reader's word data comes
 * from): each word's ayah, place, skeleton and plain spelling. Kept on the device after the first time.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { expectedFromQuranCom } from './session';
import type { ExpectedWord } from './tracker';

// v2 keeps each word as printed too; v1 (without it) is still used where there's no connection.
const KEY = 'athannow.follow.words.v2.';
const OLD_KEY = 'athannow.follow.words.v1.';
const memory = new Map<number, ExpectedWord[]>();

async function getJson(url: string, ms = 15000): Promise<any> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function surahWords(surah: number): Promise<ExpectedWord[]> {
  const known = memory.get(surah);
  if (known) return known;
  const saved = await AsyncStorage.getItem(KEY + surah).catch(() => null);
  if (saved) {
    const words = JSON.parse(saved) as ExpectedWord[];
    memory.set(surah, words);
    return words;
  }
  const verses: any[] = [];
  try {
    for (let page = 1, pages = 1; page <= pages; page++) {
      const d = await getJson(
        `https://api.quran.com/api/v4/verses/by_chapter/${surah}?words=true&word_fields=text_uthmani,text_imlaei&per_page=50&page=${page}`,
      );
      verses.push(...d.verses);
      pages = d.pagination?.total_pages ?? 1;
    }
  } catch (e) {
    const old = await AsyncStorage.getItem(OLD_KEY + surah).catch(() => null);
    if (!old) throw e;
    const words = JSON.parse(old) as ExpectedWord[];
    memory.set(surah, words);
    return words;
  }
  const words = expectedFromQuranCom(verses);
  if (!words.length) throw new Error('No words');
  memory.set(surah, words);
  AsyncStorage.setItem(KEY + surah, JSON.stringify(words)).catch(() => {});
  return words;
}
