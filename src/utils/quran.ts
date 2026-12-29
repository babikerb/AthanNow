import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Verse data comes from the quran-json CDN (jsDelivr) which serves Uthmani
 * Arabic text with no auth required. Chapters are cached on-device after first
 * fetch so reading works offline thereafter.
 */

export interface Verse {
  id: number; // ayah number within the surah
  text: string; // Uthmani Arabic
  transliteration: string;
}

const CDN = (chapterId: number) =>
  `https://cdn.jsdelivr.net/npm/quran-json@3.1.2/dist/chapters/${chapterId}.json`;

const cacheKey = (chapterId: number) => `athannow.quran.chapter.${chapterId}.v1`;
const memory = new Map<number, Verse[]>();

export async function fetchChapterVerses(chapterId: number): Promise<Verse[]> {
  if (memory.has(chapterId)) return memory.get(chapterId)!;

  // Try on-device cache first.
  try {
    const cached = await AsyncStorage.getItem(cacheKey(chapterId));
    if (cached) {
      const verses: Verse[] = JSON.parse(cached);
      memory.set(chapterId, verses);
      return verses;
    }
  } catch {
    // ignore cache read errors
  }

  const res = await fetch(CDN(chapterId));
  if (!res.ok) throw new Error(`Failed to load surah ${chapterId}`);
  const json = (await res.json()) as { verses: Verse[] };
  const verses = json.verses;

  memory.set(chapterId, verses);
  AsyncStorage.setItem(cacheKey(chapterId), JSON.stringify(verses)).catch(() => {});
  return verses;
}

/**
 * Word lookup for the mushaf: `verseKey` -> array of words (split from the full
 * Uthmani text, which includes waqf marks). Lets the qcf4 page layout render the
 * richer quran-json orthography. Cached via fetchChapterVerses.
 */
const wordMapMemory = new Map<number, Record<string, string[]>>();

export async function fetchChapterWordMap(chapterId: number): Promise<Record<string, string[]>> {
  if (wordMapMemory.has(chapterId)) return wordMapMemory.get(chapterId)!;
  const verses = await fetchChapterVerses(chapterId);
  const map: Record<string, string[]> = {};
  for (const v of verses) {
    map[`${chapterId}:${v.id}`] = v.text.trim().split(/\s+/);
  }
  wordMapMemory.set(chapterId, map);
  return map;
}

/* ------------------------------------------------------------------ *
 * Full-text Arabic ayah search.
 * Loads the whole mushaf once (same quran-json CDN, ~1.5 MB, cached), builds a
 * diacritic-normalized index, and matches typed Arabic against it.
 * ------------------------------------------------------------------ */

export interface AyahHit {
  surahId: number;
  ayah: number;
  key: string;
  text: string;
  surahName: string;
  translation?: string;
}

// `quran_en.json` (not the plain `quran.json`), same Uthmani Arabic text, plus
// an English `translation` field per verse, needed for the word/meaning search.
const ALL_CDN = 'https://cdn.jsdelivr.net/npm/quran-json@3.1.2/dist/quran_en.json';
const ALL_KEY = 'athannow.quran.all.v2';

interface IndexedAyah extends AyahHit {
  norm: string;
  normEn: string;
}
let ayahIndex: IndexedAyah[] | null = null;
let indexPromise: Promise<IndexedAyah[]> | null = null;

