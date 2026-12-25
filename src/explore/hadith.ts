/**
 * Hadiths for Explore, from HadeethEnc.com (the IslamHouse team's encyclopedia of translated and
 * explained hadiths, free to use with its source credited and its text unchanged). The list of those
 * that teach manners, belief and the Quran is fetched once a week; each hadith when it's near the
 * screen. Both are kept on the phone.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Hadith, Topic } from './cards';

const API = 'https://hadeethenc.com/api/v1';
const LIST = 'athannow.explore.hadith.list.v2';
const ONE = 'athannow.explore.hadith.v1.';
const WEEK = 7 * 86_400_000;
const PER_PAGE = 100;
/** At most this many pages of a category (100 each). */
const MAX_PAGES = 12;

/** HadeethEnc's own categories, and what they speak to. */
const CATEGORIES: { id: number; topics: Topic[] }[] = [
  { id: 5, topics: ['hadith', 'character'] },
  { id: 3, topics: ['hadith', 'faith'] },
  { id: 1, topics: ['hadith', 'quran'] },
];

export type HadithEntry = { id: string; topics: Topic[]; title?: string };

async function getJson<T>(url: string, ms = 12000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`hadith ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

/** The hadiths to choose from: kept from the last week, else fetched (none if offline the first time). */
export async function hadithList(): Promise<HadithEntry[]> {
  let kept: { at: number; list: HadithEntry[] } | null = null;
  try {
    const raw = await AsyncStorage.getItem(LIST);
    if (raw) kept = JSON.parse(raw);
  } catch {
    // fetch it
  }
  if (kept && Date.now() - kept.at < WEEK && kept.list.length) return kept.list;
  try {
    // Every page of each category: the first says how many there are.
    const lists = await Promise.all(
      CATEGORIES.map(async (c) => {
        const url = (n: number) => `${API}/hadeeths/list/?language=en&category_id=${c.id}&page=${n}&per_page=${PER_PAGE}`;
        type Page = { data: { id: string; title?: string }[]; meta?: { last_page?: number } };
        const first = await getJson<Page>(url(1));
        const last = Math.min(MAX_PAGES, Number(first.meta?.last_page ?? 1));
        const rest = await Promise.all(Array.from({ length: Math.max(0, last - 1) }, (_, i) => getJson<Page>(url(i + 2)).catch(() => ({ data: [] }) as Page)));
        return [first, ...rest].flatMap((p) => p.data.map((h) => ({ id: String(h.id), topics: c.topics, title: h.title })));
      }),
    );
    // A hadith in two categories once, with the first's topics.
    const seen = new Set<string>();
    const list = lists.flat().filter((h) => !seen.has(h.id) && !!seen.add(h.id));
    if (list.length) AsyncStorage.setItem(LIST, JSON.stringify({ at: Date.now(), list })).catch(() => {});
    return list.length ? list : kept?.list ?? [];
  } catch {
    return kept?.list ?? [];
  }
}

const memory = new Map<string, Hadith>();

/** HadeethEnc writes its lessons as a list in a string (Python's repr of one). */
function points(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  const s = String(raw ?? '').trim();
  if (!s.startsWith('[')) return s ? [s] : [];
  return s
    .slice(1, -1)
    .split(/',\s*'|",\s*"|',\s*"|",\s*'/)
    .map((x) => x.replace(/^['"]|['"]$/g, '').replace(/\\r|\\n/g, ' ').replace(/\\'/g, "'").trim())
    .filter(Boolean);
}

export async function loadHadith(id: string): Promise<Hadith> {
  const hit = memory.get(id);
  if (hit) return hit;
  try {
    const raw = await AsyncStorage.getItem(ONE + id);
    if (raw) {
      const h = JSON.parse(raw) as Hadith;
      memory.set(id, h);
      return h;
    }
  } catch {
    // fetch it
  }
  const d = await getJson<Record<string, unknown>>(`${API}/hadeeths/one/?language=en&id=${encodeURIComponent(id)}`);
  const h: Hadith = {
    id,
    text: String(d.hadeeth ?? '').trim(),
    arabic: String(d.hadeeth_ar ?? '').trim(),
    source: String(d.attribution ?? '').trim(),
    grade: String(d.grade ?? '').trim(),
    explanation: String(d.explanation ?? '').trim(),
    lessons: points(d.hints),
  };
  if (!h.text) throw new Error('hadith empty');
  memory.set(id, h);
  AsyncStorage.setItem(ONE + id, JSON.stringify(h)).catch(() => {});
  return h;
}
