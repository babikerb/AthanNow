import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, Linking, StyleSheet, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { OnboardingView, type OnboardingActionType } from 'onboarding';
// The Quran reader registers KFGQPC Hafs as its module is created: importing it makes sure that has
// happened before the greeting first draws.
import { HAFS_FONT } from 'quran-reader';

import { ATHAN_VOICES, athanVoice, DEFAULT_ATHAN_VOICE } from '../../config/athanVoices';
import { useLocation } from '../../context/LocationContext';
import { useOnboarding } from '../../context/OnboardingContext';
import { AsrMadhab, useSettings, type PrayerKey } from '../../context/SettingsContext';
import { useTheme } from '../../design/theme';
import { resolvePalette } from '../../design/tokens';
import { distanceKm } from '../../hooks/useLocation';
import { useStatusBarOverride } from '../../hooks/useStatusBar';
import { useTabBarHeight } from '../../hooks/useTabBarHeight';
import { control, palette, space, TOUCH_TARGET } from '../../theme/theme';
import { playAthanPreview, stopAthanPreview } from '../../utils/athanPreview';
import { calcMethodForCountry } from '../../utils/calcMethodDefaults';
import { getNotificationPermissionState, requestNotificationPermissionState } from '../../utils/notifications';
import { getCelestialConfig, getPrayerTimes, lastThirdStart } from '../../utils/prayerEngine';
import { formatClock, localDayAnchor } from '../../utils/time';
import { formatDistance } from '../../utils/units';
import { LocationSheet } from '../LocationSheet';
import type { ScenePeriod } from '../SkyScene';
import type { SkyLights } from '../sky/skyStage';
import { useHomeSky } from '../sky/homeSky';
import { useSkyWeather } from '../sky/weather';
import { moonPhase } from '../sky/moon';
import { HALO, SCENES, SKY_TONES, SKY_TONES_STRONG } from '../sky/palettes';
import { useAppStoreRating } from './appStoreRating';
import { DEFAULT_MINUTES_BEFORE, GROUND_SHOW, homeArc, KAABA, notificationSamples, periodNow } from './logic';
import { PREVIEW_AYAH } from './NotificationPreview';
import { OnboardingSky } from './OnboardingSky';
import { APP_VERSION } from '../../whatsNew';

void HAFS_FONT;

/**
 * The first-run setup as a native SwiftUI flow (modules/onboarding), over Home's own sky as it is right
 * now. React Native keeps the sky, the city sheet, the audio previews and every setting; the SwiftUI
 * layer shows the screens and sends each choice back here, where it's written to the same settings,
 * location and recitation stores the React Native setup (Onboarding.tsx) writes.
 *
 * The flow: Welcome (السلام عليكم written out), Where do you pray (location, a city, or Mecca), Prayer
 * times (with when Asr begins), Notifications (asked on tap), Choose notifications (which kinds, only
 * with notifications on), Choose your athan (only with the athan on), Bismillah. The reciter isn't
 * asked: the Quran tab keeps its default until it's changed there.
 *
 * The sky tours the day as the flow goes on: each step has a time of its own, in the day's order
 * (before dawn, sunrise, midday, the afternoon, sunset, night), its sun or moon low in a band of open
 * sky over the hills, just above the buttons, with the words and content kept above that band on every
 * screen. The last step fades into the real sky where the user is, now, with its weather: the sky Home
 * then shows.
 */

type Step = 'welcome' | 'location' | 'times' | 'notifications' | 'kinds' | 'athan' | 'bismillah';
type Notif = 'unknown' | 'undetermined' | 'asking' | 'granted' | 'denied';