// Strip harakat, Quranic annotation signs, superscript alef and tatweel, and fold
// alef/ya/ta-marbuta variants so the user can type plain Arabic without marks.
export function normalizeArabic(s: string): string {
  return s
    .replace(/[ؐ-ًؚ-ٰٟۖ-ۜ۟-۪ۨ-ۭـ]/g, '')
    .replace(/[آأإٱ]/g, 'ا')
    .replace(/[ىی]/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

async function buildIndex(): Promise<IndexedAyah[]> {
  if (ayahIndex) return ayahIndex;
  if (indexPromise) return indexPromise;
  indexPromise = (async () => {
    let chapters: any[] | null = null;
    try {
      const cached = await AsyncStorage.getItem(ALL_KEY);
      if (cached) chapters = JSON.parse(cached);
    } catch {
      // ignore
    }
    if (!chapters) {
      const res = await fetch(ALL_CDN);
      if (!res.ok) throw new Error('Failed to load Quran corpus');
      chapters = (await res.json()) as any[];
      AsyncStorage.setItem(ALL_KEY, JSON.stringify(chapters)).catch(() => {});
    }
    const out: IndexedAyah[] = [];
    for (const ch of chapters) {
      for (const v of ch.verses) {
        out.push({
          surahId: ch.id,
          ayah: v.id,
          key: `${ch.id}:${v.id}`,
          text: v.text,
          surahName: ch.transliteration,
          translation: v.translation,
          norm: normalizeArabic(v.text),
          normEn: (v.translation ?? '').toLowerCase(),
        });
      }
    }
    ayahIndex = out;
    return out;
  })();
  return indexPromise;
}

/** The whole mushaf's ayahs in order, Uthmani text (loaded once, as for search). */
export async function allAyahs(): Promise<AyahHit[]> {
  return buildIndex();
}

/** Loads the search corpus ahead of the first search (from the cache, or once from the network). */
export function warmSearchIndex(): void {
  buildIndex().catch(() => {});
}

/**
 * Ayahs whose Arabic holds every word typed (marks and letter forms folded away). Ranked: the
 * phrase as typed, then whole words, then word parts; in the Quran's order within each. At most `limit`.
 */
export async function searchAyat(query: string, limit = 300): Promise<AyahHit[]> {
  const q = normalizeArabic(query);
  if (q.length < 2) return [];
  const words = q.split(' ').filter(Boolean);
  const index = await buildIndex();
  const scored: { hit: AyahHit; score: number; order: number }[] = [];
  index.forEach((a, order) => {
    if (!words.every((w) => a.norm.includes(w))) return;
    const tokens = a.norm.split(' ');
    const whole = words.filter((w) => tokens.includes(w)).length;
    const score = (a.norm.includes(q) ? 100 : 0) + whole;
    scored.push({ hit: { surahId: a.surahId, ayah: a.ayah, key: a.key, text: a.text, surahName: a.surahName, translation: a.translation }, score, order });
  });
  scored.sort((x, y) => y.score - x.score || x.order - y.order);
  return scored.slice(0, limit).map((s) => s.hit);
}

/** English word/meaning search over each ayah's translation text. */
export async function searchTranslation(query: string): Promise<AyahHit[]> {
  const q = query.trim().toLowerCase();
  if (q.length < 3) return [];
  const index = await buildIndex();
  const hits: AyahHit[] = [];
  for (const a of index) {
    if (a.normEn.includes(q)) hits.push({ surahId: a.surahId, ayah: a.ayah, key: a.key, text: a.text, surahName: a.surahName, translation: a.translation });
  }
  return hits;
}

/** Eastern-Arabic numeral rendering for ayah-end markers. */
export function toArabicNumber(n: number): string {
  const map = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  return String(n)
    .split('')
    .map((d) => map[Number(d)] ?? d)
    .join('');
}

/**
 * Ayahs whose meaning has every word of the query, as whole words (or word beginnings: "merc"
 * finds "mercy" and "merciful"). Ranked by how many query words match whole, then by order in the
 * Quran. At most `limit`.
 */
export async function searchMeaning(query: string, limit = 300): Promise<AyahHit[]> {
  const words = query.toLowerCase().replace(/[^a-z' ]/g, ' ').split(/\s+/).filter((w) => w.length >= 2);
  if (!words.length || words.join('').length < 3) return [];
  const index = await buildIndex();
  const starts = words.map((w) => new RegExp(`\\b${w.replace(/'/g, "'?")}`));
  const whole = words.map((w) => new RegExp(`\\b${w.replace(/'/g, "'?")}\\b`));
  const scored: { hit: AyahHit; score: number; order: number }[] = [];
  index.forEach((a, order) => {
    if (!starts.every((r) => r.test(a.normEn))) return;
    const score = whole.reduce((n, r) => n + (r.test(a.normEn) ? 1 : 0), 0);
    scored.push({ hit: { surahId: a.surahId, ayah: a.ayah, key: a.key, text: a.text, surahName: a.surahName, translation: a.translation }, score, order });
  });
  scored.sort((x, y) => y.score - x.score || x.order - y.order);
  return scored.slice(0, limit).map((s) => s.hit);
}
