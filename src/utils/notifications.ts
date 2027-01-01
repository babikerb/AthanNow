import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { athanVoice } from '../config/athanVoices';
import { PrayerKey, Settings } from '../context/SettingsContext';
import { getCelestialConfig, getPrayerTimes, lastThirdStart, prayerLabel } from './prayerEngine';
import { ayahText } from 'quran-reader';
import { ayahForDate, readingRef } from '../components/quran/AyahOfTheDay';
import { getSurah } from '../data/surahs';
import { localDayAnchor } from './time';

/** How many days ahead to schedule. Prayer times shift daily, so we use exact
 *  DATE triggers and refresh this window whenever the app opens or settings change.
 *  Exported so Settings' notification-transparency footer (plan §3.7) can state
 *  the real scheduling window instead of a hardcoded guess. */
export const DAYS_AHEAD = 7;

/** iOS keeps at most 64 pending local notifications and silently drops the rest.
 *  We schedule chronologically and stop before that ceiling so the SOONEST
 *  prayers always get both their reminder and their athan. Exported for the
 *  same reason as `DAYS_AHEAD` above. */
export const MAX_PENDING = 60;


/** Whether anything at all should be scheduled. */
export function anyNotificationEnabled(s: Settings): boolean {
  const n = s.notifications;
  return Object.values(n.athanEnabled).some(Boolean) || n.tahajjudEnabled || n.ayahEnabled;
}

export function configureNotificationHandler() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

/** Result of an `expo-notifications` permission check or request, surfaced
 *  verbatim (not collapsed to a boolean) so callers can implement the
 *  three-state ask/granted/permanently-denied flow (plan §4.2a). */
export interface NotificationPermissionState {
  status: Notifications.PermissionStatus;
  canAskAgain: boolean;
}

/** Checks the current notification permission without prompting. */
export async function getNotificationPermissionState(): Promise<NotificationPermissionState> {
  const { status, canAskAgain } = await Notifications.getPermissionsAsync();
  return { status, canAskAgain };
}

/** Prompts for notification permission (shows the OS dialog only when the
 *  permission hasn't been permanently denied) and returns the result. */
export async function requestNotificationPermissionState(): Promise<NotificationPermissionState> {
  const { status, canAskAgain } = await Notifications.requestPermissionsAsync();
  return { status, canAskAgain };
}

interface Coords {
  latitude: number;
  longitude: number;
  /** Used only to format clock times in notification text; the caller already passes it. */
  timezone?: string;
}

function dateTrigger(date: Date): Notifications.NotificationTriggerInput {
  return { type: Notifications.SchedulableTriggerInputTypes.DATE, date };
}

// Notification-text clock: no leading zero in 12-hour mode ('5:12 AM'), location timezone. Never throws: this runs inside the
// scheduler right after cancel-all, so a bad timezone string must degrade the text, not drop every notification.
function formatClock(date: Date, use24Hour: boolean, timeZone?: string): string {
  const base = { hour: use24Hour ? ('2-digit' as const) : ('numeric' as const), minute: '2-digit' as const, hour12: !use24Hour };
  try {
    return date.toLocaleTimeString([], { ...base, timeZone });
  } catch {
    try {
      return date.toLocaleTimeString([], base);
    } catch {
      return '';
    }
  }
}

// Quran goal reminders: repeating notifications at a time of day, on the days a goal is due. They
// are kept with the prayer notifications (which cancel everything before booking), so the latest
// plan is saved and booked again each time.
const GOAL_PREFIX = 'goal-';
const GOAL_REMINDERS_KEY = 'athannow.quran.goalReminders.v1';

export interface GoalReminderPlan {
  id: string;
  title: string;
  body: string;
  hour: number;
  minute: number;
  /** Weekdays, 0 for Sunday; every day when left out. */
  weekdays?: number[];
  /** yyyy-mm-dd: not on this day (today's reading is already done). Then the coming week is booked
   *  day by day instead of repeating, and booked again as the app opens. */
  skipDay?: string;
  /** Sent with it: what a tap opens. */
  data?: Record<string, unknown>;
}

async function storedGoalReminders(): Promise<GoalReminderPlan[]> {
  try {
    const raw = await AsyncStorage.getItem(GOAL_REMINDERS_KEY);
    return raw ? (JSON.parse(raw) as GoalReminderPlan[]) : [];
  } catch {
    return [];
  }
}

