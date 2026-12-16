/**
 * When to ask for an App Store rating: only someone who keeps coming back, at a good moment (a test
 * gone well, the day's reading done, or simply opening the app on another day once they've used it a
 * while), and rarely. The prompt is Apple's own; iOS still decides whether it shows (at most three
 * times a year, never in TestFlight), so this only picks moments worth offering.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requestReview } from 'quran-reader';

const KEY = 'athannow_review';
/** Used on this many different days, and for this long, before the first ask. */
const MIN_DAYS_USED = 5;
const MIN_DAYS_SINCE_FIRST = 7;
/** A day-count ask (no particular moment) waits for more use than a good moment does. */
const MIN_DAYS_USED_QUIET = 12;
/** Between asks, by our own count (iOS keeps its own too). */
const BETWEEN_ASKS_DAYS = 120;
/** A short pause after the moment, so the prompt never lands on top of what just happened. */
const DELAY_MS = 1500;

type State = { first: number; days: string[]; lastAsked?: number };

const DAY = 86_400_000;
const dayKey = (d = new Date()) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

async function load(): Promise<State> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as State;
  } catch {}
  return { first: Date.now(), days: [] };
}

const save = (s: State) => AsyncStorage.setItem(KEY, JSON.stringify(s)).catch(() => {});

/** Called as the app opens: counts the day, and on a later day of steady use may ask quietly. */
export async function noteAppOpened(): Promise<void> {
  const s = await load();
  const today = dayKey();
  if (!s.days.includes(today)) s.days = [...s.days, today].slice(-60);
  await save(s);
  if (s.days.length >= MIN_DAYS_USED_QUIET) await ask(s);
}

/** A good moment (a test that went well, the day's reading done): asks, if it's time. */
export async function noteGoodMoment(): Promise<void> {
  await ask(await load());
}

/** Once a launch at most (several places may find a good moment at once). */
let askedThisLaunch = false;

async function ask(s: State): Promise<void> {
  const now = Date.now();
  if (askedThisLaunch) return;
  if (s.days.length < MIN_DAYS_USED) return;
  if (now - s.first < MIN_DAYS_SINCE_FIRST * DAY) return;
  if (s.lastAsked && now - s.lastAsked < BETWEEN_ASKS_DAYS * DAY) return;
  askedThisLaunch = true;
  s.lastAsked = now;
  await save(s);
  setTimeout(() => requestReview(), DELAY_MS);
}
