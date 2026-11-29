import { SymbolView } from 'expo-symbols';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Linking, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useLocation } from '../context/LocationContext';
import { useStatusBarOverride } from '../hooks/useStatusBar';
import { useOnboarding } from '../context/OnboardingContext';
import { Appearance, PrayerKey, useSettings } from '../context/SettingsContext';
import { Button } from '../design/Button';
import { PressableScale } from '../design/PressableScale';
import { Swatch } from '../design/Swatch';
import { colorTokens } from '../design/tokens.generated';
import { haptic } from '../design/haptics';
import { Text } from '../design/Text';
import { SchemeOverride, useTheme } from '../design/theme';
import { Toggle } from '../design/Toggle';
import { QURAN_ENABLED, RECITATION_ENABLED } from '../config/features';
import { CALC_METHODS, calcMethodForCountry } from '../utils/calcMethodDefaults';
import { getNotificationPermissionState, requestNotificationPermissionState } from '../utils/notifications';
import { LocationSheet } from './LocationSheet';
import SkyScene, { ScenePeriod } from './SkyScene';
import { SCENES, SKY_TONES } from './sky/palettes';
import { HILLS_UNITS } from './sky/SkyIllustration';
import { palette, radius, space } from '../theme/theme';

// The sky moves through the day as you go: dawn, midday, afternoon, dusk. That is the progress indicator.
const STEP_SKY: ScenePeriod[] = ['fajr', 'dhuhr', 'asr', 'maghrib'];
// Where the sun or moon sits on its arc in each step's sky.
const STEP_ARC = [0.9, 0.5, 0.75, 1];
const STEPS = STEP_SKY.length;

const PRAYERS: { key: PrayerKey; label: string }[] = [
  { key: 'fajr', label: 'Fajr' },
  { key: 'sunrise', label: 'Sunrise' },
  { key: 'dhuhr', label: 'Dhuhr' },
  { key: 'asr', label: 'Asr' },
  { key: 'maghrib', label: 'Maghrib' },
  { key: 'isha', label: 'Isha' },
];

// One fixed screen: text grows with Dynamic Type up to this factor so every step still fits.
const MAX_SCALE = 1.2;
// The tallest step's content (title, body, a card) at 1x, used to size the open sky above it.
const CONTENT_H = 280;

/**
 * First-run setup, four steps over the full-screen sky (the same scene as Home): welcome, where you
 * are, how the app looks, and which prayers to be told of (with the athan or a plain tone). One fixed screen per step, never scrolling: the open sky at the top
 * shrinks to make room. Buttons sit on the ink ground under the skyline.
 */
