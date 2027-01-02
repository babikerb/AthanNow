/**
 * Follows a recitation through the expected words. Every hearing is the last few seconds of audio,
 * transcribed; it is lined up against the words around where the reciter is, and the reciter moves on
 * only when two hearings in a row agree. Words passed over are missed; words heard as something else
 * are wrong. A flag is shown only once a second hearing, told what should have been said, agrees.
 */
import { alignAll, MATCH_AT } from "./align";
import { similarity, words as skeletons } from "./arabic";

/** What a reciter says before the surah's own words: the isti'adha, and the Bismillah (an ayah of
 *  Al-Fatihah only, so not among the other surahs' words). Their words look like surah words (الرجيم
 *  is a letter from الرحيم), so they are taken out of what is heard. */
const OPENINGS = ["اعوذ بالله من الشيطان الرجيم", "بسم الله الرحمن الرحيم"].map((t) => skeletons(t));

export type Status = "todo" | "ok" | "missed" | "wrong" | "unsure";

export type ExpectedWord = {
  ayah: number;
  /** The word's place in its ayah, from 1. */
  pos: number;
  /** Its skeleton (arabic.skeleton of the Uthmani text). */
  key: string;
  /** The plain spelling, as the model writes it (arabic.asHeard), for prompts. */
  heard: string;
  /** Its surah, where the words run on from one surah into the next (a page holding more than one). */
  surah?: number;
  /** As printed (Uthmani), to show it (a mistake in the history). Missing in words kept before. */
  text?: string;
};

/**
 * Letters a reciter is likely to say one for another (the harf said wrong): the throat letters, the
 * heavy letters said light, and the letters said with the tongue between the teeth said without it.
 * Unordered pairs, as skeleton letters (alef and hamza are left out of skeletons, so ع said as an alef
 * shows as ع left out: see letterSlip).
 */
const CONFUSABLE: [string, string][] = [
  ["ح", "ه"], ["ح", "خ"], ["خ", "غ"], ["ق", "ك"], ["ص", "س"], ["ض", "د"], ["ض", "ظ"],
  ["ط", "ت"], ["ظ", "ز"], ["ظ", "ذ"], ["ذ", "ز"], ["ذ", "د"], ["ث", "س"], ["ث", "ت"], ["ص", "ز"],
];
const SWAPS = new Set(CONFUSABLE.flatMap(([a, b]) => [a + b, b + a]));

/** A letter said for another: what the mushaf has and what was said ("" for left out). */
export type LetterSlip = { expected: string; said: string };

/**
 * Whether a word was heard as itself with one letter said for another it's often said for (حمد as
 * همد), or with its ع left out (said as an alef). Not for anything else: two letters off, or letters
 * not alike in the mouth, are another word, or the model.
 */
export function letterSlip(expected: string, heard: string, hamza = false): LetterSlip | null {
  if (!expected || !heard || expected === heard || expected.length < 2) return null;
  if (expected.length === heard.length) {
    let at = -1;
    for (let i = 0; i < expected.length; i++) {
      if (expected[i] === heard[i]) continue;
      if (at >= 0) return null;
      at = i;
    }
    return at >= 0 && SWAPS.has(expected[at] + heard[at]) ? { expected: expected[at], said: heard[at] } : null;
  }
  // A long vowel said where the word has none (معاشا said معوشا, ثجاجا said ثجوجا): a و or ي more,
  // the rest letter for letter. The skeleton leaves alef out, so the alef said as و shows as a و added.
  // Not in a word with a hamza: its seat (ئ, ؤ) is left out of the skeleton and written ي or و.
  if (!hamza && heard.length === expected.length + 1) {
    for (let i = 0; i < heard.length; i++) {
      if ((heard[i] === "و" || heard[i] === "ي") && heard.slice(0, i) + heard.slice(i + 1) === expected) return { expected: "", said: heard[i] };
    }
  }
  if (heard.length === expected.length - 1) {
    for (let i = 0; i < expected.length; i++) {
      if (expected[i] === "ع" && expected.slice(0, i) + expected.slice(i + 1) === heard) return { expected: "ع", said: "" };
    }
  }
  return null;
}

/** A word as a hearing heard it; end: how many of the hearing's words came up to and with it. */
type Seen = { kind: "ok" | "wrong"; text: string; sim: number; end: number };

export class Tracker {
  static BEHIND = 15; // how far either side of the reciter the heard words are looked for
  static AHEAD = 30;
  /** Before the reciter's first words have settled, how far past the top of the page they are looked
   *  for: further than a page holds, since a reciter may begin anywhere on it. */
  static START_REACH = 180;
  /** This many missed words in a row is a skipped stretch: sure without a second hearing. */
  static RUN = 3;
  /** Words this short (letters of the skeleton) match almost anything alike: أو, ما, لا. */
  static SHORT = 2;
  /** A word heard as something at least this alike (0 to 1) is taken as misheard, not as changed. */
  static CLOSE = 0.25;

