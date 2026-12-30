import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, findNodeHandle, Linking, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ATHAN_VOICES, athanVoice } from '../config/athanVoices';
import { useLocation } from '../context/LocationContext';
import { useOnboarding } from '../context/OnboardingContext';
import { AsrMadhab, useSettings } from '../context/SettingsContext';
import { Button } from '../design/Button';
import { haptic } from '../design/haptics';
import { PressableScale } from '../design/PressableScale';
import { Text } from '../design/Text';
import { SchemeOverride, useTheme } from '../design/theme';
import { resolvePalette } from '../design/tokens';
import { distanceKm } from '../hooks/useLocation';
import { useQibla } from '../hooks/useQibla';
import { useStatusBarOverride } from '../hooks/useStatusBar';
import { control, palette, space, TOUCH_TARGET, type as typeScale, type TypeVariant } from '../theme/theme';
import { playAthanPreview, stopAthanPreview } from '../utils/athanPreview';
import { calcMethodForCountry } from '../utils/calcMethodDefaults';
import { getNotificationPermissionState, requestNotificationPermissionState } from '../utils/notifications';
import { getPrayerTimes, prayerLabel } from '../utils/prayerEngine';
import { formatClock, formatClockShort, localDayAnchor } from '../utils/time';
import { formatDistance } from '../utils/units';
import { LocationSheet } from './LocationSheet';
import { BackButton, ChoiceRow, EdgeSwipe, ProgressBar, TextAction } from './onboarding/Chrome';
import { compassSide, countdown, facingQibla, homeArc, isCompact, KAABA, LAYOUT, nextIndex, periodNow, prevIndex, progressOf, STEP_ARC, STEP_SKY, STEPS, sunArc } from './onboarding/logic';
import { OnboardingSky } from './onboarding/OnboardingSky';
import { SwapLine } from './onboarding/SwapLine';
import { hasNativeCompass, QiblaCompass, qiblaInk, skyFace, type CompassStatus } from './qibla/QiblaCompass';
import type { ScenePeriod } from './SkyScene';
import { useHomeSky } from './sky/homeSky';
import { moonPhase } from './sky/moon';
import { SCENES, SKY_TONES, SKY_TONES_STRONG } from './sky/palettes';
import { HILLS_UNITS } from './sky/SkyIllustration';

/**
 * First-run setup as one day passing over Home's own sky, which stays mounted throughout: Fajr on the
 * welcome, then midday, Asr, Maghrib and after sunset, and last the sky Home is showing now, so the
 * hand-off to Home has no cut. Every answer is written straight through the settings and location
 * contexts, so it takes effect at once and can be changed later in Settings.
 *
 *  1 Welcome  2 Qibla (location, on tap)  3 Asr time  4 Athan (the iOS prompt, on tap)  5 Sound (only
 *  with notifications on)  6 Ready: Home's hero, what was set, then Start.
 *
 * Three layouts. Statement: the words low, the sky above them as the stage. Instrument: the title at
 * the top, one object in the open sky. Choice: the title at the top, rows just above the hills. The
 * whole flow is one fixed screen: nothing scrolls, and every block's room is worked out from the type
 * sizes before a step mounts.
 */

// How far each kind of text grows with Dynamic Type.
const SCALE = { headline: 1.15, body: 1.2, footnote: 1.3, hero: 1.3, heroLine: 1.35 };
// The sky's own crossfade between steps (shorter than Home's slow one: a step is a moment).
const SKY_FADE_MS = 700;
// The sun gliding to the chosen Asr time.
const ASR_GLIDE_MS = 520;
// The welcome's moon drifting up once (about 6 points: a hundredth of its arc near the horizon).
const WELCOME_DRIFT_MS = 1200;
const WELCOME_DRIFT_ARC = 0.01;
// The words leaving: together, quickly, a little up (down going back).
const LEAVE_MS = 140;
const LEAVE_BY = space.sm;
// The words arriving: from a little below (above going back), one after another.
const ARRIVE_FROM = space.md;
const ARRIVE_STAGGER = 50;
// Under Reduce Motion the words only crossfade.
const REDUCED_OUT_MS = 100;
const REDUCED_IN_MS = 200;
// Today's times lighting up one after another, each rising this far.
const LIT_STAGGER = 60;
const LIT_FROM = space.xs;
// The last screen's checked lines, one after another once the words are in.
const CHECKS_AFTER = 160;
const CHECK_STAGGER = 90;
// The compass coming in once the words are there.
const COMPASS_FROM = 0.94;
// Before there's a place, the compass waits dimmed.
const COMPASS_DIM = 0.4;
// Never two haptics closer than this.
const HAPTIC_GAP_MS = 300;

type Notif = 'unknown' | 'undetermined' | 'asking' | 'granted' | 'denied';

const SECOND_VOICE = 'qassas';

// By the Kaaba every way faces it: no compass, no turning.
const nearKaaba = (km: number) => km < 5;

const lineOf = (v: TypeVariant) => typeScale.scale[v].line;

