import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { setGoalReminders, type GoalReminderPlan } from '../utils/notifications';
import { noteGoodMoment } from '../utils/review';
import { dayKey, EMPTY_LOG, goalFromOld, pagesLabel, readOn, streakOf, type DailyGoal, type ReadingLog } from './goals';

const GOAL_KEY = 'athannow.quran.dailyGoal.v1';
/** Goals as they were kept before they were made simple: read once, to carry the goal over. */
const OLD_GOALS_KEY = 'athannow.quran.goals.v1';
const LOG_KEY = 'athannow.quran.reading.v1';
// Days of reading kept: enough for any streak, small enough to stay quick.
const KEEP_DAYS = 400;

export interface QuranProgress {
  /** The goal (pages a day); null when none is set. */
  goal: DailyGoal | null;
  setGoal: (goal: DailyGoal | null) => void;
  /** Pages read today. */
  readToday: number;
  /** 0 to 1 towards today's goal (0 with none). */
  fraction: number;
  done: boolean;
  /** Days in a row the goal was met. */
  streak: number;
  /** Surahs heard to the end today. */
  heardToday: number[];
  /** Pages read today. */
  pagesToday: number[];
  /** The reader marked a page read today, or took the mark off. */
  markRead: (page: number) => void;
  unmarkRead: (page: number) => void;
  /** Pages read away from the app, counted by hand: one more or one fewer today. */
  countRead: (delta: 1 | -1) => void;
  /** A surah's recitation reached its end today. */
  markHeard: (surah: number) => void;
}

