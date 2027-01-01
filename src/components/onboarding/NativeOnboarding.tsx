import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Linking, StyleSheet, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { OnboardingView, type OnboardingActionType } from 'onboarding';
// The Quran reader registers KFGQPC Hafs as its module is created: importing it makes sure that has
// happened before the greeting first draws.
import { HAFS_FONT } from 'quran-reader';

import { ATHAN_VOICES, athanVoice, DEFAULT_ATHAN_VOICE } from '../../config/athanVoices';
import { useLocation } from '../../context/LocationContext';
import { useOnboarding } from '../../context/OnboardingContext';
import { AsrMadhab, DEFAULT_SETTINGS, useSettings } from '../../context/SettingsContext';
import { useTheme } from '../../design/theme';
import { resolvePalette } from '../../design/tokens';
import { distanceKm } from '../../hooks/useLocation';
import { useStatusBarOverride } from '../../hooks/useStatusBar';
import { loadReciterPictures, useReciterPictures } from '../../recitation/reciterPictures';
import { DEFAULT_RECITER, getReciter, RECITERS } from '../../recitation/reciters';
import { control, palette, space, TOUCH_TARGET } from '../../theme/theme';
import { playAthanPreview, stopAthanPreview } from '../../utils/athanPreview';
import { calcMethodForCountry } from '../../utils/calcMethodDefaults';
import { getNotificationPermissionState, requestNotificationPermissionState } from '../../utils/notifications';
import { getCelestialConfig, getPrayerTimes } from '../../utils/prayerEngine';
import { formatClock, localDayAnchor } from '../../utils/time';
import { formatDistance } from '../../utils/units';
import { LocationSheet } from '../LocationSheet';
import type { ScenePeriod } from '../SkyScene';
import { useHomeSky } from '../sky/homeSky';
import { moonPhase } from '../sky/moon';
import { HALO, SCENES, SKY_TONES, SKY_TONES_STRONG } from '../sky/palettes';
import { playFatihah, preloadFatihahs, stopFatihah, type FatihahEvent } from './fatihahPreview';
import { DEFAULT_MINUTES_BEFORE, fullName, GROUND_SHOW, homeArc, KAABA, nameLines, notificationSamples, periodNow } from './logic';
import { PREVIEW_AYAH } from './NotificationPreview';
import { OnboardingSky } from './OnboardingSky';
import { useReciterChoice } from './useReciterChoice';

void HAFS_FONT;

/**
 * The first-run setup as a native SwiftUI flow (modules/onboarding), over Home's own sky as it is right
 * now. React Native keeps the sky, the city sheet, the audio previews and every setting; the SwiftUI
 * layer shows the screens and sends each choice back here, where it's written to the same settings,
 * location and recitation stores the React Native setup (Onboarding.tsx) writes.
 *
 * The flow: Welcome (السلام عليكم written out), Where do you pray (location, a city, or Mecca), Prayer
 * times (with when Asr begins), Hear the athan (notifications, asked on tap), Choose your athan (only
 * with notifications on), Choose a reciter (with the Quran tab), Bismillah.
 *
 * The sky is one composed scene for the whole flow: Home's sky for the time of day, its sun or moon
 * low in a band of open sky over the hills, just above the buttons, with the words and content kept
 * above that band on every screen.
 */

type Step = 'welcome' | 'location' | 'times' | 'notifications' | 'athan' | 'reciter' | 'bismillah';
type Notif = 'unknown' | 'undetermined' | 'asking' | 'granted' | 'denied';