  /** How far past the cursor a single hearing may move what's shown (see lead). */
  static LEAD = 8;
  /** Past the words a hearing could have covered, how much further its words are looked for first. */
  static NEAR = 3;
  /** Further ahead than that (a skipped stretch), a hearing must match at least this many words, of
   *  which FAR_STRONG closely, before the reciter is taken to be there. */
  static FAR_MATCHES = 3;
  static FAR_STRONG = 2;
  static STRONG = 0.8;
  /** How many more words further ahead must match than near before the reciter is taken there. */
  static FAR_BETTER = 2;
  /** Words heard properly past a changed word, with more heard after them, before it settles. */
  static CHANGED_AFTER = 3;
  /** A word said right is heard this alike at least once in the hearings that cover it (each word is
   *  in about a dozen); one never heard closer than this, in at least JUDGE_HEARINGS of them, was said
   *  differently (بالكذبين for بالكافرين, 0.67: alike enough to follow by, not to pass). */
  static SAID_RIGHT = 0.8;
  static JUDGE_HEARINGS = 3;
  /** ...and heard as the same thing in at least this share of them: a reciter who says another word
   *  says it the same way each time (بالكذبين, hearing after hearing), where the model, struggling
   *  with a word said right, writes something different each time (أوتادا as وتب, تب, ترب). */
  static SAME_SHARE = 0.6;
  /** A letter said for another counts only when most hearings heard it so: the model slips on a
   *  letter now and then, a reciter who says it wrong says it wrong each time. */
  static LETTER_SHARE = 0.7;
  /** Hearings this alike to each other are the same thing heard (كفور and لفور): the model spells a
   *  word it hears clearly a little differently from one hearing to the next. */
  static SAME_AS = 0.7;
  /** A word never heard even this alike, in JUDGE_HEARINGS or more, was not said: however differently
   *  each hearing wrote what was said instead, the model does better than this with the right word. */
  static NEVER_CLOSE = 0.5;
  /** In order only (strict), a word the voice stopped on counts as said whole only when heard this
   *  alike: the first letters of a word, broken off for breath part way through it, match it at 0.6
   *  to 0.85 (المست for المستقيم, 0.73), the word itself at 1, or one letter short of a long one. */
  static WHOLE = 0.9;

  readonly words: ExpectedWord[];
  readonly keys: string[];
  cursor: number;
  /**
   * Where the reciter seems to be from the latest hearing alone: one past the furthest word it heard
   * properly, cut-off last word included. Ahead of the cursor, which waits for two hearings to agree,
   * so the screen can keep up with the voice; only the cursor decides what was missed or changed.
   */
  lead: number;
  /**
   * The word the reciter is saying: the last word of the run behind lead while nothing has been heard
   * after it (a reciter still drawing out a word has it written already), else lead. Once the voice
   * stops, the reciter has finished it, and the screen moves on to lead.
   */
  saying: number;
  status: Status[];
  /**
   * Where the reciter really began: the first word settled, -1 until then. Following starts at the top
   * of the page, but a reciter may begin further down; the words before are not theirs to have missed.
   */
  begun = -1;
  /** What a word flagged as wrong was heard as. */
  heardAs = new Map<number, string>();
  /** Words said with one letter for another (see letterSlip): which letter, and what was said. */
  letters = new Map<number, LetterSlip>();
  /** Words said with a haraka other than the mushaf's: as heard, vowelled (see harakatSlips). */
  harakat = new Map<number, string>();
  /** Whether the latest hearing's words were found among the expected ones (null: nothing heard). A
   *  reciter heard but found nowhere, hearing after hearing, has gone off the page. */
  placed: boolean | null = null;
  /** Where following was started: an ayah's first word. */
  private readonly startAt: number;
  private prev = new Map<number, Seen>();
  /** Words heard properly in some hearing, even if not in two in a row. */
  private seen = new Set<number>();
  /** How alike a word flagged as changed was to what the first hearing heard. */
  private firstSim = new Map<number, number>();
  /** For each word: the closest any hearing heard it, how many hearings heard it, and as what. */
  private best = new Map<number, number>();
  private hits = new Map<number, number>();
  private heardAsCount = new Map<number, Map<string, number>>();
  /** Words before this are judged (see judge). */
  private judged = 0;
  /** Whether the surah's own words open with the Bismillah (Al-Fatihah): then it is never taken out. */
  private readonly ownBismillah: boolean;
  /**
   * Held at a mistake: the reciter moves on only over words said right, in order. A word said wrong, or
   * left out, is marked where it is and the reciter stays on it (the marker on the last word said right)
   * until it is said right; then they go on, the mark kept. Nothing is passed over, so nothing ahead is
   * guessed at.
   */
  readonly hold: boolean;
  /**
   * In order only (a range test): held as above, and stricter still. Nothing further ahead than the
   * words the hearing could have covered is looked for (no skipped stretches, no jumps to a later
   * ayah), a word counts as said only once a later word of the passage is heard after it, or the voice
   * has stopped on it heard whole (WHOLE): its first letters alone match it, and it would write in as
   * it's begun, or as the reciter breaks off in it for breath. A word is marked left out only when the two words
   * after it were said, and the reciter begins no further in than `startSlack` words past the start.
   */
  readonly strict: boolean;
  private readonly startSlack: number;

