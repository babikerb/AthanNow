/**
 * The rest of IslamHouse's English videos, beyond the clips picked by hand (videos.json): their whole
 * list, fetched once a week and kept on the phone, so new uploads reach the feed without an update.
 * Free to use with IslamHouse and the speaker credited (its terms). Talks of any length: a long one
 * plays a part of itself in the feed, with the whole talk a tap away (VideoCard).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Topic, Video } from './cards';

const API = 'https://api3.islamhouse.com/v3/paV29H2gm56kvLPy/main/videos/en/en';
const KEY = 'athannow.explore.islamhouse.v1';
const WEEK = 7 * 86_400_000;
const PER_PAGE = 50;
/** Pages fetched at once. */
const AT_ONCE = 6;

/** Words in a title or its description, and the topic they point to. First match of each counts. */
const TOPIC_WORDS: [RegExp, Topic][] = [
  [/\b(qur'?an|surah|surat|ayah|verse|tafsir|recit)/i, 'quran'],
  [/\b(hadith|prophet|sunnah|messenger|seerah|companion)/i, 'hadith'],
  [/\b(faith|iman|tawheed|tawhid|creed|aqeedah|belief|allah)/i, 'faith'],
  [/\b(names of allah|asma)/i, 'names'],
  [/\b(du'?a|supplicat)/i, 'dua'],
  [/\b(prayer|salah|salat|wudu|ablution|mosque|masjid)/i, 'prayer'],
  [/\b(patien|trial|hardship|calamit|sabr)/i, 'patience'],
  [/\b(trust|tawakkul|reliance)/i, 'trust'],
  [/\b(death|grave|paradise|jannah|hell|hereafter|judgment|judgement|resurrection)/i, 'akhirah'],
  [/\b(manners|character|akhlaq|honest|kind|neighbou?r|anger|tongue|backbit)/i, 'character'],
  [/\b(parent|mother|father|marriage|wife|husband|children|family)/i, 'family'],
  [/\b(repent|tawbah|forgive|sin)/i, 'repentance'],
  [/\b(gratitude|thank|grateful|shukr)/i, 'gratitude'],
  [/\b(rizq|provision|wealth|money)/i, 'provision'],
  [/\b(charity|sadaqah|zakah|zakat)/i, 'charity'],
  [/\b(dhikr|remembrance|remember allah)/i, 'remembrance'],
  [/\b(ramadan|fasting|siyam|sawm|laylat|qadr|i'?tikaf)/i, 'ramadan'],
  [/\b(hajj|umrah|pilgrim|arafah|dhul hijjah|sacrifice|udhiyah)/i, 'hajj'],
  [/\b(muharram|ashura)/i, 'muharram'],
  [/\b(friday|jumu'?ah)/i, 'friday'],
  [/\b(night prayer|qiyam|tahajjud)/i, 'night'],
];
/** Not for the feed: songs, and what's meant for those who aren't Muslim yet (a different audience). */
const LEAVE_OUT = /\b(nasheed|anasheed|nashid|song|music|anthem|debate|christian|bible|jesus|convert|why i (became|embraced))/i;

type Item = {
  id: number;
  title: string;
  description?: string | null;
  image?: string | null;
  prepared_by?: { title: string | null; kind?: string }[];
  attachments?: { extension_type: string; url: string }[];
};

export function videoFromItem(it: Item): Video | null {
  const mp4 = it.attachments?.find((a) => a.extension_type === 'MP4');
  if (!mp4 || !it.title) return null;
  const words = `${it.title} ${it.description ?? ''}`;
  if (LEAVE_OUT.test(words)) return null;
  const topics = [...new Set(TOPIC_WORDS.filter(([re]) => re.test(words)).map(([, t]) => t))].slice(0, 3);
  // The speaker: its author first, else whoever else prepared it.
  const people = it.prepared_by ?? [];
  const by = (people.find((p) => p.kind === 'author' && p.title) ?? people.find((p) => p.title))?.title ?? null;
  return { id: it.id, title: it.title.trim(), by, url: mp4.url, image: it.image ?? null, topics: topics.length ? topics : ['reflection'], auto: true };
}

async function page(n: number): Promise<{ items: Video[]; pages: number }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(`${API}/${n}/${PER_PAGE}/json`, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`islamhouse ${res.status}`);
    const d = (await res.json()) as { data: Item[]; links?: { pages_number?: number } };
    return { items: d.data.map(videoFromItem).filter((v): v is Video => !!v), pages: Number(d.links?.pages_number ?? n) };
  } finally {
    clearTimeout(timer);
  }
}

/** IslamHouse's videos, kept from the last week, else fetched (what was kept, if offline). */
export async function islamhouseVideos(): Promise<Video[]> {
  let kept: { at: number; list: Video[] } | null = null;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) kept = JSON.parse(raw);
  } catch {
    // fetch it
  }
  if (kept && Date.now() - kept.at < WEEK && kept.list.length) return kept.list;
  try {
    const first = await page(1);
    const list = [...first.items];
    for (let n = 2; n <= first.pages; n += AT_ONCE) {
      const batch = await Promise.all(Array.from({ length: Math.min(AT_ONCE, first.pages - n + 1) }, (_, i) => page(n + i).catch(() => ({ items: [] as Video[], pages: 0 }))));
      for (const b of batch) list.push(...b.items);
    }
    if (list.length) AsyncStorage.setItem(KEY, JSON.stringify({ at: Date.now(), list })).catch(() => {});
    return list.length ? list : kept?.list ?? [];
  } catch {
    return kept?.list ?? [];
  }
}
