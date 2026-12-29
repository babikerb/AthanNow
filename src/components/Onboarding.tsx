import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, findNodeHandle, Linking, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Coordinates, Qibla } from 'adhan';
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
import { distanceKm } from '../hooks/useLocation';
import { useStatusBarOverride } from '../hooks/useStatusBar';
import { control, palette, space, TOUCH_TARGET } from '../theme/theme';
import { playAthanPreview, stopAthanPreview } from '../utils/athanPreview';
import { calcMethodForCountry } from '../utils/calcMethodDefaults';
import { getNotificationPermissionState, requestNotificationPermissionState } from '../utils/notifications';
import { getPrayerTimes } from '../utils/prayerEngine';
import { formatClock, formatClockShort, localDayAnchor } from '../utils/time';
import { formatDistance } from '../utils/units';
import { LocationSheet } from './LocationSheet';
import { BackButton, ChoiceRow, EdgeSwipe, ProgressBar, TextAction } from './onboarding/Chrome';
import { HorizonMode, HorizonStrip } from './onboarding/HorizonStrip';
import { cardinalWord, countdown, homeArc, isCompact, KAABA, nextIndex, periodNow, prevIndex, STEP_ARC, STEP_SKY, STEPS, sunArc, zoneHeight } from './onboarding/logic';
import { OnboardingSky } from './onboarding/OnboardingSky';
import { SwapLine } from './onboarding/SwapLine';
import type { ScenePeriod } from './SkyScene';
import { useHomeSky } from './sky/homeSky';
import { moonPhase } from './sky/moon';
import { SCENES, SKY_TONES, SKY_TONES_STRONG } from './sky/palettes';
import { HILLS_UNITS } from './sky/SkyIllustration';

/**
 * First-run setup as one day passing over Home's own sky, which stays mounted throughout: Fajr on the
 * welcome, then sunrise, midday, Asr and Maghrib, and last the sky Home is showing now, so the
 * hand-off to Home has no cut. Every answer is written straight through the settings and location
 * contexts, so it takes effect at once and can be changed later in Settings.
 *
 *  1 Welcome  2 Promise  3 Location  4 Asr time  5 Athan (the iOS prompt, on tap)  6 Sound (only with
 *  notifications on)  7 Home: the next prayer, then Begin.
 */

// How far each kind of text grows with Dynamic Type. Past what fits, the step's words step down a size
// (compact) so every step fits the room it has.
const SCALE = { headline: 1.15, body: 1.2, footnote: 1.3 };
// The sky's own crossfade between steps (shorter than Home's slow one: a step is a moment).
const SKY_FADE_MS = 900;
// Today's times lighting up one after another.
const ROW_STAGGER = 40;

type Notif = 'unknown' | 'undetermined' | 'asking' | 'granted' | 'denied';

const SECOND_VOICE = 'qassas';

// By the Kaaba every way faces it: no strip, no turning.
const nearKaaba = (km: number) => km < 5;