  constructor(words: ExpectedWord[], start = 0, { hold = false, strict = false, startSlack = 0 }: { hold?: boolean; strict?: boolean; startSlack?: number } = {}) {
    this.hold = hold || strict;
    this.strict = strict;
    this.startSlack = Math.max(0, startSlack);
    this.words = words;
    this.keys = words.map((w) => w.key);
    this.cursor = start;
    this.lead = start;
    this.saying = start;
    this.status = words.map(() => "todo" as Status);
    this.judged = start;
    this.startAt = start;
    this.ownBismillah = Tracker.runOf(OPENINGS[1], this.keys.slice(0, 4), 0).length >= 3;
  }

  /** More words after the last (the next surah, as the reciter goes on into it). */
  extend(more: ExpectedWord[]): void {
    for (const w of more) {
      this.words.push(w);
      this.keys.push(w.key);
      this.status.push("todo");
    }
  }

  /**
   * One hearing: the text the model heard in the last few seconds. final: the recitation has ended, so
   * the last word heard isn't cut off. Returns the words newly flagged that a second hearing should
   * check (see confirm), with the stretch of expected words the hearing covered. paused: the voice
   * had stopped as the hearing ended (its last 0.3 s quiet), so its last word was said whole.
   */
  update(text: string, final = false, paused = false): { flagged: number[]; from: number } | null {
    const heard = this.withoutOpenings(skeletons(text));
    if (!heard.length) return null;
    const lo = Math.max(0, this.cursor - Tracker.BEHIND);
    const pairs = this.place(heard, lo);
    this.placed = pairs.some((p) => p.sim >= MATCH_AT);
    // Before anything has settled: the words heard closely from the very word following began on, in
    // a row, count at once, from this one hearing, the last one included. A reciter who begins where
    // they said they would shows on the page with their first word, not three words and a hearing later.
    const quick = new Set<number>();
    if (this.begun < 0) {
      const strong = new Map<number, number>();
      for (const p of pairs) if (p.sim >= Tracker.STRONG && p.e1 - p.e0 === 1) strong.set(lo + p.e0, p.sim);
      for (let e = this.startAt; strong.has(e); e++) quick.add(e);
      // One short word alone (من, في) is too easily something else.
      if (quick.size === 1 && this.keys[this.startAt].length <= Tracker.SHORT) quick.clear();
    }
    const cur = new Map<number, Seen>();
    // The last word heard may be cut off, so it counts only once the hearing before also heard it
    // properly (a reciter pausing after a word leaves it last in hearing after hearing). It is kept
    // for the next hearing to compare with either way.
    const tail = new Map<number, Seen>();
    // In order only: a heard word lined up with a word after one it fits better (الصمد said again,
    // lined up with the لم after it) is that earlier word said again, or the reciter jumping on, not
    // this word said: left out, so a word is never taken as said on another's letters.
    const kept = this.strict ? pairs.filter((p) => !this.fitsEarlier(heard.slice(p.h0, p.h1).join(""), lo + p.e0, p.sim)) : pairs;
    for (const p of kept) {
      const kind = p.sim >= MATCH_AT ? "ok" : "wrong";
      // In order only, a word is last (maybe only begun) until a later word of the passage is heard
      // after it: anything else the model writes after it (a letter or two of noise, the breath, a
      // stray syllable of the same word: المس تق) doesn't show the word was finished.
      const last = !final && (this.strict ? !kept.some((q) => q.sim >= MATCH_AT && q.e0 >= p.e1) : p.h1 >= heard.length);
      for (let e = p.e0; e < p.e1; e++) {
        const seen: Seen = { kind, text: heard.slice(p.h0, p.h1).join(" "), sim: p.sim, end: p.h1 };
        // Cut off, a last word is heard less alike, never more: it counts towards how closely the
        // word was ever heard (judge), so a word said last before a pause is judged too.
        this.tally(lo + e, seen);
        if (!last) cur.set(lo + e, seen);
        else if (kind === "ok") {
          tail.set(lo + e, seen);
          // In order only, a last word counts once the voice has stopped after it, and only if what was
          // heard is the word itself: while the voice goes on the word may be only begun, and a stop
          // part way through (a breath, or the reciter trying to remember the rest) leaves its first
          // letters, which match it. Otherwise it counts once the next word is heard after it.
          const whole = !this.strict || (paused && (p.sim >= Tracker.WHOLE || (p.e1 - p.e0 === 1 && similarity(heard.slice(p.h0, p.h1).join(""), this.plainKey(lo + e)) >= Tracker.WHOLE)));
          if (whole && (this.prev.get(lo + e)?.kind === "ok" || quick.has(lo + e))) cur.set(lo + e, seen);
        }
      }
    }
    for (const [e, s] of cur) if (s.kind === "ok") this.seen.add(e);
    const okBefore = (e: number) => final || this.prev.get(e)?.kind === "ok" || quick.has(e);
    // A word already passed over but heard properly now (twice) was not missed after all. In a skipped
    // stretch, only if the word after it was heard too: the words really said are heard in order. One
    // word alone is the same word said again further on (the لم of a skipped لم يلد heard in the ولم
    // يكن said next, the عذاب of a skipped ayah in the next one's), and the stretch would show with a
    // hole in it.
    const alone = (e: number) => this.status[e] === "missed" && this.runAt(e) >= Tracker.RUN && cur.get(e + 1)?.kind !== "ok";
    for (const [e, s] of cur) {
      // Held, a word behind the reciter was passed only once said right: its mark is what was said first.
      if (this.hold) break;
      if (s.kind === "ok" && e < this.cursor && this.status[e] !== "ok" && this.status[e] !== "todo" && !this.harakat.has(e) && okBefore(e) && !alone(e)) {
        this.status[e] = "ok";
        this.heardAs.delete(e);
        this.letters.delete(e);
      }
    }
    let sure = [...cur].filter(([e, s]) => s.kind === "ok" && e >= this.cursor && okBefore(e)).map(([e]) => e);
    // In order only: a reciter begins at the start (or the few words past it given to them), never
    // further in. Words heard further on are a jump, or the model: not a beginning.
    if (this.strict && this.begun < 0 && sure.length && Math.min(...sure) > this.startAt + this.startSlack) sure = [];
    if (sure.length && this.begun < 0) {
      // The first words settled: whatever comes before them, the reciter began here (following starts
      // at the top of the page, but a reciter may begin further down).
      this.begun = Math.min(...sure);
      this.cursor = this.begun;
      this.judged = Math.max(this.judged, this.begun);
    }
    let result: { flagged: number[]; from: number } | null = null;
    if (this.hold && this.begun >= 0) result = this.holdAt(cur, sure, final);
    let next = this.cursor;
    if (sure.length && !this.hold) {
      const okAt = (e: number) => cur.get(e)?.kind === "ok" || this.prev.get(e)?.kind === "ok" || this.seen.has(e);
      next = Math.max(...sure) + 1;
      // Words heard past a gap (words not heard) count only once something more has been heard after
      // them. A reciter who really skipped goes on, and the next hearings bear the gap out; but the
      // model, trained on so much Al-Fatihah, sometimes writes the ending it expects (عليهم ولا
      // الضالين for عليهم غير المغضوب), and what the reciter really says next shows it.
      const gap = Array.from({ length: next - this.cursor }, (_, k) => this.cursor + k).find((e) => !okAt(e));
      // A gap of words heard as something else (said differently, not left out) settles sooner: once
      // CHANGED_AFTER words past it have more heard after them. The endings the model writes from memory
      // are shorter than that, and a reciter who pauses at the end of the ayah leaves its last word last.
      if (gap !== undefined && !final) {
        const after = sure.filter((e) => e > gap);
        const edge = Math.max(...after.map((e) => cur.get(e)!.end));
        const holes = Array.from({ length: next - gap }, (_, k) => gap + k).filter((e) => !okAt(e));
        const changed = holes.every((e) => cur.get(e)?.kind === "wrong") && after.filter((e) => cur.get(e)!.end < heard.length).length >= Tracker.CHANGED_AFTER;
        if (after.length < 2 || (edge >= heard.length && !changed)) next = gap;
      }
    }
    if (sure.length && next > this.cursor && !this.hold) {
      const flagged: number[] = [];
      for (let e = this.cursor; e < next; e++) {
        const now = cur.get(e), before = this.prev.get(e);
        if (now?.kind === "ok" || before?.kind === "ok" || this.seen.has(e)) this.status[e] = "ok";
        else if (now?.kind === "wrong" && (final || before?.kind === "wrong")) {
          this.status[e] = "wrong";
          this.heardAs.set(e, now.text);
          this.firstSim.set(e, now.sim);
          flagged.push(e);
        } else {
          this.status[e] = "missed";
          flagged.push(e);
        }
      }
      // In a skipped stretch, a word between two missed ones heard "properly" was a stray match (the
      // كنتم said next taken for the skipped وأنتم): missed with the rest.
      for (let e = this.cursor; e < next; e++) {
        if (this.status[e] === "ok" && this.status[e - 1] === "missed" && this.status[e + 1] === "missed" && e + 1 < next) {
          this.status[e] = "missed";
          flagged.push(e);
        }
      }
      // A skipped ayah opening as the next one does (ومن شر غاسق... skipped for ومن شر النفاثات): the
      // shared opening was heard as the skipped ayah's, and the next one's taken as missed. It was the
      // next ayah's: the whole skipped ayah is missed, the one recited right.
      for (let b = Math.max(1, this.cursor); b < next; b++) {
        if (this.status[b] !== "ok" || this.status[b - 1] !== "missed") continue;
        let a = b - 1;
        while (a > 0 && this.status[a - 1] === "missed") a--;
        let k = 0;
        while (k < b - a && a - k - 1 >= 0 && this.status[a - k - 1] === "ok" && this.keys[a - k - 1] === this.keys[b - k - 1]) k++;
        if (k && b - a >= Tracker.RUN && this.words[a - k].pos === 1 && this.words[b - k].pos === 1) {
          for (let i = 0; i < k; i++) {
            this.status[a - k + i] = "missed";
            this.status[b - k + i] = "ok";
            this.heardAs.delete(b - k + i);
            flagged.push(a - k + i);
          }
          continue;
        }
        // Or heard for both: the opening said once, counted for the skipped ayah and the next.
        let d = 0;
        while (a - d - 1 >= 0 && this.status[a - d - 1] === "ok" && this.words[a - d - 1].pos > 1) d++;
        const open = a - d - 1;
        if (open < 0 || this.status[open] !== "ok" || this.words[open].pos !== 1 || this.words[b].pos !== 1) continue;
        const n = a - open;
        let same = true;
        for (let i = 0; i < n; i++) if (this.keys[open + i] !== this.keys[b + i] || this.status[b + i] !== "ok") same = false;
        if (!same || b - a < Tracker.RUN - n) continue;
        for (let i = open; i < a; i++) {
          this.status[i] = "missed";
          flagged.push(i);
        }
      }
      // A short word (أو, ما, لا) heard "properly" at the edge of a skipped stretch was a stray match
      // too: skipping أو يذكر فتنفعه الذكرى, the أما that opens the next ayah is taken for أو. Missed with
      // the rest (the word just before the stretch, settled a hearing earlier, included).
      const missedFrom = (e: number, d: number) => {
        let n = 0;
        for (let k = e + d; k >= 0 && k < next && this.status[k] === "missed"; k += d) n++;
        return n;
      };
      for (let e = Math.max(0, this.cursor - 1); e < next; e++) {
        if (this.status[e] !== "ok" || this.keys[e].length > Tracker.SHORT) continue;
        if (missedFrom(e, 1) >= Tracker.RUN || (e >= this.cursor && missedFrom(e, -1) >= Tracker.RUN)) {
          this.status[e] = "missed";
          flagged.push(e);
        }
      }
      // A run of missed words (a skipped ayah) needs no second opinion; single flags do.
      const check = flagged.filter((e) => !(this.status[e] === "missed" && this.runAt(e) >= Tracker.RUN));
      if (check.length) {
        // The first word this hearing heard properly is about where its audio starts: the expected text
        // before it is the second hearing's prompt, as if already heard.
        const heardOk = [...cur].filter(([, s]) => s.kind === "ok").map(([e]) => e);
        const from = Math.min(check[0], ...heardOk);
        result = { flagged: check, from };
      }
      this.cursor = next;
    }
    this.prev = new Map([...tail, ...cur]);
    // Words the audio has moved past (before the first word this hearing heard) are judged.
    const inView = Math.min(...[...cur.keys()], this.cursor);
    this.judge(final ? this.cursor : inView);
    // The marker runs ahead only over words heard in a row from the cursor: never across a gap (words
    // not heard at all). A word heard as something else is passed over once two words after it are
    // heard properly with more heard after them: the reciter said something there and went on. Words
    // at the very end of a hearing don't count for that, as the model writes the ending it expects
    // there (ولا الضالين while the reciter is still on غير المغضوب).
    let lead = this.cursor;
    let changed = -1, after = 0;
    for (let k = this.cursor; k < this.keys.length && k < this.cursor + Tracker.LEAD; k++) {
      const s = this.prev.get(k);
      if (!s) break;
      if (s.kind === "wrong") {
        // Held, never past a word said wrong.
        if (this.hold) break;
        if (changed < 0) (changed = k), (after = 0);
      } else if (changed < 0) lead = k + 1;
      else if (s.end < heard.length && ++after >= 2) (lead = k + 1), (changed = -1);
    }
    this.lead = lead;
    const last = lead > 0 ? this.prev.get(lead - 1) : undefined;
    this.saying = !final && last && last.end >= heard.length ? lead - 1 : lead;
    return result;
  }

