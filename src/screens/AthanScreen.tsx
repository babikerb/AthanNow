import { SymbolView } from 'expo-symbols';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, Linking, PanResponder, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type StyleProp, type TextStyle } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LocationSheet } from '../components/LocationSheet';
import { Sheet } from '../components/Sheet';
import { GlassCapsule } from '../design/ScreenHeader';
import { Button } from '../design/Button';
import CalendarScreen, { type CalendarHandle } from './CalendarScreen';
import SkyScene, { ScenePeriod } from '../components/SkyScene';
import { accentFor, blendAt, mixStops } from '../components/sky/blend';
import { publishHomeSky } from '../components/sky/homeSky';
import { skyLights, skyStage } from '../components/sky/skyStage';
import { useSkyWeather } from '../components/sky/weather';
import { updateWidgetWeather } from '../utils/widget';
import { moonPhase } from '../components/sky/moon';
import { SCENES, SKY_TONES, SKY_TONES_STRONG } from '../components/sky/palettes';
import { useLocation } from '../context/LocationContext';
import { useOnboarding } from '../context/OnboardingContext';
import { useSettings } from '../context/SettingsContext';
import { withTap } from '../design/haptics';
import { Text } from '../design/Text';
import { Skeleton, SkeletonGroup } from '../design/Skeleton';
import { SchemeOverride, useTheme } from '../design/theme';
import { Glass, GLASS_FORM_MS, GlassButton } from '../design/Glass';
import { useNotificationScheduler } from '../hooks/useNotificationScheduler';
import { anyNotificationEnabled, getNotificationPermissionState } from '../utils/notifications';
import { useFocusedStatusBar } from '../hooks/useStatusBar';
import { useTabBarHeight } from '../hooks/useTabBarHeight';
import { getCelestialConfig, getHijriDate, getPrayerTimes, prayerLabel } from '../utils/prayerEngine';
import { formatClock, localDayAnchor, msToMidnight } from '../utils/time';
import { refreshWidgetData } from '../utils/widgetData';
import { AyahOfTheDaySheet, useAyahOfTheDay } from '../components/quran/AyahOfTheDay';
import { RamadanRing } from '../components/RamadanRing';
import { FIXED_MAX_SCALE, homeFit } from './homeLayout';
import { ramadanStatus } from '../utils/islamicDates';
import { arabicStyle, colors, motion, palette, radius, space, TOUCH_TARGET, type as typeScale } from '../theme/theme';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const DEBUG_PERIODS: ScenePeriod[] = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha', 'night'];
// Representative arc positions when previewing a scene out of its real time.
const DEBUG_ARC: Record<ScenePeriod, number> = { fajr: 0.92, sunrise: 0.08, dhuhr: 0.5, asr: 0.78, maghrib: 1, isha: 0.18, night: 0.55 };
const DAY_MS = 24 * 60 * 60 * 1000;
// Away in the background this long and the sky is drawn afresh on return.
const SKY_REDRAW_AFTER_MS = 30 * 60 * 1000;

/** A clock's countdown: "3:45:12", "45:12" under an hour, "0:09" in the last minute. Hours carry no
 *  leading zero. Rounds up, so it never reads 0:00 before the athan. */
export function countdownClock(ms: number): string {
  const secs = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = String(secs % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** The hero's live countdown, nested in its line. It ticks on its own each second and redraws only
 *  itself, so the page around it keeps its minute refresh. Still while Home is away or the app is in
 *  the background (`running`). */
const CountdownTick = React.memo(function CountdownTick({ at, offsetMs, running, style, maxScale }: { at: number; offsetMs: number; running: boolean; style: StyleProp<TextStyle>; maxScale: number }) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const t0 = Date.now();
      setNowMs(t0);
      // On the second's turn, so it steps evenly.
      timer = setTimeout(tick, 1000 - (t0 % 1000) + 5);
    };
    tick();
    return () => clearTimeout(timer);
  }, [running]);
  const left = at - (nowMs + offsetMs);
  if (left <= 0) return null;
  return (
    <Text variant="title3" maxFontSizeMultiplier={maxScale} style={style}>
      {`  ${countdownClock(left)}`}
    </Text>
  );
});

// Home is one fixed screen while text is up to this factor; past it (the accessibility sizes) the page
// scrolls instead, and text grows up to 3 (screens/homeLayout).
export { FIXED_MAX_SCALE };
/** From this text size up, Home's two dates stack. */
const DATE_STACK_SCALE = 1.15;

/** The sky's glass capsules (Home's city and month, Qibla's city): their words and glyph, shared so they never drift. */
export const SKY_PILL_TEXT: TextStyle = { fontWeight: '600', flexShrink: 1 };
export const SKY_PILL_GLYPH = typeScale.scale.subhead.size;
// In the last minutes the page goes quiet: only the next prayer keeps its full strength.
const QUIET_MS = 5 * 60 * 1000;
// Where dark text gives way to light (or the reverse), it waits for half of the sky's finish.
const TONE_DELAY_MS = 800;

