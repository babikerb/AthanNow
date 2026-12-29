import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, findNodeHandle, Linking, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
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
import { CALC_METHODS, calcMethodForCountry } from '../utils/calcMethodDefaults';
import { getNotificationPermissionState, requestNotificationPermissionState } from '../utils/notifications';
import { getPrayerTimes } from '../utils/prayerEngine';
import { formatClock, localDayAnchor } from '../utils/time';
import { formatDistance } from '../utils/units';
import { LocationSheet } from './LocationSheet';
import { BackButton, ChoiceRow, EdgeSwipe, ProgressBar, TextAction } from './onboarding/Chrome';
import { countdown, homeArc, KAABA, nextIndex, periodNow, prevIndex, Step, STEP_ARC, STEP_SKY, STEPS, sunArc } from './onboarding/logic';
import { OnboardingSky } from './onboarding/OnboardingSky';
import { QiblaLine } from './onboarding/QiblaLine';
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

// Text grows with Dynamic Type up to this factor; past what fits, the step scrolls.
const MAX_SCALE = 1.3;
// The sky's own crossfade between steps (shorter than Home's slow one: a step is a moment).
const SKY_FADE_MS = 900;
// Rows of today's times lighting up one after another.
const ROW_STAGGER = 40;
// Prayer rows before notifications are on.
const DIM = 0.45;

type Notif = 'unknown' | 'undetermined' | 'asking' | 'granted' | 'denied';

const SECOND_VOICE = 'qassas';

