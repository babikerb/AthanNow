// The reading goal: one number, pages a day, ticked off by the reader in the goal. Optionally a
// reminder, and a streak reminder late in the day. Everything stays on the device.
import { TOTAL_PAGES } from '../data/surahPages';

export interface GoalReminder {
  hour: number;
  minute: number;
}

export interface DailyGoal {
  /** Pages to read each day. */
  pages: number;
  /** A notification at this time each day, until the day's pages are read. */
  reminder?: GoalReminder;
  /** Late in the evening, if the day isn't ticked off: the streak ends at midnight. On unless turned off. */
  streakReminder?: boolean;
  /** yyyy-mm-dd: the streak counts from this day. */
  startedOn: string;
  /** Goals before a change of pages, oldest first: days before `until` were read toward `pages`. */
  earlier?: { until: string; pages: number }[];
}

/** The pages the goal asked of a day: the goal of that day, not today's. */
export function pagesOn(goal: DailyGoal, key: string): number {
  return goal.earlier?.find((e) => key < e.until)?.pages ?? goal.pages;
}

/** The goal with its pages changed from today, the days before still judged by what they asked. */
export function withPages(goal: DailyGoal, pages: number, today = dayKey()): DailyGoal {
  if (pages === goal.pages) return goal;
  const earlier = goal.earlier ?? [];
  // Changed again the same day: the days before keep the goal they had.
  const kept = earlier[earlier.length - 1]?.until === today ? earlier : [...earlier, { until: today, pages: goal.pages }];
  return { ...goal, pages, earlier: kept.slice(-50) };
}

/** The goals to choose from: a page, a few, half a juz, a juz. */
export const GOAL_CHOICES = [1, 2, 5, 10, 20] as const;

/** Pages marked read each day, pages counted by hand (read away from the app), and surahs heard to
 *  the end. */
export interface ReadingLog {
  days: Record<string, number[]>;
  heard: Record<string, number[]>;
  extra?: Record<string, number>;
}

export const EMPTY_LOG: ReadingLog = { days: {}, heard: {} };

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

/** "5 pages", "A juz", "Half a juz". */
export function pagesLabel(pages: number): string {
  if (pages === 20) return 'A juz';
  if (pages === 10) return 'Half a juz';
  return pages === 1 ? 'A page' : `${pages} pages`;
}

/** How long the whole Quran takes at this pace: "About a month", "About 4 months", "About a year and a half". */
export function khatmLabel(pages: number): string {
  const days = Math.ceil(TOTAL_PAGES / pages);
  if (days <= 31) return 'The whole Quran in about a month';
  const months = Math.round(days / 30.4);
  if (months < 12) return `The whole Quran in about ${months} months`;
  const years = days / 365;
  return years < 1.25 ? 'The whole Quran in about a year' : years < 1.75 ? 'The whole Quran in about a year and a half' : `The whole Quran in about ${Math.round(years)} years`;
}

/** Pages read on a day. */
export function readOn(log: ReadingLog, key: string): number {
  return (log.days[key]?.length ?? 0) + (log.extra?.[key] ?? 0);
}

/**
 * Days in a row the goal was met, up to today: today counts once met, and not yet meeting it today
 * doesn't break the run (there's still time).
 */
export function streakOf(goal: DailyGoal, log: ReadingLog, now = new Date()): number {
  const today = dayKey(now);
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let n = 0;
  for (let i = 0; i < 400; i++, d.setDate(d.getDate() - 1)) {
    const key = dayKey(d);
    if (key < goal.startedOn && key !== today) break;
    if (readOn(log, key) >= pagesOn(goal, key)) n++;
    else if (key !== today) break;
  }
  return n;
}

/**
 * The goal from goals kept before they were made simple: pages or juz each day become pages a day;
 * anything else becomes two pages a day. The first reminder is kept.
 */
export function goalFromOld(raw: unknown): DailyGoal | null {
  if (!Array.isArray(raw) || !raw.length) return null;
  const list = raw as { target?: { kind?: string; count?: number }; reminder?: GoalReminder; startedOn?: string }[];
  const daily = list.find((g) => g.target?.kind === 'pages' || g.target?.kind === 'juz');
  const pages = daily?.target ? (daily.target.kind === 'juz' ? (daily.target.count ?? 1) * 20 : (daily.target.count ?? 2)) : 2;
  const reminder = list.find((g) => g.reminder)?.reminder;
  return { pages: Math.max(1, Math.min(TOTAL_PAGES, pages)), reminder, startedOn: daily?.startedOn ?? dayKey() };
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
