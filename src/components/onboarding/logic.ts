import type { ScenePeriod } from '../sky/palettes';

/**
 * The first-run setup as one day passing: each step has its own sky, from Fajr to the sky Home is
 * showing right now, so the last frame is Home's and the hand-off has no cut.
 */
export type Step = 'welcome' | 'promise' | 'location' | 'asr' | 'athan' | 'sound' | 'home';
export const STEPS: Step[] = ['welcome', 'promise', 'location', 'asr', 'athan', 'sound', 'home'];

/** Each step's sky ('home' takes Home's own). */
export const STEP_SKY: Record<Exclude<Step, 'home'>, ScenePeriod> = {
  welcome: 'fajr',
  promise: 'sunrise',
  location: 'dhuhr',
  asr: 'asr',
  athan: 'maghrib',
  sound: 'maghrib',
};

/** Where the sun or moon sits along its arc on each step when no real time is known. */
export const STEP_ARC: Record<Exclude<Step, 'home'>, number> = {
  welcome: 0.86,
  promise: 0.08,
  location: 0.5,
  asr: 0.72,
  athan: 1,
  sound: 1,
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

/**
 * The height of the open sky the sun and moon move in, the same on every step: a set share of the
 * room between the words' top and the hills, held between `min` and `max`; `short` on a short phone.
 */
export function zoneHeight(screenH: number, open: number, sizes: { short: number; min: number; max: number }): number {
  if (screenH < 700) return Math.min(sizes.short, Math.max(0, open));
  return Math.round(Math.min(sizes.max, Math.max(sizes.min, open * 0.36)));
}

/** Small words: a short phone, large text, or words that came out taller than their room. */
export function isCompact(screenH: number, fontScale: number, overflowed: boolean): boolean {
  return screenH < 700 || fontScale > 1.2 || overflowed;
}

/** "6h 12m", "32m", rounded up so it never reads 0 before the time. */
export function countdown(now: Date, at: Date): string {
  const mins = Math.max(1, Math.ceil((at.getTime() - now.getTime()) / 60000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? (m > 0 ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
}

/** A quadratic curve's points, for drawing it in dashes as far as it has got. */
export function curvePoints(a: { x: number; y: number }, c: { x: number; y: number }, b: { x: number; y: number }, n = 48) {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const u = 1 - t;
    return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
  });
}

/**
 * The dashes of a polyline up to `progress` (0..1 of its length), as one SVG path: `dash` drawn,
 * `gap` left, from the start.
 */
export function dashedPath(points: { x: number; y: number }[], dash: number, gap: number, progress: number): string {
  const seg: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const d = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    seg.push(d);
    total += d;
  }
  const end = total * Math.min(1, Math.max(0, progress));
  const at = (s: number) => {
    let acc = 0;
    for (let i = 0; i < seg.length; i++) {
      if (acc + seg[i] >= s || i === seg.length - 1) {
        const k = seg[i] > 0 ? Math.min(1, (s - acc) / seg[i]) : 0;
        return { x: points[i].x + (points[i + 1].x - points[i].x) * k, y: points[i].y + (points[i + 1].y - points[i].y) * k };
      }
      acc += seg[i];
    }
    return points[points.length - 1];
  };
  const f = (n: number) => Math.round(n * 10) / 10;
  let d = '';
  for (let s = 0; s < end; s += dash + gap) {
    const p = at(s);
    const q = at(Math.min(end, s + dash));
    d += `M${f(p.x)} ${f(p.y)}L${f(q.x)} ${f(q.y)}`;
  }
  return d;
}
