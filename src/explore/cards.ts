/**
 * What Explore shows, one card at a time: a short reminder video (IslamHouse), a few ayahs recited
 * (the app's own reciters and text), or a hadith (HadeethEnc). Every card has the topics it speaks to
 * and who it's by, which is what the feed learns from (see rank.ts).
 */
import videosJson from './videos.json';

export type Topic =
  | 'quran' | 'hadith' | 'faith' | 'names' | 'dua' | 'prayer' | 'patience' | 'trust' | 'akhirah'
  | 'character' | 'family' | 'repentance' | 'gratitude' | 'provision' | 'charity' | 'worship'
  | 'remembrance' | 'reflection' | 'protection' | 'night' | 'friday' | 'ramadan' | 'hajj' | 'muharram';

export type Video = {
  id: number;
  title: string;
  by: string | null;
  url: string;
  image: string | null;
  topics: Topic[];
  /** From IslamHouse's full list, fetched (not one of the clips picked by hand): ranked a little lower. */
  auto?: boolean;
};

export type Passage = { surah: number; from: number; to: number; topics: Topic[] };

export type Hadith = {
  id: string;
  /** The hadith as narrated, with who narrated it. */
  text: string;
  arabic: string;
  /** Who recorded it (Al-Bukhari, Muslim, "Agreed upon") and its grade. */
  source: string;
  grade: string;
  explanation: string;
  /** What it teaches, as points. */
  lessons: string[];
};

export type Card =
  | { kind: 'video'; id: string; topics: Topic[]; by: string; video: Video }
  | { kind: 'recitation'; id: string; topics: Topic[]; by: string; passage: Passage; reciter: string; slipped?: boolean }
  | { kind: 'hadith'; id: string; topics: Topic[]; by: string; hadithId: string; label?: string };

export type Kind = Card['kind'];

export const VIDEOS = videosJson as Video[];

/** Passages that stand on their own, a minute or two recited, with what they speak to. */
export const PASSAGES: Passage[] = [
  { surah: 1, from: 1, to: 7, topics: ['quran', 'dua'] },
  { surah: 2, from: 152, to: 157, topics: ['patience', 'remembrance'] },
  { surah: 2, from: 183, to: 185, topics: ['ramadan'] },
  { surah: 2, from: 186, to: 186, topics: ['dua', 'ramadan'] },
  { surah: 2, from: 197, to: 197, topics: ['hajj'] },
  { surah: 2, from: 201, to: 202, topics: ['dua'] },
  { surah: 2, from: 255, to: 255, topics: ['faith', 'protection'] },
  { surah: 2, from: 285, to: 286, topics: ['dua', 'faith', 'night'] },
  { surah: 3, from: 26, to: 27, topics: ['trust', 'names'] },
  { surah: 3, from: 133, to: 136, topics: ['repentance', 'character'] },
  { surah: 3, from: 190, to: 194, topics: ['night', 'dua', 'reflection'] },
  { surah: 3, from: 200, to: 200, topics: ['patience'] },
  { surah: 13, from: 28, to: 29, topics: ['remembrance'] },
  { surah: 14, from: 40, to: 41, topics: ['dua', 'family'] },
  { surah: 17, from: 23, to: 24, topics: ['family'] },
  { surah: 18, from: 1, to: 10, topics: ['friday', 'quran'] },
  { surah: 18, from: 107, to: 110, topics: ['friday', 'akhirah'] },
  { surah: 20, from: 25, to: 28, topics: ['dua'] },
  { surah: 22, from: 26, to: 29, topics: ['hajj'] },
  { surah: 23, from: 1, to: 11, topics: ['prayer', 'character'] },
  { surah: 25, from: 63, to: 70, topics: ['character', 'night', 'repentance'] },
  { surah: 29, from: 45, to: 45, topics: ['prayer'] },
  { surah: 31, from: 13, to: 19, topics: ['family', 'character'] },
  { surah: 33, from: 41, to: 44, topics: ['remembrance'] },
  { surah: 36, from: 1, to: 12, topics: ['quran'] },
  { surah: 39, from: 53, to: 55, topics: ['repentance'] },
  { surah: 40, from: 60, to: 60, topics: ['dua'] },
  { surah: 49, from: 10, to: 13, topics: ['character'] },
  { surah: 55, from: 1, to: 13, topics: ['gratitude', 'names'] },
  { surah: 59, from: 21, to: 24, topics: ['names', 'quran'] },
  { surah: 62, from: 9, to: 11, topics: ['friday', 'prayer'] },
  { surah: 65, from: 2, to: 3, topics: ['trust', 'provision'] },
  { surah: 67, from: 1, to: 5, topics: ['night', 'reflection'] },
  { surah: 73, from: 1, to: 8, topics: ['night', 'quran'] },
  { surah: 78, from: 1, to: 16, topics: ['reflection', 'akhirah'] },
  { surah: 89, from: 27, to: 30, topics: ['akhirah'] },
  { surah: 93, from: 1, to: 11, topics: ['patience', 'trust'] },
  { surah: 94, from: 1, to: 8, topics: ['patience'] },
  { surah: 97, from: 1, to: 5, topics: ['ramadan', 'night'] },
  { surah: 99, from: 1, to: 8, topics: ['akhirah'] },
  { surah: 103, from: 1, to: 3, topics: ['character'] },
  { surah: 112, from: 1, to: 4, topics: ['faith'] },
  { surah: 113, from: 1, to: 5, topics: ['protection'] },
  { surah: 114, from: 1, to: 6, topics: ['protection'] },
];

export const passageId = (p: { surah: number; from: number; to: number }) => `r:${p.surah}:${p.from}-${p.to}`;

export const videoCard = (v: Video): Card => ({ kind: 'video', id: `v:${v.id}`, topics: v.topics, by: v.by ?? 'IslamHouse', video: v });
