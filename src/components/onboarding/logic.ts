import type { ScenePeriod } from '../sky/palettes';

/**
 * The first-run setup as one day passing: each step has its own sky, from Fajr to the sky Home is
 * showing right now, so the last frame is Home's and the hand-off has no cut.
 */
export type Step = 'welcome' | 'interests' | 'qibla' | 'asr' | 'athan' | 'sound' | 'reciter' | 'ready';
export const STEPS: Step[] = ['welcome', 'interests', 'qibla', 'asr', 'athan', 'sound', 'reciter', 'ready'];

/** What brings someone here: each one asked about on the interests step, and each one shapes the steps after it. */
export type Interest = 'prayer' | 'athan' | 'quran' | 'qibla';
export const INTERESTS: Interest[] = ['prayer', 'athan', 'quran', 'qibla'];
/** Chosen before anything is tapped, so the step never stands in the way. */
export const DEFAULT_INTERESTS: Interest[] = ['prayer', 'athan'];

/** Everything that decides which steps are shown. */
export interface Flow {
  interests: readonly Interest[];
  /** Notifications are allowed: only then is there a sound to choose. */
  notificationsOn: boolean;
  /** The Quran tab is in this build: only then is there a reciter to choose. */
  recitation: boolean;
}

/**
 * Which steps a set of answers leads to. The place is always asked (the times need it); Asr only for
 * praying on time; the athan and its sound only for hearing it (the sound once it's allowed); the
 * reciter only for reading the Quran.
 */
export function shown(step: Step, flow: Flow): boolean {
  const has = (i: Interest) => flow.interests.includes(i);
  switch (step) {
    case 'asr':
      return has('prayer');
    case 'athan':
      return has('athan');
    case 'sound':
      return has('athan') && flow.notificationsOn;
    case 'reciter':
      return has('quran') && flow.recitation;
    default:
      return true;
  }
}

export function nextIndex(index: number, flow: Flow): number {
  let i = index + 1;
  while (i < STEPS.length - 1 && !shown(STEPS[i], flow)) i++;
  return Math.min(i, STEPS.length - 1);
}

export function prevIndex(index: number, flow: Flow): number {
  let i = index - 1;
  while (i > 0 && !shown(STEPS[i], flow)) i--;
  return Math.max(i, 0);
}

/** One interest turned on or off, kept in the tiles' order; the last one chosen stays chosen. */
export function toggleInterest(list: readonly Interest[], i: Interest): Interest[] {
  const on = list.includes(i);
  if (on && list.length === 1) return [...list];
  return INTERESTS.filter((x) => (x === i ? !on : list.includes(x)));
}

/** Saved interests read back, anything unknown dropped; the defaults when nothing usable is left. */
export function parseInterests(raw: unknown): Interest[] {
  if (!Array.isArray(raw)) return [...DEFAULT_INTERESTS];
  const kept = INTERESTS.filter((i) => raw.includes(i));
  return kept.length ? kept : [...DEFAULT_INTERESTS];
}

/**
 * How each step is laid out. Statement: the words low, the sky above them as the stage. Instrument:
 * the title at the top, one object in the open sky. Choice: the title at the top, rows, tiles or faces
 * low, with open sky kept between them. Ready: the words where Home's hero is.
 */
export type Layout = 'statement' | 'instrument' | 'choice' | 'ready';
export function layoutOf(step: Step, interests: readonly Interest[]): Layout {
  switch (step) {
    case 'welcome':
      return 'statement';
    // The compass only for finding the Qibla; otherwise the place alone, low under an open sky.
    case 'qibla':
      return interests.includes('qibla') ? 'instrument' : 'statement';
    case 'ready':
      return 'ready';
    default:
      return 'choice';
  }
}

/** Each step's sky ('ready' takes Home's own). */
export const STEP_SKY: Record<Exclude<Step, 'ready'>, ScenePeriod> = {
  welcome: 'fajr',
  interests: 'sunrise',
  qibla: 'dhuhr',
  asr: 'asr',
  athan: 'maghrib',
  sound: 'isha',
  reciter: 'night',
};

