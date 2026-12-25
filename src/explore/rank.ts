/**
 * Explore's feed, ordered for the one watching: on the phone alone, from what they watched to the end,
 * skipped, watched again and saved. Pure (no storage, no clock of its own), so it can be tested.
 *
 * A card's score is what its topics, its speaker or reciter and its kind have earned, what fits the
 * hour and the season, less how recently it was seen; then the feed is picked from the best, never two
 * of a kind or by the same voice in a row, with one card in five chosen to try something new.
 */
import type { Card, Kind, Topic } from './cards';

export type Profile = {
  topics: Partial<Record<Topic, number>>;
  by: Record<string, number>;
  kinds: Partial<Record<Kind, number>>;
  /** When each card was last on screen, ms since 1970. */
  seen: Record<string, number>;
};

export const EMPTY_PROFILE: Profile = { topics: {}, by: {}, kinds: {}, seen: {} };

/** How a card was watched, when it leaves the screen. */
export type Watch = {
  /** How long it was on screen, ms. */
  ms: number;
  /** How much of it was watched (heard, or read), 0 to 1. */
  fraction: number;
  /** Times it was watched again from the start. */
  replays: number;
  saved: boolean;
};

const LEARN = 0.18;
const FORGET = 0.985;
const LIMIT = 2.5;
/** Shorter than this on screen, and hardly begun: passed over. */
export const SKIP_MS = 2000;

/** What a watch says of the card: from -1 (passed over at once) to over 1 (watched again, saved). */
export function reward(w: Watch): number {
  if (w.ms < SKIP_MS && w.fraction < 0.15) return -0.7;
  return Math.min(1.6, w.fraction - 0.35 + Math.min(2, w.replays) * 0.3 + (w.saved ? 0.8 : 0));
}

const nudge = (v: number | undefined, r: number, share = 1) => Math.max(-LIMIT, Math.min(LIMIT, (v ?? 0) * FORGET + r * LEARN * share));

/** The profile after a card was watched. */
export function learn(p: Profile, card: Card, w: Watch, now: number): Profile {
  const r = reward(w);
  const topics = { ...p.topics };
  // Shared between its topics, so a card with many doesn't count for more.
  for (const t of card.topics) topics[t] = nudge(topics[t], r, 1 / Math.sqrt(card.topics.length));
  return {
    topics,
    by: { ...p.by, [card.by]: nudge(p.by[card.by], r) },
    kinds: { ...p.kinds, [card.kind]: nudge(p.kinds[card.kind], r, 0.6) },
    seen: { ...p.seen, [card.id]: now },
  };
}

/** Topics that fit now: the night, Friday, and the months that have their own. */
export type Season = { night: boolean; friday: boolean; ramadan: boolean; hajj: boolean; muharram: boolean };

export function seasonTopics(s: Season): Topic[] {
  const out: Topic[] = [];
  if (s.night) out.push('night', 'dua');
  if (s.friday) out.push('friday');
  if (s.ramadan) out.push('ramadan');
  if (s.hajj) out.push('hajj');
  if (s.muharram) out.push('muharram');
  return out;
}

/** Topics only for their season: never shown out of it (Ramadan's rulings in Shawwal). */
const SEASONAL: Topic[] = ['ramadan', 'hajj', 'muharram'];

const DAY = 86_400_000;

export function score(card: Card, p: Profile, now: number, fits: Topic[]): number {
  // A card only for a season, out of it: kept for its season.
  if (card.topics.every((t) => SEASONAL.includes(t) && !fits.includes(t))) return -Infinity;
  const topic = card.topics.reduce((s, t) => s + (p.topics[t] ?? 0), 0) / Math.sqrt(card.topics.length);
  const by = p.by[card.by] ?? 0;
  const kind = p.kinds[card.kind] ?? 0;
  const season = card.topics.some((t) => fits.includes(t)) ? 1.2 : 0;
  const slipped = card.kind === 'recitation' && card.slipped ? 2.5 : 0;
  // The clips picked by hand first; the rest of IslamHouse's list as it's learned they're liked.
  const unpicked = card.kind === 'video' && card.video.auto ? 0.35 : 0;
  const last = p.seen[card.id];
  const age = last == null ? Infinity : now - last;
  const recent = age < 2 * DAY ? 4 : age < 14 * DAY ? 1.5 * (1 - age / (14 * DAY)) : 0;
  return 1 + topic + 0.6 * by + 0.5 * kind + season + slipped - unpicked - recent;
}

/** One in this many picks is chosen for something new rather than for its score. */
export const EXPLORE_EVERY = 5;

/**
 * The next `count` cards, after `after` (the cards already in the feed, last one last): the best
 * scored, varied. `random` in [0, 1), for tests to fix.
 */
export function pick(candidates: Card[], p: Profile, now: number, fits: Topic[], count: number, after: Card[] = [], random: () => number = Math.random): Card[] {
  const taken = new Set(after.map((c) => c.id));
  const pool = candidates
    .filter((c) => !taken.has(c.id))
    .map((c) => ({ c, s: score(c, p, now, fits) + random() * 0.6 }))
    .filter((x) => x.s > -Infinity)
    .sort((a, b) => b.s - a.s);
  const out: Card[] = [];
  const recent = [...after];
  const varied = (c: Card) => {
    const last = recent[recent.length - 1];
    const before = recent[recent.length - 2];
    if (!last) return true;
    if (last.by === c.by) return false;
    // Two of a kind in a row at most.
    return !(last.kind === c.kind && before?.kind === c.kind);
  };
  while (out.length < count && pool.length) {
    let at = -1;
    if (random() * EXPLORE_EVERY < 1) {
      // Something new: a card never seen, whatever its score.
      const fresh = pool.map((x, i) => ({ x, i })).filter(({ x }) => p.seen[x.c.id] == null && varied(x.c));
      if (fresh.length) at = fresh[Math.floor(random() * fresh.length)].i;
    }
    if (at < 0) at = pool.findIndex((x) => varied(x.c));
    if (at < 0) at = 0;
    const [{ c }] = pool.splice(at, 1);
    out.push(c);
    recent.push(c);
  }
  return out;
}