// Leaving: the whole setup fades away over Home.
const LEAVE_MS = 500;
// The sky's own crossfade, where a screen's sky changes at all (the reciters on a short phone).
const SKY_FADE_MS = 700;
// Below this height the reciters' faces take the sky's band too, and the sun or moon sets for them.
const RECITERS_TALL = 760;
// By the Kaaba every way faces it.
const nearKaaba = (km: number) => km < 5;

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
  const homeSky = useHomeSky();
  const reciter = useReciterChoice();
  const pictures = useReciterPictures();

  const [step, setStep] = useState<Step>('welcome');
  const [run, setRun] = useState(0);
  const [notif, setNotif] = useState<Notif>('unknown');
  const [playing, setPlaying] = useState<string | null>(null);
  const [previewsOff, setPreviewsOff] = useState(false);
  const [hearing, setHearing] = useState<{ id: string; state: 'loading' | 'playing' } | null>(null);
  const [fatihahOff, setFatihahOff] = useState(false);
  const [citySheet, setCitySheet] = useState(false);
  const [now] = useState(() => new Date());
  const leave = useRef(new Animated.Value(1)).current;
  const leaving = useRef(false);
  // An Al-Fatihah has been heard on this run: the reciters' screen plays Alafasy by himself only once.
  const heard = useRef(false);
  // The reminder before each prayer's minutes, kept while it's off, to turn back on at.
  const lastMinutes = useRef(DEFAULT_MINUTES_BEFORE);

  useEffect(() => {
    if (!active) return;
    setStep('welcome');
    setRun((n) => n + 1);
    setNotif('unknown');
    setHearing(null);
    setFatihahOff(false);
    heard.current = false;
    leaving.current = false;
    leave.setValue(1);
    getNotificationPermissionState()
      .then((p) => setNotif(p.status === 'granted' ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied'))
      .catch(() => setNotif('undetermined'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const wantsQuran = !!reciter;
  useEffect(() => {
    if (!active || !wantsQuran) return;
    void loadReciterPictures();
    preloadFatihahs(RECITERS);
  }, [active, wantsQuran]);

  useEffect(
    () => () => {
      stopAthanPreview();
      stopFatihah();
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
  const clock = useCallback((d: Date) => formatClock(d, settings.use24Hour, tz), [settings.use24Hour, tz]);

  // ---- The sky: Home's, as it is now ----
  const period: ScenePeriod = homeSky?.period ?? (times ? periodNow(now, times.currentPrayer, rowTime(times.currentPrayer)) : 'isha');
  const arc = homeSky?.arc ?? (sunrise && maghrib ? homeArc(now, sunrise, maghrib) : 0.2);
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
  const foot = insets.bottom > 0 ? insets.bottom + space.md : space.lg;
  const footerTop = height - foot - control.button - space.sm - TOUCH_TARGET;
  // The sun or moon's band: just above the buttons, as tall as its arc needs and no taller, so it sits
  // low over the hills with the clouds round it. The words and content keep above it on every screen.
  const body = SCENES[period].body;
  const reach = body.kind === 'sun' ? body.r * HALO.outer : body.r * 1.25;
  const pad = body.r + 6;
  const over = Math.max(0, reach - pad) * s;
  const zoneBottom = footerTop - space.md - over;
  const zoneTop = zoneBottom - 2 * pad * s - space.xl;
  // The setting sun stands on the skyline instead: the words keep above its halo.
  const maghribTop = height - ((340 - body.y) * s + groundLift) - reach * s;
  const contentFloor = Math.round(period === 'maghrib' ? maghribTop - space.md : zoneTop - over - space.sm);
  const recitersLow = height < RECITERS_TALL;
  // The lists (the athan's voices; the reciters, on a shorter phone) reach down to the buttons, the sun
  // or moon moved away below for them.
  const skyDown = step === 'athan' || (step === 'reciter' && recitersLow);
  const reciterFloor = Math.round(skyDown ? footerTop - space.lg : contentFloor);
  const zone = useMemo(
    () => (skyDown ? { top: height + space.xxl, bottom: height + space.xxl + 2 * pad * s } : { top: zoneTop, bottom: zoneBottom }),
    [skyDown, height, pad, s, zoneTop, zoneBottom],
  );
  const floorNow = skyDown ? reciterFloor : contentFloor;
  const keepClear = useMemo(() => [{ top: 0, bottom: floorNow }], [floorNow]);

  // ---- Previews ----
  const hearFatihah = useCallback((id: string) => {
    setFatihahOff(false);
    playFatihah(getReciter(id), (e: FatihahEvent) => {
      if (e === 'loading' || e === 'playing') {
        if (e === 'playing') heard.current = true;
        setHearing({ id, state: e });
      } else {
        setHearing(null);
        if (e === 'failed') setFatihahOff(true);
      }
    });
  }, []);
  const stopAll = useCallback(() => {
    stopAthanPreview();
    stopFatihah();
    setPlaying(null);
    setHearing(null);
  }, []);

  const chosenReciter = reciter ? getReciter(reciter.id).id : DEFAULT_RECITER.id;
  const voice = athanVoice(settings.notifications.athanVoice);
  const sound = settings.notifications.athanSound ? voice.id : 'silent';
  const n = settings.notifications;
  if (n.reminderMinutesBefore > 0) lastMinutes.current = n.reminderMinutesBefore;
  const keepDefaults = mode === 'initial';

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
    if (complete) settings.update({ onboardingComplete: true });
    const close = () => {
      finish();
      leaving.current = false;
      leave.setValue(1);
    };
    if (t.reduceMotion) return close();
    Animated.timing(leave, { toValue: 0, duration: LEAVE_MS, easing: Easing.inOut(Easing.quad), useNativeDriver: true }).start(close);
  };

  const onAction = (type: OnboardingActionType, value: string) => {
    switch (type) {
      case 'step': {
        const to = value as Step;
        if (to !== 'athan') {
          stopAthanPreview();
          setPlaying(null);
        }
        if (to !== 'reciter') {
          stopFatihah();
          setHearing(null);
        }
        setStep(to);
        // The reciters' screen: the chosen voice (Alafasy unless changed) recites once by itself.
        if (to === 'reciter' && !heard.current) hearFatihah(chosenReciter);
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
      case 'reminderBefore':
        settings.updateNotifications({ reminderMinutesBefore: value === 'on' ? lastMinutes.current : 0 });
        return;
      case 'reciter':
        if (reciter && value !== chosenReciter) reciter.set(value);
        if (hearing?.id === value) {
          stopFatihah();
          setHearing(null);
          return;
        }
        hearFatihah(value);
        return;
      case 'skip':
        stopAll();
        if (!keepDefaults) return;
        if (value === 'athan') settings.updateNotifications({ athanSound: true, athanVoice: DEFAULT_ATHAN_VOICE, reminderMinutesBefore: DEFAULT_SETTINGS.notifications.reminderMinutesBefore });
        if (value === 'reciter' && reciter && reciter.id !== DEFAULT_RECITER.id) reciter.set(DEFAULT_RECITER.id);
        return;
      case 'finish':
        end(value === 'complete');
        return;
    }
  };

  // ---- What the native side shows ----
  const samples = notificationSamples({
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
  const state = JSON.stringify({
    mode,
    insetTop: insets.top,
    insetBottom: insets.bottom,
    contentFloor,
    reciterFloor,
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
    reminderBefore: n.reminderMinutesBefore > 0,
    reminderMinutes: lastMinutes.current,
    recitation: wantsQuran,
    reciters: RECITERS.map((r) => ({ id: r.id, name: nameLines(fullName(r)), label: fullName(r), picture: pictures?.[r.id] })),
    reciter: chosenReciter,
    hearing: hearing?.id,
    hearingState: hearing?.state,
    fatihahOff,
    readyPrayer: times?.nextPrayer,
    readyTime: times ? clock(times.nextPrayerTime) : undefined,
    readyLabel: isDefault ? 'Next prayer in Mecca' : 'Next prayer',
  });

  if (!active) return null;

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.root, { backgroundColor: ground, opacity: leave }]} accessibilityViewIsModal>
      <OnboardingSky
        stage={skyDown ? 1 : 0}
        period={period}
        arc={arc}
        zone={zone}
        glideMs={0}
        width={width}
        height={height}
        clearTop={chromeH}
        groundLift={groundLift}
        keepClear={keepClear}
        blend={homeSky?.blend}
        weather={null}
        moon={moon}
        fadeMs={SKY_FADE_MS}
        reducedFadeMs={t.motion.duration.reducedFade}
        reduceMotion={t.reduceMotion}
      />
      <OnboardingView key={run} state={state} onAction={onAction} style={StyleSheet.absoluteFill} />
      <LocationSheet visible={citySheet} onClose={() => setCitySheet(false)} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { zIndex: 100 },
});
