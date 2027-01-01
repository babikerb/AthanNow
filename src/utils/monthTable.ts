import { importantDateFor } from './islamicDates';
import { hijriParts } from './hijri';
import { getPrayerTimes } from './prayerEngine';

/**
 * The month's timetable for the Calendar, as a masjid prints it: one row per day with the date, the
 * weekday and the Hijri day, then the six times. Pure, so it can be tested without the app.
 */

export const TABLE_PRAYERS = [
  { id: 'fajr', label: 'Fajr', short: 'Fajr' },
  { id: 'sunrise', label: 'Sunrise', short: 'Rise' },
  { id: 'dhuhr', label: 'Dhuhr', short: 'Dhuhr' },
  { id: 'asr', label: 'Asr', short: 'Asr' },
  { id: 'maghrib', label: 'Maghrib', short: 'Magh' },
  { id: 'isha', label: 'Isha', short: 'Isha' },
] as const;

/** The short form that marks the first day of a Hijri month in the table ("Sha 1"). */
export const HIJRI_MARK = ['Muh', 'Saf', 'Rab I', 'Rab II', 'Jum I', 'Jum II', 'Raj', 'Sha', 'Ram', 'Shw', 'Dhq', 'Dhh'];

/** Every label the table's Hijri column can hold on a month's first day ("Rab II 1" the widest). */
export const HIJRI_MARK_LABELS = HIJRI_MARK.map((m) => `${m} 1`);

/** The weekdays as the table's date column writes them, Sunday first. */
export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Advance widths of the system font (SF Pro Text), in ems, rounded up so whatever is sized from them
// is never cut: figures are tabular in the table, all one width.
const NARROW = new Set(['i', 'l', 'I', 'j', 't', 'f', 'r', ' ', ':', '.', ',', "'"]);
const WIDE = new Set(['m', 'w', 'M', 'W']);
function charEm(ch: string): number {
  if (/[0-9]/.test(ch)) return 0.64;
  if (NARROW.has(ch)) return ch === ' ' ? 0.3 : 0.34;
  if (WIDE.has(ch)) return 0.92;
  if (/[A-Z]/.test(ch)) return 0.72;
  return 0.6;
}

/**
 * About how wide a line of text is drawn, a little over rather than under, at `fontSize` points
 * (semibold a touch wider), with `tracking` points between letters. For sizing the table's columns to
 * what they hold, at one size of text.
 */
export function estimateTextWidth(text: string, fontSize: number, semibold = false, tracking = 0): number {
  let em = 0;
  for (const ch of text) em += charEm(ch);
  return Math.ceil(em * fontSize * (semibold ? 1.06 : 1) + tracking * text.length);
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
      hijriLabel: hijriMonthStart ? `${HIJRI_MARK[h.monthIndex - 1] ?? ''} 1`.trim() : String(h.day),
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