export function Onboarding() {
  const { active, mode, finish } = useOnboarding();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const settings = useSettings();
  const { location, status, permission, hasRestored, refreshLocation } = useLocation();
  const homeSky = useHomeSky();

  // The step whose words are on screen, and the step whose sky is (it moves first).
  const [index, setIndex] = useState(0);
  const [skyIndex, setSkyIndex] = useState(0);
  // The step whose tone the chrome and status bar are in: it changes with the sky half way through its fade.
  const [toneIndex, setToneIndex] = useState(0);
  const [citySheet, setCitySheet] = useState(false);
  const [notif, setNotif] = useState<Notif>('unknown');
  const [playing, setPlaying] = useState<string | null>(null);
  const [previewsOff, setPreviewsOff] = useState(false);
  // The sun glides to the chosen Asr time; between steps it rides the sky's crossfade instead.
  const [glideMs, setGlideMs] = useState(0);
  const [now, setNow] = useState(() => new Date());
  // The step's words came out taller than their room: smaller words, until the step changes.
  const [overflowed, setOverflowed] = useState(false);
  // What the horizon strip on the location step can say: where the Kaaba is, turn, or facing it.
  const [qiblaMode, setQiblaMode] = useState<HorizonMode>('static');

  const fade = useRef(new Animated.Value(1)).current;
  // The words leaving: up a little going on, down a little going back.
  const shift = useRef(new Animated.Value(0)).current;
  // The words coming in: hidden until the first layout, so they and the sky appear together.
  const head = useRef(new Animated.Value(0)).current;
  const body = useRef(new Animated.Value(0)).current;
  // Leaving: the whole of onboarding fades away over Home, never cut.
  const leave = useRef(new Animated.Value(1)).current;
  // The place's line coming in once it's found.
  const found = useRef(new Animated.Value(1)).current;
  const rows = useRef(Array.from({ length: 5 }, () => new Animated.Value(0))).current;
  const headRef = useRef<View>(null);
  const busy = useRef(false);
  const leaving = useRef(false);
  const entered = useRef(false);
  // 1 going on, -1 going back.
  const dir = useRef(1);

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
      head.setValue(0);
      body.setValue(0);
      return;
    }
    setIndex(0);
    setSkyIndex(0);
    setToneIndex(0);
    setNotif('unknown');
    setOverflowed(false);
    busy.current = false;
    fade.setValue(1);
    shift.setValue(0);
    // What notifications are already allowed, read without asking: the prompt waits for a tap.
    getNotificationPermissionState()
      .then((p) => {
        const granted = p.status === 'granted';
        rows.forEach((r) => r.setValue(granted ? 1 : 0));
        setNotif(granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied');
      })
      .catch(() => setNotif('undetermined'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // The first words come in once the screen is laid out, as every step's do: up a little, the line
  // under them a moment later.
  const firstLayout = () => {
    if (entered.current) return;
    entered.current = true;
    const show = (v: Animated.Value) => Animated.timing(v, { toValue: 1, duration: t.motion.duration.standard, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    Animated.stagger(t.reduceMotion ? 0 : ROW_STAGGER, [show(head), show(body)]).start();
    focusHeadline();
  };

  const step = STEPS[index];
  // The clock the last screen counts down by: it only ticks there.
  const onHome = active && step === 'home';
  useEffect(() => {
    if (!onHome) return;
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(id);
  }, [onHome]);

  useEffect(() => () => stopAthanPreview(), []);

  // First run picks the method for the user's country as soon as it's known; a replay keeps theirs.
  const country = location.countryCode;
  useEffect(() => {
    if (active && mode === 'initial' && country) settings.update({ calcMethod: calcMethodForCountry(country) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, mode, country]);

  const located = hasRestored && status === 'ready' && (location.isManual || permission === 'granted');
  const locationOff = permission === 'denied' || status === 'denied';

  // A place found while on its step: the success tap.
  const wasLocated = useRef(located);
  useEffect(() => {
    if (located && !wasLocated.current && step === 'location') haptic.success();
    wasLocated.current = located;
  }, [located, step]);

  // A place found or chosen on its step: its line fades in as the horizon turns in under it.
  const placeKey = `${location.latitude},${location.longitude}`;
  const onPlace = active && step === 'location' && located;
  useEffect(() => {
    if (!onPlace) return;
    setQiblaMode('static');
    found.setValue(0);
    const run = Animated.timing(found, { toValue: 1, duration: t.motion.duration.standard, delay: t.reduceMotion ? 0 : t.motion.duration.micro, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    run.start();
    return () => run.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onPlace, placeKey]);
  const qiblaBearing = useMemo(() => Qibla(new Coordinates(location.latitude, location.longitude)), [location.latitude, location.longitude]);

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

  // The last step's sky is Home's own; worked out the same way if Home hasn't drawn yet.
  const homePeriod: ScenePeriod = homeSky?.period ?? (times ? periodNow(now, times.currentPrayer, rowTime(times.currentPrayer)) : 'isha');
  const periodOf = (i: number): ScenePeriod => {
    const s = STEPS[i];
    return s === 'home' ? homePeriod : STEP_SKY[s];
  };
  const toneOf = (i: number) => SCENES[periodOf(i)].full.tone;

  // ---- Layout: the chrome, the words under it, the open sky, the hills, the buttons on the ink ground ----
  // The open sky is one fixed height for the whole flow, and each step's words
  // are written to fit the room above it (and step down a size when they don't).
  const compact = isCompact(height, fontScale, overflowed);
  const gutter = width <= 375 ? t.spacing.xl : t.spacing.xxl;
  // The primary button, then the secondary's slot, kept even when empty so the button never moves.
  const footerH = insets.bottom + t.spacing.lg + control.round + space.xxs + TOUCH_TARGET;
  const hillsH = Math.round((HILLS_UNITS * width) / 390);
  const chromeH = insets.top + TOUCH_TARGET;
  const contentTop = chromeH + (compact ? t.spacing.sm : t.spacing.lg);
  const hillsTop = height - footerH - hillsH;
  const zoneH = zoneHeight(height, hillsTop - chromeH - t.spacing.lg, { short: space.giant + space.huge, min: space.giant * 2, max: space.giant * 3 });
  const zone = useMemo(() => ({ top: hillsTop - zoneH, bottom: hillsTop + t.spacing.sm }), [hillsTop, zoneH, t.spacing.sm]);
  const wordsBudget = zone.top - contentTop - (compact ? t.spacing.md : t.spacing.lg);
  const skyStep = STEPS[skyIndex];

  const skyPeriod = periodOf(skyIndex);
  const asrAt = asrTimes[settings.asrMadhab];
  const skyArc =
    skyStep === 'home'
      ? homeSky?.arc ?? (sunrise && maghrib ? homeArc(now, sunrise, maghrib) : 0.2)
      : skyStep === 'asr' && asrAt && sunrise && maghrib
        ? sunArc(asrAt, sunrise, maghrib)
        : STEP_ARC[skyStep];
  const latitude = location.latitude;
  const ownMoon = useMemo(() => moonPhase(new Date(dayKey), latitude), [dayKey, latitude]);
  const moon = homeSky?.moon ?? ownMoon;
  const onHomeSky = skyStep === 'home';

  const tones = t.highContrast ? SKY_TONES_STRONG : SKY_TONES;
  const tone = tones[toneOf(index)];
  const chromeTone = tones[toneOf(toneIndex)];
  const veil = toneOf(index) === 'dark' ? palette.sky.cardOnDark : palette.sky.cardOnLight;
  const ground = SCENES[skyPeriod].full.sky[0][0];
  useStatusBarOverride(active, toneOf(toneIndex) === 'dark' ? 'dark' : 'light');

  const clock = (d: Date) => formatClock(d, settings.use24Hour, tz);
  const notificationsOn = notif === 'granted';

  if (!active) return null;

  const enter = (delay: number) => {
    head.setValue(0);
    body.setValue(0);
    shift.setValue(0);
    fade.setValue(1);
    const show = (v: Animated.Value) => Animated.timing(v, { toValue: 1, duration: t.motion.duration.standard, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    Animated.stagger(t.reduceMotion ? 0 : ROW_STAGGER, [show(head), show(body)]).start(() => {
      busy.current = false;
      focusHeadline();
    });
  };

  const go = (to: number) => {
    if (busy.current || leaving.current || to === index) return;
    busy.current = true;
    stopAthanPreview();
    if (playing) setPlaying(null);
    if (glideMs) setGlideMs(0);
    dir.current = to > index ? 1 : -1;
    // The new sky mounts a frame later, so its layers don't land in the same frame as the words' fade.
    requestAnimationFrame(() => setSkyIndex(to));
    // Where the words change tone, they wait for the sky to be on its way first.
    const flip = toneOf(to) !== toneOf(index);
    const delay = flip && !t.reduceMotion ? SKY_FADE_MS / 2 - t.motion.duration.micro : 0;
    const out = Animated.timing(fade, { toValue: 0, duration: t.motion.duration.micro, useNativeDriver: true });
    const lift = Animated.timing(shift, { toValue: -t.spacing.sm * dir.current, duration: t.motion.duration.micro, useNativeDriver: true });
    (t.reduceMotion ? out : Animated.parallel([out, lift])).start(() => {
      setIndex(to);
      setOverflowed(false);
      if (delay > 0) setTimeout(() => setToneIndex(to), delay);
      else setToneIndex(to);
      enter(delay);
    });
  };
  const next = () => go(nextIndex(index, notificationsOn));
  const back = () => go(prevIndex(index, notificationsOn));

  const done = () => {
    if (leaving.current) return;
    leaving.current = true;
    stopAthanPreview();
    haptic.success();
    settings.update({ onboardingComplete: true });
    // The words and buttons go first, then the sky opens out a little as it fades to show Home under it.
    const end = () => {
      finish();
      leaving.current = false;
      fade.setValue(1);
      leave.setValue(1);
    };
    if (t.reduceMotion) return end();
    Animated.sequence([
      Animated.timing(fade, { toValue: 0, duration: t.motion.duration.micro, useNativeDriver: true }),
      Animated.timing(leave, { toValue: 0, duration: t.motion.duration.emphasis, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]).start(end);
  };

  const askNotifications = async () => {
    setNotif('asking');
    try {
      const current = await getNotificationPermissionState();
      const p = current.status === 'granted' || !current.canAskAgain ? current : await requestNotificationPermissionState();
      if (p.status !== 'granted') {
        haptic.warning();
        setNotif('denied');
        return;
      }
      setNotif('granted');
      haptic.success();
      // Today's times light up one by one.
      const lights = rows.map((r) => Animated.timing(r, { toValue: 1, duration: t.motion.duration.standard, useNativeDriver: true }));
      (t.reduceMotion ? Animated.parallel(lights) : Animated.stagger(ROW_STAGGER * 2, lights)).start();
    } catch {
      setNotif('denied');
    }
  };

  const chooseAsr = (m: AsrMadhab) => {
    setGlideMs(t.motion.duration.emphasis);
    if (m !== settings.asrMadhab) settings.update({ asrMadhab: m });
  };

  // Sounds: silent, the default athan, and a second voice (theirs, on a replay, if they chose another).
  const voiceId = athanVoice(settings.notifications.athanVoice).id;
  const selectedSound = settings.notifications.athanSound ? voiceId : 'silent';
  const second = ATHAN_VOICES.find((v) => v.id === (voiceId !== ATHAN_VOICES[0].id ? voiceId : SECOND_VOICE)) ?? ATHAN_VOICES[1];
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
  const headVariant = compact ? 'title1' : 'display';
  let headline: React.ReactNode = null;
  let headlineLabel = '';
  let bodyText: string | null = null;
  let payoff: React.ReactNode = null;
  let content: React.ReactNode = null;
  let primary: { label: string; onPress: () => void; loading?: boolean } = { label: 'Continue', onPress: next };
  let secondary: { label: string; onPress: () => void } | null = null;

  const line = (text: string, color = tone.secondary, variant: 'body' | 'footnote' | 'title3' = compact ? 'footnote' : 'body') => (
    <Text variant={variant} maxFontSizeMultiplier={variant === 'footnote' ? SCALE.footnote : SCALE.body} style={{ color }}>
      {text}
    </Text>
  );

  switch (step) {
    case 'welcome':
      headlineLabel = 'Every prayer, on time.';
      headline = 'Every prayer,\non time.';
      bodyText = 'Times, the Qibla and the Quran, wherever you are.';
      primary = { label: 'Get started', onPress: next };
      if (mode === 'replay') secondary = { label: 'Close', onPress: finish };
      break;

    case 'promise':
      headlineLabel = 'No ads. No account. Nothing leaves your phone.';
      headline = (
        <>
          <Text variant={headVariant} maxFontSizeMultiplier={SCALE.headline} style={{ color: tone.secondary }}>
            {'No ads. No account.\n'}
          </Text>
          <Text variant={headVariant} maxFontSizeMultiplier={SCALE.headline} style={{ color: tone.text }}>
            Nothing leaves your phone.
          </Text>
        </>
      );
      break;

    case 'location': {
      headlineLabel = 'Your line to Makkah.';
      headline = headlineLabel;
      if (located) {
        const km = distanceKm(location, KAABA);
        const sub = compact ? 'footnote' : 'body';
        payoff = (
          <Animated.View style={{ opacity: found, gap: compact ? t.spacing.xs : t.spacing.sm }}>
            {line(nearKaaba(km) ? `${location.city}, by the Kaaba.` : `From ${location.city}, the Kaaba is ${formatDistance(km, location.countryCode)} that way.`, tone.text, 'title3')}
            {nearKaaba(km) ? null : (
              <SwapLine
                lines={{
                  static: `The Kaaba is ${cardinalWord(qiblaBearing)} from here.`,
                  turn: 'Turn your phone. It follows you wherever you go.',
                  facing: "You're facing the Qibla.",
                }}
                current={qiblaMode}
                color={tone.secondary}
                variant={sub}
                maxFontSizeMultiplier={sub === 'footnote' ? SCALE.footnote : SCALE.body}
              />
            )}
          </Animated.View>
        );
        secondary = { label: 'Choose a different city', onPress: () => setCitySheet(true) };
      } else if (locationOff) {
        bodyText = 'Location is off. Choose your city, or do it later from Home.';
        primary = { label: 'Choose a city', onPress: () => setCitySheet(true) };
        // Never a dead end (no location and no network for the city search): carry on, and Home asks again.
        secondary = { label: 'Not now', onPress: next };
      } else if (status === 'error') {
        bodyText = "We couldn't find you just now. Try again, or choose your city.";
        primary = { label: 'Choose a city', onPress: () => setCitySheet(true) };
        secondary = { label: 'Try again', onPress: () => refreshLocation() };
      } else if (status === 'loading') {
        bodyText = 'Finding you…';
        primary = { label: 'Use my location', onPress: () => refreshLocation(), loading: true };
        secondary = { label: 'Choose a city', onPress: () => setCitySheet(true) };
      } else {
        bodyText = 'Your times and the Qibla, worked out for where you are.';
        primary = { label: 'Use my location', onPress: () => refreshLocation() };
        secondary = { label: 'Choose a city', onPress: () => setCitySheet(true) };
      }
      break;
    }

    case 'asr': {
      headlineLabel = 'When do you pray Asr?';
      headline = headlineLabel;
      bodyText = 'Schools differ by about an hour.';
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
          compact={compact}
        />
      );
      content = (
        <View accessibilityRole="radiogroup" style={{ gap: t.spacing.xs }}>
          {option('Standard', 'Earlier', "Shafi'i, Maliki, Hanbali")}
          {option('Hanafi', 'Later', 'Hanafi')}
        </View>
      );
      secondary = {
        label: 'Not sure? Keep the usual.',
        onPress: () => {
          chooseAsr('Standard');
          next();
        },
      };
      break;
    }

    case 'athan': {
      headlineLabel = notif === 'granted' ? "You'll hear every athan." : 'Never miss a prayer.';
      headline = headlineLabel;
      const five = (times?.listRows ?? []).filter((r) => r.id !== 'sunrise').slice(0, 5);
      if (notif === 'denied') {
        payoff = (
          <View style={{ gap: t.spacing.xxs, alignItems: 'flex-start' }}>
            {line('Notifications are off. Turn them on in Settings.')}
            <TextAction inline label="Open Settings" color={tone.text} onPress={() => Linking.openSettings().catch(() => {})} />
          </View>
        );
      } else {
        bodyText = 'The athan at every prayer, even with the app closed.';
      }
      // Today's five times in one row, lighting up one by one once the athan is on.
      content = (
        <View accessible accessibilityLabel={five.map((r) => `${r.label} ${clock(r.time)}`).join(', ')} style={styles.strip}>
          {five.map((r, i) => {
            const cell = (name: string, time: string) => (
              <>
                <Text variant="caption" numberOfLines={1} maxFontSizeMultiplier={SCALE.footnote} style={{ color: name }}>
                  {r.label}
                </Text>
                <Text variant="subhead" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={SCALE.body} style={{ color: time, fontVariant: ['tabular-nums'] }}>
                  {formatClockShort(r.time, settings.use24Hour, tz)}
                </Text>
              </>
            );
            return (
              <View key={r.id} style={[styles.cell, { gap: t.spacing.xxs }]}>
                {cell(tone.tertiary, tone.secondary)}
                <Animated.View style={[StyleSheet.absoluteFill, styles.cellLit, { gap: t.spacing.xxs, opacity: rows[i] }]}>{cell(tone.secondary, tone.text)}</Animated.View>
              </View>
            );
          })}
        </View>
      );
      if (notif === 'granted' || notif === 'denied') {
        primary = { label: 'Continue', onPress: next };
      } else {
        primary = { label: 'Turn on', onPress: askNotifications, loading: notif === 'asking' || notif === 'unknown' };
        secondary = { label: 'Not now', onPress: next };
      }
      break;
    }

    case 'sound': {
      headlineLabel = 'What should you hear?';
      headline = headlineLabel;
      const play = (id: string, name: string) => {
        const on = playing === id;
        return (
          <PressableScale haptic="select" onPress={() => togglePreview(id)} accessibilityRole="button" accessibilityLabel={on ? `Stop ${name}` : `Play ${name}`}>
            <View style={styles.play}>
              <SymbolView name={on ? 'stop.circle.fill' : 'play.circle.fill'} size={28} tintColor={tone.text} style={styles.playGlyph} />
            </View>
          </PressableScale>
        );
      };
      content = (
        <View style={{ gap: compact ? t.spacing.xs : t.spacing.sm }}>
          <View accessibilityRole="radiogroup" style={{ gap: t.spacing.xs }}>
            <ChoiceRow title="Notification only" detail="No sound" selected={selectedSound === 'silent'} onPress={() => chooseSound('silent')} tone={tone} veil={veil} compact={compact} />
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
                hint="Selects it and plays a preview"
                compact={compact}
              />
            ))}
          </View>
          {line(previewsOff ? "Previews aren't available right now." : 'More voices in Settings.', tone.secondary, 'footnote')}
        </View>
      );
      break;
    }

    case 'home': {
      if (times) {
        const at = times.nextPrayerTime;
        const tomorrow = !times.listRows.some((r) => r.label === times.nextPrayer && r.time > now);
        headlineLabel = `${times.nextPrayer} in ${countdown(now, at)}`;
        bodyText = `${clock(at)}${tomorrow ? ' tomorrow' : ''} in ${location.city}.`;
      } else {
        headlineLabel = "You're all set.";
      }
      headline = headlineLabel;
      primary = { label: 'Begin', onPress: done };
      break;
    }
  }

  const said = payoff ?? (bodyText ? line(bodyText) : null);
  const headGap = compact ? t.spacing.md : t.spacing.lg;
  const bodyGap = compact ? t.spacing.lg : t.spacing.xxl;

  // The words coming in: up from below going on, down from above going back.
  const rise = (v: Animated.Value) =>
    t.reduceMotion ? { opacity: v } : { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [t.spacing.sm * dir.current, 0] }) }] };
  const away = t.reduceMotion ? { opacity: fade } : { opacity: fade, transform: [{ translateY: shift }] };
  const skyScale = leave.interpolate({ inputRange: [0, 1], outputRange: [1.03, 1] });

  return (
    <Animated.View onLayout={firstLayout} style={[StyleSheet.absoluteFill, styles.root, { backgroundColor: ground, opacity: leave }]} accessibilityViewIsModal>
      <Animated.View style={[StyleSheet.absoluteFill, !t.reduceMotion && { transform: [{ scale: skyScale }] }]}>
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
          reduceMotion={t.reduceMotion}
        />
      </Animated.View>

      {/* The horizon turning with the phone, just above the hills, once there's a place. Its accent is
          the scheme that reads on this sky (the light one on a pale sky). */}
      {onPlace && !nearKaaba(distanceKm(location, KAABA)) ? (
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: fade }]}>
          <SchemeOverride scheme={toneOf(index) === 'dark' ? 'light' : 'dark'}>
            <HorizonStrip
              key={placeKey}
              latitude={location.latitude}
              longitude={location.longitude}
              width={width}
              baseline={hillsTop - t.spacing.md}
              tone={tone}
              onMode={setQiblaMode}
            />
          </SchemeOverride>
        </Animated.View>
      ) : null}

      {/* Back on the left, then how far along. */}
      <View style={[styles.topBar, { paddingTop: insets.top, height: chromeH, paddingLeft: gutter - t.spacing.md, paddingRight: gutter }]}>
        {index > 0 ? <BackButton onPress={back} color={chromeTone.text} /> : <View style={styles.backSpace} />}
        <ProgressBar step={index + 1} total={STEPS.length} track={chromeTone.track} fill={chromeTone.text} />
      </View>

      {/* The step's words, under the chrome and above the open sky, sized to fit the room there. */}
      <Animated.View style={[styles.content, { top: contentTop }, away]}>
        <View
          style={{ paddingHorizontal: gutter }}
          onLayout={(e) => {
            if (!compact && e.nativeEvent.layout.height > wordsBudget) setOverflowed(true);
          }}
        >
          <Animated.View style={rise(head)}>
            <View ref={headRef} accessible accessibilityRole="header" accessibilityLabel={headlineLabel}>
              <Text variant={headVariant} maxFontSizeMultiplier={SCALE.headline} lineBreakStrategyIOS="push-out" style={{ color: tone.text }}>
                {headline}
              </Text>
            </View>
          </Animated.View>
          {said || content ? (
            <Animated.View style={[rise(body), { marginTop: said ? headGap : bodyGap }]}>
              {said}
              {content ? <View style={{ marginTop: said ? bodyGap : 0 }}>{content}</View> : null}
            </Animated.View>
          ) : null}
        </View>
      </Animated.View>

      {/* The buttons on the ink ground under the skyline (always the dark theme's, as the ground is). */}
      <View style={[styles.footer, { height: footerH, paddingBottom: insets.bottom + t.spacing.lg, paddingHorizontal: gutter }]}>
        <SchemeOverride scheme="dark">
          <Button label={primary.label} onPress={primary.onPress} loading={primary.loading} fullWidth />
          <Animated.View style={[styles.secondary, { opacity: fade }]}>
            {secondary ? <TextAction label={secondary.label} onPress={secondary.onPress} color={t.c.textSecondary} /> : null}
          </Animated.View>
        </SchemeOverride>
      </View>

      <EdgeSwipe
        enabled={index > 0}
        top={chromeH}
        bottom={footerH}
        onBack={() => {
          haptic.select();
          back();
        }}
      />

      <LocationSheet visible={citySheet} onClose={() => setCitySheet(false)} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { zIndex: 100 },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: space.xs },
  backSpace: { width: TOUCH_TARGET, height: TOUCH_TARGET },
  content: { position: 'absolute', left: 0, right: 0 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, justifyContent: 'flex-end' },
  secondary: { height: TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' },
  strip: { flexDirection: 'row' },
  cell: { flex: 1, alignItems: 'flex-start' },
  cellLit: { alignItems: 'flex-start' },
  play: { width: TOUCH_TARGET, height: TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' },
  playGlyph: { width: space.xxxl, height: space.xxxl },
});
