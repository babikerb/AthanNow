import { importantDateFor } from './islamicDates';
import { HIJRI_MONTHS, HIJRI_SHORT, hijriParts } from './hijri';
import { getPrayerTimes } from './prayerEngine';
import { spacingTokens as space } from '../design/tokens.generated';

/**
 * The month's timetable for the Calendar, as a masjid prints it: one line per day, each thing in its own
 * column, the date (the weekday "Fri" and the day's number in one cell), the Hijri date ("Raj 23"), then
 * the six times. Pure, so it can be tested without the app.
 */

export const TABLE_PRAYERS = [
  { id: 'fajr', label: 'Fajr' },
  { id: 'sunrise', label: 'Sunrise' },
  { id: 'dhuhr', label: 'Dhuhr' },
  { id: 'asr', label: 'Asr' },
  { id: 'maghrib', label: 'Maghrib' },
  { id: 'isha', label: 'Isha' },
] as const;

/** The short form of each Hijri month, for when the full names don't fit the date column ("Sha 1"). */
export const HIJRI_MARK = HIJRI_SHORT;

/** Every short label a Hijri month's first day can take ("Rab II 1", "Dhul Q 1"). */
export const HIJRI_MARK_LABELS = HIJRI_MARK.map((m) => `${m} 1`);

/** The weekdays as each date writes them ("Fri 1"), Sunday first. */
export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Advance widths of the system font (SF Pro Text), in ems, rounded up a little so whatever is sized
// from them is never cut: figures are tabular in the table, all one width.
const HAIR = new Set(['i', 'l', 'j', 'I', "'", '.', ',']);
const NARROW = new Set(['t', 'f', 'r']);
const EM: Record<string, number> = { ' ': 0.28, ':': 0.28, m: 0.9, w: 0.82, M: 0.88, W: 0.98 };
function charEm(ch: string): number {
  if (/[0-9]/.test(ch)) return 0.61;
  if (EM[ch] != null) return EM[ch];
  if (HAIR.has(ch)) return 0.27;
  if (NARROW.has(ch)) return 0.38;
  if (/[A-Z]/.test(ch)) return 0.7;
  return 0.6;
}

/**
 * About how wide a line of text is drawn, a little over rather than under, at `fontSize` points
 * (semibold a touch wider), with `tracking` points between letters. For sizing the table's columns to
 * what they hold.
 */
export function estimateTextWidth(text: string, fontSize: number, semibold = false, tracking = 0): number {
  let em = 0;
  for (const ch of text) em += charEm(ch);
  return Math.ceil(em * fontSize * (semibold ? 1.04 : 1) + tracking * text.length);
}

/** The base sizes the table is set in, before it's fitted to the width (Dynamic Type already applied). */
export interface TableSizes {
  /** The times and the date's number (body). */
  value: number;
  /** The column headers (caption): smaller than the times, so they never drive the times' size. */
  head: number;
  /** The weekday and the Hijri date, each in its own column, quieter and smaller than the times, and its letter spacing. */
  small: number;
  smallTracking: number;
}

export interface TableLayout {
  /** The one factor every size in the table was scaled by to fit (1 when it fits as it is). */
  fit: number;
  value: number;
  head: number;
  small: number;
  smallTracking: number;
  /** The header labels over the times: always the prayers' full names, never cut short. */
  labels: string[];
  /**
   * The date's one cell, under "Date": the weekday short and quiet at its left, the day's number at its
   * right, so the weekdays line up on the left and the numbers on the right ("Fri      1").
   */
  date: number;
  /** Inside the date's cell: the weekday's width ("Wed", the widest). */
  weekday: number;
  /** Inside the date's cell: the day's number's width ("28", the widest). */
  number: number;
  /** The Hijri date's column, the month always short ("Raj 23"). */
  hijri: number;
  /** Whether the Hijri date spells the month in full ("Rajab 23"): never now, the times get the room. */
  hijriFull: false;
  /** Each prayer's column, the times centred in it. */
  columns: number[];
}

