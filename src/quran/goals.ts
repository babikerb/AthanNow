// Reading goals and what counts towards them. A goal is what to read (some pages, some juz, a surah,
// or the whole Quran) and when (every day, on chosen days, by a date, or in your own time).
// Everything stays on the device.
import { getSurah } from '../data/surahs';
import { SURAH_PAGES, TOTAL_PAGES } from '../data/surahPages';

export type GoalTarget =
  | { kind: 'pages'; count: number }
  | { kind: 'juz'; count: number }
  | { kind: 'surah'; surah: number }
  | { kind: 'quran' };

export type GoalSchedule =
  /** The target each day. */
  | { kind: 'daily' }
  /** The target on these weekdays (0 is Sunday). */
  | { kind: 'days'; days: number[] }
  /** The target in all, by this date (yyyy-mm-dd), shared out over the days left. */
  | { kind: 'by'; date: string }
  /** The target in all, whenever. */
  | { kind: 'open' };

/** A time of day for a goal's reminder, in local time. */
export interface GoalReminder {
  hour: number;
  minute: number;
}

export interface Goal {
  id: string;
  target: GoalTarget;
  schedule: GoalSchedule;
  /** A notification at this time on the days the goal is due. */
  reminder?: GoalReminder;
  /** Days (yyyy-mm-dd) the reader ticked it as done. Only they can: nothing is ticked for them. */
  checked?: string[];
  /** Ticked as finished (a goal in all: the Quran by a date, a surah in your own time). */
  finished?: boolean;
  /** yyyy-mm-dd: reading from this day on counts towards a goal in all (by a date, own time). */
  startedOn: string;
  createdAt: number;
}

export type NewGoal = Pick<Goal, 'target' | 'schedule' | 'reminder'>;

/** Pages read each day (a page counts after a little while on it), and surahs heard to the end. */
export interface ReadingLog {
  days: Record<string, number[]>;
  heard: Record<string, number[]>;
}

export const EMPTY_LOG: ReadingLog = { days: {}, heard: {} };

