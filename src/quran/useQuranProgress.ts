import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { setGoalReminders, type GoalReminderPlan } from '../utils/notifications';
import { dayKey, EMPTY_LOG, goalStatus, goalTitle, reminderBody, upgradeGoal, type Goal, type GoalStatus, type NewGoal, type ReadingLog } from './goals';

const GOALS_KEY = 'athannow.quran.goals.v1';
const LOG_KEY = 'athannow.quran.reading.v1';
// Days of reading kept: enough for a long khatm goal, small enough to stay quick.
const KEEP_DAYS = 400;

export interface QuranProgress {
  goals: Goal[];
  statuses: GoalStatus[];
  addGoal: (goal: NewGoal) => void;
  updateGoal: (id: string, goal: NewGoal) => void;
  /** Ticks (or unticks) a goal as done today. */
  toggleToday: (id: string) => void;
  /** Ticks (or unticks) a goal as finished. */
  setFinished: (id: string, finished: boolean) => void;
  removeGoal: (id: string) => void;
  /** A page has been read for a while today. */
  markRead: (page: number) => void;
  /** A surah's recitation reached its end today. */
  markHeard: (surah: number) => void;
}

/** Goals and the reading towards them, saved on the device. */
export function useQuranProgress(): QuranProgress {
  const [goals, setGoals] = useState<Goal[]>([]);
  const [log, setLog] = useState<ReadingLog>(EMPTY_LOG);
  const [ready, setReady] = useState(false);
  // The date rolls over while the app is open, so statuses are worked out against a clock that ticks.
  const [today, setToday] = useState(dayKey());

  useEffect(() => {
    Promise.all([AsyncStorage.getItem(GOALS_KEY), AsyncStorage.getItem(LOG_KEY)])
      .then(([g, l]) => {
        if (g) setGoals((JSON.parse(g) as unknown[]).map(upgradeGoal).filter((x): x is Goal => !!x));
        if (l) setLog({ ...EMPTY_LOG, ...JSON.parse(l) });
      })
      .catch(() => {})
      .finally(() => setReady(true));
    const id = setInterval(() => setToday(dayKey()), 60000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (ready) AsyncStorage.setItem(GOALS_KEY, JSON.stringify(goals)).catch(() => {});
  }, [goals, ready]);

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

  const markRead = useCallback((page: number) => {
    const key = dayKey();
    setLog((l) => {
      const list = l.days[key] ?? [];
      if (list.includes(page)) return l;
      return { ...l, days: trim({ ...l.days, [key]: [...list, page] }) };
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

  const addGoal = useCallback((goal: NewGoal) => {
    setGoals((gs) => [...gs, { ...goal, id: `${Date.now()}-${Math.round(Math.random() * 1e6)}`, startedOn: dayKey(), createdAt: Date.now() }]);
  }, []);
  const updateGoal = useCallback((id: string, goal: NewGoal) => setGoals((gs) => gs.map((g) => (g.id === id ? { ...g, ...goal } : g))), []);
  const removeGoal = useCallback((id: string) => setGoals((gs) => gs.filter((g) => g.id !== id)), []);
  const toggleToday = useCallback(
    (id: string) =>
      setGoals((gs) =>
        gs.map((g) => {
          if (g.id !== id) return g;
          const key = dayKey();
          const checked = g.checked ?? [];
          // Kept to the last year of ticks.
          const next = checked.includes(key) ? checked.filter((d) => d !== key) : [...checked, key].slice(-366);
          return { ...g, checked: next };
        }),
      ),
    [],
  );
  const setFinished = useCallback((id: string, finished: boolean) => setGoals((gs) => gs.map((g) => (g.id === id ? { ...g, finished } : g))), []);

  const statuses = useMemo(() => goals.map((g) => goalStatus(g, log)), [goals, log, today]); // eslint-disable-line react-hooks/exhaustive-deps

  // The reminders, booked again only when what they say or when they come changes. A goal read
  // in full (the Quran by a date, a surah in your own time) reminds no more.
  const plans = useMemo<GoalReminderPlan[]>(
    () =>
      statuses
        .filter((s) => s.goal.reminder && s.detail !== 'Finished')
        .map(({ goal: g }) => ({
          id: g.id,
          title: goalTitle(g),
          body: reminderBody(g),
          hour: g.reminder!.hour,
          minute: g.reminder!.minute,
          weekdays: g.schedule.kind === 'days' ? [...g.schedule.days].sort() : undefined,
        })),
    [statuses],
  );
  const planKey = JSON.stringify(plans);
  const lastPlan = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || lastPlan.current === planKey) return;
    lastPlan.current = planKey;
    setGoalReminders(plans).catch(() => {});
  }, [planKey, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  return { goals, statuses, addGoal, updateGoal, removeGoal, toggleToday, setFinished, markRead, markHeard };
}
