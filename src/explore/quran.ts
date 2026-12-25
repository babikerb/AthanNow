/**
 * What QUL (the Quranic Universal Library) adds to the ayahs in Explore, built by
 * scripts/build-qul.py: the topics each ayah speaks to (CC BY 4.0), the ayah most like it (CC BY 4.0),
 * and Al-Mukhtasar's explanation of it (QuranEnc's terms: its words unchanged, with its source and
 * version). The explanation is read in only when it's first opened.
 */
import type { Topic } from './cards';
import similarJson from './qul/similar.json';
import topicsJson from './qul/topics.json';

const TOPICS = topicsJson as Record<string, Topic[]>;
const SIMILAR = similarJson as Record<string, string>;

/** Al-Mukhtasar's version, kept with it as its terms ask. */
export const TAFSIR_CREDIT = 'Al-Mukhtasar in Interpreting the Noble Quran (English), by the Tafsir Center for Quranic Studies. Version 1750675955, from QuranEnc.com, through QUL.';

/** The topics a passage speaks to: its ayahs' together, those most of them share first. */
export function topicsFor(surah: number, from: number, to: number): Topic[] {
  const n = new Map<Topic, number>();
  for (let a = from; a <= to; a++) for (const t of TOPICS[`${surah}:${a}`] ?? []) n.set(t, (n.get(t) ?? 0) + 1);
  const ranked = [...n.entries()].sort((x, y) => y[1] - x[1]).map(([t]) => t);
  return ranked.length ? ranked.slice(0, 3) : ['quran'];
}

/** The ayah most like one of these (the first that has one), as [surah, ayah]. */
export function similarTo(surah: number, from: number, to: number): [number, number] | null {
  for (let a = from; a <= to; a++) {
    const k = SIMILAR[`${surah}:${a}`];
    if (!k) continue;
    const [s, x] = k.split(':').map(Number);
    // Not one inside the passage itself.
    if (s === surah && x >= from && x <= to) continue;
    return [s, x];
  }
  return null;
}

let tafsir: Record<string, string> | null = null;

/** The explanation of a passage, a part for each of its ayahs (or group of them, explained together). */
export function tafsirFor(surah: number, from: number, to: number): { ayahs: string; text: string }[] {
  tafsir ??= require('./qul/tafsir.json') as Record<string, string>;
  const parts: { first: number; last: number; text: string }[] = [];
  for (let a = from; a <= to; a++) {
    let v = tafsir[`${surah}:${a}`];
    // An ayah explained with the one before it points to it.
    if (v && /^\d+:\d+$/.test(v)) v = tafsir[v];
    if (!v) continue;
    const last = parts[parts.length - 1];
    if (last && last.text === v) last.last = a;
    else parts.push({ first: a, last: a, text: v });
  }
  return parts.map((p) => ({ ayahs: p.first === p.last ? `Ayah ${p.first}` : `Ayahs ${p.first} to ${p.last}`, text: p.text }));
}
