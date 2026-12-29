/**
 * Where in the whole Quran a reciter is, from what is heard: for a reciter who begins somewhere other
 * than the page open (on Al-Ikhlas, reciting Maryam). Each hearing's words are looked up two at a time
 * among all the Quran's words, and the places where most of them line up are where the reciter may be.
 *
 * The mutashabihat (ayahs said alike in more than one place, word for word or nearly) fit several
 * places at once. None is taken while more than one fits: each hearing after has to carry on from a
 * place the hearing before fitted, so as the reciter goes on past the words the places share, only the
 * one they are really reciting is left. A place is taken once two hearings in a row agree on it alone.
 */
import { allAyahs } from "../../utils/quran";
import { words as skeletons } from "./arabic";

type Place = { surah: number; ayah: number };
type Corpus = { keys: string[]; at: Place[]; pairs: Map<string, number[]> };

/** A hearing must line up this many of its pairs of words with one place before it counts. */
const MIN_PAIRS = 3;
/** Places this many words apart or closer are one place (a word said extra, or left out). */
const SAME_PLACE = 3;
/** All that still fit lie within this many words: one place. */
const ONE_PLACE = 6;
/** From one hearing to the next the reciter moves on at most this many words. */
const STEP = 24;
/** The isti'adha and the Bismillah, said before a surah: their words are no clue where. */
const OPENINGS = ["اعوذ بالله من الشيطان الرجيم", "بسم الله الرحمن الرحيم"];

type Ayah = { surahId: number; ayah: number; text: string };

let corpus: Promise<Corpus> | null = null;

function load(): Promise<Corpus> {
  corpus ??= allAyahs()
    .then(build)
    .catch((e) => {
      corpus = null;
      throw e;
    });
  return corpus;
}

/** The words of the ayahs given, in order, with where each pair of them is. */
function build(ayahs: Ayah[]): Corpus {
  const keys: string[] = [];
  const at: Place[] = [];
  for (const a of ayahs) {
    for (const k of skeletons(a.text)) {
      keys.push(k);
      at.push({ surah: a.surahId, ayah: a.ayah });
    }
  }
  const pairs = new Map<string, number[]>();
  for (let i = 0; i + 1 < keys.length; i++) {
    const pair = keys[i] + " " + keys[i + 1];
    const list = pairs.get(pair);
    if (list) list.push(i);
    else pairs.set(pair, [i]);
  }
  return { keys, at, pairs };
}

const OPENING_PAIRS = new Set(
  OPENINGS.flatMap((t) => {
    const w = skeletons(t);
    return w.slice(1).map((k, i) => w[i] + " " + k);
  }),
);

/** Loads the Quran's words ahead of the first hearing. */
export function warmLocator(): void {
  load().catch(() => {});
}

export class Locator {
  private readonly ayahs?: Ayah[];
  /** ayahs: the Quran's (the tests give a few of their own). */
  constructor(ayahs?: Ayah[]) {
    this.ayahs = ayahs;
  }
  private own: Corpus | null = null;

  /** Where each place that still fits has the reciter, as the end of the last hearing (word index). */
  private alive: number[] = [];
  /** How many hearings in a row have left only one place. */
  private agreed = 0;

  /** One hearing. Where the reciter is once only one place fits (the ayah the hearing began in). */
  async hear(text: string): Promise<Place | null> {
    const c = this.ayahs ? (this.own ??= build(this.ayahs)) : await load();
    const h = skeletons(text);
    if (h.length < MIN_PAIRS + 1) return null;
    // Each pair of words heard, found among the Quran's: a vote for the place it puts the hearing's end.
    const votes = new Map<number, number>();
    for (let i = 0; i + 1 < h.length; i++) {
      const pair = h[i] + " " + h[i + 1];
      if (OPENING_PAIRS.has(pair)) continue;
      for (const p of c.pairs.get(pair) ?? []) {
        const end = p - i + h.length;
        votes.set(end, (votes.get(end) ?? 0) + 1);
      }
    }
    // Votes a word or two apart are for one place.
    const ends = [...votes.keys()].sort((a, b) => a - b);
    const places: { end: number; votes: number }[] = [];
    for (const e of ends) {
      const last = places[places.length - 1];
      if (last && e - last.end <= SAME_PLACE) {
        if (votes.get(e)! > (votes.get(last.end) ?? 0)) last.end = e;
        last.votes += votes.get(e)!;
      } else places.push({ end: e, votes: votes.get(e)! });
    }
    const best = Math.max(0, ...places.map((p) => p.votes));
    if (best < MIN_PAIRS) return null;
    // All the places that fit about as well as the best: the mutashabihat fit several equally.
    let fit = places
      .filter((p) => p.votes >= Math.max(MIN_PAIRS, best - 1))
      .map((p) => p.end);
    // Carrying on from a place the last hearing fitted; if none does, the reciter has moved: afresh.
    if (this.alive.length) {
      const on = fit.filter((e) =>
        this.alive.some((a) => e - a >= -SAME_PLACE && e - a <= STEP),
      );
      if (on.length) fit = on;
      else this.agreed = 0;
    }
    this.alive = fit;
    if (Math.max(...fit) - Math.min(...fit) > ONE_PLACE) {
      this.agreed = 0;
      return null;
    }
    if (++this.agreed < 2) return null;
    const start = Math.max(
      0,
      Math.min(c.keys.length - 1, Math.min(...fit) - h.length),
    );
    return c.at[start];
  }
}