/** Books the goal reminders; returns how many pending notifications they take. */
async function bookGoalReminders(plans: GoalReminderPlan[]): Promise<number> {
  let n = 0;
  for (const p of plans) {
    const content: Notifications.NotificationContentInput = { title: p.title, body: p.body, sound: 'default', data: p.data };
    try {
      if (p.skipDay) {
        const now = new Date();
        for (let i = 0; i < 7; i++) {
          const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, p.hour, p.minute);
          const key = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
          if (key === p.skipDay || at <= now) continue;
          await Notifications.scheduleNotificationAsync({ identifier: `${GOAL_PREFIX}${p.id}-d${i}`, content, trigger: dateTrigger(at) });
          n++;
        }
      } else if (p.weekdays?.length) {
        for (const d of p.weekdays) {
          await Notifications.scheduleNotificationAsync({
            identifier: `${GOAL_PREFIX}${p.id}-${d}`,
            content,
            trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday: d + 1, hour: p.hour, minute: p.minute },
          });
          n++;
        }
      } else {
        await Notifications.scheduleNotificationAsync({
          identifier: `${GOAL_PREFIX}${p.id}`,
          content,
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: p.hour, minute: p.minute },
        });
        n++;
      }
    } catch {
      // One reminder failing never stops the rest (or the prayers after them).
    }
  }
  return n;
}

/** Saves the goal reminders and books them in place of the ones before, leaving the prayers alone. */
export function setGoalReminders(plans: GoalReminderPlan[]): Promise<void> {
  return serial(async () => {
    await AsyncStorage.setItem(GOAL_REMINDERS_KEY, JSON.stringify(plans)).catch(() => {});
    const pending = await Notifications.getAllScheduledNotificationsAsync();
    for (const r of pending) {
      if (r.identifier.startsWith(GOAL_PREFIX)) await Notifications.cancelScheduledNotificationAsync(r.identifier);
    }
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') return;
    await bookGoalReminders(plans);
  });
}

/**
 * Cancels everything and re-schedules the next `DAYS_AHEAD` days of athan,
 * Tahajjud notifications based on current settings + location.
 */
