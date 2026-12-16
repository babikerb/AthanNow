import { SymbolView } from 'expo-symbols';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Linking, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useLocation } from '../context/LocationContext';
import { useOnboarding } from '../context/OnboardingContext';
import { Appearance, AsrMadhab, PrayerKey, useSettings } from '../context/SettingsContext';
import { Button } from '../design/Button';
import { haptic, withTap } from '../design/haptics';
import { ListGroup, ListRow } from '../design/List';
import { PressableScale } from '../design/PressableScale';
import { Swatch } from '../design/Swatch';
import { Text } from '../design/Text';
import { Skeleton, SkeletonGroup } from '../design/Skeleton';
import { SchemeOverride, useTheme } from '../design/theme';
import { Toggle } from '../design/Toggle';
import { colorTokens } from '../design/tokens.generated';
import { useStatusBarOverride } from '../hooks/useStatusBar';
import { palette, radius, space } from '../theme/theme';
import { CALC_METHODS, calcMethodForCountry } from '../utils/calcMethodDefaults';
import { getNotificationPermissionState, requestNotificationPermissionState } from '../utils/notifications';
import { getPrayerTimes } from '../utils/prayerEngine';
import { formatClock } from '../utils/time';
import { LocationSheet } from './LocationSheet';
import { Sheet } from './Sheet';
import SkyScene, { ScenePeriod } from './SkyScene';
import { SCENES, SKY_TONES } from './sky/palettes';
import { HILLS_UNITS } from './sky/SkyIllustration';

/**
 * First-run setup over the full-screen sky (Home's own scene), the sky moving from dawn to night as
 * it goes: that, with "n of 3", is the progress. Every answer is written straight through the
 * settings and location contexts, so it takes effect at once and is changed later in Settings. The
 * look follows the iPhone unless changed in Settings.
 *
 *  1 Welcome   2 Location   3 Notifications (the iOS prompt, then prayer times, the athan, Tahajjud, the ayah of the day)
 */
type Step = 'welcome' | 'location' | 'notify';
const STEPS: Step[] = ['welcome', 'location', 'notify'];
const SKY: Record<Step, ScenePeriod> = { welcome: 'fajr', location: 'dhuhr', notify: 'maghrib' };
const ARC: Record<Step, number> = { welcome: 0.9, location: 0.5, notify: 1 };

const PRAYERS: { key: PrayerKey; label: string }[] = [
  { key: 'fajr', label: 'Fajr' },
  { key: 'sunrise', label: 'Sunrise' },
  { key: 'dhuhr', label: 'Dhuhr' },
  { key: 'asr', label: 'Asr' },
  { key: 'maghrib', label: 'Maghrib' },
  { key: 'isha', label: 'Isha' },
];

// Text grows with Dynamic Type up to this factor; past what fits, the step scrolls.
const MAX_SCALE = 1.2;