export function Onboarding() {
  const { active, mode, finish } = useOnboarding();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const settings = useSettings();
  const { location, status, permission, hasRestored, refreshLocation } = useLocation();

  const [step, setStep] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  // Notification permission: unknown until checked, then asked for (the system's own popup) as the
  // notifications step opens.
  const [notif, setNotif] = useState<'unknown' | 'granted' | 'denied'>('unknown');
  const fade = useRef(new Animated.Value(1)).current;
  // Each step's content as laid out, so the open sky above gives way exactly as much as it needs.
  const [contentH, setContentH] = useState(CONTENT_H);

  useEffect(() => {
    if (active) setStep(0);
  }, [active]);

  useEffect(() => {
    if (!active || step !== STEPS - 1) return;
    let alive = true;
    (async () => {
      try {
        const now = await getNotificationPermissionState();
        const p = now.status === 'granted' || !now.canAskAgain ? now : await requestNotificationPermissionState();
        if (alive) setNotif(p.status === 'granted' ? 'granted' : 'denied');
      } catch {
        if (alive) setNotif('denied');
      }
    })();
    return () => {
      alive = false;
    };
  }, [active, step]);

  // First run picks the calculation method for the user's region as soon as their country is known.
  // A replay never overrides a method someone already chose.
  const country = location.countryCode;
  useEffect(() => {
    if (active && mode === 'initial' && country) settings.update({ calcMethod: calcMethodForCountry(country) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, mode, country]);

  // Over the sky the status bar follows its tone: dark text on the bright midday skies.
  const skyDark = SCENES[STEP_SKY[step]].full.tone === 'dark';
  useStatusBarOverride(active, skyDark ? 'dark' : 'light');

  if (!active) return null;

  const go = (next: number) => {
    haptic.select();
    const swap = () => setStep(next);
    if (t.reduceMotion) return swap();
    Animated.timing(fade, { toValue: 0, duration: 140, useNativeDriver: true }).start(() => {
      swap();
      Animated.timing(fade, { toValue: 1, duration: 260, useNativeDriver: true }).start();
    });
  };

  const done = () => {
    haptic.success();
    settings.update({ onboardingComplete: true });
    finish();
  };

  // ---- Layout: open sky, content, hills, ink footer with the buttons ----
  const period = STEP_SKY[step];
  const tone = SKY_TONES[SCENES[period].full.tone];
  const darkTone = SCENES[period].full.tone === 'dark';
  const gutter = width <= 375 ? 20 : 24;
  const fs = Math.min(fontScale, MAX_SCALE);
  const footerH = insets.bottom + t.spacing.lg + 50 + t.spacing.xs + 44;
  const hillsH = Math.round((HILLS_UNITS * width) / 390);
  const topBar = insets.top + 44;
  const contentBottom = height - footerH - hillsH + 12;
  const zoneH = Math.min(160, Math.max(24, contentBottom - topBar - contentH - t.spacing.lg));
  const zone = { top: topBar, bottom: topBar + zoneH };
  const cardBg = darkTone ? palette.sky.cardOnDark : palette.sky.cardOnLight;

  // ---- Step content ----
  const located = hasRestored && status === 'ready' && (location.isManual || permission === 'granted');
  const locating = status === 'loading';
  const methodLabel = CALC_METHODS.find((m) => m.key === settings.calcMethod)?.label ?? settings.calcMethod;

  let title: string;
  let body: string;
  let content: React.ReactNode = null;
  let primary: { label: string; onPress: () => void; loading?: boolean };
  let secondary: { label: string; onPress: () => void } | null = null;

  if (step === 0) {
    title = 'AthanNow';
    body = 'Prayer times and the Qibla for wherever you are.';
    primary = { label: 'Set up', onPress: () => go(1) };
    if (mode === 'replay') secondary = { label: 'Close', onPress: finish };
  } else if (step === 1) {
    title = 'Where are you?';
    if (located) {
      body = 'Prayer times are worked out for this place.';
      content = (
        <View style={[styles.card, { backgroundColor: cardBg }]}>
          <View style={styles.cardText}>
            <Text variant="headline" maxFontSizeMultiplier={MAX_SCALE} style={{ color: tone.text }}>
              {location.city}
            </Text>
            {!!location.region && (
              <Text variant="footnote" maxFontSizeMultiplier={MAX_SCALE} style={{ color: tone.secondary }}>
                {location.region}
              </Text>
            )}
            <Text variant="footnote" maxFontSizeMultiplier={MAX_SCALE} style={{ color: tone.secondary, marginTop: t.spacing.sm }}>
              Calculated with {methodLabel}. You can change this in Settings.
            </Text>
          </View>
          <SymbolView name="checkmark" size={16} tintColor={tone.accent} />
        </View>
      );
      primary = { label: 'Continue', onPress: () => go(2) };
      secondary = { label: 'Choose a different city', onPress: () => setSheetOpen(true) };
    } else if (permission === 'denied') {
      body = 'Location is off for AthanNow, so choose your city. You can turn location on in Settings later.';
      primary = { label: 'Choose a city', onPress: () => setSheetOpen(true) };
      secondary = { label: 'Open Settings', onPress: () => Linking.openSettings().catch(() => {}) };
    } else {
      body = 'Prayer times depend on exactly where you are. Your location stays on this phone.';
      primary = { label: 'Use my location', onPress: () => refreshLocation(), loading: locating };
      secondary = { label: 'Choose a city instead', onPress: () => setSheetOpen(true) };
    }
  } else if (step === 2) {
    title = 'How should it look?';
    body = 'Light, dark, or as your iPhone is set.';
    const light = colorTokens.light;
    const dark = colorTokens.dark;
    const pick = (v: Appearance) => settings.update({ appearance: v });
    const on = { text: tone.text, secondary: tone.secondary, accent: tone.accent, hairline: tone.hairline };
    content = (
      <View style={[styles.card, { backgroundColor: cardBg, paddingVertical: t.spacing.lg }]}>
        <Swatch name="System" fill={light.bg} ink={light.text} split={{ fill: dark.bg, ink: dark.text }} chosen={settings.appearance === 'system'} onChoose={() => pick('system')} on={on} />
        <Swatch name="Light" fill={light.bg} ink={light.text} chosen={settings.appearance === 'light'} onChoose={() => pick('light')} on={on} />
        <Swatch name="Dark" fill={dark.bg} ink={dark.text} chosen={settings.appearance === 'dark'} onChoose={() => pick('dark')} on={on} />
      </View>
    );
    primary = { label: 'Continue', onPress: () => go(3) };
  } else {
    title = 'Notifications';
    const n = settings.notifications;
    const ground = SCENES[period].full.sky[0][0];
    if (notif === 'denied') {
      body = 'Notifications are off for AthanNow. Turn them on in Settings to hear the athan and get reminders.';
      primary = { label: 'Done', onPress: done };
      secondary = { label: 'Open Settings', onPress: () => Linking.openSettings().catch(() => {}) };
    } else {
      body = 'Choose what to be told of. You can change any of it in Settings.';
      const flip = (key: PrayerKey) => settings.updateNotifications({ athanEnabled: { ...n.athanEnabled, [key]: !n.athanEnabled[key] } });
      const row = (label: string, detail: string, value: boolean, onChange: (v: boolean) => void, first: boolean) => (
        <View key={label} style={[styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: tone.hairline }]}>
          <View style={styles.cardText}>
            <Text variant="body" maxFontSizeMultiplier={MAX_SCALE} style={{ color: tone.text }}>
              {label}
            </Text>
            <Text variant="footnote" maxFontSizeMultiplier={MAX_SCALE} style={{ color: tone.secondary }}>
              {detail}
            </Text>
          </View>
          <Toggle label={label} value={value} onValueChange={onChange} />
        </View>
      );
      content = (
        <View style={{ gap: t.spacing.md }}>
          <Text variant="footnote" header maxFontSizeMultiplier={MAX_SCALE} style={{ color: tone.secondary, fontWeight: '600' }}>
            Prayer times
          </Text>
          <View style={styles.grid}>
            {PRAYERS.map((p) => {
              const chosen = !!n.athanEnabled[p.key];
              return (
                <PressableScale
                  key={p.key}
                  haptic="select"
                  onPress={() => flip(p.key)}
                  accessibilityRole="switch"
                  accessibilityLabel={p.label}
                  accessibilityState={{ checked: chosen }}
                  style={{ width: (width - gutter * 2 - space.sm * 2) / 3 - 0.5 }}
                >
                  <View style={[styles.tile, { backgroundColor: chosen ? tone.text : cardBg }]}>
                    <SymbolView name={chosen ? 'bell.fill' : 'bell.slash'} size={14} tintColor={chosen ? ground : tone.secondary} style={{ width: 18, height: 18 }} />
                    <Text variant="subhead" maxFontSizeMultiplier={MAX_SCALE} numberOfLines={1} style={{ fontWeight: '600', color: chosen ? ground : tone.text }}>
                      {p.label}
                    </Text>
                  </View>
                </PressableScale>
              );
            })}
          </View>
          <View style={[styles.list, { backgroundColor: cardBg }]}>
            {row('Athan sound', n.athanSound ? 'The athan plays at each prayer' : 'A short tone instead', n.athanSound, (v) => settings.updateNotifications({ athanSound: v }), true)}
            {RECITATION_ENABLED || QURAN_ENABLED
              ? row('Morning Quran', 'A reminder to read around sunrise', n.quranMorningEnabled, (v) => settings.updateNotifications({ quranMorningEnabled: v }), false)
              : null}
            {row('Tahajjud', 'When the last third of the night begins', n.tahajjudEnabled, (v) => settings.updateNotifications({ tahajjudEnabled: v }), false)}
          </View>
        </View>
      );
      primary = { label: 'Done', onPress: done };
    }
  }

  return (
    <View style={[StyleSheet.absoluteFill, styles.root, { backgroundColor: SCENES[period].full.sky[0][0] }]} accessibilityViewIsModal>
      <View style={StyleSheet.absoluteFill}>
        <SkyScene
          period={period}
          width={width}
          height={height}
          layout="full"
          clearTop={topBar}
          zone={zone}
          arc={STEP_ARC[step]}
          groundLift={footerH}
          fadeMs={900}
          windowsLit
        />
      </View>

      {/* Top bar: back on the left, step count on the right. */}
      <View style={[styles.topBar, { paddingTop: insets.top, height: topBar, paddingHorizontal: gutter - 8 }]}>
        {step > 0 ? (
          <Pressable onPress={() => go(step - 1)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back" style={styles.back}>
            <SymbolView name="chevron.left" size={18} tintColor={tone.text} />
          </Pressable>
        ) : (
          <View style={styles.back} />
        )}
        <Text variant="footnote" maxFontSizeMultiplier={MAX_SCALE} style={{ color: tone.secondary, marginRight: space.sm }}>
          {step + 1} of {STEPS}
        </Text>
      </View>

      {/* Content, below the open sky. */}
      <Animated.View style={[styles.content, { top: zone.bottom, bottom: height - contentBottom, paddingHorizontal: gutter, opacity: fade }]}>
        <ScrollView showsVerticalScrollIndicator={false} bounces={false}>
        <View onLayout={(e) => setContentH(Math.ceil(e.nativeEvent.layout.height))}>
          <Text variant={step === 0 ? 'display' : 'title1'} header maxFontSizeMultiplier={MAX_SCALE} style={{ color: tone.text }}>
            {title}
          </Text>
          <Text variant="body" maxFontSizeMultiplier={MAX_SCALE} style={{ color: tone.secondary, marginTop: t.spacing.sm }}>
            {body}
          </Text>
          {content && <View style={{ marginTop: t.spacing.xl }}>{content}</View>}
        </View>
        </ScrollView>
      </Animated.View>

      {/* Buttons on the ink ground under the skyline. */}
      <Animated.View style={[styles.footer, { height: footerH, paddingBottom: insets.bottom + t.spacing.lg, paddingHorizontal: gutter, opacity: fade }]}>
        <SchemeOverride scheme="dark">
          <Button label={primary.label} onPress={primary.onPress} loading={primary.loading} fullWidth />
        </SchemeOverride>
        {secondary ? (
          <Pressable onPress={secondary.onPress} hitSlop={6} accessibilityRole="button" style={({ pressed }) => [styles.secondary, { opacity: pressed ? 0.6 : 1 }]}>
            <Text variant="subhead" maxFontSizeMultiplier={MAX_SCALE} style={{ color: SKY_TONES.light.text }}>
              {secondary.label}
            </Text>
          </Pressable>
        ) : (
          <View style={styles.secondary} />
        )}
      </Animated.View>

      <LocationSheet visible={sheetOpen} onClose={() => setSheetOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { zIndex: 100 },
  flexShrink: { flexShrink: 1 },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { position: 'absolute', left: 0, right: 0, overflow: 'hidden' },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, justifyContent: 'flex-end', gap: space.sm },
  secondary: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  card: { flexDirection: 'row', alignItems: 'center', gap: space.md, borderRadius: radius.lg, borderCurve: 'continuous', padding: space.lg },
  cardText: { flex: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  list: { borderRadius: radius.lg, borderCurve: 'continuous', paddingHorizontal: space.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
  tile: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs, borderRadius: radius.control, borderCurve: 'continuous', paddingHorizontal: space.sm },
});