  /**
   * Held (see hold): the reciter moves on over the words from the cursor said right, in order. The word
   * they stop at is marked once it's clear: heard as something else in two hearings in a row (wrong), or
   * not heard at all while the words after it are (left out: missed). A word the model left out of one
   * hearing but heard right in another was said: it doesn't hold the reciter up. Returns the word newly
   * marked, for a second hearing to check (see confirm).
   */
  private holdAt(cur: Map<number, Seen>, sure: number[], final: boolean): { flagged: number[]; from: number } | null {
    const said = new Set(sure);
    const after = (e: number) => sure.some((k) => k > e);
    for (let e = this.cursor; e < this.keys.length; e++) {
      // Said now, or heard right in an earlier hearing with the word after it said now: the model left
      // it out of this one. In order only, so a word of a skipped ayah heard in the next (لم in ولم)
      // doesn't count.
      const heardRight = said.has(e) || (said.has(e + 1) && this.seen.has(e));
      if (heardRight) {
        // Said right now: a mark from before stays (it was said wrong first); a doubt goes.
        if (this.status[e] === "todo" || this.status[e] === "unsure") this.status[e] = "ok";
        this.cursor = e + 1;
        continue;
      }
      if (this.status[e] !== "todo") return null;
      const now = cur.get(e), before = this.prev.get(e);
      if (now?.kind === "wrong" && (final || before?.kind === "wrong")) {
        this.status[e] = "wrong";
        this.heardAs.set(e, now.text);
        this.firstSim.set(e, now.sim);
      } else if (!now && (this.strict ? said.has(e + 1) && said.has(e + 2) : after(e))) {
        // In order only, a word is left out only where the very next words were said: a later word
        // said (a jump ahead) holds the reciter here, marking nothing.
        this.status[e] = "missed";
      } else return null;
      const heardOk = [...cur].filter(([, s]) => s.kind === "ok").map(([k]) => k);
      return { flagged: [e], from: Math.min(e, ...heardOk) };
    }
    return null;
  }