/** The goal and the reading towards it, saved on the device. */
export function useQuranProgress(): QuranProgress {
  const [goal, setGoalState] = useState<DailyGoal | null>(null);
  const [log, setLog] = useState<ReadingLog>(EMPTY_LOG);
  const [ready, setReady] = useState(false);
  // The date rolls over while the app is open, so today is worked out against a clock that ticks.
  const [today, setToday] = useState(dayKey());

  useEffect(() => {
    Promise.all([AsyncStorage.getItem(GOAL_KEY), AsyncStorage.getItem(OLD_GOALS_KEY), AsyncStorage.getItem(LOG_KEY)])
      .then(([g, old, l]) => {
        if (g) setGoalState(JSON.parse(g) as DailyGoal | null);
        else if (old) setGoalState(goalFromOld(JSON.parse(old)));
        if (l) setLog({ ...EMPTY_LOG, ...JSON.parse(l) });
      })
      .catch(() => {})
      .finally(() => setReady(true));
    const id = setInterval(() => setToday(dayKey()), 60000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (ready) AsyncStorage.setItem(GOAL_KEY, JSON.stringify(goal)).catch(() => {});
  }, [goal, ready]);

  // Written a moment after the last change, so turning pages doesn't write on every one.
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!ready) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => AsyncStorage.setItem(LOG_KEY, JSON.stringify(log)).catch(() => {}), 800);
  }, [log, ready]);

  const trim = (days: Record<string, number[]>) => {
    const keys = Object.keys(days).sort();
    if (keys.length <= KEEP_DAYS) return days;
    const out: Record<string, number[]> = {};
    for (const k of keys.slice(-KEEP_DAYS)) out[k] = days[k];
    return out;
  };

  const trimCount = (days: Record<string, number>) => {
    const keys = Object.keys(days).sort();
    if (keys.length <= KEEP_DAYS) return days;
    const out: Record<string, number> = {};
    for (const k of keys.slice(-KEEP_DAYS)) out[k] = days[k];
    return out;
  };

  const markRead = useCallback((page: number) => {
    const key = dayKey();
    setLog((l) => {
      const list = l.days[key] ?? [];
      if (list.includes(page)) return l;
      return { ...l, days: trim({ ...l.days, [key]: [...list, page] }) };
    });
  }, []);

  const unmarkRead = useCallback((page: number) => {
    const key = dayKey();
    setLog((l) => {
      const list = l.days[key] ?? [];
      if (!list.includes(page)) return l;
      return { ...l, days: { ...l.days, [key]: list.filter((p) => p !== page) } };
    });
  }, []);

  const countRead = useCallback((delta: 1 | -1) => {
    const key = dayKey();
    setLog((l) => {
      const extra = l.extra?.[key] ?? 0;
      if (delta > 0) return { ...l, extra: trimCount({ ...l.extra, [key]: extra + 1 }) };
      // One fewer: a page counted by hand first, else the page marked last.
      if (extra > 0) return { ...l, extra: { ...l.extra, [key]: extra - 1 } };
      const list = l.days[key] ?? [];
      if (!list.length) return l;
      return { ...l, days: { ...l.days, [key]: list.slice(0, -1) } };
    });
  }, []);

  const markHeard = useCallback((surah: number) => {
    const key = dayKey();
    setLog((l) => {
      const list = l.heard[key] ?? [];
      if (list.includes(surah)) return l;
      return { ...l, heard: trim({ ...l.heard, [key]: [...list, surah] }) };
    });
  }, []);

  const setGoal = useCallback((g: DailyGoal | null) => setGoalState(g), []);

  const readToday = readOn(log, today);
  const fraction = goal ? Math.min(1, readToday / goal.pages) : 0;
  const done = !!goal && readToday >= goal.pages;
  // The day's reading just done (not already done when the app opened): a good moment to ask for a rating.
  const wasDone = useRef<boolean | null>(null);
  useEffect(() => {
    if (!ready) return;
    if (wasDone.current === false && done) noteGoodMoment().catch(() => {});
    wasDone.current = done;
  }, [ready, done]);
  const streak = useMemo(() => (goal ? streakOf(goal, log) : 0), [goal, log, today]); // eslint-disable-line react-hooks/exhaustive-deps

  // The reminder, booked again only when it changes: each day at its time, but not today once the
  // day's pages are read.
  const plans = useMemo<GoalReminderPlan[]>(() => {
    if (!goal?.reminder) return [];
    const skipDay = done ? today : undefined;
    const data = { openGoals: true };
    const list: GoalReminderPlan[] = [
      {
        id: 'daily',
        title: 'Your reading',
        body: `Read ${pagesLabel(goal.pages).toLowerCase()} today, then tick off today in your goal.`,
        hour: goal.reminder.hour,
        minute: goal.reminder.minute,
        skipDay,
        data,
      },
    ];
    // The streak reminder: late in the evening (an hour and a half after the reminder, from 9 PM, by
    // 11:30 PM at the latest), if the day still isn't ticked off.
    if (goal.streakReminder !== false) {
      const at = Math.min(23 * 60 + 30, Math.max(21 * 60, goal.reminder.hour * 60 + goal.reminder.minute + 90));
      list.push({
        id: 'streak',
        title: 'Keep your streak',
        body: "Today ends at midnight. Read and tick off today's pages to keep it going.",
        hour: Math.floor(at / 60),
        minute: at % 60,
        skipDay,
        data,
      });
    }
    return list;
  }, [goal, done, today]);
  const planKey = JSON.stringify(plans);
  const lastPlan = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || lastPlan.current === planKey) return;
    lastPlan.current = planKey;
    setGoalReminders(plans).catch(() => {});
  }, [planKey, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // The same object until something in it changes, so what's given it doesn't redraw for nothing.
  const heardToday = log.heard[today];
  const pagesToday = log.days[today];
  return useMemo(
    () => ({
      goal,
      setGoal,
      readToday,
      fraction,
      done,
      streak,
      heardToday: heardToday ?? [],
      pagesToday: pagesToday ?? [],
      markRead,
      unmarkRead,
      countRead,
      markHeard,
    }),
    [goal, setGoal, readToday, fraction, done, streak, heardToday, pagesToday, markRead, unmarkRead, countRead, markHeard],
  );
}