// Leaving: the whole setup fades away over Home.
const LEAVE_MS = 500;
// On a first run Home is built only as the setup ends: the fade waits for its sky, this long at most.
const HOME_WAIT_MS = 900;
// Coming in: the sky draws first, as at any launch, and the words fade in over it just after.
const CONTENT_IN_MS = 280;
// The sky's crossfade from one step's time of day to the next.
const SKY_FADE_MS = 800;
const DAY_MS = 86_400_000;
// The five prayers, each with its athan (sunrise, not a prayer, has its own switch).
const PRAYERS: PrayerKey[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
// By the Kaaba every way faces it.
const nearKaaba = (km: number) => km < 5;
// The app's icon for the App Store card on the welcome step.
const APP_ICON = Image.resolveAssetSource(require('../../../assets/icon.png'))?.uri;

/**
 * Each step's sky until the last, in the order of the day, with its sun and moon placed as Home places
 * the real ones (across the open sky by `x`, up it by `h`, sized to fit): before dawn the moon low in
 * the west, the sun just up in the east, high at midday, lower in the afternoon, just set at sunset
 * (the lists, which take the sun's band), the moon up at night. A skipped step's sky is never shown;
 * the last step takes the real sky.
 */
const TOUR: Record<Exclude<Step, 'bismillah'>, { period: ScenePeriod; lights: SkyLights }> = {
  welcome: { period: 'fajr', lights: { sun: { x: 0.05, h: -0.16 }, moon: { x: 0.86, h: 0.4 } } },
  location: { period: 'sunrise', lights: { sun: { x: 0.1, h: 0.32 }, moon: { x: 0.9, h: -1 } } },
  times: { period: 'dhuhr', lights: { sun: { x: 0.5, h: 1 }, moon: { x: 0.9, h: -1 } } },
  notifications: { period: 'asr', lights: { sun: { x: 0.76, h: 0.62 }, moon: { x: 0.1, h: -1 } } },
  kinds: { period: 'maghrib', lights: { sun: { x: 0.92, h: -0.06 }, moon: { x: 0.1, h: -1 } } },
  athan: { period: 'isha', lights: { sun: { x: 0.5, h: -0.5 }, moon: { x: 0.2, h: 0.5 } } },
};
const TOUR_ORDER = Object.keys(TOUR) as Exclude<Step, 'bismillah'>[];
// The tour's open band is sized as Home's for its sun (a midday sun's), which the lights fit themselves to.
const TOUR_BAND: ScenePeriod = 'dhuhr';

/** "rgba(242,237,246,0.78)" or "#RRGGBB" as "#RRGGBBAA", for the native side. */
function hex8(c: string): string {
  const m = c.match(/^rgba?\(([^)]+)\)$/);
  if (!m) return c;
  const [r, g, b, a = '1'] = m[1].split(',').map((x) => x.trim());
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0').toUpperCase();
  return `#${h(+r)}${h(+g)}${h(+b)}${h(+a * 255)}`;
}