  /** Whether heard letters fit one of the two words before `e` better than the `sim` they fit it with. */
  private fitsEarlier(heard: string, e: number, sim: number): boolean {
    for (let k = Math.max(0, e - 2); k < e; k++) if (this.keys[k] !== this.keys[e] && similarity(heard, this.keys[k]) > sim) return true;
    return false;
  }

  /** What a word was most often heard as, and in how many hearings: those heard as something alike
   *  to it (SAME_AS) counted with it. */
  private mostHeardAs(e: number): [string, number] {
    const all = [...(this.heardAsCount.get(e) ?? new Map<string, number>())];
    let best: [string, number] = ["", 0];
    for (const [text] of all) {
      const flat = text.replace(/ /g, "");
      const n = all.reduce((sum, [o, c]) => sum + (o === text || similarity(flat, o.replace(/ /g, "")) >= Tracker.SAME_AS ? c : 0), 0);
      if (n > best[1] || (n === best[1] && (this.heardAsCount.get(e)!.get(text) ?? 0) > (this.heardAsCount.get(e)!.get(best[0]) ?? 0))) best = [text, n];
    }
    return best;
  }

  private tally(e: number, s: Seen) {
    this.best.set(e, Math.max(this.best.get(e) ?? 0, s.sim));
    this.hits.set(e, (this.hits.get(e) ?? 0) + 1);
    const as = this.heardAsCount.get(e) ?? new Map<string, number>();
    as.set(s.text, (as.get(s.text) ?? 0) + 1);
    this.heardAsCount.set(e, as);
  }