const JUZ_PAGES = 20;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** yyyy-mm-dd in local time. */
export function dayKey(d = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function fromKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function daysBetween(a: string, b: string): number {
  return Math.round((fromKey(b).getTime() - fromKey(a).getTime()) / 86400000);
}

export function surahPages(surah: number): number[] {
  const [a, b] = SURAH_PAGES[surah] ?? [1, 1];
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}

/** The pages a target asks for, as a count of pages (a surah's or the Quran's pages in full). */
function targetPages(t: GoalTarget): number {
  if (t.kind === 'pages') return t.count;
  if (t.kind === 'juz') return t.count * JUZ_PAGES;
  if (t.kind === 'surah') return surahPages(t.surah).length;
  return TOTAL_PAGES;
}

function amount(t: GoalTarget): string {
  if (t.kind === 'pages') return t.count === 1 ? 'A Page' : `${t.count} Pages`;
  if (t.kind === 'juz') return t.count === 1 ? 'A Juz' : `${t.count} Juz`;
  if (t.kind === 'surah') return getSurah(t.surah)?.transliteration ?? `Surah ${t.surah}`;
  return 'The Quran';
}

export function shortDate(key: string): string {
  const d = fromKey(key);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

function dayList(days: number[]): string {
  const sorted = [...days].sort();
  if (sorted.length === 7) return 'Each Day';
  if (sorted.length === 5 && sorted.every((d) => d >= 1 && d <= 5)) return 'On Weekdays';
  if (sorted.length === 2 && sorted[0] === 0 && sorted[1] === 6) return 'On Weekends';
  if (sorted.length === 1) return `Each ${WEEKDAYS[sorted[0]]}`;
  return `On ${sorted.map((d) => WEEKDAYS_SHORT[d]).join(', ')}`;
}

export function goalTitle(g: Pick<Goal, 'target' | 'schedule'>): string {
  const what = amount(g.target);
  switch (g.schedule.kind) {
    case 'daily':
      return `${what} Each Day`;
    case 'days':
      return `${what} ${dayList(g.schedule.days)}`;
    case 'by':
      return `${g.target.kind === 'quran' ? 'Finish the Quran' : what} by ${shortDate(g.schedule.date)}`;
    default:
      return g.target.kind === 'quran' ? 'Finish the Quran' : g.target.kind === 'surah' ? `Read ${what}` : `Read ${what}`;
  }
}

export interface GoalStatus {
  goal: Goal;
  title: string;
  /** Due today: it counts towards today's rings. */
  today: boolean;
  done: boolean;
  /** 0..1 towards today (or, in your own time, towards the whole). */
  progress: number;
  /** "Done for today", "1 of 2 pages", "Next on Friday", "42% read". */
  detail: string;
  /** Times in a row it was ticked when due (days for a daily goal, its days for one on chosen days). */
  streak: number;
}

/** Whether a goal is due on a day (yyyy-mm-dd): every day, its weekdays, or each day up to its date. */
function dueOn(g: Goal, key: string): boolean {
  if (g.schedule.kind === 'daily') return true;
  if (g.schedule.kind === 'days') return g.schedule.days.includes(fromKey(key).getDay());
  if (g.schedule.kind === 'by') return key <= g.schedule.date;
  return false;
}

/**
 * The run of ticks up to today: each day it was due and ticked adds one, days it wasn't due are passed
 * over, and today not yet ticked doesn't break it (there's still time). A goal in your own time has none.
 */
export function goalStreak(g: Goal, now = new Date()): number {
  if (g.schedule.kind === 'open') return 0;
  const ticks = new Set(g.checked ?? []);
  const today = dayKey(now);
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let n = 0;
  for (let i = 0; i < 366; i++, d.setDate(d.getDate() - 1)) {
    const key = dayKey(d);
    if (!dueOn(g, key)) continue;
    if (ticks.has(key)) n++;
    else if (key !== today) break;
  }
  return n;
}

/** Pages of a target covered by a set of read pages (and, for a surah, hearing it in full). */
function covered(t: GoalTarget, read: Set<number>, heard: Set<number>): number {
  if (t.kind === 'surah') {
    const pages = surahPages(t.surah);
    return heard.has(t.surah) ? pages.length : pages.filter((p) => read.has(p)).length;
  }
  return read.size;
}

function nextDue(days: number[], from: Date): string {
  for (let i = 1; i <= 7; i++) {
    const d = (from.getDay() + i) % 7;
    if (days.includes(d)) return i === 1 ? 'Due tomorrow' : `Next on ${WEEKDAYS[d]}`;
  }
  return 'Not scheduled';
}

/**
 * How a goal stands today, with its streak. Done only when the reader has ticked it (for today, or as finished):
 * nothing is ticked for them from what they read.
 */
export function goalStatus(g: Goal, log: ReadingLog, now = new Date()): GoalStatus {
  return { ...statusOf(g, log, now), streak: goalStreak(g, now) };
}

function statusOf(g: Goal, _log: ReadingLog, now: Date): Omit<GoalStatus, 'streak'> {
  const today = dayKey(now);
  const title = goalTitle(g);
  const need = targetPages(g.target);
  const unit = (n: number) => (n === 1 ? 'page' : 'pages');
  const ticked = (g.checked ?? []).includes(today);
  const amountToday = (pages: number) =>
    g.target.kind === 'surah' ? `Read ${getSurah(g.target.surah)?.transliteration ?? 'the surah'}` : `${pages} ${unit(pages)}`;

  if (g.finished) return { goal: g, title, today: false, done: true, progress: 1, detail: 'Finished' };

  // Each day (or on chosen days).
  if (g.schedule.kind === 'daily' || g.schedule.kind === 'days') {
    const due = g.schedule.kind === 'daily' || g.schedule.days.includes(now.getDay());
    if (!due) return { goal: g, title, today: false, done: false, progress: 0, detail: nextDue(g.schedule.kind === 'days' ? g.schedule.days : [], now) };
    return { goal: g, title, today: true, done: ticked, progress: ticked ? 1 : 0, detail: ticked ? 'Done today' : `${amountToday(need)} today` };
  }

  // In your own time: done when ticked as finished.
  if (g.schedule.kind === 'open') {
    return { goal: g, title, today: false, done: false, progress: 0, detail: 'In your own time. Tick it when finished.' };
  }

  // By a date: the whole shared out evenly over the days from its start, ticked day by day.
  const total = Math.max(1, daysBetween(g.startedOn, g.schedule.date) + 1);
  const perDay = Math.max(1, Math.ceil(need / total));
  const overdue = daysBetween(today, g.schedule.date) < 0;
  return {
    goal: g,
    title,
    today: !overdue,
    done: ticked,
    progress: ticked ? 1 : 0,
    detail: overdue ? `Past ${shortDate(g.schedule.date)}. Tick it when finished.` : ticked ? 'Done today' : `About ${amountToday(perDay)} today`,
  };
}

/** Goals saved before goals were built from parts, in today's shape. */
export function upgradeGoal(raw: unknown): Goal | null {
  const g = raw as Record<string, unknown>;
  if (!g || typeof g !== 'object') return null;
  if (g.target && g.schedule) return g as unknown as Goal;
  const base = { id: String(g.id ?? Date.now()), createdAt: Number(g.createdAt ?? Date.now()) };
  const started = typeof g.startedOn === 'string' ? g.startedOn : dayKey(new Date(base.createdAt));
  if (g.kind === 'pages') return { ...base, startedOn: started, target: { kind: 'pages', count: Number(g.pages) || 1 }, schedule: { kind: 'daily' } };
  if (g.kind === 'surah') {
    return { ...base, startedOn: started, target: { kind: 'surah', surah: Number(g.surah) || 1 }, schedule: g.when === 'friday' ? { kind: 'days', days: [5] } : { kind: 'daily' } };
  }
  if (g.kind === 'khatm') {
    if (!g.days) return { ...base, startedOn: started, target: { kind: 'quran' }, schedule: { kind: 'open' } };
    const end = fromKey(started);
    end.setDate(end.getDate() + Number(g.days) - 1);
    return { ...base, startedOn: started, target: { kind: 'quran' }, schedule: { kind: 'by', date: dayKey(end) } };
  }
  return null;
}

/** The line under the greeting: what's done, then what's still open. */
export function todaySummary(statuses: GoalStatus[]): string {
  const due = statuses.filter((s) => s.today);
  if (!statuses.length) return 'Set a goal to keep the Quran close each day.';
  if (!due.length) return 'Nothing due today. Read in your own time.';
  const done = due.filter((s) => s.done);
  const open = due.filter((s) => !s.done);
  if (!open.length) return 'Everything for today is done.';
  const lead = done.length ? `${done.map((s) => s.title).join(' and ')} ${done.length === 1 ? 'is' : 'are'} done. ` : '';
  return `${lead}${open[0].title} is still open.`;
}

/** "One to Go Today", "All Done Today". */
export function todayHeadline(statuses: GoalStatus[]): string {
  const open = statuses.filter((s) => s.today && !s.done).length;
  if (!statuses.some((s) => s.today)) return 'Your Goals';
  if (open === 0) return 'All Done Today';
  const words = ['None', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'];
  return `${words[open] ?? open} to Go Today`;
}

/** "8:00 PM" (or "20:00"), for a reminder. */
export function reminderClock(r: GoalReminder, use24Hour = false): string {
  const d = new Date();
  d.setHours(r.hour, r.minute, 0, 0);
  try {
    return d.toLocaleTimeString([], { hour: use24Hour ? '2-digit' : 'numeric', minute: '2-digit', hour12: !use24Hour });
  } catch {
    return `${r.hour}:${String(r.minute).padStart(2, '0')}`;
  }
}

/** The words of a goal's reminder. */
export function reminderBody(g: Pick<Goal, 'target' | 'schedule'>): string {
  if (g.target.kind === 'surah') return `Time to read ${getSurah(g.target.surah)?.transliteration ?? 'your surah'}.`;
  if (g.schedule.kind === 'by') return `A little today keeps you on track for ${shortDate(g.schedule.date)}.`;
  if (g.schedule.kind === 'open') return 'A good moment to read a little.';
  return "Time for today's reading.";
}