/** The least air between two neighbouring times, half either side of each: they never read as one string. */
export const TABLE_COLUMN_PAD = space.sm;
/** The least air between two neighbouring headers: they're smaller than the times, so they sit closer. */
export const HEAD_COLUMN_PAD = space.xs;
/** The air after the date's cell, between the day's number and the Hijri date. */
export const DATE_COLUMN_PAD = space.sm;
/** The air after the Hijri date: Fajr's own half of the times' air makes up the rest. */
export const HIJRI_COLUMN_PAD = space.xs;
/** Inside the date's cell, the least air between the weekday and the day's number. */
export const DATE_INNER_GAP = space.xxs;
/** The times aim to stay at least this size. */
export const MIN_TIME_SIZE = 14.5;
/** The smallest the headers go, and how far below their own size, to keep the times up. */
export const MIN_HEAD_SIZE = 10;
const HEAD_GIVE = 0.82;
/** The widest a time can be: figures are tabular, so any five-character time is this wide. */
export const WIDEST_TIME = '00:00';

/**
 * The widest time each prayer's column holds this month, with its figures as zeros (they're tabular, so
 * "5:39" is as wide as "0:00" and "11:58" as "00:00"). For sizing each column to what it really holds.
 */
export function widestTimes(times: readonly (readonly (string | undefined)[])[]): string[] {
  return TABLE_PRAYERS.map((_, i) => {
    let widest = '';
    for (const row of times) {
      const t = (row[i] ?? '').replace(/[0-9]/g, '0');
      if (t.length > widest.length) widest = t;
    }
    return widest || '0:00';
  });
}

/** A date's top line: its weekday, then its day of the month ("Fri 1"). */
export function dateLine(weekday: string, day: number | string): string {
  return `${weekday} ${day}`;
}

/** A date's Hijri line: its month, then its day ("Rajab 23", or short, "Raj 23"). */
export function hijriLine(month: string, day: number): string {
  return `${month} ${day}`.trim();
}

/** The headers over the date's two columns: "Date" over the weekday and number, "Hijri" over the Hijri date. */
export const DATE_HEADS = ['Date', 'Hijri'] as const;

/** The width the day's number is set in, so 1 and 28 line up on their right edge: the widest, "28". */
export function dateNumberWidth(value: number): number {
  return estimateTextWidth('28', value, true);
}

/** What the month's table holds, for sizing its columns: by default the widest it could ever hold. */
export interface TableContent {
  /** The widest time in each prayer's column (see `widestTimes`). */
  times?: readonly string[];
  /** The month's Hijri lines with the months in full ("Rajab 23"), see `hijriLine`. */
  hijriLines?: readonly string[];
  /** The same lines with the months short ("Raj 23"). */
  hijriShortLines?: readonly string[];
}

/** Without the month: any Hijri month at its widest day. */
const ANY_HIJRI_FULL = HIJRI_MONTHS.map((m) => hijriLine(m, 30));
const ANY_HIJRI_SHORT = HIJRI_SHORT.map((m) => hijriLine(m, 30));