  /**
   * A word passed as heard, or as not sure, but never heard closely (SAID_RIGHT) in all the hearings
   * that covered it was said differently: the same near word, hearing after hearing, is the reciter,
   * not the model, which slips differently each time.
   */
  private judge(upTo: number) {
    for (; this.judged < upTo; this.judged++) {
      const e = this.judged;
      const st = this.status[e];
      if (st === "todo") continue;
      const hits = this.hits.get(e) ?? 0;
      const best = this.best.get(e) ?? 0;
      const [as, count] = this.mostHeardAs(e);
      const same = count >= Tracker.JUDGE_HEARINGS && count >= hits * Tracker.SAME_SHARE;
      // A haraka said wrong is marked from the vowels, which these hearings can't hear: theirs to keep.
      if (this.harakat.has(e)) continue;
      // Heard as the word's plain spelling, the way the model writes it, is the word said right: the
      // mushaf writes some words with a letter fewer (داود as دَاوُۥدَ, يحيي as يُحْىِ, النبيين), or
      // with ص for the س that is read (يبسط as يَبْصُۜطُ).
      if (as && as === this.plainKey(e)) {
        if (st !== "ok" && !(st === "missed" && this.runAt(e) >= Tracker.RUN)) {
          this.status[e] = "unsure";
          this.heardAs.delete(e);
        }
        continue;
      }
      if (st === "ok" || st === "unsure") {
        // One letter said for another it's often said for, the same way in most hearings and never
        // heard right: a harf said wrong, however alike the rest of the word.
        const slip = !as.includes(" ") && best < 1 && hits >= Tracker.JUDGE_HEARINGS && count >= hits * Tracker.LETTER_SHARE ? letterSlip(this.keys[e], as, /[ءأإؤئٔ]/.test((this.words[e].text ?? this.words[e].heard) || "")) : null;
        if (slip) {
          this.status[e] = "wrong";
          this.heardAs.set(e, as);
          this.letters.set(e, slip);
        } else if (hits >= Tracker.JUDGE_HEARINGS && best < Tracker.SAID_RIGHT && same) {
          this.status[e] = "wrong";
          this.heardAs.set(e, as);
        }
        continue;
      }
      // Flagged from two hearings (a single word, not a skipped stretch): heard closely at some point,
      // or heard as something different from hearing to hearing, the model struggled with a word said.
      if (st === "missed" && this.runAt(e) >= Tracker.RUN) continue;
      if (best >= Tracker.SAID_RIGHT || (hits >= Tracker.JUDGE_HEARINGS && !same && best >= Tracker.NEVER_CLOSE)) {
        this.status[e] = "unsure";
        this.heardAs.delete(e);
      }
    }
  }

