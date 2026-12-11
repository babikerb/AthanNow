/**
 * The reader's recitations followed from the microphone, kept on the phone only: where each began and
 * ended, how many words were recited, and the slips. From them, where the reader keeps slipping (the
 * same ayah, recitation after recitation), and how they're doing over time.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';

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

/** An ayah slipped on in more than one recitation. */
export type TroubleSpot = {
  surah: number;
  ayah: number;
  /** Recitations that reached it, and those with a slip in it. */
  recited: number;
  slipped: number;
  /** When it last went wrong. */
  last: number;
  /** The words slipped most often there, as printed, most often first. */
  words: string[];
};

export const ayahKey = (surah: number, ayah: number) => surah * 1000 + ayah;

let cache: Recitation[] | null = null;
const listeners = new Set<(r: Recitation[]) => void>();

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
  listeners.forEach((l) => l(next));
  AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
}

export async function recordRecitation(r: Recitation) {
  const all = await loadHistory();
  save([r, ...all.filter((x) => x.id !== r.id)].slice(0, KEEP));
}

export async function clearHistory() {
  await loadHistory();
  save([]);
}

/** The recitations so far, kept current as new ones are added. */
export function useRecitationHistory(): Recitation[] | null {
  const [all, setAll] = useState<Recitation[] | null>(cache);
  useEffect(() => {
    let live = true;
    loadHistory().then((h) => live && setAll(h));
    listeners.add(setAll);
    return () => {
      live = false;
      listeners.delete(setAll);
    };
  }, []);
  return all;
}

/** How many earlier recitations (not `except`) slipped in this ayah. */
export function slipsBefore(all: Recitation[], surah: number, ayah: number, except?: string): number {
  return all.filter((r) => r.id !== except && r.slips.some((s) => s.surah === surah && s.ayah === ayah)).length;
}

/** Ayahs slipped on in two recitations or more, the most often (then the latest) first. */
export function troubleSpots(all: Recitation[], limit = 20): TroubleSpot[] {
  const spots = new Map<number, { slipped: number; last: number; words: Map<string, number> }>();
  for (const r of all) {
    const seen = new Set<number>();
    for (const s of r.slips) {
      const k = ayahKey(s.surah, s.ayah);
      const spot = spots.get(k) ?? { slipped: 0, last: 0, words: new Map<string, number>() };
      if (!seen.has(k)) {
        seen.add(k);
        spot.slipped++;
        spot.last = Math.max(spot.last, r.at);
      }
      for (const w of s.words) {
        const label = w.text ?? '';
        if (label) spot.words.set(label, (spot.words.get(label) ?? 0) + 1);
      }
      spots.set(k, spot);
    }
  }
  const out: TroubleSpot[] = [];
  for (const [k, s] of spots) {
    if (s.slipped < 2) continue;
    const recited = all.filter((r) => r.from <= k && k <= r.to).length;
    out.push({
      surah: Math.floor(k / 1000),
      ayah: k % 1000,
      recited: Math.max(recited, s.slipped),
      slipped: s.slipped,
      last: s.last,
      words: [...s.words].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([w]) => w),
    });
  }
  out.sort((a, b) => b.slipped - a.slipped || b.slipped / b.recited - a.slipped / a.recited || b.last - a.last);
  return out.slice(0, limit);
}

/** Words recited right, as a share of those recited, over recitations since `since` (ms). */
export function accuracy(all: Recitation[], since: number): { recitations: number; share: number | null } {
  const recent = all.filter((r) => r.at >= since);
  const words = recent.reduce((n, r) => n + r.words, 0);
  const right = recent.reduce((n, r) => n + r.right, 0);
  return { recitations: recent.length, share: words ? right / words : null };
}