function measureTable(k: number, base: TableSizes, labels: readonly string[], content: TableContent, full: boolean) {
  const value = base.value * k;
  const head = base.head * k;
  const small = base.small * k;
  const smallTracking = base.smallTracking * k;
  // As narrow as they hold: the date's cell the widest weekday (regular, small) beside the day's number
  // at its widest, "28" (semibold, the times' size); the Hijri column the month's widest Hijri date.
  // Each at least as wide as its header.
  const number = dateNumberWidth(value);
  const weekday = Math.max(...WEEKDAY_SHORT.map((d) => estimateTextWidth(d, small, false, smallTracking)));
  const date = Math.max(weekday + DATE_INNER_GAP + number, estimateTextWidth(DATE_HEADS[0], head)) + DATE_COLUMN_PAD;
  const lines = full ? (content.hijriLines ?? ANY_HIJRI_FULL) : (content.hijriShortLines ?? ANY_HIJRI_SHORT);
  const hijri = Math.max(estimateTextWidth(DATE_HEADS[1], head), ...lines.map((l) => estimateTextWidth(l, small, false, smallTracking))) + HIJRI_COLUMN_PAD;
  // Each column holds its widest time with the times' air. The estimate runs a little over, and every row
  // is set in the same weight, so a column is level top to bottom.
  const columns = labels.map((_, i) => estimateTextWidth(content.times?.[i] ?? WIDEST_TIME, value) + TABLE_COLUMN_PAD);
  // The headers are centred over their columns, so a long one ("Sunrise") may reach past its column's
  // edge into a short neighbour's spare room ("Fajr"), never into its neighbour's header. Where two would
  // come closer than the headers' air, both columns widen. The end columns hold their headers whole.
  const heads = labels.map((l) => estimateTextWidth(l, head));
  const last = columns.length - 1;
  columns[0] = Math.max(columns[0], heads[0] + HEAD_COLUMN_PAD);
  columns[last] = Math.max(columns[last], heads[last] + HEAD_COLUMN_PAD);
  for (let i = 0; i < last; i++) {
    const short = (heads[i] + heads[i + 1]) / 2 + HEAD_COLUMN_PAD - (columns[i] + columns[i + 1]) / 2;
    if (short > 0) {
      columns[i] += short;
      columns[i + 1] += short;
    }
  }
  const total = date + hijri + columns.reduce((a, b) => a + b, 0);
  return { value, head, small, smallTracking, date, weekday, number, hijri, columns, total };
}

function fitTable(avail: number, base: TableSizes, labels: readonly string[], content: TableContent, full: boolean) {
  let k = 1;
  let m = measureTable(k, base, labels, content, full);
  if (m.total > avail) {
    // In steps of half a percent, so little of the width is left unused.
    k = Math.floor((avail / m.total) * 200) / 200;
    m = measureTable(k, base, labels, content, full);
    while (m.total > avail && k > 0.3) {
      k = Math.round((k - 0.005) * 200) / 200;
      m = measureTable(k, base, labels, content, full);
    }
  }
  return { k, m };
}

function fitWithHeaders(avail: number, base: TableSizes, labels: readonly string[], content: TableContent, full: boolean) {
  let { k, m } = fitTable(avail, base, labels, content, full);
  if (k < 1) {
    // The full names crowd the times: the headers get smaller first (never shortened), then the rest.
    const head = Math.min(base.head, Math.max(MIN_HEAD_SIZE, base.head * HEAD_GIVE));
    const smaller = fitTable(avail, { ...base, head }, labels, content, full);
    if (smaller.m.value > m.value + 1e-9) ({ k, m } = smaller);
  }
  return { k, m };
}

/**
 * The table's columns for a width: every column sized to the widest thing it holds (its widest time with
 * clear air, its header centred over it). Where that doesn't fit, the headers get smaller first (their
 * full names always), then the whole table steps down together by one factor, never a single cell. What's left over is shared by the
 * six time columns. Pass the month's `content` to size the columns to what it really holds.
 */
export function layoutMonthTable(width: number, gutter: number, base: TableSizes, content: TableContent = {}): TableLayout {
  const avail = width - 2 * gutter;
  const labels = TABLE_PRAYERS.map((p) => p.label as string);
  // The Hijri months always short ("Raj 23"), so the times get the room.
  const { k, m } = fitWithHeaders(avail, base, labels, content, false);
  const spare = Math.max(0, avail - m.total) / m.columns.length;
  return {
    fit: k,
    value: m.value,
    head: m.head,
    small: m.small,
    smallTracking: m.smallTracking,
    labels,
    date: m.date,
    weekday: m.weekday,
    number: m.number,
    hijri: m.hijri,
    hijriFull: false,
    columns: m.columns.map((c) => c + spare),
  };
}