  /**
   * The words heard with the isti'adha and the Bismillah taken out: any run of two or more of their
   * words in order, at either end of the hearing (cut off there), or three or more anywhere. Not where
   * the surah itself has that phrase near the reciter (Al-Fatihah's Bismillah, An-Naml 30, An-Nahl 98).
   */
  private withoutOpenings(heard: string[]): string[] {
    const nearby = this.keys.slice(Math.max(0, this.cursor - 2), this.cursor + 12);
    let out = heard;
    for (const [k, phrase] of OPENINGS.entries()) {
      if (k === 1 && this.ownBismillah) continue;
      if (Tracker.runOf(phrase, nearby, 0).length >= 2) continue;
      for (;;) {
        const run = Tracker.runOf(phrase, out, 2);
        if (!run.length) break;
        const [from, to] = [run[0], run[run.length - 1] + 1];
        const atEdge = from === 0 || to === out.length;
        if (run.length < 3 && !atEdge) break;
        out = [...out.slice(0, from), ...out.slice(to)];
      }
    }
    return out;
  }

  /** The longest run of words (indices into words) matching consecutive words of phrase closely (ان
   *  الذين is 0.67 like من الشيطان: alike, but not the isti'adha), at least min. */
  private static runOf(phrase: string[], words: string[], min: number): number[] {
    let best: number[] = [];
    for (let i = 0; i < words.length; i++) {
      for (let p = 0; p < phrase.length; p++) {
        const run: number[] = [];
        while (i + run.length < words.length && p + run.length < phrase.length && similarity(words[i + run.length], phrase[p + run.length]) >= Tracker.STRONG) run.push(i + run.length);
        if (run.length > best.length) best = run;
      }
    }
    return best.length >= Math.max(min, 1) ? best : [];
  }

  /**
   * Where a hearing's words fall among the expected ones (indices from lo). First among the words it
   * could have covered from the cursor, a few more for slack: a reciter going on as they should is
   * always found there. Only if nothing matches there is it looked for further ahead, where it must
   * match several words, closely, before it counts: a short phrase that comes again later (ثم كلا
   * سيعلمون, heard as ثم يتساءلون; الرحيم, or الرجيم from the isti'adha) would otherwise pull the
   * reciter ahead of where they are.
   */
  private place(heard: string[], lo: number) {
    if (this.begun < 0) return this.placeStart(heard, lo);
    const near = Math.min(this.keys.length, this.cursor + heard.length + Tracker.NEAR);
    const close = alignAll(heard, this.keys.slice(lo, near));
    // In order only: never further ahead than the hearing could have covered.
    if (this.strict) return close;
    const far = alignAll(heard, this.keys.slice(lo, Math.min(this.keys.length, this.cursor + Tracker.AHEAD)));
    const ok = far.filter((p) => p.sim >= MATCH_AT);
    const strong = ok.filter((p) => p.sim >= Tracker.STRONG);
    const farOk = ok.length >= Tracker.FAR_MATCHES && strong.length >= Tracker.FAR_STRONG;
    const closeOk = close.filter((p) => p.sim >= MATCH_AT).length;
    // Near words found, the reciter is there; unless further ahead fits clearly better: after a
    // skipped stretch, the common words of the skipped words (الله, في, ما) match a word or two near,
    // and would hold the reciter there while they go on reciting far ahead.
    if (closeOk && !(farOk && ok.length >= closeOk + Tracker.FAR_BETTER)) return this.withSkipAfter(heard, lo, close);
    return farOk ? far : [];
  }

  /**
   * Where a hearing falls before anything has settled: anywhere on the page, not only near its top,
   * since a reciter may begin in the middle. It must match as a far hearing must (FAR_MATCHES words,
   * FAR_STRONG closely): one or two common words would otherwise pin a reciter starting lower down to
   * the same words near the top.
   */
  private placeStart(heard: string[], lo: number) {
    // Begun where following was started: its first word heard closely is enough.
    if (this.startAt >= lo) {
      const near = alignAll(heard, this.keys.slice(lo, Math.min(this.keys.length, this.startAt + heard.length + Tracker.NEAR)));
      const first = near.find((p) => lo + p.e0 === this.startAt && p.e1 - p.e0 === 1);
      if (first && first.sim >= Tracker.STRONG && first.h0 <= 1 && (this.keys[this.startAt].length > Tracker.SHORT || near.some((p) => lo + p.e0 === this.startAt + 1 && p.sim >= MATCH_AT))) return near;
    }
    const reach = this.strict ? this.startAt + this.startSlack + heard.length + Tracker.NEAR : this.cursor + Tracker.START_REACH;
    const all = alignAll(heard, this.keys.slice(lo, Math.min(this.keys.length, reach)));
    const ok = all.filter((p) => p.sim >= MATCH_AT);
    return ok.length >= Tracker.FAR_MATCHES && ok.filter((p) => p.sim >= Tracker.STRONG).length >= Tracker.FAR_STRONG ? all : [];
  }