/** Where the sun or moon sits along its arc on each step when no real time is known. */
export const STEP_ARC: Record<Exclude<Step, 'ready'>, number> = {
  welcome: 0.86,
  interests: 0.12,
  qibla: 0.5,
  asr: 0.72,
  athan: 1,
  sound: 0.18,
  reciter: 0.78,
};

export const KAABA = { latitude: 21.4225, longitude: 39.8262 };

/** 0..1 along the sun's arc from sunrise to maghrib. */
export function sunArc(at: Date, sunrise: Date, maghrib: Date): number {
  const span = maghrib.getTime() - sunrise.getTime();
  if (!(span > 0)) return 0.5;
  return Math.min(1, Math.max(0, (at.getTime() - sunrise.getTime()) / span));
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Home's arc: the sun from sunrise to sunset, the moon from sunset to sunrise (as AthanScreen works it out). */
export function homeArc(now: Date, sunrise: Date, maghrib: Date): number {
  const rise = sunrise.getTime();
  const set = maghrib.getTime();
  const t0 = now.getTime();
  const f = t0 < rise ? (t0 - (set - DAY_MS)) / (rise - (set - DAY_MS)) : t0 < set ? (t0 - rise) / (set - rise) : (t0 - set) / (rise + DAY_MS - set);
  return Math.round(Math.min(1, Math.max(0, f)) * 600) / 600;
}

/** Home's period from today's times: the current prayer, or night between midnight and Fajr. */
export function periodNow(now: Date, currentPrayer: string, currentStart: Date | undefined): ScenePeriod {
  if (currentStart && currentStart > now) return 'night';
  const p = currentPrayer as ScenePeriod;
  return ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'].includes(p) ? p : 'night';
}

/** Smaller words for the whole flow: a short phone or large text. Decided once, before any step mounts. */
export function isCompact(screenH: number, fontScale: number): boolean {
  return screenH < 700 || fontScale > 1.2;
}

/**
 * Home's countdown, word for word: "7h 32m", "32m", then "9m 05s" in the last ten minutes and "45s"
 * in the last one. Rounds up, so it never reads 0 before the athan.
 */
export function countdown(now: Date, at: Date): string {
  const ms = at.getTime() - now.getTime();
  if (ms < 60000) return `${Math.max(1, Math.ceil(ms / 1000))}s`;
  if (ms < 10 * 60000) {
    const secs = Math.ceil(ms / 1000);
    return `${Math.floor(secs / 60)}m ${String(secs % 60).padStart(2, '0')}s`;
  }
  const mins = Math.ceil(ms / 60000);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? (m > 0 ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
}

/** An angle folded into -180..180: how far, and which way, one bearing is from another. */
export function wrap180(deg: number): number {
  return ((((deg + 180) % 360) + 360) % 360) - 180;
}

const CARDINAL_WORDS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/** "south-east": the nearest of the eight compass points to a bearing, as a word. */
export function cardinalWord(deg: number): string {
  return CARDINAL_WORDS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

/**
 * Facing the Qibla, with the Qibla tab's hysteresis: it takes `tolerance` degrees to call it
 * facing, and twice that to let go, so the line never flickers at the edge.
 */
export function facingQibla(heading: number, bearing: number, tolerance: number, wasFacing: boolean): boolean {
  return Math.abs(wrap180(bearing - heading)) < (wasFacing ? tolerance * 2 : tolerance);
}

/**
 * The compass's side. Its square holds empty room around the dial (`visible` is the share of it the
 * dial fills), so the square is sized for the dial to fill the width less two margins, and the room.
 */
export function compassSide(width: number, margin: number, room: number, visible = 1): number {
  const v = visible > 0 ? visible : 1;
  return Math.max(0, Math.floor(Math.min(width - 2 * margin, room) / v));
}

/** A grid's shape: how many rows `count` items take at `cols` a row. */
export function rowsOf(count: number, cols: number): number {
  return cols > 0 ? Math.ceil(count / cols) : 0;
}
