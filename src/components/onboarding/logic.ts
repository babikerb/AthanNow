import { controlTokens, spacingTokens } from '../../design/tokens.generated';
import type { ScenePeriod } from '../sky/palettes';

// The grid's spacing comes straight from the generated tokens: this module also runs under Node's
// tests, where theme.ts (it pulls in React Native) can't be loaded.

/**
 * The first-run setup as one day passing: each step has its own sky, from Fajr to the sky Home is
 * showing right now, so the last frame is Home's and the hand-off has no cut.
 */
export type Step = 'welcome' | 'qibla' | 'asr' | 'athan' | 'reminders' | 'sound' | 'reciter' | 'ready';
export const STEPS: Step[] = ['welcome', 'qibla', 'asr', 'athan', 'reminders', 'sound', 'reciter', 'ready'];

/** Everything that decides which steps are shown. */
export interface Flow {
  /** Notifications are allowed: only then are there reminders and a sound to choose. */
  notificationsOn: boolean;
  /** The Quran tab is in this build: only then is there a reciter to choose. */
  recitation: boolean;
}

/** Every step is shown, but the reminders and the sound (only once notifications are allowed) and the reciter (only with the Quran tab). */
export function shown(step: Step, flow: Flow): boolean {
  switch (step) {
    case 'reminders':
    case 'sound':
      return flow.notificationsOn;
    case 'reciter':
      return flow.recitation;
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

/**
 * How each step is laid out. Statement: the words low, the sky above them as the stage. Instrument:
 * the title at the top, one object in the open sky. Choice: the title at the top, rows, tiles or faces
 * low, with open sky kept between them. The last word ("Bismillah.") is a statement; the welcome is
 * laid out as a choice, its greeting written out in the middle of the screen (see welcomeGrid).
 */
export type Layout = 'statement' | 'instrument' | 'choice';
export function layoutOf(step: Step): Layout {
  switch (step) {
    case 'ready':
      return 'statement';
    // The place, with the live compass.
    case 'qibla':
      return 'instrument';
    default:
      return 'choice';
  }
}

/** Each step's sky ('ready' takes Home's own). */
export const STEP_SKY: Record<Exclude<Step, 'ready'>, ScenePeriod> = {
  welcome: 'fajr',
  qibla: 'dhuhr',
  asr: 'asr',
  athan: 'maghrib',
  reminders: 'isha',
  sound: 'isha',
  reciter: 'night',
};

/** Where the sun or moon sits along its arc on each step when no real time is known. */
export const STEP_ARC: Record<Exclude<Step, 'ready'>, number> = {
  welcome: 0.86,
  // The Qibla's midday sun, where there's room for it over the dial, sits at the right.
  qibla: 1,
  asr: 0.72,
  athan: 1,
  reminders: 0.12,
  sound: 0.3,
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

/**
 * The compass under the sun or moon: its square's top and side. The square's topmost mark (the notch,
 * `notchAt` of the side down from its top) sits at least `gap` under the body's lowest point, and its
 * lowest (the Kaaba's badge on the ring, `bottomAt` down) no lower than `floor`. The dial shrinks to
 * fit (filling the width less two margins at most, never past the screen), and any room left over is
 * shared above and below it, so it only ever moves further from the sun.
 */
export function compassUnder(o: { bodyBottom: number; gap: number; floor: number; width: number; margin: number; notchAt: number; bottomAt: number; reachX?: number; max?: number }): { top: number; side: number } {
  const start = o.bodyBottom + o.gap;
  const span = o.bottomAt - o.notchAt;
  const room = o.floor - start;
  // Given `reachX` (how much of its square the dial's drawing spans across), it's the drawing that
  // keeps to the margins, as on the Qibla tab: the square's clear edges may run past them.
  const side = o.reachX
    ? Math.max(0, Math.floor(Math.min((o.width - 2 * o.margin) / o.reachX, room / span, o.max ?? Infinity)))
    : Math.min(o.width, compassSide(o.width, o.margin, room, span));
  const spare = Math.max(0, room - side * span);
  return { top: start + spare / 2 - side * o.notchAt, side };
}

/** A grid's shape: how many rows `count` items take at `cols` a row. */
export function rowsOf(count: number, cols: number): number {
  return cols > 0 ? Math.ceil(count / cols) : 0;
}

/**
 * A step as one group (the words, then any rows, tiles or faces) in the room between the top bar
 * (`top`) and the button (`bottom`). A choice takes `split` of the spare room above it and the rest
 * below, so it sits a little above true centre; a statement (given `centre`) has its middle at that
 * share of the room. It never ends past `floor`, nor starts above `top`. The sun or moon gets its own
 * slot clear of the group, `gap` away: the sky above it when that holds `body`, else the sky under it
 * down to `skyFloor`, else the sky above reaching up to `skyTop` (into the top bar's band, between its
 * buttons), and only when none does is the group moved down (never past `floor`) to open the sky.
 */
export function composeGroup(o: {
  top: number;
  bottom: number;
  floor: number;
  height: number;
  split?: number;
  centre?: number;
  body: number;
  gap: number;
  skyFloor: number;
  skyTop?: number;
}): { top: number; bottom: number; zone: { top: number; bottom: number } } {
  const span = Math.max(0, o.bottom - o.top);
  const free = Math.max(0, span - o.height);
  const wanted = o.centre != null ? o.top + o.centre * span - o.height / 2 : o.top + free * (o.split ?? 0.45);
  let top = Math.max(o.top, Math.min(wanted, o.floor - o.height));
  let skyTop = o.top;
  if (top - o.gap - o.top < o.body) {
    const under = top + o.height + o.gap;
    if (o.skyFloor - under >= o.body) return { top, bottom: top + o.height, zone: { top: under, bottom: o.skyFloor } };
    skyTop = Math.min(o.top, o.skyTop ?? o.top);
    top = Math.max(top, Math.min(skyTop + o.gap + o.body, o.floor - o.height));
  }
  return { top, bottom: top + o.height, zone: { top: skyTop, bottom: Math.max(skyTop, top - o.gap) } };
}

/**
 * How many to a row for `count` items at most `cols` a row, in as few rows as that takes, the rows as
 * even as they can be and any longer ones in the middle (ten at four a row: 3, 4, 3).
 */
export function rowSizes(count: number, cols: number): number[] {
  const rows = rowsOf(count, cols);
  if (!rows) return [];
  const base = Math.floor(count / rows);
  const sizes = Array.from({ length: rows }, () => base);
  // The extra ones go to the middle rows first, then outwards.
  const order = sizes.map((_, i) => i).sort((a, b) => Math.abs(a - (rows - 1) / 2) - Math.abs(b - (rows - 1) / 2) || a - b);
  for (let k = 0; k < count - base * rows; k++) sizes[order[k]]++;
  return sizes;
}

/**
 * A face's side in a gallery of `rows` rows filling `room` (rows `rowGap` apart, each a face and
 * `extra` for its name and padding), never wider than its column less `inset`, nor past `min`..`max`.
 */
export function faceSide(o: { room: number; rows: number; rowGap: number; extra: number; colW: number; inset: number; min: number; max: number }): number {
  const byRoom = o.rows > 0 ? (o.room - (o.rows - 1) * o.rowGap) / o.rows - o.extra : o.max;
  return Math.floor(Math.max(o.min, Math.min(o.max, o.colW - o.inset, byRoom)));
}

/**
 * A reciter as people call them, short enough for a face's column: "Sudais", "Alafasy", "Shuraim"
 * (the last name without its Al-, As-, Ash-); a two-word name that starts with Abdul whole. Each
 * is one line under its face, never broken inside a word.
 */
export const shortName = (name: string) => {
  const w = name.split(' ');
  const last = w.length <= 1 || w[0] === 'Abdul' ? name : w[w.length - 1];
  return last.replace(/^A[a-z]{1,2}-(?=[A-Z])/, '');
};


/** What the grid needs: the screen, the sky's geometry and every step's words and content as laid out. */
export interface GridInput {
  width: number;
  height: number;
  insetTop: number;
  insetBottom: number;
  /** A short phone or large text (see isCompact). */
  compact: boolean;
  /** The hills and skyline above the button's ground (pt). */
  hillsH: number;
  /** How far above the skyline the setting sun's top stands (pt). */
  maghribClear: number;
  /** Each step's words as laid out (pt): the tallest decides where the band starts, on every step. */
  words: Partial<Record<Step, number>>;
}

/** The one grid every step is laid out on (pt, from the top of the screen). */
export interface Grid {
  /** The top bar: Back on the left, Skip on the right, the same on every step. */
  chromeH: number;
  /** The ink ground under the skyline: the button, and the slot under it for a second action. */
  footerH: number;
  buttonTop: number;
  hillsTop: number;
  /** The headline's top, the same on every step. */
  headTop: number;
  /** The content band: under the tallest step's words and `gap`, down to the skyline less `gap`. */
  bandTop: number;
  floor: number;
  /** On the Maghrib sky the band stops above the setting sun on the skyline. */
  athanFloor: number;
  /** At least this between the words and the content, and the content and the skyline. */
  gap: number;
  /** Between the sun or moon's slot and the content under it. */
  bodyGap: number;
}

export function onboardingGrid(i: GridInput): Grid {
  const chromeH = i.insetTop + controlTokens.touch;
  const footerH = i.insetBottom + spacingTokens.lg + controlTokens.button + controlTokens.touch;
  const buttonTop = i.height - footerH;
  const hillsTop = buttonTop - i.hillsH;
  const headTop = chromeH + (i.compact ? spacingTokens.sm : spacingTokens.xl);
  const gap = spacingTokens.xl;
  const wordsMax = Math.max(0, ...STEPS.map((s) => i.words[s] ?? 0));
  return {
    chromeH,
    footerH,
    buttonTop,
    hillsTop,
    headTop,
    bandTop: headTop + wordsMax + gap,
    floor: hillsTop - gap,
    athanFloor: hillsTop - i.maghribClear - spacingTokens.md,
    gap,
    bodyGap: spacingTokens.md,
  };
}

/**
 * One step on the grid. The content (`content` tall, as laid out; 0 for none) sits in the middle of
 * the band, with the sun or moon's slot (`body` tall, `bodyGap` above the content) over it when both
 * fit, so a step with little on it is never top heavy. Content taller than the band starts at its
 * top and runs on to `hardFloor` at most. With no room left for the sun or moon, its slot goes down
 * behind the hills (`setAt`), so it never sits behind the words or the content. With no content the
 * whole band is its open sky.
 */
export function stepGrid(o: { bandTop: number; floor: number; hardFloor: number; content: number; body: number; bodyGap: number; setAt: number }): { contentTop: number; zone: { top: number; bottom: number } } {
  const room = Math.max(0, o.floor - o.bandTop);
  if (o.content <= 0) return { contentTop: o.bandTop, zone: { top: o.bandTop, bottom: o.bandTop + room } };
  if (o.body > 0 && o.body + o.bodyGap + o.content <= room) {
    const top = o.bandTop + (room - o.body - o.bodyGap - o.content) / 2;
    return { contentTop: top + o.body + o.bodyGap, zone: { top, bottom: top + o.body } };
  }
  const contentTop = o.content <= room ? o.bandTop + (room - o.content) / 2 : o.bandTop;
  const contentBottom = Math.min(o.hardFloor, contentTop + o.content);
  if (o.body > 0) return { contentTop, zone: { top: o.setAt, bottom: o.setAt + o.body } };
  // No sun or moon of its own (the setting sun keeps to the skyline): the sky under the content.
  const under = contentBottom + o.bodyGap;
  return { contentTop, zone: { top: under, bottom: Math.max(under, o.setAt) } };
}

/**
 * The reciters' faces in the room they have: four to a row (3, 4, 3), or five (5, 5) where that
 * gives bigger faces or four don't fit; each column the width less the gaps between them (`colGap`)
 * over `cols` (see faceSide).
 */
export function galleryShape(o: { count: number; width: number; room: number; rowGap: number; colGap?: number; extra: number; inset: number; min: number; max: number; cols?: number[] }): { cols: number; colW: number; rows: number[]; face: number; height: number } {
  const shapes = (o.cols ?? [4, 5]).map((cols) => {
    const rows = rowSizes(o.count, cols);
    const colW = Math.floor((o.width - (cols - 1) * (o.colGap ?? 0)) / cols);
    const face = faceSide({ room: o.room, rows: rows.length, rowGap: o.rowGap, extra: o.extra, colW, inset: o.inset, min: o.min, max: o.max });
    return { cols, colW, rows, face, height: rows.length * (face + o.extra) + Math.max(0, rows.length - 1) * o.rowGap };
  });
  const fit = shapes.filter((g) => g.height <= o.room);
  if (!fit.length) return shapes.reduce((a, b) => (b.height < a.height ? b : a));
  return fit.reduce((a, b) => (b.face > a.face ? b : a));
}

/**
 * The welcome, on its own: no headline at the top, the greeting (`content` tall: the calligraphy and
 * the two quiet lines under it) a little above the middle of the room from the headline's top to the
 * floor, and the sky over it, from the headline's top down to `gap` above it, the moon's.
 */
export function welcomeGrid(o: { headTop: number; floor: number; content: number; gap: number; split?: number }): { contentTop: number; zone: { top: number; bottom: number } } {
  const free = Math.max(0, o.floor - o.headTop - o.content);
  const contentTop = o.headTop + free * (o.split ?? 0.55);
  return { contentTop, zone: { top: o.headTop, bottom: Math.max(o.headTop, contentTop - o.gap) } };
}

/**
 * The last step's words at the grid's headline top or, where Home's own sun or moon (`body`, its
 * reach) would sit behind them there, `gap` under it (never ending past `limit`).
 */
export function wordsClearOf(o: { top: number; height: number; body: { top: number; bottom: number } | null; gap: number; limit: number }): number {
  if (!o.body) return o.top;
  if (o.body.bottom + o.gap <= o.top || o.body.top - o.gap >= o.top + o.height) return o.top;
  return Math.max(o.top, Math.min(o.body.bottom + o.gap, o.limit - o.height));
}

/** One kind of notification the app sends, as the onboarding's preview shows it. */
export type NotificationKind = 'athan' | 'before' | 'ayah' | 'tahajjud';
export interface NotificationSample {
  kind: NotificationKind;
  title: string;
  body: string;
  /** When it comes, as a clock; 'now' for the athan that's due. */
  when: string;
}

/** The reminder before each prayer when it's off: what turning it on gives (the app's default). */
export const DEFAULT_MINUTES_BEFORE = 10;

/**
 * Every kind of notification the app sends (see rescheduleNotifications), one each, at the time it
 * would really come today: the next prayer's athan, the reminder before the one after it, the ayah
 * of the day half an hour after Fajr, and Tahajjud as the last third of the night begins (the night
 * from today's Maghrib to tomorrow's Fajr, a day after today's).
 */
export function notificationSamples(o: {
  now: Date;
  /** Today's five prayers, in order. */
  prayers: { label: string; time: Date }[];
  fajr?: Date;
  maghrib?: Date;
  minutesBefore: number;
  ayah: string;
  clock: (d: Date) => string;
}): NotificationSample[] {
  const n = o.prayers.length;
  const at = n ? Math.max(0, o.prayers.findIndex((p) => p.time.getTime() > o.now.getTime())) : -1;
  const next = at >= 0 ? o.prayers[at] : null;
  const after = n ? o.prayers[(at + 1) % n] : null;
  const mins = o.minutesBefore > 0 ? o.minutesBefore : DEFAULT_MINUTES_BEFORE;
  const out: NotificationSample[] = [];
  const name = next?.label ?? 'Asr';
  out.push({ kind: 'athan', title: name, body: `It's time for ${name}.`, when: 'now' });
  if (after) {
    // Tomorrow's, if today's has gone.
    const time = after.time.getTime() > o.now.getTime() ? after.time : new Date(after.time.getTime() + DAY_MS);
    out.push({ kind: 'before', title: `${after.label} in ${mins} min`, body: `${after.label} is at ${o.clock(time)}.`, when: o.clock(new Date(time.getTime() - mins * 60_000)) });
  }
  out.push({ kind: 'ayah', title: 'Ayah of the day', body: o.ayah, when: o.fajr ? o.clock(new Date(o.fajr.getTime() + 30 * 60_000)) : 'today' });
  if (o.fajr && o.maghrib) {
    const fajr = o.fajr.getTime() + DAY_MS;
    const third = new Date(fajr - (fajr - o.maghrib.getTime()) / 3);
    out.push({ kind: 'tahajjud', title: 'Time for Tahajjud', body: 'The last third of the night has begun.', when: o.clock(third) });
  }
  return out;
}
