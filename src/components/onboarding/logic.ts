import type { ScenePeriod } from '../sky/palettes';

/**
 * The first-run setup as one day passing: each step has its own sky, from Fajr to the sky Home is
 * showing right now, so the last frame is Home's and the hand-off has no cut.
 */
export type Step = 'welcome' | 'qibla' | 'asr' | 'athan' | 'sound' | 'ready';
export const STEPS: Step[] = ['welcome', 'qibla', 'asr', 'athan', 'sound', 'ready'];

/**
 * How each step is laid out. Statement: the words low, the sky above them as the stage. Instrument:
 * the title at the top, one object in the open sky. Choice: the title at the top, rows just above
 * the hills. Ready: the words where Home's hero is.
 */
export type Layout = 'statement' | 'instrument' | 'choice' | 'ready';
export const LAYOUT: Record<Step, Layout> = {
  welcome: 'statement',
  qibla: 'instrument',
  asr: 'choice',
  athan: 'choice',
  sound: 'choice',
  ready: 'ready',
};

/** Each step's sky ('ready' takes Home's own). */
export const STEP_SKY: Record<Exclude<Step, 'ready'>, ScenePeriod> = {
  welcome: 'fajr',
  qibla: 'dhuhr',
  asr: 'asr',
  athan: 'maghrib',
  sound: 'isha',
};

/** Where the sun or moon sits along its arc on each step when no real time is known. */
export const STEP_ARC: Record<Exclude<Step, 'ready'>, number> = {
  welcome: 0.86,
  qibla: 0.5,
  asr: 0.72,
  athan: 1,
  sound: 0.18,
};

export const KAABA = { latitude: 21.4225, longitude: 39.8262 };

/** The Sound step only makes sense once notifications are allowed. */
const shown = (step: Step, notificationsOn: boolean) => step !== 'sound' || notificationsOn;

export function nextIndex(index: number, notificationsOn: boolean): number {
  let i = index + 1;
  while (i < STEPS.length - 1 && !shown(STEPS[i], notificationsOn)) i++;
  return Math.min(i, STEPS.length - 1);
}

export function prevIndex(index: number, notificationsOn: boolean): number {
  let i = index - 1;
  while (i > 0 && !shown(STEPS[i], notificationsOn)) i--;
  return Math.max(i, 0);
}

/**
 * How far along, counting only the steps actually shown between the welcome and the last screen
 * (neither of which has a bar). Null where there is no bar.
 */
export function progressOf(index: number, notificationsOn: boolean): { step: number; total: number } | null {
  const step = STEPS[index];
  if (!step || step === 'welcome' || step === 'ready') return null;
  const counted = STEPS.filter((s) => s !== 'welcome' && s !== 'ready' && shown(s, notificationsOn));
  const at = counted.indexOf(step);
  return at < 0 ? null : { step: at + 1, total: counted.length };
}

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

/** The compass's side: as wide as the screen less two margins, and no taller than its room. */
export function compassSide(width: number, margin: number, room: number): number {
  return Math.max(0, Math.floor(Math.min(width - 2 * margin, room)));
}