export interface MonthRow {
  date: Date;
  day: number;
  /** "Mon", "Fri". */
  weekday: string;
  weekdayLong: string;
  /** 0 Sunday to 6 Saturday: Fridays are tinted, and a hairline opens each week. */
  weekdayIndex: number;
  isToday: boolean;
  isPast: boolean;
  hijriDay: number;
  hijriMonthIndex: number;
  hijriMonth: string;
  hijriYear: string;
  /** "Sha 1" on the first day of a Hijri month, else the day alone. */
  hijriLabel: string;
  /** The date's top line: "Fri 1". */
  dateLine: string;
  /** The Hijri date under it, the month in full ("Rajab 23") and short ("Raj 23"). */
  hijriLine: string;
  hijriLineShort: string;
  hijriMonthStart: boolean;
  occasion: string | null;
  times: Record<string, Date | undefined>;
  /** Today only: the prayer still to come (none once Isha is in). */
  nextId?: string;
}

export interface MonthTable {
  rows: MonthRow[];
  todayIndex: number;
  /** The Hijri months the Gregorian month spans, in order. */
  hijriMonths: { index: number; name: string; year: string }[];
  /** "Rajab and Shaban 1448". */
  hijriEnglish: string;
}

export interface MonthTableInput {
  coords: { latitude: number; longitude: number };
  year: number;
  /** 0 to 11. */
  month: number;
  calcMethod: string;
  asrMadhab: string;
  /** Today in the place's calendar (local components), from `localDayAnchor`. */
  today: Date;
  now?: number;
}

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export function buildMonthTable({ coords, year, month, calcMethod, asrMadhab, today, now = Date.now() }: MonthTableInput): MonthTable {
  const days = new Date(year, month + 1, 0).getDate();
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const rows: MonthRow[] = Array.from({ length: days }, (_, i) => {
    // Midday local components for the place's calendar day; adhan reads the components.
    const date = new Date(year, month, i + 1, 12);
    const pt = getPrayerTimes(coords, date, calcMethod, asrMadhab);
    const times: Record<string, Date | undefined> = Object.fromEntries(pt.listRows.map((r) => [r.id, r.time as Date]));
    const isToday = sameDay(date, today);
    const h = hijriParts(date);
    const hijriMonthStart = h.day === 1;
    const hijriLabel = hijriMonthStart ? `${HIJRI_MARK[h.monthIndex - 1] ?? ''} 1`.trim() : String(h.day);
    const nextId = isToday ? TABLE_PRAYERS.find((p) => (times[p.id]?.getTime() ?? -Infinity) > now)?.id : undefined;
    return {
      date,
      day: i + 1,
      weekday: WEEKDAY_SHORT[date.getDay()],
      weekdayLong: date.toLocaleDateString('en-US', { weekday: 'long' }),
      weekdayIndex: date.getDay(),
      isToday,
      isPast: !isToday && date.getTime() < todayStart,
      hijriDay: h.day,
      hijriMonthIndex: h.monthIndex,
      hijriMonth: h.month,
      hijriYear: h.year,
      hijriLabel,
      dateLine: dateLine(WEEKDAY_SHORT[date.getDay()], i + 1),
      hijriLine: hijriLine(h.month, h.day),
      hijriLineShort: hijriLine(h.short, h.day),
      hijriMonthStart,
      occasion: importantDateFor(date),
      times,
      nextId,
    };
  });

  const hijriMonths: MonthTable['hijriMonths'] = [];
  for (const r of rows) {
    const last = hijriMonths[hijriMonths.length - 1];
    if (!last || last.index !== r.hijriMonthIndex) hijriMonths.push({ index: r.hijriMonthIndex, name: r.hijriMonth, year: r.hijriYear });
  }
  const sameYear = hijriMonths.every((m) => m.year === hijriMonths[0]?.year);
  const hijriEnglish = sameYear
    ? `${joinAnd(hijriMonths.map((m) => m.name))} ${hijriMonths[0]?.year ?? ''}`.trim()
    : joinAnd(hijriMonths.map((m) => `${m.name} ${m.year}`));

  return { rows, todayIndex: rows.findIndex((r) => r.isToday), hijriMonths, hijriEnglish };
}

function joinAnd(parts: string[]): string {
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}