export function Onboarding() {
  const { active, mode, finish } = useOnboarding();
  const t = useTheme();
  const reduce = t.reduceMotion;
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const settings = useSettings();
  const { location, status, permission, hasRestored, refreshLocation } = useLocation();
  const homeSky = useHomeSky();

  // The step whose words are on screen, and the step whose sky (and bar) is: it moves first, in the
  // same frame the words start to leave.
  const [index, setIndex] = useState(0);
  const [skyIndex, setSkyIndex] = useState(0);
  const [citySheet, setCitySheet] = useState(false);
  const [notif, setNotif] = useState<Notif>('unknown');
  const [playing, setPlaying] = useState<string | null>(null);
  const [previewsOff, setPreviewsOff] = useState(false);
  // The sun gliding under the same sky (the welcome's moon, the Asr choice); 0 puts it straight there.
  const [glideMs, setGlideMs] = useState(0);
  const glideRef = useRef(0);
  glideRef.current = glideMs;
  const [drifted, setDrifted] = useState(false);
  const [now, setNow] = useState(() => new Date());
  // The compass mounts a frame after the Qibla step's words have arrived.
  const [compassOn, setCompassOn] = useState(false);
  const [dial, setDial] = useState<CompassStatus | null>(null);
  const [facing, setFacing] = useState(false);
  // Start or Close pressed: the button's glass dissolves as the layer fades.
  const [ending, setEnding] = useState(false);

  // Three groups of words and controls: the headline, the line under it, the controls.
  const op = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  const ty = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  const checkOp = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  const checkTy = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  const lit = useRef(Array.from({ length: 5 }, () => new Animated.Value(0))).current;
  const litY = useRef(Array.from({ length: 5 }, () => new Animated.Value(LIT_FROM))).current;
  const cOp = useRef(new Animated.Value(0)).current;
  const cScale = useRef(new Animated.Value(1)).current;
  // Leaving: the whole of onboarding fades away over Home, never cut.
  const leave = useRef(new Animated.Value(1)).current;
  const headRef = useRef<View>(null);
  const busy = useRef(false);
  const leaving = useRef(false);
  const entered = useRef(false);
  const lastTap = useRef(0);

  // The groups' styles, made once: the same animated nodes for the whole flow, so a re-render never
  // swaps one mid-entrance.
  const group = useMemo(() => [0, 1, 2].map((i) => (reduce ? { opacity: op[i] } : { opacity: op[i], transform: [{ translateY: ty[i] }] })), [reduce, op, ty]);
  const checkStyle = useMemo(() => [0, 1, 2].map((i) => (reduce ? { opacity: checkOp[i] } : { opacity: checkOp[i], transform: [{ translateY: checkTy[i] }] })), [reduce, checkOp, checkTy]);
  const unlit = useMemo(() => lit.map((v) => v.interpolate({ inputRange: [0, 1], outputRange: [1, 0] })), [lit]);
  const compassOpacity = useMemo(() => Animated.multiply(op[2], cOp), [op, cOp]);
  const skyScale = useMemo(() => leave.interpolate({ inputRange: [0, 1], outputRange: [1.03, 1] }), [leave]);

  /** A haptic, never within HAPTIC_GAP_MS of the last one (it waits out the gap instead). */
  const tap = useCallback((kind: 'select' | 'medium' | 'success' | 'warning') => {
    const at = Date.now();
    const wait = lastTap.current + HAPTIC_GAP_MS - at;
    if (wait > 0) {
      lastTap.current = at + wait;
      setTimeout(() => haptic[kind](), wait);
      return;
    }
    lastTap.current = at;
    haptic[kind]();
  }, []);
  // A control that taps on its own (a button, a row): counted, so the next haptic keeps its distance.
  const tapped = useCallback(() => {
    lastTap.current = Date.now();
  }, []);

  const focusHeadline = useCallback(() => {
    setTimeout(() => {
      const node = headRef.current ? findNodeHandle(headRef.current) : null;
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    }, 0);
  }, []);

  useEffect(() => {
    if (!active) {
      // Ready for a replay: the words wait for the next first layout.
      entered.current = false;
      op.forEach((v) => v.setValue(0));
      return;
    }
    setIndex(0);
    setSkyIndex(0);
    setNotif('unknown');
    setDrifted(false);
    setGlideMs(0);
    setCompassOn(false);
    setEnding(false);
    busy.current = false;
    leave.setValue(1);
    // What notifications are already allowed, read without asking: the prompt waits for a tap.
    getNotificationPermissionState()
      .then((p) => {
        const granted = p.status === 'granted';
        lit.forEach((v) => v.setValue(granted ? 1 : 0));
        litY.forEach((v) => v.setValue(granted ? 0 : LIT_FROM));
        setNotif(granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied');
      })
      .catch(() => setNotif('undetermined'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const step = STEPS[index];
  const layout = LAYOUT[step];

  // The last screen counts down as Home does: by the second in the last ten minutes.
  const onReady = active && step === 'ready';

  useEffect(() => () => stopAthanPreview(), []);

  // First run picks the method for the user's country as soon as it's known; a replay keeps theirs.
  const country = location.countryCode;
  useEffect(() => {
    if (active && mode === 'initial' && country) settings.update({ calcMethod: calcMethodForCountry(country) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, mode, country]);

  const located = hasRestored && status === 'ready' && (location.isManual || permission === 'granted');
  const locationOff = permission === 'denied' || status === 'denied';
  const km = distanceKm(location, KAABA);
  const byKaaba = located && nearKaaba(km);

  // A place found while on its step: the success tap.
  const wasLocated = useRef(located);
  useEffect(() => {
    if (located && !wasLocated.current && step === 'qibla') tap('success');
    wasLocated.current = located;
  }, [located, step, tap]);

  // The compass: drawn natively where the build has it, so the heading never passes through
  // JavaScript; the sensor runs only on its step, once there's a place.
  const compassShown = active && step === 'qibla' && compassOn && !byKaaba;
  const compassLive = compassShown && located;
  const qibla = useQibla(location.latitude, location.longitude, compassLive, !location.isManual, hasNativeCompass);
  const qiblaForDial = useMemo(() => ({ ...qibla, hasLocation: qibla.hasLocation && located }), [qibla, located]);

  useEffect(() => {
    if (!compassLive) {
      setDial(null);
      setFacing(false);
      return;
    }
    const next = hasNativeCompass
      ? !!dial?.aligned
      : qibla.settled && qibla.headingAccuracy === 3 && facingQibla(qibla.heading, qibla.qiblaBearing, qibla.toleranceDeg, facing);
    if (next === facing) return;
    setFacing(next);
    // The native dial taps and announces it itself; the JavaScript one doesn't.
    if (next && !hasNativeCompass) {
      tap('medium');
      AccessibilityInfo.announceForAccessibility("You're facing the Qibla");
    }
  }, [compassLive, dial?.aligned, qibla.settled, qibla.headingAccuracy, qibla.heading, qibla.qiblaBearing, qibla.toleranceDeg, facing, tap]);

  // The compass coming in: a fade and a small spring up to full size.
  useEffect(() => {
    if (!compassShown) return;
    cOp.setValue(0);
    cScale.setValue(reduce ? 1 : COMPASS_FROM);
    const runs = [Animated.timing(cOp, { toValue: 1, duration: t.motion.duration.standard, easing: Easing.out(Easing.cubic), useNativeDriver: true })];
    if (!reduce) runs.push(Animated.spring(cScale, { toValue: 1, ...t.motion.spring.snappy, useNativeDriver: true }));
    const run = Animated.parallel(runs);
    run.start();
    return () => run.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compassShown]);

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
  // Both Asr times, for the choice between them.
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

  const nextAt = times?.nextPrayerTime;
  const fastTick = !!nextAt && nextAt.getTime() - now.getTime() < 10 * 60000;
  useEffect(() => {
    if (!onReady) return;
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), fastTick ? 1000 : 30000);
    return () => clearInterval(id);
  }, [onReady, fastTick]);

  // The last step's sky is Home's own; worked out the same way if Home hasn't drawn yet.
  const homePeriod: ScenePeriod = homeSky?.period ?? (times ? periodNow(now, times.currentPrayer, rowTime(times.currentPrayer)) : 'isha');
  const periodOf = (i: number): ScenePeriod => {
    const s = STEPS[i];
    return s === 'ready' ? homePeriod : STEP_SKY[s];
  };
  const toneOf = (i: number) => SCENES[periodOf(i)].full.tone;

  // ---- Layout, worked out from the type sizes once for the flow (never measured mid-entrance) ----
  const compact = isCompact(height, fontScale);
  const headVariant: TypeVariant = compact ? 'title1' : 'display';
  const lineVariant: TypeVariant = compact ? 'subhead' : 'body';
  const big = fontScale > SCALE.body;
  const headLines = big ? 3 : 2;
  const lineLines = big ? 4 : 3;
  const headGap = compact ? space.md : space.lg;
  const wordsH = headLines * lineOf(headVariant) * Math.min(fontScale, SCALE.headline) + headGap + lineLines * lineOf(lineVariant) * Math.min(fontScale, SCALE.body);
  const gutter = t.spacing.xxl;
  // The primary button, then the secondary's slot, kept even when empty so the button never moves.
  const footerH = insets.bottom + t.spacing.lg + control.round + space.xxs + TOUCH_TARGET;
  const hillsH = Math.round((HILLS_UNITS * width) / 390);
  const chromeH = insets.top + TOUCH_TARGET;
  const contentTop = chromeH + (compact ? t.spacing.sm : t.spacing.lg);
  const hillsTop = height - footerH - hillsH;
  const wordsBottom = contentTop + wordsH;
  const rowFs = Math.min(fontScale, SCALE.body);
  const rowH = Math.max(TOUCH_TARGET, (lineOf('headline') + space.xxs + lineOf('footnote')) * rowFs + 2 * space.xs);
  const objectH = (s: (typeof STEPS)[number]) =>
    s === 'asr'
      ? 2 * rowH + space.xs
      : s === 'sound'
        ? 3 * rowH + 2 * space.xs
        : s === 'athan'
          ? lineOf('footnote') * Math.min(fontScale, SCALE.footnote) + space.xxs + lineOf('title3') * rowFs
          : 0;
  // Rows and the five times sit just above the hills; with large text on a short phone they move
  // down over the hills rather than under the words (never past the button's ground).
  const objectBottomFor = (s: (typeof STEPS)[number]) => Math.max(hillsTop - t.spacing.lg, Math.min(wordsBottom + t.spacing.lg + objectH(s), height - footerH - t.spacing.sm));
  const objectBottom = objectBottomFor(STEPS[index]);
  // The instrument: a band of open sky for the sun over it, then the compass centred in the rest.
  const openTop = wordsBottom + t.spacing.lg;
  const sunBand = compact ? space.xxxl : space.giant;
  const compassRoom = hillsTop - t.spacing.lg - (openTop + sunBand);
  const side = compassSide(width, space.huge, compassRoom);
  const compassTop = openTop + sunBand + Math.max(0, (compassRoom - side) / 2);
  // The last screen: the words where Home's hero is (Home publishes where its open sky ends), held
  // clear of the button.
  const homeGutter = width <= 375 ? t.spacing.lg : t.spacing.xl;
  const heroH = lineOf('hero') * Math.min(fontScale, SCALE.hero) + lineOf('title2') * Math.min(fontScale, SCALE.heroLine);
  const checksH = 3 * lineOf('subhead') * Math.min(fontScale, SCALE.footnote) + 2 * t.spacing.sm;
  const heroLatest = height - footerH - t.spacing.lg - checksH - t.spacing.xl - heroH;
  const heroTop = Math.min(homeSky?.zone?.bottom ?? chromeH + (hillsTop - chromeH) * 0.45, heroLatest);

  const zoneFor = (s: (typeof STEPS)[number]) => {
    const z = (top: number, bottom: number) => ({ top, bottom: Math.max(top, bottom) });
    switch (LAYOUT[s]) {
      case 'statement':
        return z(chromeH + t.spacing.lg, hillsTop - t.spacing.xxl - wordsH - t.spacing.lg);
      case 'instrument':
        return z(openTop, openTop + sunBand);
      case 'choice':
        return z(openTop, objectBottomFor(s) - objectH(s) - t.spacing.lg);
      default:
        return homeSky?.zone ?? z(chromeH + t.spacing.lg, heroTop - t.spacing.md);
    }
  };
  const skyStep = STEPS[skyIndex];
  const zoneTop = zoneFor(skyStep).top;
  const zoneBottom = zoneFor(skyStep).bottom;
  const zone = useMemo(() => ({ top: zoneTop, bottom: zoneBottom }), [zoneTop, zoneBottom]);

  const skyPeriod = periodOf(skyIndex);
  const asrAt = asrTimes[settings.asrMadhab];
  const skyArc =
    skyStep === 'ready'
      ? homeSky?.arc ?? (sunrise && maghrib ? homeArc(now, sunrise, maghrib) : 0.2)
      : skyStep === 'asr' && asrAt && sunrise && maghrib
        ? sunArc(asrAt, sunrise, maghrib)
        : skyStep === 'welcome' && !drifted && !reduce
          ? STEP_ARC.welcome + WELCOME_DRIFT_ARC
          : STEP_ARC[skyStep];
  const latitude = location.latitude;
  const ownMoon = useMemo(() => moonPhase(new Date(dayKey), latitude), [dayKey, latitude]);
  const moon = homeSky?.moon ?? ownMoon;
  const onHomeSky = skyStep === 'ready';

  const tones = t.highContrast ? SKY_TONES_STRONG : SKY_TONES;
  const toneName = toneOf(index);
  const tone = tones[toneName];
  const veil = toneName === 'dark' ? palette.sky.cardOnDark : palette.sky.cardOnLight;
  // The step's one accent: the theme's, in the scheme that reads on this sky.
  const accent = resolvePalette(toneName === 'dark' ? 'light' : 'dark', t.highContrast).accent;
  const ground = SCENES[skyPeriod].full.sky[0][0];
  useStatusBarOverride(active, toneName === 'dark' ? 'dark' : 'light');

  const clock = (d: Date) => formatClock(d, settings.use24Hour, tz);
  const notificationsOn = notif === 'granted';
  const bar = progressOf(skyIndex, notificationsOn);

  if (!active) return null;

  // The words coming in: each group springs up a little (down going back) as it fades in, one after
  // another, with no wait before the first.
  const arrive = (d: number, to: (typeof STEPS)[number], done?: () => void) => {
    op.forEach((v) => v.setValue(0));
    ty.forEach((v) => v.setValue(reduce ? 0 : ARRIVE_FROM * d));
    const one = (i: number) =>
      reduce
        ? Animated.timing(op[i], { toValue: 1, duration: REDUCED_IN_MS, useNativeDriver: true })
        : Animated.parallel([
            Animated.timing(op[i], { toValue: 1, duration: t.motion.duration.standard, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
            Animated.spring(ty[i], { toValue: 0, ...t.motion.spring.gentle, useNativeDriver: true }),
          ]);
    Animated.stagger(reduce ? 0 : ARRIVE_STAGGER, [one(0), one(1), one(2)]).start(done);
    if (to === 'ready') {
      checkOp.forEach((v) => v.setValue(0));
      checkTy.forEach((v) => v.setValue(reduce ? 0 : LIT_FROM));
      const check = (i: number) => {
        const delay = reduce ? 0 : CHECKS_AFTER + i * CHECK_STAGGER;
        const fadeIn = Animated.timing(checkOp[i], { toValue: 1, delay, duration: reduce ? REDUCED_IN_MS : t.motion.duration.standard, easing: Easing.out(Easing.cubic), useNativeDriver: true });
        return reduce ? fadeIn : Animated.parallel([fadeIn, Animated.timing(checkTy[i], { toValue: 0, delay, duration: t.motion.duration.standard, easing: Easing.out(Easing.cubic), useNativeDriver: true })]);
      };
      Animated.parallel([check(0), check(1), check(2)]).start();
    }
  };

  const arrived = (to: (typeof STEPS)[number]) => {
    busy.current = false;
    focusHeadline();
    // The compass only once the words are in, a frame later, so it never lands in their entrance.
    if (to === 'qibla') requestAnimationFrame(() => setCompassOn(true));
  };

  // The first words come in once the screen is laid out, with the moon drifting up once.
  const firstLayout = () => {
    if (entered.current) return;
    entered.current = true;
    busy.current = true;
    arrive(1, STEPS[0], () => arrived(STEPS[0]));
    if (!reduce) {
      setGlideMs(WELCOME_DRIFT_MS);
      setDrifted(true);
    }
  };

  const go = (to: number) => {
    if (busy.current || leaving.current || to === index) return;
    busy.current = true;
    stopAthanPreview();
    if (playing) setPlaying(null);
    if (glideRef.current) setGlideMs(0);
    const d = to > index ? 1 : -1;
    // The sky and the bar move in the same frame the words start to leave: never a blank sky.
    setSkyIndex(to);
    const ease = Easing.in(Easing.cubic);
    const outs = op.map((v) => Animated.timing(v, { toValue: 0, duration: reduce ? REDUCED_OUT_MS : LEAVE_MS, easing: ease, useNativeDriver: true }));
    const lifts = reduce ? [] : ty.map((v) => Animated.timing(v, { toValue: -LEAVE_BY * d, duration: LEAVE_MS, easing: ease, useNativeDriver: true }));
    Animated.parallel([...outs, ...lifts]).start(() => {
      setCompassOn(false);
      setIndex(to);
      arrive(d, STEPS[to], () => arrived(STEPS[to]));
    });
  };
  const next = () => go(nextIndex(index, notificationsOn));
  const back = () => go(prevIndex(index, notificationsOn));

  // Start (and a replay's Close): the controls go, the button's glass dissolves, then the whole layer
  // fades to show Home under it, opening out a little.
  const end = (complete: boolean) => {
    if (leaving.current) return;
    leaving.current = true;
    stopAthanPreview();
    setPlaying(null);
    if (complete) {
      tap('success');
      settings.update({ onboardingComplete: true });
    }
    setEnding(true);
    const close = () => {
      finish();
      leaving.current = false;
      leave.setValue(1);
      setEnding(false);
    };
    if (reduce) return close();
    Animated.sequence([
      Animated.timing(op[2], { toValue: 0, duration: t.motion.duration.micro, useNativeDriver: true }),
      Animated.timing(leave, { toValue: 0, duration: t.motion.duration.emphasis, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]).start(close);
  };

  const askNotifications = async () => {
    setNotif('asking');
    try {
      const current = await getNotificationPermissionState();
      const p = current.status === 'granted' || !current.canAskAgain ? current : await requestNotificationPermissionState();
      if (p.status !== 'granted') {
        tap('warning');
        setNotif('denied');
        return;
      }
      setNotif('granted');
      tap('success');
      // Today's times light up one by one.
      const light = (i: number) =>
        reduce
          ? Animated.timing(lit[i], { toValue: 1, duration: REDUCED_IN_MS, useNativeDriver: true })
          : Animated.parallel([
              Animated.timing(lit[i], { toValue: 1, duration: t.motion.duration.standard, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
              Animated.timing(litY[i], { toValue: 0, duration: t.motion.duration.standard, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
            ]);
      if (reduce) litY.forEach((v) => v.setValue(0));
      Animated.stagger(reduce ? 0 : LIT_STAGGER, lit.map((_, i) => light(i))).start();
    } catch {
      setNotif('denied');
    }
  };

  const chooseAsr = (m: AsrMadhab) => {
    tapped();
    setGlideMs(ASR_GLIDE_MS);
    if (m !== settings.asrMadhab) settings.update({ asrMadhab: m });
  };

  // Sounds: silent, the default athan, and a second voice (theirs, on a replay, if they chose another).
  const voice = athanVoice(settings.notifications.athanVoice);
  const selectedSound = settings.notifications.athanSound ? voice.id : 'silent';
  const second = ATHAN_VOICES.find((v) => v.id === (voice.id !== ATHAN_VOICES[0].id ? voice.id : SECOND_VOICE)) ?? ATHAN_VOICES[1];
  const voices = [ATHAN_VOICES[0], second];
  const togglePreview = (id: string) => {
    if (playing === id) {
      stopAthanPreview();
      setPlaying(null);
      return;
    }
    const file = athanVoice(id).file;
    if (!file) return;
    const ok = playAthanPreview(file, () => setPlaying(null));
    setPreviewsOff(!ok);
    setPlaying(ok ? id : null);
  };
  const chooseSound = (id: string) => {
    tapped();
    if (id === 'silent') {
      stopAthanPreview();
      setPlaying(null);
      settings.updateNotifications({ athanSound: false });
      return;
    }
    settings.updateNotifications({ athanSound: true, athanVoice: id });
    if (playing !== id) togglePreview(id);
  };

  // ---- The step ----
  // The headline and the line under it each crossfade between a step's few sentences in place.
  let heads: Record<string, string> = { only: '' };
  let head = 'only';
  let lines: Record<string, string> | null = null;
  let line = 'only';
  let tabular = false;
  let headlineLabel = '';
  let object: React.ReactNode = null;
  let primary: { label: string; onPress: () => void; loading?: boolean } = { label: 'Continue', onPress: next };
  let secondary: { label: string; onPress: () => void } | null = null;
  const openCity = () => setCitySheet(true);

  switch (step) {
    case 'welcome':
      heads = { only: 'Every prayer,\non time.' };
      headlineLabel = 'Every prayer, on time.';
      lines = { only: 'Times, Qibla and Quran. No ads, no account, nothing leaves your phone.' };
      primary = { label: 'Get started', onPress: next };
      if (mode === 'replay') secondary = { label: 'Close', onPress: () => end(false) };
      break;

    case 'qibla': {
      heads = { find: 'Find your Qibla.', found: 'Makkah is that way.', near: "You're by the Kaaba." };
      head = byKaaba ? 'near' : located ? 'found' : 'find';
      headlineLabel = heads[head];
      if (byKaaba) {
        lines = { only: `${location.city}. Every way faces it.` };
      } else if (located) {
        lines = { from: `From ${location.city}, ${formatDistance(km, location.countryCode)}.`, facing: "You're facing the Qibla." };
        line = facing ? 'facing' : 'from';
        tabular = true;
      } else if (locationOff) {
        lines = { only: 'Location is off. Pick your city instead.' };
      } else if (status === 'error') {
        lines = { only: "We couldn't find you just now. Try again, or choose a city." };
      } else {
        lines = { only: 'We use your location for your prayer times and the way to Makkah.' };
      }
      if (located) {
        secondary = { label: 'Choose a different city', onPress: openCity };
      } else if (locationOff) {
        primary = { label: 'Choose a city', onPress: openCity };
        // Never a dead end (no location and no network for the city search): carry on, and Home asks again.
        secondary = { label: 'Not now', onPress: next };
      } else if (status === 'error') {
        primary = { label: 'Choose a city', onPress: openCity };
        secondary = { label: 'Try again', onPress: () => refreshLocation() };
      } else {
        primary = { label: 'Use my location', onPress: () => refreshLocation(), loading: status === 'loading' };
        secondary = { label: 'Choose a city', onPress: openCity };
      }
      break;
    }

    case 'asr': {
      heads = { only: 'When do you pray Asr?' };
      headlineLabel = heads.only;
      lines = { only: 'Both are valid. It depends on your school.' };
      const option = (m: AsrMadhab, title: string, detail: string) => (
        <ChoiceRow
          key={m}
          title={title}
          detail={detail}
          trailing={asrTimes[m] ? clock(asrTimes[m]!) : undefined}
          selected={settings.asrMadhab === m}
          onPress={() => chooseAsr(m)}
          tone={tone}
          veil={veil}
          accent={accent}
          compact={compact}
        />
      );
      object = (
        <View accessibilityRole="radiogroup" style={{ gap: space.xs }}>
          {option('Standard', 'Earlier', "Shafi'i, Maliki, Hanbali")}
          {option('Hanafi', 'Later', 'Hanafi')}
        </View>
      );
      break;
    }

    case 'athan': {
      heads = { ask: 'Never miss a prayer.', on: "You'll hear every athan." };
      head = notif === 'granted' ? 'on' : 'ask';
      headlineLabel = heads[head];
      lines = { ask: 'The athan at each prayer, even with the app closed.', off: 'Notifications are off. You can turn them on in Settings.' };
      line = notif === 'denied' ? 'off' : 'ask';
      const five = (times?.listRows ?? []).filter((r) => r.id !== 'sunrise').slice(0, 5);
      // Today's five times on the sunset, lighting up one by one once the athan is on.
      const cell = (label: string, at: Date, name: string, time: string) => (
        <>
          <Text variant="footnote" numberOfLines={1} maxFontSizeMultiplier={SCALE.footnote} style={{ color: name }}>
            {label}
          </Text>
          <Text variant="title3" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={SCALE.body} style={{ color: time, fontVariant: ['tabular-nums'] }}>
            {formatClockShort(at, settings.use24Hour, tz)}
          </Text>
        </>
      );
      object = (
        <View accessible accessibilityLabel={five.map((r) => `${r.label} ${clock(r.time)}`).join(', ')} style={styles.strip}>
          {five.map((r, i) => (
            <View key={r.id} style={styles.cell}>
              <Animated.View style={[styles.cellInner, { gap: space.xxs, opacity: unlit[i] }]}>{cell(r.label, r.time, tone.tertiary, tone.secondary)}</Animated.View>
              <Animated.View style={[StyleSheet.absoluteFill, styles.cellInner, { gap: space.xxs, opacity: lit[i], transform: reduce ? [] : [{ translateY: litY[i] }] }]}>
                {cell(r.label, r.time, tone.secondary, tone.text)}
              </Animated.View>
            </View>
          ))}
        </View>
      );
      if (notif === 'granted') {
        primary = { label: 'Continue', onPress: next };
      } else if (notif === 'denied') {
        primary = { label: 'Continue', onPress: next };
        secondary = { label: 'Open Settings', onPress: () => Linking.openSettings().catch(() => {}) };
      } else {
        primary = { label: 'Turn on athan', onPress: askNotifications, loading: notif === 'asking' || notif === 'unknown' };
        secondary = { label: 'Not now', onPress: next };
      }
      break;
    }

    case 'sound': {
      heads = { only: 'Choose your athan.' };
      headlineLabel = heads.only;
      lines = { tap: 'Tap one to hear it.', off: "Previews aren't available right now." };
      line = previewsOff ? 'off' : 'tap';
      const glyph = typeScale.scale.title2.size;
      const play = (id: string, name: string) => {
        const on = playing === id;
        return (
          <PressableScale
            haptic="select"
            onPress={() => {
              tapped();
              togglePreview(id);
            }}
            accessibilityRole="button"
            accessibilityLabel={on ? `Stop ${name}` : `Play ${name}`}
          >
            <View style={styles.play}>
              <SymbolView
                name={on ? 'waveform' : 'play.circle.fill'}
                size={glyph}
                tintColor={tone.text}
                animationSpec={on && !reduce ? { repeating: true, variableAnimationSpec: { iterative: true, dimInactiveLayers: true, reversing: true } } : undefined}
                style={styles.playGlyph}
              />
            </View>
          </PressableScale>
        );
      };
      object = (
        <View accessibilityRole="radiogroup" style={{ gap: space.xs }}>
          <ChoiceRow title="Notification only" detail="No sound" selected={selectedSound === 'silent'} onPress={() => chooseSound('silent')} tone={tone} veil={veil} accent={accent} compact={compact} />
          {voices.map((v) => (
            <ChoiceRow
              key={v.id}
              title={v.region ? `Athan from ${v.region}` : 'Athan'}
              detail={v.name}
              leading={play(v.id, v.name)}
              leadingAction={{ label: playing === v.id ? 'Stop preview' : 'Play preview', onPress: () => togglePreview(v.id) }}
              selected={selectedSound === v.id}
              onPress={() => chooseSound(v.id)}
              tone={tone}
              veil={veil}
              accent={accent}
              hint="Selects it and plays a preview"
              compact={compact}
            />
          ))}
        </View>
      );
      break;
    }

    case 'ready':
      primary = { label: 'Start', onPress: () => end(true) };
      break;
  }

  // ---- The words ----
  const headMax = SCALE.headline;
  const lineMax = SCALE.body;
  const words = (
    <>
      <Animated.View style={group[0]}>
        <View ref={headRef} accessible accessibilityRole="header" accessibilityLabel={headlineLabel}>
          <SwapLine key={`${step}-head`} lines={heads} current={head} color={tone.text} variant={headVariant} maxFontSizeMultiplier={headMax} />
        </View>
      </Animated.View>
      {lines ? (
        <Animated.View style={[group[1], { marginTop: headGap }]}>
          <SwapLine key={`${step}-line`} lines={lines} current={line} color={tone.secondary} variant={lineVariant} maxFontSizeMultiplier={lineMax} tabular={tabular} />
        </Animated.View>
      ) : null}
    </>
  );

  // The last screen: Home's hero, in Home's place and size, then what was set.
  let ready: React.ReactNode = null;
  if (step === 'ready') {
    const at = times?.nextPrayerTime;
    const name = times ? prayerLabel(times.nextPrayer.toLowerCase(), at, tz) : null;
    const isNow = !!at && at.getTime() <= now.getTime();
    const left = at ? (isNow ? 'Now' : `in ${countdown(now, at)}`) : null;
    const checked = [
      located ? `Times for ${location.city}` : 'Times for Makkah until you choose your city',
      `Asr at the ${settings.asrMadhab === 'Hanafi' ? 'later' : 'earlier'} time`,
      notif === 'granted' ? (settings.notifications.athanSound ? `Athan from ${voice.region ?? voice.name} at every prayer` : 'A notification at every prayer') : 'Athan off. Turn it on anytime.',
    ];
    const tick = typeScale.scale.subhead.size;
    ready = (
      <View style={[styles.content, { top: heroTop, paddingHorizontal: homeGutter }]}>
        <Animated.View style={group[0]}>
          <View ref={headRef} accessible accessibilityRole="header" accessibilityLabel={name && left ? `${name} ${left}` : "You're all set."}>
            <Text variant="hero" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={SCALE.hero} style={{ color: tone.text }}>
              {name ?? "You're all set."}
            </Text>
            {left ? (
              <Text variant="title2" maxFontSizeMultiplier={SCALE.heroLine} style={{ color: tone.text }}>
                {left}
              </Text>
            ) : null}
          </View>
        </Animated.View>
        <View style={{ marginTop: t.spacing.xl, gap: t.spacing.sm }}>
          {checked.map((c, i) => (
            <Animated.View key={i} style={[styles.check, { gap: t.spacing.sm }, checkStyle[i]]} accessible accessibilityLabel={c}>
              <SymbolView name="checkmark" size={tick} weight="semibold" tintColor={tone.text} style={styles.checkGlyph} />
              <Text variant="subhead" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.9} maxFontSizeMultiplier={SCALE.footnote} style={[styles.flex, { color: tone.secondary }]}>
                {c}
              </Text>
            </Animated.View>
          ))}
        </View>
      </View>
    );
  }

  const ink = qiblaInk(toneName, t.highContrast);
  const face = skyFace(periodOf(index), (compassTop + side / 2) / height);
  const pressPrimary = () => {
    tapped();
    primary.onPress();
  };
  const pressSecondary = secondary
    ? () => {
        tapped();
        secondary!.onPress();
      }
    : null;
  const showBack = index > 0 && step !== 'ready';

  return (
    <Animated.View onLayout={firstLayout} style={[StyleSheet.absoluteFill, styles.root, { backgroundColor: ground, opacity: leave }]} accessibilityViewIsModal>
      <Animated.View style={[StyleSheet.absoluteFill, !reduce && { transform: [{ scale: skyScale }] }]}>
        <OnboardingSky
          period={skyPeriod}
          arc={skyArc}
          zone={zone}
          glideMs={glideMs}
          width={width}
          height={height}
          clearTop={chromeH}
          groundLift={footerH}
          blend={onHomeSky ? homeSky?.blend : null}
          lights={onHomeSky ? homeSky?.lights : undefined}
          weather={onHomeSky ? homeSky?.weather : null}
          moon={moon}
          fadeMs={SKY_FADE_MS}
          reduceMotion={reduce}
        />
      </Animated.View>

      {/* The Qibla: the real compass, drawn straight on the sky in its open middle. */}
      {compassShown && side > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.compass, { top: compassTop, left: (width - side) / 2, width: side, height: side, opacity: compassOpacity, transform: [{ scale: cScale }] }]}
        >
          <View style={{ opacity: located ? 1 : COMPASS_DIM }}>
            <QiblaCompass qibla={qiblaForDial} size={side} ink={ink} face={face} active={compassLive} onStatus={setDial} compact={side < QIBLA_COMPACT_BELOW} />
          </View>
        </Animated.View>
      ) : null}

      {/* Back on the left, then how far along (neither on the welcome or the last screen). */}
      <View style={[styles.topBar, { paddingTop: insets.top, height: chromeH, paddingLeft: gutter - t.spacing.md, paddingRight: gutter }]}>
        {showBack ? <BackButton onPress={back} color={tone.text} /> : <View style={styles.backSpace} />}
        {bar ? <ProgressBar step={bar.step} total={bar.total} track={tone.track} fill={tone.text} /> : null}
      </View>

      {/* The step's words: low on a statement, at the top otherwise, at Home's hero on the last screen. */}
      {layout === 'ready' ? (
        ready
      ) : (
        <View style={[styles.content, layout === 'statement' ? { bottom: height - (hillsTop - t.spacing.xxl) } : { top: contentTop }, { paddingHorizontal: gutter }]}>{words}</View>
      )}

      {/* Rows and today's times, just above the hills. */}
      {object ? <Animated.View style={[styles.content, { bottom: height - objectBottom, paddingHorizontal: gutter }, group[2]]}>{object}</Animated.View> : null}

      {/* The buttons on the ink ground under the skyline (always the dark theme's, as the ground is).
          The glass itself never fades: its words change in place, and it dissolves on Start. */}
      <View style={[styles.footer, { height: footerH, paddingBottom: insets.bottom + t.spacing.lg, paddingHorizontal: gutter }]}>
        <SchemeOverride scheme="dark">
          <Button label={primary.label} onPress={pressPrimary} loading={primary.loading} shown={!ending} fullWidth />
          <Animated.View style={[styles.secondary, group[2]]}>
            {secondary && pressSecondary ? <TextAction label={secondary.label} onPress={pressSecondary} color={t.c.textSecondary} /> : null}
          </Animated.View>
        </SchemeOverride>
      </View>

      <EdgeSwipe
        enabled={showBack}
        top={chromeH}
        bottom={footerH}
        onBack={() => {
          tap('select');
          back();
        }}
      />

      <LocationSheet visible={citySheet} onClose={() => setCitySheet(false)} />
    </Animated.View>
  );
}

// Below this the compass draws its lighter dial (the JavaScript one drops its fine ticks).
const QIBLA_COMPACT_BELOW = space.giant * 3;

const styles = StyleSheet.create({
  root: { zIndex: 100 },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: space.xs },
  backSpace: { width: TOUCH_TARGET, height: TOUCH_TARGET },
  content: { position: 'absolute', left: 0, right: 0 },
  compass: { position: 'absolute' },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, justifyContent: 'flex-end' },
  secondary: { height: TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' },
  strip: { flexDirection: 'row' },
  cell: { flex: 1 },
  cellInner: { alignItems: 'center' },
  play: { width: TOUCH_TARGET, height: TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' },
  playGlyph: { width: space.xxxl, height: space.xxxl },
  check: { flexDirection: 'row', alignItems: 'center' },
  checkGlyph: { width: space.xl, height: space.xl },
  flex: { flex: 1 },
});
