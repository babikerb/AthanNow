/**
 * Explore's feed: the cards to scroll through, chosen for the one watching (rank.ts), a few at a time
 * as they go, so what they've just watched shapes what comes next.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { RECITERS } from '../recitation/reciters';
import { loadHistory } from '../recitation/follow/history';
import { hijriMonthDay } from '../utils/islamicDates';
import { PASSAGES, VIDEOS, passageId, videoCard, type Card, type Passage } from './cards';
import { hadithList } from './hadith';
import { pick, seasonTopics, type Profile } from './rank';
import { getProfile, loadExplore } from './store';

/** Cards added at a time, and how close to the end before more are. */
const BATCH = 8;
const AHEAD = 3;
/** Memory tests this recent bring their slips into the feed. */
const SLIPS_DAYS = 7;

export function seasonNow(now: Date) {
  const { month, day } = hijriMonthDay(now);
  const hour = now.getHours();
  return {
    night: hour >= 23 || hour < 5,
    friday: now.getDay() === 5,
    ramadan: month === 9,
    hajj: month === 12 && day <= 13,
    muharram: month === 1,
  };
}

/** The reciter for a passage: the ones listened to longest most often, each still now and then. */
function reciterFor(p: Profile, random = Math.random): string {
  const weights = RECITERS.map((r) => Math.exp(p.by[r.id] ?? 0));
  let x = random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < RECITERS.length; i++) if ((x -= weights[i]) <= 0) return RECITERS[i].id;
  return RECITERS[0].id;
}

/** The ayahs slipped on in recent memory tests, as passages to hear again. */
async function slipped(): Promise<Passage[]> {
  const since = Date.now() - SLIPS_DAYS * 86_400_000;
  const seen = new Set<string>();
  const out: Passage[] = [];
  for (const r of (await loadHistory().catch(() => [])).filter((r) => r.at >= since && r.memory)) {
    for (const s of r.slips) {
      const k = `${s.surah}:${s.ayah}`;
      if (seen.has(k) || out.length >= 6) continue;
      seen.add(k);
      out.push({ surah: s.surah, from: s.ayah, to: s.ayah, topics: ['quran'] });
    }
  }
  return out;
}

/** `reciter`: the listener's own (the Quran tab's), for the passages they slipped on. */
export function useFeed(reciter: string) {
  const own = useRef(reciter);
  own.current = reciter;
  const [cards, setCards] = useState<Card[]>([]);
  const [ready, setReady] = useState(false);
  const pool = useRef<Card[]>([]);

  const more = useCallback((after: Card[]) => {
    const p = getProfile();
    const fits = seasonTopics(seasonNow(new Date()));
    // Each passage with the reciter it'll be heard in this time; a slipped one in the listener's own.
    const candidates = pool.current.map((c): Card => {
      if (c.kind !== 'recitation') return c;
      const reciter = c.slipped ? own.current : reciterFor(p);
      return { ...c, reciter, by: reciter };
    });
    return pick(candidates, p, Date.now(), fits, BATCH, after);
  }, []);

  useEffect(() => {
    let live = true;
    (async () => {
      await loadExplore();
      const base: Card[] = [
        ...VIDEOS.map(videoCard),
        ...PASSAGES.map((passage): Card => ({ kind: 'recitation', id: passageId(passage), topics: passage.topics, by: '', passage, reciter: RECITERS[0].id })),
      ];
      pool.current = base;
      if (!live) return;
      setCards(more([]));
      setReady(true);
      // The hadiths and recent slips join once they're had: the first cards needn't wait for them.
      const [hadiths, slips] = await Promise.all([hadithList(), slipped()]);
      if (!live) return;
      const known = new Set(base.map((c) => c.id));
      pool.current = [
        ...base,
        ...hadiths.map((h): Card => ({ kind: 'hadith', id: `h:${h.id}`, topics: h.topics, by: 'hadith', hadithId: h.id, label: h.title })),
        ...slips.filter((s) => !known.has(passageId(s))).map((passage): Card => ({ kind: 'recitation', id: passageId(passage), topics: passage.topics, by: '', passage, reciter: RECITERS[0].id, slipped: true })),
      ];
    })();
    return () => {
      live = false;
    };
  }, [more]);

  /** The card at `index` is on screen: more are added once it's near the end. */
  const reached = useCallback(
    (index: number) => {
      setCards((list) => (index >= list.length - AHEAD ? [...list, ...more(list)] : list));
    },
    [more],
  );

  /** A saved card opened: put next, after the one on screen. */
  const insertAfter = useCallback((index: number, card: Card) => {
    setCards((list) => [...list.slice(0, index + 1), { ...card }, ...list.slice(index + 1).filter((c) => c.id !== card.id)]);
  }, []);

  return { cards, ready, reached, insertAfter };
}