async function rescheduleNotificationsImpl(coords: Coords, settings: Settings): Promise<void> {
  await Notifications.cancelAllScheduledNotificationsAsync();
  // The goal reminders first: they repeat, so each takes one place for good.
  const goalCount = await bookGoalReminders(await storedGoalReminders());

  const { notifications } = settings;
  const now = new Date();
  const mins = notifications.reminderMinutesBefore || 0;

  // Everything for the coming days is gathered first, then booked by importance: iOS keeps only 64,
  // so the athans come first, then the reminders and the rest with the room left. If anything is
  // left out, one last notification at the end asks for the app to be opened to book more.
  type Item = { content: Notifications.NotificationContentInput; date: Date; athan: boolean };
  const items: Item[] = [];
  const add = (content: Notifications.NotificationContentInput, date: Date, athan = false) => {
    if (date > now) items.push({ content, date, athan });
  };
  const DAY_MS = 86_400_000;

  for (let offset = 0; offset < DAYS_AHEAD; offset++) {
    // The day as the place itself counts it (its own time zone), as Home and the widget do.
    const day = localDayAnchor(new Date(now.getTime() + offset * DAY_MS), coords.timezone);
    const { listRows } = getPrayerTimes(coords, day, settings.calcMethod, settings.asrMadhab);

    // The day's ayah, its meaning, half an hour after Fajr. A tap opens it in the mushaf.
    if (notifications.ayahEnabled) {
      const fajrAt = listRows.find((x) => x.id === 'fajr')!.time;
      const at = new Date(fajrAt.getTime() + 30 * 60_000);
      try {
        const r = ayahForDate(at);
        const translation = Array.from({ length: r.to - r.from + 1 }, (_, k) => ayahText(r.surah, r.from + k).translation).join(' ');
        add(
          { title: `Ayah of the day, ${getSurah(r.surah)?.transliteration ?? ''} ${readingRef(r)}`, body: translation, sound: 'default', data: { openAyah: { surah: r.surah, ayah: r.from } } },
          at,
        );
      } catch {
        // The ayah's text couldn't be read: no notification that day rather than none at all.
      }
    }

    // The night that ends at this day's Fajr.
    if (notifications.tahajjudEnabled) {
      const before = localDayAnchor(new Date(day.getTime() - DAY_MS), coords.timezone);
      const maghrib = getPrayerTimes(coords, before, settings.calcMethod, settings.asrMadhab).listRows.find((x) => x.id === 'maghrib')!.time;
      const fajr = listRows.find((x) => x.id === 'fajr')!.time;
      const fajrClock = formatClock(fajr, settings.use24Hour, coords.timezone);
      add(
        { title: 'Time for Tahajjud', body: `The last third of the night has begun. Fajr is at ${fajrClock}.`, sound: 'default', interruptionLevel: 'timeSensitive' },
        lastThirdStart(maghrib, fajr),
      );
    }

    // Two things per prayer: the athan at its time (the per-prayer toggle), and an optional
    // reminder `mins` before (0 = off).
    for (const row of listRows) {
      const key = row.id as PrayerKey;
      const time = row.time;
      if (!notifications.athanEnabled[key]) continue;
      const reminderAt = new Date(time.getTime() - mins * 60_000);
      // Clock times in the user's 12/24-hour preference, in the place's time zone.
      const clock = formatClock(time, settings.use24Hour, coords.timezone);
      const label = prayerLabel(key, time, coords.timezone);
      if (key !== 'sunrise') {
        if (mins > 0) add({ title: `${label} in ${mins} min`, body: `At ${clock}.`, interruptionLevel: 'timeSensitive' }, reminderAt);
        add(
          {
            // The name, and under it the name in Arabic: the time is the moment it arrives.
            title: label,
            body: getCelestialConfig(key).arabicName,
            sound: notifications.athanSound ? athanVoice(notifications.athanVoice).file : undefined,
            interruptionLevel: 'timeSensitive',
          },
          time,
          true,
        );
      } else {
        // Sunrise (the end of Fajr's time): the default tone, not the adhan.
        if (mins > 0) add({ title: `Sunrise in ${mins} min`, body: `Fajr time ends at ${clock}.`, sound: 'default', interruptionLevel: 'timeSensitive' }, reminderAt);
        add({ title: `Sunrise at ${clock}`, body: 'Fajr time has ended.', sound: 'default', interruptionLevel: 'timeSensitive' }, time, true);
      }
    }
  }

  // Room for the athans first (one place kept for the last word), soonest first, then the rest.
  const room = Math.max(0, MAX_PENDING - goalCount - 1);
  const byTime = (a: Item, b: Item) => a.date.getTime() - b.date.getTime();
  const athans = items.filter((x) => x.athan).sort(byTime).slice(0, room);
  const rest = items.filter((x) => !x.athan).sort(byTime).slice(0, room - athans.length);
  const booked = [...athans, ...rest].sort(byTime);
  for (const x of booked) await Notifications.scheduleNotificationAsync({ content: x.content, trigger: dateTrigger(x.date) });

  // Something was left out: the last athan booked is followed by a note to open the app, which
  // books the days after it.
  if (booked.length < items.length && athans.length) {
    const lastAthan = athans[athans.length - 1].date;
    await Notifications.scheduleNotificationAsync({
      // It comes just after the last athan booked, so there are none after it until the app is opened.
      content: { title: 'Your athans are paused', body: 'Open MyDeen to keep them coming.', sound: 'default' },
      trigger: dateTrigger(new Date(lastAthan.getTime() + 10 * 60_000)),
    });
  }
}

async function cancelAllNotificationsImpl(): Promise<void> {
  await Notifications.cancelAllScheduledNotificationsAsync();
}

/** No prayer notifications: everything cancelled but the goal reminders. */
export function clearPrayerNotifications(): Promise<void> {
  return serial(async () => {
    await Notifications.cancelAllScheduledNotificationsAsync();
    const { status } = await Notifications.getPermissionsAsync();
    if (status === 'granted') await bookGoalReminders(await storedGoalReminders());
  });
}

/** What is currently scheduled, read-only (never schedules or cancels anything). */
export interface ScheduledSummary {
  count: number;
}

export async function getScheduledSummary(): Promise<ScheduledSummary> {
  // iOS reports our DATE triggers back as relative time-interval triggers, so an absolute end date cannot be read
  // back; the count of pending requests is what can be stated truthfully.
  const all = await Notifications.getAllScheduledNotificationsAsync();
  return { count: all.length };
}

// One module-level queue for every call that mutates the pending schedule (cancel-all + ~60 awaited schedules). The
// scheduler hook already chains its own runs; callers outside it (Settings, background refresh) would otherwise be able
// to interleave with it and wipe or duplicate bookings.
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

export function rescheduleNotifications(coords: Coords, settings: Settings): Promise<void> {
  return serial(() => rescheduleNotificationsImpl(coords, settings));
}

export function cancelAllNotifications(): Promise<void> {
  return serial(cancelAllNotificationsImpl);
}