/** "7h 32m", "32m". */
function countdown(now: Date, at: Date): string {
  const mins = Math.max(1, Math.ceil((at.getTime() - now.getTime()) / 60000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? (m > 0 ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
}

export function Onboarding() {
  const { active, mode, finish } = useOnboarding();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const settings = useSettings();
  const { location, status, permission, hasRestored, refreshLocation } = useLocation();

  const [index, setIndex] = useState(0);
  const step = STEPS[index];
  const [citySheet, setCitySheet] = useState(false);
  const [notif, setNotif] = useState<'unknown' | 'asking' | 'granted' | 'denied'>('unknown');
  const [now, setNow] = useState(new Date());
  const [contentH, setContentH] = useState(260);
  const fade = useRef(new Animated.Value(1)).current;
  // Leaving: the whole of onboarding fades away over Home, never cut.
  const leave = useRef(new Animated.Value(1)).current;
  const leaving = useRef(false);
  const asked = useRef(false);

  useEffect(() => {
    if (!active) return;
    setIndex(0);
    asked.current = false;
    setNotif('unknown');
  }, [active]);

  // The clock the last screen counts down by.
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(id);
  }, [active]);

  // First run picks the method for the user's country as soon as it's known; a replay keeps theirs.
  const country = location.countryCode;
  useEffect(() => {
    if (active && mode === 'initial' && country) settings.update({ calcMethod: calcMethodForCountry(country) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, mode, country]);

  // The notifications step opens with the system's own prompt, once; already decided, it's read.
  useEffect(() => {
    if (!active || step !== 'notify' || asked.current) return;
    asked.current = true;
    setNotif('asking');
    (async () => {
      try {
        const current = await getNotificationPermissionState();
        const p = current.status === 'granted' || !current.canAskAgain ? current : await requestNotificationPermissionState();
        setNotif(p.status === 'granted' ? 'granted' : 'denied');
      } catch {
        setNotif('denied');
      }
    })();
  }, [active, step]);

  const period = SKY[step];
  const toneName = SCENES[period].full.tone;
  useStatusBarOverride(active, toneName === 'dark' ? 'dark' : 'light');

  // Today's times where the user is, with their method and Asr: the app already working for them.
  const times = useMemo(() => {
    if (!location?.latitude) return null;
    try {
      return getPrayerTimes({ latitude: location.latitude, longitude: location.longitude }, new Date(), settings.calcMethod, settings.asrMadhab, now);
    } catch {
      return null;
    }
  }, [location?.latitude, location?.longitude, settings.calcMethod, settings.asrMadhab, now]);

  if (!active) return null;

  const go = (next: number) => {
    haptic.select();
    const swap = () => setIndex(Math.max(0, Math.min(STEPS.length - 1, next)));
    if (t.reduceMotion) return swap();
    Animated.timing(fade, { toValue: 0, duration: 140, useNativeDriver: true }).start(() => {
      swap();
      Animated.timing(fade, { toValue: 1, duration: 260, useNativeDriver: true }).start();
    });
  };
  const next = () => go(index + 1);

  const done = () => {
    if (leaving.current) return;
    leaving.current = true;
    haptic.success();
    settings.update({ onboardingComplete: true });
    // The step and its buttons go first, then the sky fades to show Home under it.
    const end = () => {
      finish();
      leaving.current = false;
      fade.setValue(1);
      leave.setValue(1);
    };
    if (t.reduceMotion) return end();
    Animated.sequence([
      Animated.timing(fade, { toValue: 0, duration: 160, useNativeDriver: true }),
      Animated.timing(leave, { toValue: 0, duration: 420, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]).start(end);
  };

  // ---- Layout: the open sky, the step's content, the hills, the buttons on the ink ground ----
  const tone = SKY_TONES[toneName];
  const ground = SCENES[period].full.sky[0][0];
  const gutter = width <= 375 ? t.spacing.xl : t.spacing.xxl;
  const footerH = insets.bottom + t.spacing.lg + 50 + t.spacing.xs + 44;
  const hillsH = Math.round((HILLS_UNITS * width) / 390);
  const topBar = insets.top + 44;
  const contentBottom = height - footerH - hillsH + 12;
  const zoneH = Math.min(160, Math.max(24, contentBottom - topBar - contentH - t.spacing.lg));
  const zone = { top: topBar, bottom: topBar + zoneH };
  const cardBg = toneName === 'dark' ? palette.sky.cardOnDark : palette.sky.cardOnLight;
  const tz = location.timezone;
  const clock = (d: Date) => formatClock(d, settings.use24Hour, tz);

  const located = hasRestored && status === 'ready' && (location.isManual || permission === 'granted');

  // A card on the sky: the veil of its tone.
  const card = (children: React.ReactNode, style?: object) => <View style={[styles.card, { backgroundColor: cardBg }, style]}>{children}</View>;
  // Today's six times, the next one in the sky's accent.
  const timesList = (highlightNext: boolean) =>
    times ? (
      card(
        <View style={{ flex: 1 }}>
          {times.listRows.map((row, i) => {
            const isNext = highlightNext && row.label === times.nextPrayer;
            return (
              <View key={row.id} style={[styles.timeRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: tone.hairline }]}>
                <Text variant={isNext ? 'bodyEmph' : 'body'} maxFontSizeMultiplier={MAX_SCALE} style={{ color: tone.text }}>
                  {row.label}
                </Text>
                <Text variant={isNext ? 'bodyEmph' : 'body'} maxFontSizeMultiplier={MAX_SCALE} style={{ color: isNext ? tone.accent : tone.text, fontVariant: ['tabular-nums'] }}>
                  {clock(row.time)}
                </Text>
              </View>
            );
          })}
        </View>,
        { paddingVertical: space.xs },
      )
    ) : (
      // The six times' shape while they're worked out.
      card(
        <SkeletonGroup label="Working out today's times" style={{ flex: 1 }}>
          {Array.from({ length: 6 }, (_, i) => (
            <View key={i} style={[styles.timeRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: tone.hairline }]}>
              <Skeleton on="sky" width="30%" height={space.lg} />
              <Skeleton on="sky" width="22%" height={space.lg} />
            </View>
          ))}
        </SkeletonGroup>,
        { paddingVertical: space.xs },
      )
    );

  let title = '';
  let body: string | null = null;
  let content: React.ReactNode = null;
  let primary: { label: string; onPress: () => void; loading?: boolean } = { label: 'Continue', onPress: next };
  let secondary: { label: string; onPress: () => void } | null = null;

  switch (step) {
    case 'welcome':
      title = 'MyDeen';
      body = 'Prayer times, the Qibla and the Quran, for wherever you are.';
      primary = { label: 'Get started', onPress: next };
      if (mode === 'replay') secondary = { label: 'Close', onPress: finish };
      break;

    case 'location':
      title = 'Where are you?';
      if (located) {
        body = '';
        content = card(
          <View style={styles.cardText}>
            <Text variant="headline" maxFontSizeMultiplier={MAX_SCALE} style={{ color: tone.text }}>
              {location.city}
            </Text>
            {location.region ? (
              <Text variant="footnote" maxFontSizeMultiplier={MAX_SCALE} style={{ color: tone.secondary }}>
                {location.region}
              </Text>
            ) : null}
          </View>,
        );
        primary = { label: 'Continue', onPress: next };
        secondary = { label: 'Choose a different city', onPress: () => setCitySheet(true) };
      } else if (permission === 'denied') {
        body = 'Location is off. Choose your city.';
        primary = { label: 'Choose a city', onPress: () => setCitySheet(true) };
        secondary = { label: 'Open Settings', onPress: () => Linking.openSettings().catch(() => {}) };
      } else {
        body = 'Your location stays on this phone.';
        primary = { label: 'Use my location', onPress: () => refreshLocation(), loading: status === 'loading' };
        secondary = { label: 'Choose a city instead', onPress: () => setCitySheet(true) };
      }
      break;

    case 'notify': {
      title = 'Notifications';
      const n = settings.notifications;
      const prayersOn = PRAYERS.some((p) => n.athanEnabled[p.key]);
      if (notif === 'denied') {
        body = 'Turn on notifications in Settings to hear the athan.';
        secondary = { label: 'Open Settings', onPress: () => Linking.openSettings().catch(() => {}) };
      } else {
        body = '';
        const choice = (label: string, value: boolean, onPress: () => void, disabled = false) => (
          <PressableScale
            key={label}
            haptic="select"
            onPress={onPress}
            disabled={disabled}
            accessibilityRole="switch"
            accessibilityLabel={label}
            accessibilityState={{ checked: value, disabled }}
          >
            <View style={[styles.option, { backgroundColor: value ? tone.text : cardBg, opacity: disabled ? 0.45 : 1 }]}>
              <Text variant="headline" maxFontSizeMultiplier={MAX_SCALE} style={{ flex: 1, color: value ? ground : tone.text }}>
                {label}
              </Text>
              <Text variant="subhead" maxFontSizeMultiplier={MAX_SCALE} style={{ fontWeight: '600', color: value ? ground : tone.secondary }}>
                {value ? 'On' : 'Off'}
              </Text>
            </View>
          </PressableScale>
        );
        content = (
          <View style={{ gap: space.sm }}>
            {choice('Prayer times', prayersOn, () =>
              settings.updateNotifications({ athanEnabled: Object.fromEntries(PRAYERS.map((p) => [p.key, !prayersOn])) as Record<PrayerKey, boolean> }),
            )}
            {choice('Athan sound', prayersOn && n.athanSound, () => settings.updateNotifications({ athanSound: !n.athanSound }), !prayersOn)}
            {choice('Tahajjud', n.tahajjudEnabled, () => settings.updateNotifications({ tahajjudEnabled: !n.tahajjudEnabled }))}
            {choice('Ayah of the day', n.ayahEnabled, () => settings.updateNotifications({ ayahEnabled: !n.ayahEnabled }))}
          </View>
        );
      }
      primary = { label: 'Done', onPress: done, loading: notif === 'asking' };
      break;
    }
  }

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.root, { backgroundColor: ground, opacity: leave }]} accessibilityViewIsModal>
      <View style={StyleSheet.absoluteFill}>
        <SkyScene period={period} width={width} height={height} layout="full" clearTop={topBar} zone={zone} arc={ARC[step]} groundLift={footerH} fadeMs={900} windowsLit />
      </View>

      {/* Back on the left, how far along on the right ("1 of 7" from the first screen). */}
      <View style={[styles.topBar, { paddingTop: insets.top, height: topBar, paddingHorizontal: gutter - space.sm }]}>
        {index > 0 ? (
          <Pressable onPress={() => go(index - 1)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back" style={styles.back}>
            <SymbolView name="chevron.left" size={18} tintColor={tone.text} />
          </Pressable>
        ) : (
          <View style={styles.back} />
        )}
        <Text variant="footnote" maxFontSizeMultiplier={MAX_SCALE} style={{ color: tone.secondary, marginRight: space.sm, fontVariant: ['tabular-nums'] }}>
          {index + 1} of {STEPS.length}
        </Text>
      </View>

      {/* The step, under the open sky; it scrolls if a small phone can't hold it. */}
      <Animated.View style={[styles.content, { top: zone.bottom, bottom: height - contentBottom, paddingHorizontal: gutter, opacity: fade }]}>
        <ScrollView showsVerticalScrollIndicator={false} bounces={false} keyboardShouldPersistTaps="handled">
          <View onLayout={(e) => setContentH(Math.ceil(e.nativeEvent.layout.height))}>
            <Text variant={step === 'welcome' ? 'display' : 'title1'} header maxFontSizeMultiplier={MAX_SCALE} style={{ color: tone.text }}>
              {title}
            </Text>
            {body ? (
              <Text variant="body" maxFontSizeMultiplier={MAX_SCALE} style={{ color: tone.secondary, marginTop: t.spacing.sm }}>
                {body}
              </Text>
            ) : null}
            {content ? <View style={{ marginTop: t.spacing.xl }}>{content}</View> : null}
          </View>
        </ScrollView>
      </Animated.View>

      {/* The buttons on the ink ground under the skyline (always the dark theme's, as the ground is). */}
      <Animated.View style={[styles.footer, { height: footerH, paddingBottom: insets.bottom + t.spacing.lg, paddingHorizontal: gutter, opacity: fade }]}>
        <SchemeOverride scheme="dark">
          <Button label={primary.label} onPress={primary.onPress} loading={primary.loading} fullWidth />
        </SchemeOverride>
        {secondary ? (
          <Pressable onPress={withTap(secondary.onPress)} hitSlop={6} accessibilityRole="button" style={({ pressed }) => [styles.secondary, { opacity: pressed ? 0.6 : 1 }]}>
            <Text variant="subhead" maxFontSizeMultiplier={MAX_SCALE} style={{ color: SKY_TONES.light.text }}>
              {secondary.label}
            </Text>
          </Pressable>
        ) : (
          <View style={styles.secondary} />
        )}
      </Animated.View>

      <LocationSheet visible={citySheet} onClose={() => setCitySheet(false)} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { zIndex: 100 },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { position: 'absolute', left: 0, right: 0, overflow: 'hidden' },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, justifyContent: 'flex-end', gap: space.sm },
  secondary: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  card: { flexDirection: 'row', alignItems: 'center', gap: space.md, borderRadius: radius.lg, borderCurve: 'continuous', padding: space.lg },
  cardText: { flex: 1 },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 40 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tile: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.control, borderCurve: 'continuous', paddingHorizontal: space.sm },
  option: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.md, borderRadius: radius.lg, borderCurve: 'continuous', paddingHorizontal: space.lg },
});