export default function AthanScreen() {
  const { location, cityName, status, hasRestored, isDefault, travelMismatch, refreshLocation, dismissTravel } = useLocation();
  const settings = useSettings();
  const { calcMethod, asrMadhab, use24Hour } = settings;
  const insets = useSafeAreaInsets();
  const tabBarHeight = useTabBarHeight();
  const t = useTheme();
  const { fontScale, width: winW, height: winH } = useWindowDimensions();

  const [realNow, setNow] = useState(new Date());
  // Development only: minutes to move the clock by, to see the sky at any time of day.
  const [devShift, setDevShift] = useState(0);
  const now = useMemo(() => (devShift ? new Date(realNow.getTime() + devShift * 60000) : realNow), [realNow, devShift]);
  const [locationSheetOpen, setLocationSheetOpen] = useState(false);
  // The month's times, a page pushed over this one.
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [ayahOpen, setAyahOpen] = useState(false);
  const ayahToday = useAyahOfTheDay(t.scheme === 'dark');
  // The sky is drawn afresh when the app comes back after a long while in the background (iOS can
  // hand it back blank then). Not after Control Center, Face ID or a quick switch: that would be a cut.
  const [skyKey, setSkyKey] = useState(0);
  useEffect(() => {
    let away: number | null = null;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') away = Date.now();
      else if (state === 'active') {
        if (away != null && Date.now() - away >= SKY_REDRAW_AFTER_MS) setSkyKey((k) => k + 1);
        away = null;
      }
    });
    return () => sub.remove();
  }, []);
  const calendarRef = useRef<CalendarHandle>(null);
  // The open sky between the chrome and the hero, where the sun or moon travels (pt, screen coords).
  const [zone, setZone] = useState<{ top: number; bottom: number } | null>(null);
  const [topH, setTopH] = useState(0);
  // The foot of the city and month buttons (pt): the overcast bank overhead fades out by here, above the dates.
  const [pillsBottom, setPillsBottom] = useState(0);
  const [ayahH, setAyahH] = useState(0);
  // Where each prayer's row is in the list, for the box behind the current one.
  const [rowSpots, setRowSpots] = useState<Record<string, BoxSpot>>({});
  // Development only: cycle through every sky scene to review them.
  const [debugPeriod, setDebugPeriod] = useState<ScenePeriod | null>(null);
  // True for the one render where the switcher changed the scene, so it swaps instantly.
  const [debugSwitch, setDebugSwitch] = useState(false);
  useEffect(() => {
    if (debugSwitch) setDebugSwitch(false);
  }, [debugSwitch]);

  // When the app follows the user to a new city on its own (GPS mode), say so once.
  const [movedTo, setMovedTo] = useState<string | null>(null);
  const lastGpsCity = useRef<string | null>(null);
  useEffect(() => {
    if (!hasRestored || location.isManual || status !== 'ready') return;
    if (lastGpsCity.current && lastGpsCity.current !== location.city && location.city !== 'Current location') setMovedTo(location.city);
    lastGpsCity.current = location.city;
  }, [hasRestored, location.isManual, location.city, status]);

  // While the setup is over Home, Home holds still under it: no clock, no rescheduling on each choice
  // made there. First run counts from launch, before the setup has even opened.
  const onboarding = useOnboarding();
  const setupUp = onboarding.active || !settings.onboardingComplete;
  // On the first run Home's sky isn't drawn under the setup's own; it shows the moment the setup is
  // done and starts fading away to it.
  const skyHidden = !settings.onboardingComplete;

  // Gate on `hasRestored`: `location` is seeded with Mecca, and scheduling off that seed before the
  // saved city is read back would book a week of Mecca athans. Held while the setup is up, then
  // booked once with what was chosen there (and the permission it may have granted).
  useNotificationScheduler(hasRestored && !setupUp ? location : null, settings);

  // The clock ticks only while Home is on screen and the app is open: Home stays mounted behind the
  // other tabs, and a whole Home redrawn every second there is time taken from them.
  // Covered by the setup counts as away, until the first run's setup is done and fading to Home, so
  // the sky it reveals is the one for now.
  const covered = onboarding.active && !(onboarding.mode === 'initial' && settings.onboardingComplete);
  const focused = useIsFocused() && !covered;
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => sub.remove();
  }, []);
  // The page ticks when something on it changes: when the clock's minute turns, or the minute counted
  // to the next prayer (so it turns over right on the athan). The hero's seconds tick on their own
  // (CountdownTick): not a redraw of the whole page every second.
  const nextAt = useRef(0);
  useEffect(() => {
    if (!focused || !active) return;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const t0 = Date.now();
      setNow(new Date(t0));
      const left = nextAt.current - t0;
      const delay = Math.min(60000 - (t0 % 60000), left > 0 ? left % 60000 || 60000 : 60000) + 5;
      timer = setTimeout(tick, delay);
    };
    tick();
    return () => clearTimeout(timer);
  }, [focused, active]);
  // Prayer times change by the minute at most: worked out once a minute, not every second.
  const minute = Math.floor(now.getTime() / 60000);

  const tz = location?.timezone;
  const prayerData = useMemo(
    () => (location ? getPrayerTimes(location, localDayAnchor(now, tz), calcMethod, asrMadhab, now) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [location, minute, tz, calcMethod, asrMadhab],
  );
  // After Isha the next prayer is tomorrow's Fajr, so the list moves on to tomorrow's times.
  const dayKey = localDayAnchor(now, tz).toDateString();
  const tomorrowData = useMemo(
    () => (location ? getPrayerTimes(location, localDayAnchor(new Date(now.getTime() + DAY_MS), tz), calcMethod, asrMadhab) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [location, dayKey, tz, calcMethod, asrMadhab],
  );

  // Write a week of times to the widget only when the city or the day's times change, and never
  // from the Mecca seed before the saved city is restored.
  const widgetKey = prayerData && location ? `${cityName}|${prayerData.listRows[0]?.time.getTime()}|${use24Hour}|${calcMethod}|${asrMadhab}` : '';
  useEffect(() => {
    if (!prayerData || !location || !hasRestored) return;
    refreshWidgetData(location, cityName, calcMethod, asrMadhab, use24Hour);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widgetKey, hasRestored]);

  const currentStart = prayerData?.listRows.find((r) => r.id === prayerData.currentPrayer)?.time;
  // Between midnight and Fajr the stage is still Isha but today's Isha row is ahead: that's night.
  const overnight = !!currentStart && currentStart > now;
  const livePeriod: ScenePeriod = !prayerData ? 'night' : overnight ? 'night' : (prayerData.currentPrayer as ScenePeriod);
  // The sky follows the sun where it really is, not the prayer: the sunset colours while the sun is
  // near the horizon, dark once it's well down even if Isha is still a while off.
  const at = (id: string) => prayerData?.listRows.find((r) => r.id === id)?.time.getTime();
  const stage = useMemo(() => {
    if (!prayerData || !location) return { period: livePeriod, blend: null };
    const asr = at('asr');
    const maghrib = at('maghrib');
    const t0 = now.getTime();
    return skyStage(now, location.latitude, location.longitude, {
      afterAsr: !!asr && t0 >= asr,
      toAsr: asr ? blendAt('dhuhr', 'asr', asr - t0) : null,
      nightBlend: blendAt('isha', 'night', msToMidnight(now, tz)),
      beforeMidnight: !!maghrib && t0 >= maghrib - 3 * 3600000,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prayerData, location, now, tz, livePeriod]);
  const rawLights = location && !debugPeriod ? skyLights(now, location.latitude, location.longitude) : undefined;
  // Same object until one of them moves a step, so the sky isn't redrawn every second.
  const weather = useSkyWeather(location?.latitude, location?.longitude, hasRestored && settings.accessibility.skyWeather && !debugPeriod);
  // The widgets draw the same weather as Home's sky.
  useEffect(() => { void updateWidgetWeather(weather); }, [weather]);
  const lights = useMemo(() => rawLights, [rawLights?.sun.x, rawLights?.sun.h, rawLights?.moon.x, rawLights?.moon.h]); // eslint-disable-line react-hooks/exhaustive-deps
  const period = debugPeriod ?? stage.period;
  const turning = debugPeriod ? null : stage.blend;
  // Same object until it moves a step, so the sky only redraws when it does.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const blend = useMemo(() => turning, [turning?.to, turning?.k]);
  const latitude = location?.latitude ?? 0;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const moon = useMemo(() => moonPhase(now, latitude), [dayKey, latitude]);

  // The text's tone follows the sky, a moment late where it flips so the sky is on its way first.
  const skyTone = SCENES[period].full.tone;
  const [toneName, setToneName] = useState(skyTone);
  useEffect(() => {
    if (skyTone === toneName) return;
    const timer = setTimeout(() => setToneName(skyTone), debugPeriod ? 0 : TONE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [skyTone, toneName, debugPeriod]);
  const tone = useMemo(() => {
    const base = (t.highContrast ? SKY_TONES_STRONG : SKY_TONES)[toneName];
    return blend && !t.highContrast ? { ...base, accent: accentFor(period, blend.to, blend.colorK) } : base;
  }, [toneName, t.highContrast, blend, period]);
  useFocusedStatusBar(toneName === 'dark' ? 'dark' : 'light');

  // A prayer coming in while Home is open: birds off the hills by day, the box gliding on to it
  // (below), and VoiceOver hears it. No buzz: nothing was touched (the athan itself is the alert).
  const [arrival, setArrival] = useState(0);
  const spokenPeriod = useRef(livePeriod);
  useEffect(() => {
    if (spokenPeriod.current === livePeriod || !prayerData) return;
    spokenPeriod.current = livePeriod;
    if (livePeriod === 'night') return;
    const row = prayerData.listRows.find((r) => r.id === livePeriod);
    if (row && Math.abs(now.getTime() - row.time.getTime()) < 60000) {
      const name = prayerLabel(row.id, row.time, tz);
      AccessibilityInfo.announceForAccessibility(row.id === 'sunrise' ? 'Sunrise. Fajr time has ended.' : `It is time for ${name}.`);
      // By day a flock lifts off the hills; Fajr's and Isha's skies are too dark to see one.
      if (row.id === 'dhuhr' || row.id === 'asr' || row.id === 'maghrib') setArrival((n) => n + 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [livePeriod]);

  // The next prayer's name eases up into place whenever it changes.
  const heroIn = useRef(new Animated.Value(1)).current;
  const heroKey = prayerData?.nextPrayer;
  const firstHero = useRef(true);
  useEffect(() => {
    if (firstHero.current || !heroKey) {
      firstHero.current = !heroKey;
      return;
    }
    if (t.reduceMotion) return;
    heroIn.setValue(0);
    Animated.spring(heroIn, { toValue: 1, ...t.motion.spring.gentle, useNativeDriver: true }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heroKey]);

  // Where the sun (sunrise to sunset) or the moon (sunset to sunrise) is along its arc right now.
  // Rounded so the sky redraws about once a minute rather than every second.
  const arc = useMemo(() => {
    if (debugPeriod) return DEBUG_ARC[debugPeriod];
    const rise = prayerData?.listRows.find((r) => r.id === 'sunrise')?.time.getTime();
    const set = prayerData?.listRows.find((r) => r.id === 'maghrib')?.time.getTime();
    if (!rise || !set) return 0.5;
    const t0 = now.getTime();
    const f = t0 < rise ? (t0 - (set - DAY_MS)) / (rise - (set - DAY_MS)) : t0 < set ? (t0 - rise) / (set - rise) : (t0 - set) / (rise + DAY_MS - set);
    return Math.round(clamp(f, 0, 1) * 600) / 600;
  }, [debugPeriod, prayerData, now]);

  nextAt.current = prayerData ? prayerData.nextPrayerTime.getTime() : 0;
  const minutesToNext = prayerData ? Math.max(0, Math.round((prayerData.nextPrayerTime.getTime() - now.getTime()) / 60000)) : 0;
  const countdownLabel = useMemo(() => {
    if (!prayerData) return '';
    const h = Math.floor(minutesToNext / 60);
    const m = minutesToNext % 60;
    const when = formatClock(prayerData.nextPrayerTime, use24Hour, tz);
    const tomorrow = !prayerData.listRows.some((r) => r.id === prayerData.nextPrayer.toLowerCase() && r.time > now);
    const left = minutesToNext < 1 ? 'less than a minute' : `${h > 0 ? `${h} hour${h === 1 ? '' : 's'}${m > 0 ? ' ' : ''}` : ''}${m > 0 || h === 0 ? `${m} minute${m === 1 ? '' : 's'}` : ''}`;
    return `${prayerLabel(prayerData.nextPrayer.toLowerCase(), prayerData.nextPrayerTime, tz)} at ${when}${tomorrow ? ' tomorrow' : ''}, in ${left}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minutesToNext, prayerData?.nextPrayer, use24Hour, tz]);

  // GlassButton taps on its own: no second haptic here.
  const openLocation = () => setLocationSheetOpen(true);

  // Whether iOS blocks the athans (notifications denied while some are on in Settings), checked again
  // each time the app comes back to the front.
  const wantsAthans = anyNotificationEnabled(settings);
  const [athansBlocked, setAthansBlocked] = useState(false);
  useEffect(() => {
    if (!active || !wantsAthans) {
      if (!wantsAthans) setAthansBlocked(false);
      return;
    }
    let alive = true;
    getNotificationPermissionState()
      .then(({ status }) => alive && setAthansBlocked(status === 'denied'))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [active, wantsAthans]);

  const locationSheet = <LocationSheet visible={locationSheetOpen} onClose={() => setLocationSheetOpen(false)} />;

  // Layout. One screen, never scrolling. The sky fills it, with the hills and skyline sitting on
  // solid ink above the tab bar. Text sits on the sky in a tone checked for contrast per period.
  // Between the city/date strip and the hero is open sky for the sun or moon, so text never covers
  // them. When space is short the page compresses in a fixed order (row height, then the open sky
  // down to its floor), worked out from type sizes at the current text size so the
  // list never ends up under the tab bar. The Arabic names always stay.
  const large = fontScale > FIXED_MAX_SCALE;
  // The day and the Hijri date one under the other, rather than either cut short, on a narrow phone
  // or from a little above the standard text size.
  const stackDates = large || fontScale > DATE_STACK_SCALE || winW <= 375;
  const gutter = winW <= 375 ? t.spacing.lg : t.spacing.xl;
  // The whole illustration sits above the tab bar; under the bar is solid ground in the skyline's ink.
  const groundLift = tabBarHeight;
  // The page runs down over the hills to just above the tab bar: no band of empty sky left at the foot.
  // The last thing on it (the ayah of the day) ends lg above the bar's measured height (which takes
  // in the home indicator's safe area).
  const bottomReserve = tabBarHeight + t.spacing.lg;
  // Home is one fixed screen on every iPhone (320 to 430 points across, 568 to 932 tall), the last
  // third always on it: the page compresses on one grid in a fixed order (row height, the open sky, the
  // gaps and the hero), and on the shortest phones at the larger sizes its words grow a little less
  // (screens/homeLayout, tested). It scrolls only at the accessibility text sizes.
  const fit = homeFit({ winH, fontScale, insetTop: insets.top, tabBarHeight, stackDates, trustLine: isDefault || athansBlocked });
  const { scroll, fs, rowMin, roomy } = fit;
  const maxScale = fit.textCap;
  // The glass capsules are a fixed 44 pt tall: their words grow only so far.
  const pillScale = Math.min(maxScale, 1.6);
  // Everything above the open sky (the buttons, the dates, the ayah line) as it was last laid out;
  // until then, worked out from the type sizes.
  const trustEstimate = isDefault || athansBlocked ? fit.topGap + typeScale.scale.footnote.line * fs : 0;
  const topEstimate = insets.top + fit.topPad + TOUCH_TARGET + fit.topGap + typeScale.scale.footnote.line * fs + trustEstimate;
  // The clouds keep clear of the whole top block, the date line included (Qibla follows via publishHomeSky).
  const chromeH = topH > 0 ? topH : topEstimate;
  const topBlock = topH || topEstimate;
  const minZone = fit.zoneMin;
  const showThirds = true;

  // The milky way (night, clear or partly cloudy) shows in the open sky only: faded out behind the top
  // block and everything from the hero down, so it never lies behind the words.
  const zoneBottom = zone?.bottom;
  const milkyClear = useMemo(() => (zoneBottom != null ? [{ top: -winH, bottom: chromeH }, { top: zoneBottom, bottom: 2 * winH }] : undefined), [zoneBottom, chromeH, winH]);

  // The launch overlay draws this same sky, so handing over to Home only reveals the text.
  useEffect(() => {
    if (hasRestored && prayerData && zone) publishHomeSky({ period, arc, lights, weather, zone, clearTop: chromeH, groundLift, blend, moon });
  }, [hasRestored, !!prayerData, zone, period, arc, lights, weather, chromeH, groundLift, blend, moon]); // eslint-disable-line react-hooks/exhaustive-deps

  // The first time, the page comes in under the loading layer, and the layer (sky and skeleton
  // together) fades away from over it once the page is measured: nothing appears at once, and the
  // glass on the page never fades itself.
  const pageReady = topH > 0 && ayahH > 0;
  const [cover, setCover] = useState(!prayerData);
  const coverOpacity = useRef(new Animated.Value(1)).current;
  const [coverLate, setCoverLate] = useState(false);
  useEffect(() => {
    if (!prayerData) {
      coverOpacity.setValue(1);
      setCover(true);
      return;
    }
    if (!cover) return;
    // Never kept over the page for long: measured or not, it goes after a moment.
    if (!pageReady && !coverLate) {
      const id = setTimeout(() => setCoverLate(true), 1500);
      return () => clearTimeout(id);
    }
    Animated.timing(coverOpacity, { toValue: 0, duration: t.reduceMotion ? motion.duration.micro : motion.duration.emphasis, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(({ finished }) => {
      if (finished) setCover(false);
    });
  }, [!!prayerData, pageReady, cover, coverLate]); // eslint-disable-line react-hooks/exhaustive-deps

  // While the times are worked out: the night sky with the page's shape over it (the place, the next
  // prayer and its count, the day's times).
  const loadingLayer = (
    <>
      <SkyScene period="night" width={winW} height={winH} layout="full" clearTop={chromeH} groundLift={groundLift} />
      <SkeletonGroup label="Loading prayer times" style={{ position: 'absolute', left: 0, right: 0, top: insets.top + t.spacing.sm, paddingHorizontal: t.spacing.xl, gap: t.spacing.md }}>
        <Skeleton on="sky" width="35%" height={t.spacing.lg} round />
        <View style={{ height: t.spacing.xxl }} />
        <Skeleton on="sky" width="55%" height={t.spacing.huge} />
        <Skeleton on="sky" width="40%" height={t.spacing.lg} />
        <View style={{ height: t.spacing.xxxl }} />
        {Array.from({ length: 6 }, (_, i) => (
          <View key={i} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: t.spacing.sm }}>
            <Skeleton on="sky" width="25%" height={t.spacing.lg} />
            <Skeleton on="sky" width="20%" height={t.spacing.lg} />
          </View>
        ))}
      </SkeletonGroup>
    </>
  );

  if (!prayerData) {
    return (
      <View style={[styles.container, { backgroundColor: SCENES.night.full.sky[0][0] }]}>
        {loadingLayer}
        {locationSheet}
      </View>
    );
  }

  const { nextPrayer, nextPrayerTime, listRows, currentPrayer } = prayerData;
  const nextIdx = listRows.findIndex((r) => r.id === nextPrayer.toLowerCase() && r.time > now);
  // Today's list until midnight here: after Isha, Isha is still the prayer in its time (in its box)
  // and Fajr is named above. The day's own list takes over at midnight.
  const rows = listRows;
  const nextRowIdx = nextIdx;
  const isNow = nextPrayerTime.getTime() <= now.getTime();
  const heroName = prayerLabel(nextPrayer.toLowerCase(), nextPrayerTime, tz);
  const quiet = !isNow && !t.highContrast && nextPrayerTime.getTime() - now.getTime() <= QUIET_MS;


  // Unresolved states never pass Mecca off as the user's city.
  const unresolved = !!location && !location.isManual && hasRestored;
  // One steady line under the dates for what most needs fixing, fixed in one tap; nothing when all is well.
  type Trust = { kind: 'place' | 'athans'; text: string; glyph: 'location.slash' | 'bell.slash'; hint: string; onPress: () => void };
  const trust: Trust | null =
    hasRestored && (isDefault || (unresolved && status === 'denied'))
      ? { kind: 'place', text: 'Set your city', glyph: 'location.slash', hint: 'Opens the city picker', onPress: openLocation }
      : athansBlocked
        ? { kind: 'athans', text: 'Athans are off in iOS', glyph: 'bell.slash', hint: 'Opens Settings to turn on notifications', onPress: () => Linking.openSettings().catch(() => {}) }
        : null;
  type Notice = HomeNotice;
  // The place's own states are the trust line's to say when it shows one.
  const stateNotice: Notice | null = trust?.kind === 'place' ? null : !unresolved
    ? travelMismatch
      ? {
          text: `Phone is on ${travelMismatch} time`,
          actions: [
            { label: 'Use my location', onPress: () => refreshLocation() },
            { label: `Keep ${cityName}`, onPress: dismissTravel },
          ],
        }
      : null
    : status === 'denied'
      ? {
          text: 'Location is off',
          actions: [
            { label: 'Choose city', onPress: openLocation },
            { label: 'Turn on location', onPress: () => Linking.openSettings().catch(() => {}) },
          ],
        }
      : status === 'error'
        ? {
            text: "Couldn't find you",
            actions: [
              { label: 'Try again', onPress: () => refreshLocation() },
              { label: 'Choose city', onPress: openLocation },
            ],
          }
        : status === 'idle'
          ? {
              text: 'Location not set',
              actions: [
                { label: 'Use my location', onPress: () => refreshLocation() },
                { label: 'Choose city', onPress: openLocation },
              ],
            }
          : null;
  const notice: Notice | null = movedTo
    ? { text: movedTo, glyph: 'location.fill', a11y: `Times now for ${movedTo}`, actions: [] }
    : stateNotice;

  const monthName = now.toLocaleDateString('en-US', { month: 'long', timeZone: tz });
  // "Wednesday, December 16": the weekday too (Jumu'ah), in the place's own time zone.
  // The Hijri date turns at Maghrib, as the Islamic day does.
  const hijri = getHijriDate(now, tz, listRows.find((r) => r.id === 'maghrib')?.time);
  // Ramadan coming (within 60 days) or here: a ring beside the hero. Turns at Maghrib, as the date does.
  const ramadan = ramadanStatus(now, tz, listRows.find((r) => r.id === 'maghrib')?.time);
  const dayLine = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: tz });
  // Before Fajr the prayer in its time is last night's Isha, which isn't on today's list: no box.
  const boxedId = !overnight ? currentPrayer : null;
  const boxSpot = boxedId ? rowSpots[boxedId] ?? null : null;
  // Tonight runs from Maghrib to the next Fajr; before Fajr, it's the night we're in.
  const thirds = (() => {
    const at = (list: typeof listRows | undefined, id: string) => list?.find((r) => r.id === id)?.time.getTime();
    const todayFajr = at(listRows, 'fajr');
    const todayMaghrib = at(listRows, 'maghrib');
    if (!todayFajr || !todayMaghrib) return null;
    const before = now.getTime() < todayFajr;
    const start = before ? todayMaghrib - DAY_MS : todayMaghrib;
    const end = before ? todayFajr : at(tomorrowData?.listRows, 'fajr');
    if (!end || end <= start) return null;
    const third = (end - start) / 3;
    return { middle: new Date(start + third), last: new Date(start + 2 * third) };
  })();
  const ink = { color: tone.text };
  const ink2 = { color: tone.secondary };
  const countdownInk = [ink2, styles.countdown];
  // The buttons' ground: a veil of the sky, light on a bright sky, dark on a night one.
  // The tone is the ink's: light ink on a dark sky, so the glass is the dark one, as the app's others.
  const glassScheme = toneName === 'light' ? 'dark' : 'light';
  const veil = toneName === 'dark' ? palette.sky.cardOnDark : palette.sky.cardOnLight;
  const ink3 = { color: tone.tertiary };

  // Past the fixed size the page scrolls over the skyline, so the list takes a panel of its own sky.
  const skyNow = blend ? mixStops(SCENES[period].full.sky, SCENES[blend.to].full.sky, blend.colorK) : SCENES[period].full.sky;
  const panel = large ? { backgroundColor: skyNow[Math.floor(skyNow.length / 2)][0], borderRadius: t.radii.card } : null;

  return (
    <View style={[styles.container, { backgroundColor: SCENES[period].full.sky[0][0] }]}>
      <View style={[StyleSheet.absoluteFill, skyHidden && styles.hidden]}>
        <SkyScene key={skyKey} period={period} width={winW} height={winH} layout="full" clearTop={chromeH} zone={zone ?? undefined} milkyClear={milkyClear} canopyTo={pillsBottom || undefined} arc={arc} lights={lights} weather={weather} arrival={arrival} groundLift={groundLift} instant={debugSwitch} blend={blend} moon={moon} still={skyHidden || !active} />
      </View>

      <HomePage scroll={scroll} minHeight={winH} ready={topH > 0 && ayahH > 0}>
        {/* Two quiet buttons over the sky, the city and the month, on a veil of the sky's own tone
            (no accent, no arrows); today's dates under them. */}
        <View
          style={{ paddingTop: insets.top + fit.topPad, paddingHorizontal: gutter, gap: fit.topGap }}
          onLayout={(e) => {
            const h = Math.round(e.nativeEvent.layout.height);
            setTopH((v) => (Math.abs(v - h) < 1 ? v : h));
          }}
        >
          <View
            style={styles.chrome}
            onLayout={(e) => {
              const b = Math.round(e.nativeEvent.layout.y + e.nativeEvent.layout.height);
              setPillsBottom((v) => (Math.abs(v - b) < 1 ? v : b));
            }}
          >
            {/* The app's glass, in the sky's light or dark, as the reader's buttons. */}
            <SchemeOverride scheme={glassScheme}>
              {hasRestored ? (
                <GlassButton onPress={openLocation} label={`${cityName}, location`} hint="Changes the city" style={[styles.skyButton, { flexShrink: 1 }]}>
                  {/* A glyph before its word, as the month's beside it: the pair reads as one set. */}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, flexShrink: 1 }}>
                    <SymbolView name={isDefault ? 'location.slash.fill' : location?.isManual ? 'mappin.circle.fill' : 'location.fill'} size={SKY_PILL_GLYPH} weight="semibold" tintColor={tone.text} style={{ width: space.lg, height: space.lg }} />
                    <Text variant="subhead" numberOfLines={1} maxFontSizeMultiplier={pillScale} style={[ink, SKY_PILL_TEXT]}>
                      {cityName}
                    </Text>
                  </View>
                </GlassButton>
              ) : (
                <View style={styles.skyButton} />
              )}
              <GlassButton onPress={() => setCalendarOpen(true)} label={`${monthName} prayer times`} hint="Shows the prayer times for every day of the month" style={styles.skyButton}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                  <SymbolView name="calendar" size={SKY_PILL_GLYPH} weight="semibold" tintColor={tone.text} style={{ width: space.lg, height: space.lg }} />
                  <Text variant="subhead" numberOfLines={1} maxFontSizeMultiplier={pillScale} style={[ink, SKY_PILL_TEXT]}>
                    {monthName}
                  </Text>
                </View>
              </GlassButton>
            </SchemeOverride>
          </View>
          {/* Side by side; one under the other at the accessibility sizes. */}
          <View style={[stackDates ? styles.dateStack : styles.dateLine, quiet && !t.highContrast && styles.quiet]} accessible accessibilityLabel={`${dayLine}, ${hijri}`}>
            <Text variant="footnote" numberOfLines={1} maxFontSizeMultiplier={maxScale} style={[ink, styles.flexShrink]}>
              {dayLine}
            </Text>
            <Text variant="footnote" numberOfLines={1} maxFontSizeMultiplier={maxScale} style={[ink2, styles.flexShrink]}>
              {hijri}
            </Text>
          </View>
          {trust ? (
            <Pressable
              onPress={withTap(trust.onPress)}
              accessibilityRole="button"
              accessibilityLabel={trust.text}
              accessibilityHint={trust.hint}
              hitSlop={{ top: space.md, bottom: space.md }}
              style={({ pressed }) => [styles.trust, pressed && styles.pressed]}
            >
              <SymbolView name={trust.glyph} size={typeScale.scale.footnote.size} weight="medium" tintColor={tone.secondary} style={{ width: typeScale.scale.footnote.size, height: typeScale.scale.footnote.size }} />
              <Text variant="footnote" maxFontSizeMultiplier={maxScale} style={[ink2, styles.flexShrink]}>
                {trust.text}
              </Text>
            </Pressable>
          ) : null}
        </View>

        {/* Open sky for the sun or moon. */}
        <View
          style={{ flex: 1, minHeight: minZone }}
          onLayout={(e) => {
            const { y, height } = e.nativeEvent.layout;
            setZone((z) => (z && Math.abs(z.top - y) < 1 && Math.abs(z.bottom - (y + height)) < 1 ? z : { top: y, bottom: y + height }));
          }}
        >
          {__DEV__ && (
            <Pressable
              onPress={() => {
                setDebugSwitch(true);
                setDebugPeriod((p) => (p === null ? DEBUG_PERIODS[0] : DEBUG_PERIODS[DEBUG_PERIODS.indexOf(p) + 1] ?? null));
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Cycle sky scenes (development only)"
              style={[styles.debug, { right: gutter }]}
            >
              <Text variant="caption" style={{ color: colors.dark.skyText }}>
                {debugPeriod ? `Sky: ${debugPeriod}` : devShift ? `Clock ${formatClock(now, use24Hour, tz)}` : 'Sky: live'}
              </Text>
            </Pressable>
          )}
          {__DEV__ && !debugPeriod && <DevClock shift={devShift} onShift={setDevShift} gutter={gutter} />}
        </View>

        {/* Hero: which prayer is next and how long until it. */}
        <View style={{ paddingHorizontal: gutter }}>
          {/* Two lines: the prayer, then how long until it and its clock time. */}
          <Animated.View
            style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.lg, opacity: heroIn, transform: [{ translateY: heroIn.interpolate({ inputRange: [0, 1], outputRange: [space.lg, 0] }) }] }}
          >
          <View style={{ flex: 1 }} accessible accessibilityRole="timer" accessibilityLabel={countdownLabel}>
            <Text
              variant="hero"
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
              maxFontSizeMultiplier={Math.min(1.3, maxScale)}
              // On the shortest phones the hero comes down a size (homeLayout's heroScale), on its token.
              style={[ink, fit.heroScale < 1 && { fontSize: typeScale.scale.hero.size * fit.heroScale, lineHeight: typeScale.scale.hero.line * fit.heroScale }]}
            >
              {heroName}
            </Text>
            {/* One line, never wrapped: its clock time, then a live countdown in the quieter ink (no
                "tomorrow" after Isha: the countdown already says how far; VoiceOver still hears it).
                Fixed-width figures, so it doesn't jiggle as it counts. */}
            <Text maxFontSizeMultiplier={maxScale} variant="title3" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={[ink, styles.countdown]}>
              {isNow ? 'Now' : formatClock(nextPrayerTime, use24Hour, tz)}
              {isNow ? null : <CountdownTick at={nextPrayerTime.getTime()} offsetMs={devShift * 60000} running={focused && active} style={countdownInk} maxScale={maxScale} />}
            </Text>
          </View>
          {ramadan && <RamadanRing status={ramadan} text={tone.text} secondary={tone.secondary} track={tone.track} accent={tone.text} />}
          </Animated.View>
        </View>

        <View>
          {/* Today's prayers. The one whose time it is sits in a soft box, the next (named above) is in the strong ink, passed ones fade back. */}
          <View style={[{ paddingHorizontal: gutter, paddingTop: fit.listTop }, panel]}>
            {/* The box behind the prayer whose time it is, gliding on to the next as it comes in. */}
            <PrayerBox spot={boxSpot} color={veil} inset={gutter - space.sm} still={t.reduceMotion} />
            {rows.map((row, i) => {
              const isNext = i === nextRowIdx;
              const isPast = row.time <= now;
              const time = formatClock(row.time, use24Hour, tz);
              const isCurrent = row.id === currentPrayer && !overnight;
              // The box draws its own edge: no hairline under it, nor under the row just above it.
              const boxedIdx = boxedId ? rows.findIndex((r) => r.id === boxedId) : -1;
              const besideBox = boxedIdx >= 0 && (i === boxedIdx || i === boxedIdx - 1);
              const name = prayerLabel(row.id, row.time, tz);
              const strength = isCurrent ? ink : isPast ? ink3 : quiet && !isNext ? ink2 : ink;
              // The next prayer reads strongest: full ink, a heavier weight.
              const weight = isNext ? styles.strong : roomy ? styles.regular : null;
              return (
                <View
                  key={row.id}
                  onLayout={(e) => {
                    const { y, height: h } = e.nativeEvent.layout;
                    setRowSpots((m) => (m[row.id] && Math.abs(m[row.id].y - y) < 0.5 && Math.abs(m[row.id].h - h) < 0.5 ? m : { ...m, [row.id]: { id: row.id, y, h } }));
                  }}
                  accessible
                  accessibilityLabel={`${name}, ${time}${isNext ? ', next prayer' : ''}${isCurrent ? ', current prayer' : ''}${isPast && !isCurrent ? ', passed' : ''}`}
                  style={[
                    styles.row,
                    { minHeight: rowMin },
                    // A hairline under every row (the box's too), and under Isha when the last third follows.
                    !besideBox && (i < rows.length - 1 || (thirds && showThirds)) && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: tone.hairline },
                  ]}
                >
                  <View style={styles.rowLabel}>
                    <Text maxFontSizeMultiplier={maxScale} variant={roomy ? 'title3' : 'body'} style={[strength, weight]}>
                      {name}
                    </Text>
                    <Text variant="footnote" maxFontSizeMultiplier={maxScale} numberOfLines={1} style={[ink3, arabicStyle('caption'), { lineHeight: typeScale.arabic.caption.line * fs }]}>
                      {getCelestialConfig(row.id).arabicName}
                    </Text>
                  </View>
                  <Text maxFontSizeMultiplier={maxScale} variant={roomy ? 'title3' : 'body'} style={[strength, weight, styles.figures]}>
                    {time}
                  </Text>
                </View>
              );
            })}
            {/* Under Isha, when tonight's last third begins. No divider. */}
            {thirds && showThirds && (
              <View style={[styles.thirds, { minHeight: Math.min(fit.thirdsMin, TOUCH_TARGET) }]} accessible accessibilityLabel={`Last third of the night at ${formatClock(thirds.last, use24Hour, tz)}`}>
                <Text variant="footnote" maxFontSizeMultiplier={maxScale} style={ink2}>
                  Last third of the night
                </Text>
                <Text variant="footnote" maxFontSizeMultiplier={maxScale} style={ink2}>
                  {formatClock(thirds.last, use24Hour, tz)}
                </Text>
              </View>
            )}
          </View>

        </View>

        {/* Room left over is shared out evenly: as much here, above the ayah of the day, as in the
            open sky above the next prayer, so the page is spaced the same top and bottom. */}
        {!scroll && <View style={[styles.flex, { minHeight: fit.spreadMin }]} />}
        {/* Under the times, where the ayah of the day is from; tapped, it opens in full in a sheet. */}
        <View
          style={{ paddingHorizontal: gutter, paddingTop: scroll ? t.spacing.lg : 0 }}
          onLayout={(e) => {
            const h = Math.round(e.nativeEvent.layout.height);
            setAyahH((v) => (Math.abs(v - h) < 1 ? v : h));
          }}
        >
          <SchemeOverride scheme={glassScheme}>
          <GlassButton
            onPress={() => setAyahOpen(true)}
            label={`Ayah of the day, ${ayahToday.title} ${ayahToday.ref}`}
            hint="Shows it in full, to read or share"
            style={styles.ayahCard}
          >
          <View style={[styles.ayahTeaser, { paddingVertical: fit.ayahPad }, quiet && !t.highContrast && styles.quiet]}>
            {/* What it is, then where it's from ("Luqman", "31:33"); a tap shows the ayah itself. */}
            <View style={[styles.flex, { gap: space.xxs }]}>
              <Text variant="caption" numberOfLines={1} maxFontSizeMultiplier={maxScale} style={ink2}>
                Ayah of the day
              </Text>
              <View style={styles.ayahRef}>
                <Text variant="headline" numberOfLines={1} maxFontSizeMultiplier={maxScale} style={[ink, styles.flexShrink]}>
                  {ayahToday.title}
                </Text>
                <Text variant="subhead" numberOfLines={1} maxFontSizeMultiplier={maxScale} style={[ink2, styles.figures]}>
                  {ayahToday.ref}
                </Text>
              </View>
            </View>
            <SymbolView name="chevron.right" size={typeScale.scale.footnote.size} weight="semibold" tintColor={tone.secondary} style={{ width: typeScale.scale.footnote.size, height: typeScale.scale.footnote.size }} />
          </View>
          </GlassButton>
          </SchemeOverride>
        </View>

        {/* Just clear of the tab bar; the hills show through under the page. */}
        <View style={{ height: large ? groundLift + t.spacing.xxl : bottomReserve }} />
      </HomePage>

      {cover ? (
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: coverOpacity, backgroundColor: SCENES.night.full.sky[0][0] }]}>
          {loadingLayer}
        </Animated.View>
      ) : null}
      {/* What Home has to say (a new city, a time zone that doesn't match), floating for a moment under
          the top block, so it never covers the city or the month: it never moves the page. */}
      <HomeToast notice={notice} top={topBlock + t.spacing.sm} gutter={gutter} scheme={glassScheme} onGone={() => setMovedTo(null)} />
      {locationSheet}
      <AyahOfTheDaySheet
        visible={ayahOpen}
        onClose={() => setAyahOpen(false)}
        dark={t.scheme === 'dark'}
      />
      {/* The month's times in a sheet, full height; it opens on today each time. */}
      <Sheet
        visible={calendarOpen}
        onClose={() => setCalendarOpen(false)}
        title="Calendar"
        size="large"
        headerRight={<GlassCapsule text="Today" hint="Shows this month and scrolls to today" onPress={() => calendarRef.current?.today()} />}
      >
        <CalendarScreen ref={calendarRef} inSheet />
      </Sheet>
    </View>
  );
}

/** `glyph` sets a bare value (a city) off with a symbol, `a11y` says it in words. */
type HomeNotice = { text: string; glyph?: 'location.fill'; a11y?: string; actions: { label: string; onPress: () => void }[] };

/**
 * A notice as a toast: glass over the top of the page for a few seconds, each notice once a launch.
 * Its glass forms and dissolves (the system's own animation; the glass is never faded or moved), its
 * words fade and settle in with it, and it is read out to VoiceOver. A tap on it, or on one of its
 * actions, puts it away.
 */
function HomeToast({ notice, top, gutter, scheme, onGone }: { notice: HomeNotice | null; top: number; gutter: number; scheme: 'light' | 'dark'; onGone: () => void }) {
  const t = useTheme();
  const seen = useRef(new Set<string>());
  const [shown, setShown] = useState<HomeNotice | null>(null);
  // The text of the notice up now, for the auto-dismiss decided after an async check.
  const shownRef = useRef<string | null>(null);
  // Mounted with no glass, then the glass forms; away, it dissolves before it's taken off.
  const [formed, setFormed] = useState(false);
  const words = useRef(new Animated.Value(0)).current;
  const goneRef = useRef(onGone);
  goneRef.current = onGone;
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = (fn: () => void, ms: number) => timers.current.push(setTimeout(fn, ms));
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const settle = (on: boolean) =>
    Animated.timing(words, { toValue: on ? 1 : 0, duration: on ? GLASS_FORM_MS + 80 : GLASS_FORM_MS - 80, easing: on ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic), useNativeDriver: true }).start();

  const away = () => {
    shownRef.current = null;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setFormed(false);
    settle(false);
    later(() => {
      setShown(null);
      goneRef.current();
    }, GLASS_FORM_MS + 60);
  };

  const key = notice?.text ?? null;
  useEffect(() => {
    if (!notice || !key || seen.current.has(key)) return;
    seen.current.add(key);
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setShown(notice);
    shownRef.current = notice.text;
    setFormed(false);
    words.setValue(0);
    // A frame with no glass first, so the glass forms rather than being there at once.
    requestAnimationFrame(() => {
      setFormed(true);
      settle(true);
    });
    AccessibilityInfo.announceForAccessibility(notice.a11y ?? notice.text);
    // Long enough to read it and reach an action.
    // Under VoiceOver it stays until put away: there's no telling how long reaching an action takes.
    const shownKey = key;
    AccessibilityInfo.isScreenReaderEnabled().then((on) => {
      // Only if this notice is still the one up (it may have been put away or replaced meanwhile).
      if (!on && shownRef.current === shownKey) later(away, notice.actions.length > 1 ? 8000 : 4500);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!shown) return null;
  const rise = words.interpolate({ inputRange: [0, 1], outputRange: [-space.sm, 0] });
  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { paddingTop: top, paddingHorizontal: gutter }]}>
      <SchemeOverride scheme={scheme}>
        <Glass shown={formed} style={{ borderRadius: radius.card, borderCurve: 'continuous', paddingHorizontal: t.spacing.lg, paddingVertical: t.spacing.md, gap: t.spacing.md }}>
          <Pressable onPress={away} accessibilityRole="button" accessibilityLabel={shown.a11y ?? shown.text} accessibilityHint="Dismisses">
            <Animated.View style={{ opacity: words, transform: [{ translateY: rise }], flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
              {shown.glyph ? (
                <SymbolView name={shown.glyph} size={typeScale.scale.subhead.size} weight="semibold" tintColor={t.c.text} style={{ width: typeScale.scale.subhead.size, height: typeScale.scale.subhead.size }} />
              ) : null}
              <Text variant="subhead" style={{ fontWeight: '600', flexShrink: 1 }}>
                {shown.text}
              </Text>
            </Animated.View>
          </Pressable>
          {shown.actions.length ? (
            // Side by side, each a set height: sized by their content, buttons in a glass of glass
            // grew far past their label and spilled out of the toast.
            <View style={{ flexDirection: 'row', gap: t.spacing.sm }}>
              {shown.actions.map((a) => (
                <Button
                  key={a.label}
                  variant="secondary"
                  compact
                  shown={formed}
                  label={a.label}
                  onPress={() => {
                    away();
                    a.onPress();
                  }}
                  style={{ flex: 1, minHeight: TOUCH_TARGET }}
                />
              ))}
            </View>
          ) : null}
        </Glass>
      </SchemeOverride>
    </View>
  );
}

/** Home's page: one fixed screen, or a scrolling one at the accessibility text sizes. */
function HomePage({ scroll, minHeight, ready, children }: { scroll: boolean; minHeight: number; ready: boolean; children: React.ReactNode }) {
  // Until its blocks are measured the page sits unseen for a frame, so it never lays out once on
  // estimates and then jumps to its real sizes; it shows already in place.
  if (!scroll) return <View style={[styles.flex, { opacity: ready ? 1 : 0 }]}>{children}</View>;
  return (
    <ScrollView style={styles.flex} contentContainerStyle={{ flexGrow: 1, minHeight }} contentInsetAdjustmentBehavior="never" alwaysBounceVertical={false} showsVerticalScrollIndicator>
      {children}
    </ScrollView>
  );
}

type BoxSpot = { id: string; y: number; h: number };

/**
 * The soft box behind the current prayer, in the sky's own veil. When the prayer changes it glides
 * from the row that ended to the one that came in, on a spring (at once under Reduce Motion).
 */
function PrayerBox({ spot, color, inset, still }: { spot: BoxSpot | null; color: string; inset: number; still: boolean }) {
  const y = useRef(new Animated.Value(spot?.y ?? 0)).current;
  const shown = useRef(new Animated.Value(spot ? 1 : 0)).current;
  const was = useRef<BoxSpot | null>(null);
  useEffect(() => {
    const from = was.current;
    was.current = spot;
    if (!spot) {
      Animated.timing(shown, { toValue: 0, duration: 300, useNativeDriver: true }).start();
      return;
    }
    if (!from || still) {
      y.setValue(spot.y);
      Animated.timing(shown, { toValue: 1, duration: from || still ? 0 : 300, useNativeDriver: true }).start();
      return;
    }
    if (from.y === spot.y) return;
    Animated.spring(y, { toValue: spot.y, damping: 20, stiffness: 90, mass: 1, useNativeDriver: true }).start();
  }, [spot, still, y, shown]);
  if (!spot && !was.current) return null;
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.prayerBox, { left: inset, right: inset, height: (spot ?? was.current)!.h, backgroundColor: color, opacity: shown, transform: [{ translateY: y }] }]}
    />
  );
}

/** Development only: drag across a day and watch the sky. Tap the label to come back to now. */
function DevClock({ shift, onShift, gutter }: { shift: number; onShift: (minutes: number) => void; gutter: number }) {
  const width = useRef(1);
  const pan = useMemo(() => {
    const set = (x: number) => onShift(Math.round(((x / width.current) * 2 - 1) * 12 * 60));
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => set(e.nativeEvent.locationX),
      onPanResponderMove: (e) => set(e.nativeEvent.locationX),
    });
  }, [onShift]);
  return (
    <View style={[styles.devClock, { left: gutter }]} accessibilityElementsHidden>
      <View {...pan.panHandlers} onLayout={(e) => (width.current = e.nativeEvent.layout.width)} style={styles.devTrack}>
        <View pointerEvents="none" style={[styles.devThumb, { left: `${(shift / (12 * 60) + 1) * 50}%` }]} />
      </View>
      <Pressable onPress={withTap(() => onShift(0))} hitSlop={8}>
        <Text variant="caption" style={{ color: colors.dark.skyText }}>
          Now
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  hidden: { opacity: 0 },
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  regular: { fontWeight: '400' },
  figures: { fontVariant: ['tabular-nums'] },
  thirds: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.md },
  dateLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space.md },
  dateStack: { gap: space.xxs },
  countdown: { fontWeight: '500', fontVariant: ['tabular-nums'] },
  strong: { fontWeight: '600' },
  trust: { flexDirection: 'row', alignItems: 'center', gap: space.xs, alignSelf: 'flex-start' },
  pressed: { opacity: 0.6 },
  chrome: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.md },
  skyButton: { height: TOUCH_TARGET, paddingHorizontal: space.lg, borderRadius: radius.pill },
  quiet: { opacity: 0.72 },
  // The room above and below goes on the content: the glass doesn't keep vertical padding of its own.
  ayahTeaser: { flexDirection: 'row', alignItems: 'center', gap: space.sm, alignSelf: 'stretch' },
  ayahRef: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
  ayahCard: { minHeight: TOUCH_TARGET + space.md, paddingHorizontal: space.lg, borderRadius: radius.card, borderCurve: 'continuous' },
  devClock: { position: 'absolute', bottom: 4, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.sm, borderRadius: radius.sm, backgroundColor: colors.dark.scrim },
  devTrack: { width: 170, height: 28, justifyContent: 'center' },
  devThumb: { position: 'absolute', width: 4, height: 18, marginLeft: -2, borderRadius: radius.pill, backgroundColor: colors.dark.accent },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  prayerBox: { position: 'absolute', top: 0, borderRadius: radius.control, borderCurve: 'continuous' },
  rowLabel: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm, flexShrink: 1 },
  debug: { position: 'absolute', bottom: 4, paddingHorizontal: space.sm, paddingVertical: space.xs, borderRadius: radius.sm, backgroundColor: colors.dark.scrim },
});