export function Onboarding() {
  const { active, mode, finish } = useOnboarding();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const settings = useSettings();
  const { location, status, permission, hasRestored, refreshLocation } = useLocation();
  const homeSky = useHomeSky();

  // The step whose words are on screen, and the step whose sky is (it moves first).
  const [index, setIndex] = useState(0);
  const [skyIndex, setSkyIndex] = useState(0);
  // The step whose tone the chrome and status bar are in: it changes with the sky half way through its fade.
  const [toneIndex, setToneIndex] = useState(0);
  const step = STEPS[index];
  const [citySheet, setCitySheet] = useState(false);
  const [notif, setNotif] = useState<Notif>('unknown');
  const [playing, setPlaying] = useState<string | null>(null);
  const [previewsOff, setPreviewsOff] = useState(false);
  const [moveMs, setMoveMs] = useState(SKY_FADE_MS);
  const [now, setNow] = useState(new Date());

  const fade = useRef(new Animated.Value(1)).current;
  const head = useRef(new Animated.Value(1)).current;
  const body = useRef(new Animated.Value(1)).current;
  // Leaving: the whole of onboarding fades away over Home, never cut.
  const leave = useRef(new Animated.Value(1)).current;
  const rows = useRef(Array.from({ length: 5 }, () => new Animated.Value(DIM))).current;
  const headRef = useRef<View>(null);
  const busy = useRef(false);
  const leaving = useRef(false);

  const focusHeadline = useCallback(() => {
    setTimeout(() => {
      const node = headRef.current ? findNodeHandle(headRef.current) : null;
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    }, 0);
  }, []);

  useEffect(() => {
    if (!active) return;
    setIndex(0);
    setSkyIndex(0);
    setToneIndex(0);
    setNotif('unknown');
    busy.current = false;
    fade.setValue(1);
    head.setValue(0);
    body.setValue(0);
    // The first words come in as every step's do: up a little, the line under them a moment later.
    const show = (v: Animated.Value) => Animated.timing(v, { toValue: 1, duration: t.motion.duration.standard, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    Animated.stagger(t.reduceMotion ? 0 : ROW_STAGGER, [show(head), show(body)]).start();
    // What notifications are already allowed, read without asking: the prompt waits for a tap.
    getNotificationPermissionState()
      .then((p) => {
        const granted = p.status === 'granted';
        rows.forEach((r) => r.setValue(granted ? 1 : DIM));
        setNotif(granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied');
      })
      .catch(() => setNotif('undetermined'));
    focusHeadline();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // The clock the last screen counts down by.
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(id);
  }, [active]);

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

  // Today's times where the user is, with their method and Asr.
  const tz = location.timezone;
  const coords = useMemo(() => ({ latitude: location.latitude, longitude: location.longitude }), [location.latitude, location.longitude]);
  const dayKey = localDayAnchor(now, tz).getTime();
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
  const gutter = width <= 375 ? t.spacing.xl : t.spacing.xxl;
  const footerH = insets.bottom + t.spacing.lg + control.round + space.xxs + t.spacing.xs + TOUCH_TARGET;
  const hillsH = Math.round((HILLS_UNITS * width) / 390);
  const chromeH = insets.top + TOUCH_TARGET;
  const contentTop = chromeH + t.spacing.lg;
  const hillsTop = height - footerH - hillsH;
  // The open sky the sun and moon move in, the same on every step so nothing jumps.
  const zoneH = Math.round(Math.min(space.giant * 3 + space.xxl, Math.max(space.huge * 2 + space.lg, (hillsTop - contentTop) * 0.36)));
  const baseZone = useMemo(() => ({ top: hillsTop + t.spacing.sm - zoneH, bottom: hillsTop + t.spacing.sm }), [hillsTop, zoneH, t.spacing.sm]);
  // The last step takes Home's open sky, where Home's sun and moon are, with the words under it as on Home.
  const homeZone = homeSky?.zone && homeSky.zone.bottom < hillsTop && homeSky.zone.top > chromeH ? homeSky.zone : null;
  const homeZoneMemo = useMemo(() => (homeZone ? { top: homeZone.top, bottom: homeZone.bottom } : null), [homeZone?.top, homeZone?.bottom]); // eslint-disable-line react-hooks/exhaustive-deps
  const skyStep = STEPS[skyIndex];
  const skyZone = skyStep === 'home' && homeZoneMemo ? homeZoneMemo : baseZone;
  const textTop = step === 'home' && homeZoneMemo ? homeZoneMemo.bottom + t.spacing.lg : contentTop;
  const textBottom = step === 'home' && homeZoneMemo ? hillsTop : baseZone.top;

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
    setPlaying(null);
    setMoveMs(SKY_FADE_MS);
    setSkyIndex(to);
    // Where the words change tone, they wait for the sky to be on its way first.
    const flip = toneOf(to) !== toneOf(index);
    const delay = flip && !t.reduceMotion ? SKY_FADE_MS / 2 - t.motion.duration.micro : 0;
    Animated.timing(fade, { toValue: 0, duration: t.motion.duration.micro, useNativeDriver: true }).start(() => {
      setIndex(to);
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
    // The words and buttons go first, then the sky fades to show Home under it.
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
      // Today's times light up one by one, with one light tap at the end.
      const lights = rows.map((r) => Animated.timing(r, { toValue: 1, duration: t.motion.duration.standard, useNativeDriver: true }));
      (t.reduceMotion ? Animated.parallel(lights) : Animated.stagger(ROW_STAGGER, lights)).start(() => haptic.light());
    } catch {
      setNotif('denied');
    }
  };

  const chooseAsr = (m: AsrMadhab) => {
    setMoveMs(t.motion.duration.emphasis);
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
  let headline: React.ReactNode = null;
  let headlineLabel = '';
  let headlineVariant: 'display' | 'title1' = 'title1';
  let bodyText: string | null = null;
  let content: React.ReactNode = null;
  let primary: { label: string; onPress: () => void; loading?: boolean } = { label: 'Continue', onPress: next };
  let secondary: { label: string; onPress: () => void } | null = null;

  const line = (text: string, color = tone.secondary, variant: 'body' | 'footnote' | 'headline' = 'body') => (
    <Text variant={variant} maxFontSizeMultiplier={MAX_SCALE} style={{ color }}>
      {text}
    </Text>
  );

  switch (step) {
    case 'welcome':
      headlineVariant = 'display';
      headlineLabel = 'Every prayer, on time.';
      headline = headlineLabel;
      bodyText = 'Prayer times, the Qibla and the Quran, wherever you are.';
      primary = { label: 'Get started', onPress: next };
      if (mode === 'replay') secondary = { label: 'Close', onPress: finish };
      break;

    case 'promise':
      headlineLabel = 'No ads. No accounts. Nothing leaves your phone.';
      headline = (
        <>
          <Text variant="title1" maxFontSizeMultiplier={MAX_SCALE} style={{ color: tone.secondary }}>
            {'No ads. No accounts.\n'}
          </Text>
          <Text variant="title1" maxFontSizeMultiplier={MAX_SCALE} style={{ color: tone.text }}>
            Nothing leaves your phone.
          </Text>
        </>
      );
      bodyText = 'Prayer times and the Qibla are worked out on your phone.';
      break;

    case 'location': {
      headlineLabel = 'Your line to Makkah.';
      headline = headlineLabel;
      if (located) {
        const km = distanceKm(location, KAABA);
        const where = km < 5 ? `${location.city}, by the Kaaba` : `${location.city}, ${formatDistance(km, location.countryCode)} to the Kaaba`;
        const method = CALC_METHODS.find((m) => m.key === settings.calcMethod)?.label;
        content = (
          <View style={{ gap: t.spacing.sm }}>
            {line(where, tone.text, 'headline')}
            {method ? line(`Times by ${method}. Change in Settings.`, tone.secondary, 'footnote') : null}
          </View>
        );
        secondary = { label: 'Choose a different city', onPress: () => setCitySheet(true) };
      } else if (locationOff) {
        bodyText = 'Location is off. Choose your city instead, or do it later from Home.';
        primary = { label: 'Choose a city', onPress: () => setCitySheet(true) };
        // Never a dead end (no location and no network for the city search): carry on, and Home asks again.
        secondary = { label: 'Not now', onPress: next };
      } else if (status === 'error') {
        bodyText = "We couldn't find you just now. Try again, or choose your city.";
        primary = { label: 'Choose a city', onPress: () => setCitySheet(true) };
        secondary = { label: 'Try again', onPress: () => refreshLocation() };
      } else {
        bodyText = 'Your times and the Qibla, worked out for where you are. Your location stays on this phone.';
        primary = { label: 'Use my location', onPress: () => refreshLocation(), loading: status === 'loading' };
        secondary = { label: 'Choose a city', onPress: () => setCitySheet(true) };
      }
      break;
    }

    case 'asr': {
      headlineLabel = 'When does your Asr begin?';
      headline = headlineLabel;
      bodyText = 'Schools differ by about an hour. Pick the one you follow.';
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
      headlineLabel = "We'll call you to each prayer.";
      headline = headlineLabel;
      const five = (times?.listRows ?? []).filter((r) => r.id !== 'sunrise');
      content = (
        <View style={{ gap: t.spacing.lg }}>
          {notif === 'denied' ? (
            <View style={{ gap: t.spacing.xs, alignItems: 'flex-start' }}>
              {line('Notifications are off. You can turn them on in Settings.')}
              <TextAction inline label="Open Settings" color={tone.text} onPress={() => Linking.openSettings().catch(() => {})} />
            </View>
          ) : (
            line('The athan at every prayer, even with the app closed.')
          )}
          <View accessible accessibilityLabel={five.map((r) => `${r.label} ${clock(r.time)}`).join(', ')}>
            {five.map((r, i) => (
              <Animated.View key={r.id} style={[styles.timeRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: tone.hairline }, { opacity: rows[i] }]}>
                <Text variant="body" maxFontSizeMultiplier={MAX_SCALE} style={{ color: tone.text }}>
                  {r.label}
                </Text>
                <Text variant="body" maxFontSizeMultiplier={MAX_SCALE} style={{ color: tone.text, fontVariant: ['tabular-nums'] }}>
                  {clock(r.time)}
                </Text>
              </Animated.View>
            ))}
          </View>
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
      bodyText = previewsOff ? "Previews aren't available right now." : 'More voices in Settings.';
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
        <View accessibilityRole="radiogroup" style={{ gap: t.spacing.xs }}>
          <ChoiceRow title="Notification only" detail="No sound" selected={selectedSound === 'silent'} onPress={() => chooseSound('silent')} tone={tone} veil={veil} />
          {voices.map((v) => (
            <ChoiceRow
              key={v.id}
              title={v.region ? `Athan from ${v.region}` : 'Athan'}
              detail={v.name}
              leading={play(v.id, v.name)}
              selected={selectedSound === v.id}
              onPress={() => chooseSound(v.id)}
              tone={tone}
              veil={veil}
              hint="Selects it and plays a preview"
            />
          ))}
        </View>
      );
      break;
    }

    case 'home': {
      if (times) {
        const at = times.nextPrayerTime;
        const tomorrow = !times.listRows.some((r) => r.label === times.nextPrayer && r.time > now);
        headlineLabel = `${times.nextPrayer} in ${countdown(now, at)}`;
        bodyText = `At ${clock(at)}${tomorrow ? ' tomorrow' : ''} in ${location.city}.`;
      } else {
        headlineLabel = "You're all set.";
      }
      headlineVariant = 'display';
      headline = headlineLabel;
      primary = { label: 'Begin', onPress: done };
      break;
    }
  }

  const rise = (v: Animated.Value) =>
    t.reduceMotion ? { opacity: v } : { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [t.spacing.sm, 0] }) }] };

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.root, { backgroundColor: ground, opacity: leave }]} accessibilityViewIsModal>
      <View style={StyleSheet.absoluteFill}>
        <OnboardingSky
          period={skyPeriod}
          arc={skyArc}
          zone={skyZone}
          moveMs={moveMs}
          width={width}
          height={height}
          clearTop={chromeH}
          groundLift={footerH}
          blend={skyStep === 'home' ? homeSky?.blend : null}
          moon={moon}
          fadeMs={SKY_FADE_MS}
          reduceMotion={t.reduceMotion}
        />
      </View>

      {/* The line to Makkah across the open sky, once there's a place. */}
      {step === 'location' && located ? (
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: fade }]}>
          <QiblaLine key={`${location.latitude},${location.longitude}`} width={width} zone={baseZone} gutter={gutter} color={tone.text} band={t.c.accent} drawMs={SKY_FADE_MS} reduceMotion={t.reduceMotion} />
        </Animated.View>
      ) : null}

      {/* Back on the left, then how far along. */}
      <View style={[styles.topBar, { paddingTop: insets.top, height: chromeH, paddingLeft: gutter - t.spacing.md, paddingRight: gutter }]}>
        {index > 0 ? <BackButton onPress={back} color={chromeTone.text} /> : <View style={styles.backSpace} />}
        <ProgressBar step={index + 1} total={STEPS.length} track={chromeTone.track} fill={chromeTone.text} />
      </View>

      {/* The step's words, under the chrome; they scroll if a small phone can't hold them. */}
      <Animated.View style={[styles.content, { top: textTop, bottom: height - textBottom, opacity: fade }]}>
        <ScrollView showsVerticalScrollIndicator={false} bounces={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: t.spacing.lg }}>
          <Animated.View style={rise(head)}>
            <View ref={headRef} accessible accessibilityRole="header" accessibilityLabel={headlineLabel}>
              <Text variant={headlineVariant} maxFontSizeMultiplier={MAX_SCALE} style={{ color: tone.text }}>
                {headline}
              </Text>
            </View>
          </Animated.View>
          <Animated.View style={[rise(body), { marginTop: t.spacing.md, gap: t.spacing.xxl }]}>
            {bodyText ? line(bodyText) : null}
            {content}
          </Animated.View>
        </ScrollView>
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
  content: { position: 'absolute', left: 0, right: 0, overflow: 'hidden' },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, justifyContent: 'flex-end', gap: space.xs },
  secondary: { minHeight: TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: space.huge - space.sm },
  play: { width: TOUCH_TARGET, height: TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' },
  playGlyph: { width: space.xxxl, height: space.xxxl },
});