  /**
   * A hearing that starts near and goes on past a skipped stretch: lined up as a whole, the jump costs
   * more than the words after it gain, so they are left unmatched. Those words are looked for on their
   * own, further ahead, and taken if they match as a far hearing must (FAR_MATCHES, FAR_STRONG).
   */
  private withSkipAfter(heard: string[], lo: number, close: ReturnType<typeof alignAll>) {
    const ok = close.filter((p) => p.sim >= MATCH_AT);
    const lastOk = ok[ok.length - 1];
    if (!lastOk || heard.length - lastOk.h1 < Tracker.FAR_MATCHES) return close;
    const from = lo + lastOk.e1;
    const to = Math.min(this.keys.length, this.cursor + Tracker.AHEAD);
    const rest = alignAll(heard.slice(lastOk.h1), this.keys.slice(from, to));
    const restOk = rest.filter((p) => p.sim >= MATCH_AT);
    if (restOk.length < Tracker.FAR_MATCHES || restOk.filter((p) => p.sim >= Tracker.STRONG).length < Tracker.FAR_STRONG) return close;
    // Only a real jump: words found just past the near ones were already within reach.
    if (from + restOk[0].e0 <= lo + lastOk.e1 + Tracker.NEAR) return close;
    const shift = from - lo;
    return [
      ...close.filter((p) => p.h1 <= lastOk.h1),
      ...rest.map((p) => ({ ...p, h0: p.h0 + lastOk.h1, h1: p.h1 + lastOk.h1, e0: p.e0 + shift, e1: p.e1 + shift })),
    ];
  }

  /**
   * The second hearing of the same audio, made with the expected text before it as the prompt. A flag
   * stands only if this hearing flags the word too; if it hears the word properly the first hearing
   * slipped, and the word is shown as not sure rather than as a mistake.
   */
  confirm(flagged: number[], from: number, text: string): void {
    const heard = skeletons(text);
    const lo = Math.max(0, from - 2);
    const hi = Math.min(this.keys.length, Math.max(...flagged) + 8);
    const okNow = new Set<number>();
    const simNow = new Map<number, number>();
    for (const p of alignAll(heard, this.keys.slice(lo, hi), 1)) {
      for (let e = p.e0; e < p.e1; e++) {
        simNow.set(lo + e, p.sim);
        if (p.sim >= MATCH_AT) okNow.add(lo + e);
      }
    }
    for (const e of flagged) {
      if (this.status[e] !== "missed" && this.status[e] !== "wrong") continue;
      // A word heard as something else is a mistake only if what was heard is nothing like it, in both
      // hearings. Heard as something close (غير as ريد, from a soft غ on a phone's microphone) it is
      // more likely the model than the reciter.
      const close = this.status[e] === "wrong" && (simNow.get(e) ?? 0) >= Tracker.CLOSE && this.firstSim.get(e)! >= Tracker.CLOSE;
      if (okNow.has(e) || close) {
        this.status[e] = "unsure";
        this.heardAs.delete(e);
        // Held there, the reciter goes on: the second hearing heard it said (or near enough that the
        // model, not the reciter, is more likely the one that slipped).
        if (this.hold && e === this.cursor) this.cursor = e + 1;
      }
    }
  }

  /** A word heard, with its harakat, said with a vowel other than the mushaf's (harakatSlips): wrong,
   *  unless it's already marked otherwise. The follower's bare letters can't hear a vowel, so no later
   *  hearing takes it back. */
  harakatSlip(e: number, heardAs: string) {
    if (e < 0 || e >= this.status.length || (this.status[e] !== "ok" && this.status[e] !== "unsure")) return;
    this.status[e] = "wrong";
    this.heardAs.set(e, heardAs);
    this.harakat.set(e, heardAs);
  }

  /** The prompt for a second hearing: the expected words before `from`, as the model writes them. */
  promptBefore(from: number, count = 12): string {
    return this.words.slice(Math.max(0, from - count), from).map((w) => w.heard).join(" ");
  }

  /** A word's skeleton as the model writes it (its plain spelling). */
  private plainKeys = new Map<number, string>();
  private plainKey(e: number): string {
    let k = this.plainKeys.get(e);
    if (k == null) this.plainKeys.set(e, (k = skeletons(this.words[e].heard).join("")));
    return k;
  }

  private runAt(e: number): number {
    let run = 1;
    for (const d of [-1, 1]) {
      for (let k = e + d; k >= 0 && k < this.status.length && this.status[k] === "missed"; k += d) run++;
    }
    return run;
  }
}
