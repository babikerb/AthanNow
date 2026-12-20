/**
 * The reader's recitations followed from the microphone, kept on the phone only: where each began and
 * ended, how many words were recited, and the slips. Shown nowhere: a test on a range asks a little
 * more often from where the reader has slipped before.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'athannow.follow.history.v1';
/** Recitations kept, newest first. */
const KEEP = 300;

/** A word slipped: missed, said differently, or peeked at (shown while reciting from memory, when
 *  stuck). `text` as printed, where known. */
export type SlipWord = {
  word: number;
  kind: 'missed' | 'wrong' | 'peeked';
  text?: string;
  /** Said with one letter for another: which letter, and what was said ("" for left out). */
  letter?: { expected: string; said: string };
  /** Said with a haraka other than the mushaf's: the word as it was said, vowelled. */
  vowels?: string;
};
/** One slip: a stretch of words next to each other in one ayah. */
export type Slip = { surah: number; ayah: number; words: SlipWord[] };

export type Recitation = {
  id: string;
  /** When it ended, ms since 1970. */
  at: number;
  /** The first and last ayah recited, as surah * 1000 + ayah. */
  from: number;
  to: number;
  /** Words recited, and of them said right. */
  words: number;
  right: number;
  /** From memory (a blank page) or with the page. */
  memory: boolean;
  slips: Slip[];
};

let cache: Recitation[] | null = null;

export async function loadHistory(): Promise<Recitation[]> {
  if (cache) return cache;
  const raw = await AsyncStorage.getItem(KEY).catch(() => null);
  try {
    cache = raw ? (JSON.parse(raw) as Recitation[]) : [];
  } catch {
    cache = [];
  }
  return cache;
}

function save(next: Recitation[]) {
  cache = next;
  AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
}

export async function recordRecitation(r: Recitation) {
  const all = await loadHistory();
  save([r, ...all.filter((x) => x.id !== r.id)].slice(0, KEEP));
}