export function NativeOnboarding() {
  const { active, mode, finish } = useOnboarding();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const settings = useSettings();
  const { location, status, permission, hasRestored, refreshLocation, isDefault } = useLocation();
  // Home's sky as it is, held while the setup hands over so its own sky doesn't shift as it fades.
  const liveSky = useHomeSky();
  const [handing, setHanding] = useState(false);
  const heldSky = useRef(liveSky);
  if (!handing) heldSky.current = liveSky;
  const homeSky = heldSky.current;

  const [step, setStep] = useState<Step>('welcome');
  const [run, setRun] = useState(0);
  const [notif, setNotif] = useState<Notif>('unknown');
  const [playing, setPlaying] = useState<string | null>(null);
  const [previewsOff, setPreviewsOff] = useState(false);
  const [citySheet, setCitySheet] = useState(false);
  const [now] = useState(() => new Date());
  const leave = useRef(new Animated.Value(1)).current;
  const leaving = useRef(false);
  // The words and the city sheet mount once the sky is on screen, then fade in.
  const [contentIn, setContentIn] = useState(false);
  const contentFade = useRef(new Animated.Value(0)).current;
  const tabBarHeight = useTabBarHeight();
  // The reminder before each prayer's minutes, kept while it's off, to turn back on at.
  const lastMinutes = useRef(DEFAULT_MINUTES_BEFORE);

  useEffect(() => {
    if (!active) {
      // Closed: the next run starts again from the sky alone.
      setContentIn(false);
      return;
    }
    setStep('welcome');
    setRun((n) => n + 1);
    setNotif('unknown');
    leaving.current = false;
    leave.setValue(1);
    setContentIn(false);
    contentFade.setValue(0);
    // Two frames: the first draws the sky alone, the next brings the setup in over it.
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setContentIn(true));
    });
    getNotificationPermissionState()
      .then((p) => setNotif(p.status === 'granted' ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied'))
      .catch(() => setNotif('undetermined'));
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  useEffect(() => {
    if (!contentIn) return;
    const run = Animated.timing(contentFade, { toValue: 1, duration: t.reduceMotion ? t.motion.duration.reducedFade : CONTENT_IN_MS, easing: Easing.out(Easing.quad), useNativeDriver: true });
    run.start();
    return () => run.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentIn]);

  // The App Store card on the welcome step: the last rating seen at once, the store's as it answers.
  const rating = useAppStoreRating(active);

  useEffect(
    () => () => {
      stopAthanPreview();
    },
    [],
  );

  // First run picks the method for the user's country as soon as it's known; a replay keeps theirs.
  const country = location.countryCode;
  useEffect(() => {
    if (active && mode === 'initial' && country) settings.update({ calcMethod: calcMethodForCountry(country) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, mode, country]);

  const located = hasRestored && status === 'ready' && (location.isManual || permission === 'granted') && !isDefault;
  const locationOff = permission === 'denied' || status === 'denied';
  const km = distanceKm(location, KAABA);

  // Today's times where the user is, with their method and Asr.
  const tz = location.timezone;
  const coords = useMemo(() => ({ latitude: location.latitude, longitude: location.longitude }), [location.latitude, location.longitude]);
  const dayKey = useMemo(() => localDayAnchor(now, tz).getTime(), [now, tz]);
  const times = useMemo(() => {
    try {
      return getPrayerTimes(coords, new Date(dayKey), settings.calcMethod, settings.asrMadhab, now);
    } catch {
      return null;
    }
  }, [coords, dayKey, settings.calcMethod, settings.asrMadhab, now]);
  // The next prayer, for the last step: sunrise is a time, not a prayer, so before it, Dhuhr.
  const ready = useMemo(() => {
    if (!times) return null;
    if (times.nextPrayer !== 'Sunrise') return { id: times.nextPrayer.toLowerCase(), label: times.nextPrayer, time: times.nextPrayerTime };
    const dhuhr = times.listRows.find((r) => r.id === 'dhuhr');
    return dhuhr ? { id: dhuhr.id, label: dhuhr.label, time: dhuhr.time } : null;
  }, [times]);
  const asrTimes = useMemo(() => {
    const asrFor = (m: AsrMadhab) => {
      try {
        return getPrayerTimes(coords, new Date(dayKey), settings.calcMethod, m).listRows.find((r) => r.id === 'asr')?.time ?? null;
      } catch {
        return null;
      }
    };
    return { Standard: asrFor('Standard'), Hanafi: asrFor('Hanafi') };
  }, [coords, dayKey, settings.calcMethod]);
  const rowTime = (id: string) => times?.listRows.find((r) => r.id === id)?.time;
  const sunrise = rowTime('sunrise');
  const maghrib = rowTime('maghrib');
  // The sky's own times. Until the user's place is known the location is still Mecca's seed, whose
  // sky would be Mecca's hour (night there in an American afternoon), then cut to the real one as the
  // place comes in: so meanwhile the sky is drawn for the hour where the phone's clock is, at the
  // longitude its time zone stands for, and the real place only nudges it.
  const skyTimes = useMemo(() => {
    if (hasRestored && !isDefault) return times;
    try {
      const longitude = Math.max(-180, Math.min(180, -now.getTimezoneOffset() / 4));
      return getPrayerTimes({ latitude: KAABA.latitude, longitude }, now, settings.calcMethod, settings.asrMadhab, now);
    } catch {
      return times;
    }
  }, [hasRestored, isDefault, times, now, settings.calcMethod, settings.asrMadhab]);
  const skyTime = (id: string) => skyTimes?.listRows.find((r) => r.id === id)?.time;
  const skySunrise = skyTime('sunrise');
  const skyMaghrib = skyTime('maghrib');
  const clock = useCallback((d: Date) => formatClock(d, settings.use24Hour, tz), [settings.use24Hour, tz]);

  // ---- The sky: a tour of the day, then Home's as it is now ----
  // The real sky where the user is: the period and arc Home has (or would have), and its weather.
  const realPeriod: ScenePeriod = homeSky?.period ?? (skyTimes ? periodNow(now, skyTimes.currentPrayer, skyTime(skyTimes.currentPrayer)) : 'isha');
  const realArc = homeSky?.arc ?? (skySunrise && skyMaghrib ? homeArc(now, skySunrise, skyMaghrib) : 0.2);
  // The same forecast Home reads (and caches), asked for once the place is known, so it's in by the last step.
  const ownWeather = useSkyWeather(location.latitude, location.longitude, active && !homeSky && hasRestored && settings.accessibility.skyWeather && (!isDefault || step === 'bismillah'));
  const tour = step === 'bismillah' ? null : TOUR[step];
  // Calm and clear through the tour; only the last step's sky has the weather.
  const period: ScenePeriod = tour?.period ?? realPeriod;
  const arc = tour ? 0.5 : realArc;
  const skyWeather = tour ? null : homeSky ? homeSky.weather ?? null : ownWeather;
  // A new place (chosen, or found) brings its own sky in as a step's does: the new one fades in over
  // the last, sun, moon and colours together, never a cut.
  const placeKey = `${location.latitude.toFixed(2)},${location.longitude.toFixed(2)}`;
  const place = useRef({ key: placeKey, n: 0 });
  if (place.current.key !== placeKey) place.current = { key: placeKey, n: place.current.n + 1 };
  const ownMoon = useMemo(() => moonPhase(new Date(dayKey), location.latitude), [dayKey, location.latitude]);
  const moon = homeSky?.moon ?? ownMoon;
  const toneName = SCENES[period].full.tone;
  const tone = (t.highContrast ? SKY_TONES_STRONG : SKY_TONES)[toneName];
  const veil = toneName === 'dark' ? palette.sky.cardOnDark : palette.sky.cardOnLight;
  const accentPalette = resolvePalette(toneName === 'dark' ? 'light' : 'dark', t.highContrast);
  const ground = SCENES[period].full.sky[0][0];
  useStatusBarOverride(active, toneName === 'dark' ? 'dark' : 'light');

  // ---- One grid, shared with the native layout (OnboardingView.swift) ----
  const s = width / 390;
  const chromeH = insets.top + TOUCH_TARGET;
  const groundLift = Math.round(GROUND_SHOW * s);
  // The skyline sits lower than Home's (over the tab bar there): the sky's colours run on under the
  // edge by the difference, so the glow over the hills is Home's and shows no band above them.
  const skyReach = Math.max(0, (homeSky?.groundLift ?? tabBarHeight) - groundLift);
  const foot = insets.bottom > 0 ? insets.bottom + space.md : space.lg;
  const footerTop = height - foot - control.button - space.sm - TOUCH_TARGET;
  // The sun or moon's band: just above the buttons, as tall as its arc needs and no taller, so it sits
  // low over the hills with the clouds round it. The words and content keep above it on every screen.
  const bandOf = (p: ScenePeriod) => {
    const body = SCENES[p].body;
    const reach = body.kind === 'sun' ? body.r * HALO.outer : body.r * 1.25;
    const pad = body.r + 6;
    const over = Math.max(0, reach - pad) * s;
    const bottom = footerTop - space.md - over;
    const top = bottom - 2 * pad * s - space.xl;
    // The setting sun stands on the skyline instead: the words keep above its halo.
    const maghribTop = height - ((340 - body.y) * s + groundLift) - reach * s;
    return { pad, top, bottom, floor: p === 'maghrib' ? maghribTop - space.md : top - over - space.sm };
  };
  const band = bandOf(tour ? TOUR_BAND : period);
  const pad = band.pad;
  const zoneTop = band.top;
  const zoneBottom = band.bottom;
  // One floor for the whole flow, above the tour's band and the real sky's, so the words never move as
  // the sky changes from step to step.
  const contentFloor = Math.round(Math.min(bandOf(TOUR_BAND).floor, bandOf(realPeriod).floor));
  // The lists (which notifications, the athan's voices) reach down to the buttons, the sun or moon
  // moved away below for them.
  const skyDown = step === 'kinds' || step === 'athan';
  const listFloor = Math.round(skyDown ? footerTop - space.lg : contentFloor);
  const zone = useMemo(
    () => (skyDown ? { top: height + space.xxl, bottom: height + space.xxl + 2 * pad * s } : { top: zoneTop, bottom: zoneBottom }),
    [skyDown, height, pad, s, zoneTop, zoneBottom],
  );
  const floorNow = skyDown ? listFloor : contentFloor;
  const keepClear = useMemo(() => [{ top: 0, bottom: floorNow }], [floorNow]);

  // ---- Previews ----
  const stopAll = useCallback(() => {
    stopAthanPreview();
    setPlaying(null);
  }, []);

  const voice = athanVoice(settings.notifications.athanVoice);
  const sound = settings.notifications.athanSound ? voice.id : 'silent';
  const n = settings.notifications;
  if (n.reminderMinutesBefore > 0) lastMinutes.current = n.reminderMinutesBefore;
  const keepDefaults = mode === 'initial';
  const athanOn = PRAYERS.some((k) => n.athanEnabled[k]);

  // Which notifications: each kind the app sends, with its value (a time today, or the minutes before).
  const fajr = rowTime('fajr');
  const tahajjudAt = useMemo(() => {
    if (!maghrib) return null;
    try {
      const tomorrow = localDayAnchor(new Date(dayKey + DAY_MS), tz);
      const nextFajr = getPrayerTimes(coords, tomorrow, settings.calcMethod, settings.asrMadhab).listRows.find((r) => r.id === 'fajr')?.time;
      return nextFajr ? lastThirdStart(maghrib, nextFajr) : null;
    } catch {
      return null;
    }
  }, [maghrib, dayKey, tz, coords, settings.calcMethod, settings.asrMadhab]);
  const kinds = [
    { id: 'athan', label: 'Athan', on: athanOn },
    // Reminders come only with a prayer's athan.
    ...(athanOn ? [{ id: 'reminder', label: 'Before each prayer', detail: `${lastMinutes.current} min`, on: n.reminderMinutesBefore > 0 }] : []),
    { id: 'sunrise', label: 'Sunrise', detail: sunrise ? clock(sunrise) : undefined, on: n.athanEnabled.sunrise },
    { id: 'tahajjud', label: 'Tahajjud', detail: tahajjudAt ? clock(tahajjudAt) : undefined, on: n.tahajjudEnabled },
    { id: 'ayah', label: 'Ayah of the day', detail: fajr ? clock(new Date(fajr.getTime() + 30 * 60_000)) : undefined, on: n.ayahEnabled },
  ];
  const setKind = (id: string, on: boolean) => {
    switch (id) {
      case 'athan':
        settings.updateNotifications({ athanEnabled: { ...n.athanEnabled, ...Object.fromEntries(PRAYERS.map((k) => [k, on])) } as Record<PrayerKey, boolean> });
        return;
      case 'reminder':
        settings.updateNotifications({ reminderMinutesBefore: on ? lastMinutes.current : 0 });
        return;
      case 'sunrise':
        settings.updateNotifications({ athanEnabled: { ...n.athanEnabled, sunrise: on } });
        return;
      case 'tahajjud':
        settings.updateNotifications({ tahajjudEnabled: on });
        return;
      case 'ayah':
        settings.updateNotifications({ ayahEnabled: on });
        return;
    }
  };

  const askNotifications = async () => {
    setNotif('asking');
    try {
      const current = await getNotificationPermissionState();
      const p = current.status === 'granted' || !current.canAskAgain ? current : await requestNotificationPermissionState();
      setNotif(p.status === 'granted' ? 'granted' : 'denied');
    } catch {
      setNotif('denied');
    }
  };

  const end = (complete: boolean) => {
    if (leaving.current) return;
    leaving.current = true;
    stopAll();
    // On a first run this is what builds Home, under the setup: the fade below waits for it.
    // A new install has just seen the app as it is: no What's new for this version (src/whatsNew).
    if (complete) settings.update({ onboardingComplete: true, whatsNewSeen: APP_VERSION });
    setHanding(true);
  };

  // The hand-over: once Home has drawn its sky (at once when it was already up), two frames for it
  // to reach the screen, then the setup fades away over it.
  const [homeWaited, setHomeWaited] = useState(false);
  useEffect(() => {
    if (!handing) return;
    const id = setTimeout(() => setHomeWaited(true), HOME_WAIT_MS);
    return () => clearTimeout(id);
  }, [handing]);
  const homeUp = liveSky != null || homeWaited;
  useEffect(() => {
    if (!handing || !homeUp) return;
    const close = () => {
      finish();
      leaving.current = false;
      leave.setValue(1);
      setHanding(false);
      setHomeWaited(false);
    };
    let second = 0;
    let fade: Animated.CompositeAnimation | null = null;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        if (t.reduceMotion) return close();
        fade = Animated.timing(leave, { toValue: 0, duration: LEAVE_MS, easing: Easing.inOut(Easing.quad), useNativeDriver: true });
        fade.start(({ finished }) => finished && close());
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handing, homeUp]);

  const onAction = (type: OnboardingActionType, value: string) => {
    switch (type) {
      case 'step': {
        const to = value as Step;
        if (to !== 'athan') {
          stopAthanPreview();
          setPlaying(null);
        }
        setStep(to);
        return;
      }
      case 'requestLocation':
        void refreshLocation();
        return;
      case 'openCity':
        setCitySheet(true);
        return;
      case 'skipLocation':
        // Mecca's times stay until a city is set: nothing to write.
        return;
      case 'asr':
        if (value === 'Standard' || value === 'Hanafi') settings.update({ asrMadhab: value });
        return;
      case 'requestNotifications':
        void askNotifications();
        return;
      case 'notify': {
        // "<kind>:on" or "<kind>:off"
        const at = value.lastIndexOf(':');
        if (at > 0) setKind(value.slice(0, at), value.slice(at + 1) === 'on');
        return;
      }
      case 'openSettings':
        Linking.openSettings().catch(() => {});
        return;
      case 'sound': {
        if (value === 'silent') {
          stopAthanPreview();
          setPlaying(null);
          settings.updateNotifications({ athanSound: false });
          return;
        }
        if (playing === value) {
          stopAthanPreview();
          setPlaying(null);
          return;
        }
        settings.updateNotifications({ athanSound: true, athanVoice: value });
        const file = athanVoice(value).file;
        if (!file) return;
        const ok = playAthanPreview(file, () => setPlaying(null));
        setPreviewsOff(!ok);
        setPlaying(ok ? value : null);
        return;
      }
      case 'skip':
        stopAll();
        if (!keepDefaults) return;
        if (value === 'athan') settings.updateNotifications({ athanSound: true, athanVoice: DEFAULT_ATHAN_VOICE });
        return;
      case 'finish':
        end(value === 'complete');
        return;
    }
  };

  // ---- What the native side shows (built once it's mounted: the first frame is the sky alone) ----
  const samples = !contentIn ? [] : notificationSamples({
    now,
    prayers: (times?.listRows ?? []).filter((r) => r.id !== 'sunrise').map((r) => ({ ...r, arabic: getCelestialConfig(r.id).arabicName })),
    fajr: rowTime('fajr'),
    maghrib,
    minutesBefore: n.reminderMinutesBefore,
    ayah: PREVIEW_AYAH,
    clock,
  });
  // The distance to Mecca as a figure and its unit ("8,353", "mi").
  const distance = formatDistance(km, location.countryCode);
  const unitAt = distance.lastIndexOf(' ');
  const distanceValue = unitAt > 0 ? distance.slice(0, unitAt) : distance;
  const distanceUnit = unitAt > 0 ? distance.slice(unitAt + 1) : undefined;
  const state = !contentIn ? '' : JSON.stringify({
    mode,
    insetTop: insets.top,
    insetBottom: insets.bottom,
    contentFloor,
    listFloor,
    colors: { text: hex8(tone.text), secondary: hex8(tone.secondary), accent: hex8(accentPalette.accent), onAccent: hex8(accentPalette.onAccent), veil: hex8(veil) },
    location: {
      status: status === 'denied' ? 'idle' : status,
      off: locationOff && !located,
      located,
      byKaaba: located && nearKaaba(km),
      city: location.city,
      distance,
      distanceValue,
      distanceUnit,
    },
    times: (times?.listRows ?? []).filter((r) => r.id !== 'sunrise').map((r) => ({ id: r.id, label: r.label, time: clock(r.time) })),
    asrStandard: asrTimes.Standard ? clock(asrTimes.Standard) : undefined,
    asrHanafi: asrTimes.Hanafi ? clock(asrTimes.Hanafi) : undefined,
    asr: settings.asrMadhab,
    timesLine: isDefault ? 'Mecca' : location.city,
    notif,
    samples: samples.map(({ title, body: text, when }) => ({ title, body: text, when })),
    voices: ATHAN_VOICES.filter((v) => v.file && v.region).map((v) => ({ id: v.id, name: v.name, region: v.region })),
    sound,
    playing,
    previewsOff,
    kinds,
    athanOn,
    readyId: ready?.id,
    readyPrayer: ready?.label,
    readyTime: ready ? clock(ready.time) : undefined,
    readyLabel: isDefault ? 'Next prayer in Mecca' : 'Next prayer',
    rating: rating ?? undefined,
    appIcon: APP_ICON,
  });

  if (!active) return null;

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.root, { backgroundColor: ground, opacity: leave }]} accessibilityViewIsModal>
      <OnboardingSky
        stage={tour ? TOUR_ORDER.indexOf(step as Exclude<Step, 'bismillah'>) : TOUR_ORDER.length + place.current.n}
        period={period}
        arc={arc}
        lights={tour?.lights}
        zone={zone}
        glideMs={0}
        width={width}
        height={height}
        clearTop={chromeH}
        groundLift={groundLift}
        skyReach={skyReach}
        keepClear={keepClear}
        blend={tour ? null : homeSky?.blend}
        weather={skyWeather}
        moon={moon}
        fadeMs={SKY_FADE_MS}
        reducedFadeMs={t.motion.duration.reducedFade}
        reduceMotion={t.reduceMotion}
      />
      {contentIn && (
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: contentFade }]}>
          <OnboardingView key={run} state={state} onAction={onAction} style={StyleSheet.absoluteFill} />
        </Animated.View>
      )}
      {contentIn && <LocationSheet visible={citySheet} onClose={() => setCitySheet(false)} />}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { zIndex: 100 },
});
