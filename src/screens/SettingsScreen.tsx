import Constants from 'expo-constants';
import { SymbolView } from 'expo-symbols';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { smooth } from '../design/motion';
import { Alert, AppState, Linking, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Swatch } from '../design/Swatch';
import { colorTokens } from '../design/tokens.generated';
import { useOnboarding } from '../context/OnboardingContext';
import { Appearance, AsrMadhab, PrayerKey, useSettings } from '../context/SettingsContext';
import { LocationNudge } from '../components/LocationNudge';
import { LocationSheet } from '../components/LocationSheet';
import { Sheet } from '../components/Sheet';
import { haptic, withTap } from '../design/haptics';
import { ListGroup, ListRow, SectionHeader } from '../design/List';
import { ScreenContainer } from '../design/ScreenContainer';
import { Text } from '../design/Text';
import { useTheme as useDesignTheme } from '../design/theme';
import { EXPLORE_ENABLED } from '../config/features';
import { Toggle } from '../design/Toggle';
import { useLocation } from '../context/LocationContext';
import { RECITERS } from '../recitation/reciters';
import { useFocusedStatusBar } from '../hooks/useStatusBar';
import { CALC_METHODS, calcMethodForCountry, localeCountryCode } from '../utils/calcMethodDefaults';
import { resetApp } from '../utils/resetApp';
import {
  anyNotificationEnabled,
  getNotificationPermissionState,
  requestNotificationPermissionState,
  rescheduleNotifications,
} from '../utils/notifications';
import { ATHAN_VOICES, AthanVoice, athanVoice } from '../config/athanVoices';
import { playAthanPreview, stopAthanPreview } from '../utils/athanPreview';
import { classifyPermission, type PermissionUIState } from '../utils/permissionState';

import { space } from '../theme/theme';

/** MyDeen on the App Store (App Store Connect's Apple ID for the app, as in eas.json). */
const APP_STORE_ID = '6778671171';

const PRIVACY_URL = 'https://mydeen.bbabiker.com/privacy';

const MINUTE_OPTIONS = [0, 5, 10, 15, 20, 30];

function minutesLabel(m: number): string {
  return m === 0 ? 'Off' : `${m} minutes before`;
}

const PRAYER_LABELS: { key: PrayerKey; label: string }[] = [
  { key: 'fajr', label: 'Fajr' },
  { key: 'sunrise', label: 'Sunrise' },
  { key: 'dhuhr', label: 'Dhuhr' },
  { key: 'asr', label: 'Asr' },
  { key: 'maghrib', label: 'Maghrib' },
  { key: 'isha', label: 'Isha' },
];

const APPEARANCE_OPTIONS: { value: Appearance; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const ASR_OPTIONS: { value: AsrMadhab; label: string }[] = [
  { value: 'Standard', label: 'Standard' },
  { value: 'Hanafi', label: 'Hanafi' },
];

/**
 * Notification status: the toggles below can all read "on" while iOS has notifications blocked, in which case nothing
 * fires. This row appears only then, with the recovery (ask, or open iOS Settings). It also books the schedule the
 * moment permission is granted.
 */
/** Whether iOS lets MyDeen notify: looked up now, again when the app comes back, and after a change. */
function useNotificationPermission() {
  const settings = useSettings();
  const [perm, setPerm] = useState<PermissionUIState>('checking');
  const refresh = useCallback(async () => {
    try {
      const p = await getNotificationPermissionState();
      const next = classifyPermission(p.status, p.canAskAgain);
      // The row comes or goes smoothly, the list closing up under it.
      setPerm((was) => {
        if (was !== next && was !== 'checking') smooth();
        return next;
      });
    } catch {
      // Keep the last known state: an error must not turn into a false 'off'.
    }
  }, []);

  useEffect(() => {
    refresh();
    // The scheduler books ~60 notifications asynchronously after a change; look again once it has had time to finish.
    const later = setTimeout(refresh, 2500);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => {
      clearTimeout(later);
      sub.remove();
    };
  }, [refresh, settings.notifications]);
  return { perm, setPerm, refresh };
}

function NotificationStatus() {
  const settings = useSettings();
  const { location } = useLocation();
  const { perm, setPerm, refresh } = useNotificationPermission();
  const prev = useRef<PermissionUIState>('checking');

  // Permission just became granted (from here or from iOS Settings): book the schedule now instead of waiting for the next
  // settings/location change, which is when the scheduler would otherwise notice.
  useEffect(() => {
    const was = prev.current;
    prev.current = perm;
    const anyOn = anyNotificationEnabled(settings);
    if (perm === 'granted' && was !== 'granted' && was !== 'checking' && anyOn && location) {
      rescheduleNotifications(location, settings).then(refresh).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [perm]);

  // Quiet when everything works; a row only appears when the user has something to do.
  if (perm === 'checking' || perm === 'granted') return null;
  if (perm === 'denied-permanent') {
    return (
      <ListRow
        title="iOS is blocking MyDeen"
        subtitle="Athans won't sound until you allow them."
        value="Open Settings"
        onPress={() => Linking.openSettings().catch(() => {})}
        accessibilityHint="Opens the iOS Settings app"
      />
    );
  }
  return (
    <ListRow
      title="iOS is blocking MyDeen"
      subtitle="Athans won't sound until you allow them."
      value="Allow"
      accessibilityHint="Shows the iOS permission prompt"
      onPress={async () => {
        const p = await requestNotificationPermissionState().catch(() => null);
        if (p) setPerm(classifyPermission(p.status, p.canAskAgain));
      }}
    />
  );
}


export default function SettingsScreen() {
  const dt = useDesignTheme();
  const insets = useSafeAreaInsets();
  const sheetBottom = insets.bottom + dt.spacing.xl;
  const { perm: notificationPerm } = useNotificationPermission();
  const settings = useSettings();
  const onboarding = useOnboarding();
  const { location, cityName } = useLocation();
  useFocusedStatusBar(dt.scheme === 'dark' ? 'light' : 'dark');
  const [locationSheetOpen, setLocationSheetOpen] = useState(false);
  const [methodSheetOpen, setMethodSheetOpen] = useState(false);
  const [reminderSheetOpen, setReminderSheetOpen] = useState(false);
  const [asrSheetOpen, setAsrSheetOpen] = useState(false);
  const [appearanceSheetOpen, setAppearanceSheetOpen] = useState(false);
  const [soundSheetOpen, setSoundSheetOpen] = useState(false);
  const [creditsOpen, setCreditsOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [accessibilityOpen, setAccessibilityOpen] = useState(false);

  const confirmReset = () => {
    Alert.alert('Reset all data', 'This erases everything MyDeen has saved: settings, location, bookmarks, goals and reading progress, downloads, and scheduled athans. The app then starts over as if newly installed. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Erase everything',
        style: 'destructive',
        onPress: () => {
          haptic.warning();
          resetApp();
        },
      },
    ]);
  };

  const methodLabel = CALC_METHODS.find((m) => m.key === settings.calcMethod)?.label ?? settings.calcMethod;
  // One switch for the five prayers; Sunrise (not a prayer) has its own under Reminders and is left alone here.
  const athanEnabled = settings.notifications.athanEnabled;
  const allOn = PRAYER_LABELS.some((p) => p.key !== 'sunrise' && athanEnabled[p.key]);
  const setAll = (on: boolean) =>
    settings.updateNotifications({
      athanEnabled: Object.fromEntries(PRAYER_LABELS.map((p) => [p.key, p.key === 'sunrise' ? athanEnabled.sunrise : on])) as Record<PrayerKey, boolean>,
    });

  // "Recommended for your region" + "All methods": same country -> method lookup and "why" copy as onboarding.
  const recommendedCountry = location?.countryCode ?? localeCountryCode();
  const recommendedKey = calcMethodForCountry(recommendedCountry);
  const recommendedMethod = CALC_METHODS.find((m) => m.key === recommendedKey) ?? CALC_METHODS[0];
  const otherMethods = useMemo(
    () => CALC_METHODS.filter((m) => m.key !== recommendedMethod.key).sort((a, b) => a.label.localeCompare(b.label)),
    [recommendedMethod.key],
  );

  const check = <SymbolView name="checkmark" size={space.lg} weight="semibold" tintColor={dt.c.accentText} />;
  const methodRow = (m: (typeof CALC_METHODS)[number]) => (
    <ListRow
      key={m.key}
      title={m.label}
      accessory={m.key === settings.calcMethod ? check : undefined}
      selected={m.key === settings.calcMethod}
      onPress={() => {
        settings.update({ calcMethod: m.key });
        setMethodSheetOpen(false);
      }}
    />
  );

  // App version / build number. `Constants.expoConfig` mirrors app.json's `version`.
  const appVersion = Constants.expoConfig?.version;
  const buildNumber = Constants.expoConfig?.ios?.buildNumber;
  // The dividers start under the titles, past the glyphs.
  const rowInset = dt.spacing.lg + space.xxl + dt.spacing.md;
  const versionLabel = appVersion ? (buildNumber ? `${appVersion} (${buildNumber})` : String(appVersion)) : null;

  return (
    <>
      <ScreenContainer title="Settings" sticky>
        {/* As the Settings app: few groups under their headers, each row led by its quiet glyph, the words short. */}
        <LocationNudge style={{ marginBottom: dt.spacing.lg }} />
        <SectionHeader title="Prayer times" />
        <ListGroup dividerInset={rowInset}>
          <ListRow icon="location.fill" title="Location" value={cityName.split(',')[0]} onPress={() => setLocationSheetOpen(true)} />
          <ListRow icon="sun.horizon.fill" title="Calculation method" value={methodLabel.replace(/ \(.*\)$/, '')} onPress={() => setMethodSheetOpen(true)} />
          <ListRow icon="sun.max.fill" title="Asr" value={ASR_OPTIONS.find((o) => o.value === settings.asrMadhab)?.label} onPress={() => setAsrSheetOpen(true)} />
          <ListRow
            icon="clock.fill"
            title="24-hour time"
            accessory={<Toggle label="24-hour time" value={settings.use24Hour} onValueChange={(v) => settings.update({ use24Hour: v })} />}
          />
        </ListGroup>

        <SectionHeader title="App" />
        <ListGroup dividerInset={rowInset}>
          <ListRow icon="bell.fill" title="Notifications" value={notificationPerm === 'denied-permanent' ? 'Blocked in iOS' : notificationPerm === 'undetermined' || !allOn ? 'Off' : 'On'} onPress={() => setNotificationsOpen(true)} />
          <ListRow icon="circle.lefthalf.filled" title="Appearance" value={APPEARANCE_OPTIONS.find((o) => o.value === settings.appearance)?.label} onPress={() => setAppearanceSheetOpen(true)} />
          <ListRow icon="accessibility" title="Accessibility" onPress={() => setAccessibilityOpen(true)} />
        </ListGroup>


        <SectionHeader title="About" />
        <ListGroup dividerInset={rowInset}>
          {/* Straight to the App Store's write-a-review page: unlike iOS's own prompt, always there. */}
          <ListRow icon="star.fill" title="Rate MyDeen" onPress={() => Linking.openURL(`https://apps.apple.com/app/id${APP_STORE_ID}?action=write-review`).catch(() => {})} />
          <ListRow
            icon="square.and.arrow.up.fill"
            title="Share MyDeen"
            onPress={() => Share.share({ url: `https://apps.apple.com/app/id${APP_STORE_ID}` }).catch(() => {})}
          />
          <ListRow icon="hand.raised.fill" title="Privacy policy" onPress={() => Linking.openURL(PRIVACY_URL).catch(() => {})} />
          <ListRow icon="heart.fill" title="Credits" onPress={() => setCreditsOpen(true)} />
          {/* Development builds only: replays first-run setup. */}
          {__DEV__ ? <ListRow icon="arrow.counterclockwise" title="Set up again" onPress={() => onboarding.start('replay')} /> : null}
        </ListGroup>

        <SectionHeader title="Data" />
        <ListGroup>
          <ListRow title="Reset all data" destructive onPress={confirmReset} />
        </ListGroup>

        {/* The version, quietly at the foot, as apps sign off. */}
        {versionLabel ? (
          <Text variant="caption" color="textTertiary" style={{ textAlign: 'center', paddingTop: dt.spacing.xl }}>
            MyDeen {versionLabel}
          </Text>
        ) : null}
      </ScreenContainer>

      <LocationSheet visible={locationSheetOpen} onClose={() => setLocationSheetOpen(false)} />
      <Sheet visible={notificationsOpen} onClose={() => setNotificationsOpen(false)} title="Notifications" size="large">
        <ScrollView contentContainerStyle={{ paddingHorizontal: dt.spacing.xl, paddingBottom: sheetBottom }}>
            <SectionHeader title="Prayers" />
            <ListGroup>
              <NotificationStatus />
              <ListRow
                title="Prayer notifications"
                accessory={<Toggle label="Prayer notifications" value={allOn} onValueChange={setAll} />}
              />
              <ListRow title="Reminder" value={minutesLabel(settings.notifications.reminderMinutesBefore)} onPress={() => setReminderSheetOpen(true)} />
              <ListRow
                title="Athan sound"
                value={settings.notifications.athanSound ? athanVoice(settings.notifications.athanVoice).name : 'Silent'}
                onPress={() => setSoundSheetOpen(true)}
              />
            </ListGroup>
            <SectionHeader title="Reminders" />
            <ListGroup>
              <ListRow
                title="Sunrise"
                subtitle="When Fajr time ends"
                accessory={<Toggle label="Sunrise" value={athanEnabled.sunrise} onValueChange={(v) => settings.updateNotifications({ athanEnabled: { ...athanEnabled, sunrise: v } })} />}
              />
              <ListRow
                title="Tahajjud reminder"
                subtitle="When the last third of the night begins"
                accessory={<Toggle label="Tahajjud reminder" value={settings.notifications.tahajjudEnabled} onValueChange={(v) => settings.updateNotifications({ tahajjudEnabled: v })} />}
              />
              <ListRow
                title="Ayah of the day"
                subtitle="Half an hour after Fajr"
                accessory={<Toggle label="Ayah of the day notification" value={settings.notifications.ayahEnabled} onValueChange={(v) => settings.updateNotifications({ ayahEnabled: v })} />}
              />
            </ListGroup>
        </ScrollView>
        {/* Its own choices open over it (a sheet presents from the sheet it's in). */}
        <PickerSheet
          visible={reminderSheetOpen}
          onClose={() => setReminderSheetOpen(false)}
          title="Reminder"
          options={MINUTE_OPTIONS.map((m) => ({ value: m, label: minutesLabel(m) }))}
          value={settings.notifications.reminderMinutesBefore}
          onChange={(v) => settings.updateNotifications({ reminderMinutesBefore: v })}
        />

        <AthanSoundSheet visible={soundSheetOpen} onClose={() => setSoundSheetOpen(false)} />
      </Sheet>
      <Sheet visible={accessibilityOpen} onClose={() => setAccessibilityOpen(false)} title="Accessibility" size="large">
        <ScrollView contentContainerStyle={{ paddingHorizontal: dt.spacing.xl, paddingBottom: sheetBottom }}>
            <ListGroup>
              <ListRow
                title="Still sky"
                subtitle="Clouds and stars hold still"
                accessory={<Toggle label="Still sky" value={settings.accessibility.calmSky} onValueChange={(v) => settings.updateAccessibility({ calmSky: v })} />}
              />
              <ListRow
                title="Weather in the sky"
                accessory={<Toggle label="Weather in the sky" value={settings.accessibility.skyWeather} onValueChange={(v) => settings.updateAccessibility({ skyWeather: v })} />}
              />
              <ListRow
                title="Stronger contrast"
                accessory={<Toggle label="Stronger contrast" value={settings.accessibility.strongContrast} onValueChange={(v) => settings.updateAccessibility({ strongContrast: v })} />}
              />
              <ListRow
                title="Bolder text"
                accessory={<Toggle label="Bolder text" value={settings.accessibility.boldText} onValueChange={(v) => settings.updateAccessibility({ boldText: v })} />}
              />
              <ListRow
                title="Qibla vibration"
                accessory={<Toggle label="Qibla vibration" value={settings.accessibility.qiblaVibration} onValueChange={(v) => settings.updateAccessibility({ qiblaVibration: v })} />}
              />
              <ListRow
                title="Spoken Qibla directions"
                accessory={<Toggle label="Spoken Qibla directions" value={settings.accessibility.qiblaSpoken} onValueChange={(v) => settings.updateAccessibility({ qiblaSpoken: v })} />}
              />
            </ListGroup>
        </ScrollView>
      </Sheet>

      <Sheet visible={methodSheetOpen} onClose={() => setMethodSheetOpen(false)} title="Calculation method" size="large">
        <ScrollView contentContainerStyle={{ paddingHorizontal: dt.spacing.xl, paddingBottom: sheetBottom }}>
          <SectionHeader title="Recommended for your region" />
          <ListGroup>{methodRow(recommendedMethod)}</ListGroup>
          <SectionHeader title="All methods" />
          <ListGroup>{otherMethods.map(methodRow)}</ListGroup>
        </ScrollView>
      </Sheet>

      <PickerSheet
        size="fit"
        visible={asrSheetOpen}
        onClose={() => setAsrSheetOpen(false)}
        title="Asr"
        options={ASR_OPTIONS.map((o) => ({ ...o, subtitle: o.value === 'Hanafi' ? undefined : 'Shafi’i, Maliki and Hanbali' }))}
        value={settings.asrMadhab}
        onChange={(v) => settings.update({ asrMadhab: v })}
      />

      <AppearanceSheet visible={appearanceSheetOpen} onClose={() => setAppearanceSheetOpen(false)} value={settings.appearance} onChange={(v) => settings.update({ appearance: v })} />


      <Sheet visible={creditsOpen} onClose={() => setCreditsOpen(false)} title="Credits">
        <ScrollView contentContainerStyle={{ paddingHorizontal: dt.spacing.xl, paddingBottom: sheetBottom }}>
          <SectionHeader title="Athan recordings" />
          <ListGroup>
            {ATHAN_VOICES.map((v) => (
              <ListRow
                key={v.id}
                title={v.name}
                subtitle={v.credit ? `${v.credit.title}, by ${v.credit.author}. ${v.credit.license}.` : v.region ? `Athan, ${v.region}` : 'Athan'}
                accessibilityHint={v.credit ? 'Opens the original recording and its license' : undefined}
                onPress={v.credit ? () => Linking.openURL(v.credit!.sourceUrl).catch(() => {}) : undefined}
              />
            ))}
          </ListGroup>
          <SectionHeader title="Recitations and reciters" />
          <ListGroup>
            <ListRow
              title="Quran Foundation"
              subtitle="Recitations, and pictures of the reciters, from Quran.com."
              accessibilityHint="Opens Quran.com"
              onPress={() => Linking.openURL('https://quran.com').catch(() => {})}
            />
            {RECITERS.filter((r) => r.picture).map((r) => (
              <ListRow
                key={r.id}
                title={`Picture of ${r.name}`}
                subtitle={`By ${r.picture!.author}, on Wikimedia Commons. Cropped. ${r.picture!.license}.`}
                accessibilityHint="Opens the picture and its license"
                onPress={() => Linking.openURL(r.picture!.page).catch(() => {})}
              />
            ))}
          </ListGroup>
          {EXPLORE_ENABLED ? <SectionHeader title="Explore" /> : null}
          {EXPLORE_ENABLED ? <ListGroup>
            <ListRow
              title="IslamHouse.com"
              subtitle="The talks and reminders, credited to their speakers."
              accessibilityHint="Opens IslamHouse.com"
              onPress={() => Linking.openURL('https://islamhouse.com').catch(() => {})}
            />
            <ListRow
              title="HadeethEnc.com"
              subtitle="The hadiths, with their explanations."
              accessibilityHint="Opens HadeethEnc.com"
              onPress={() => Linking.openURL('https://hadeethenc.com').catch(() => {})}
            />
            <ListRow
              title="Al-Mukhtasar"
              subtitle="Al-Mukhtasar in Interpreting the Noble Quran (English), by the Tafsir Center for Quranic Studies. The June 2025 edition, from QuranEnc.com."
              accessibilityHint="Opens its source and terms"
              onPress={() => Linking.openURL('https://qul.tarteel.ai/resources/tafsir/english-al-mukhtasar?tab=licence').catch(() => {})}
            />
            <ListRow
              title="Quranic Universal Library"
              subtitle="Ayah topics and similar ayahs, by Tarteel's QUL. CC BY 4.0."
              accessibilityHint="Opens the library"
              onPress={() => Linking.openURL('https://qul.tarteel.ai').catch(() => {})}
            />
          </ListGroup> : null}
          <SectionHeader title="Following a recitation" />
          <ListGroup>
            <ListRow
              title="quran-asr-tiny"
              subtitle="The speech model, by Abdou. MIT License."
              accessibilityHint="Opens the model and its license"
              onPress={() => Linking.openURL('https://huggingface.co/Abdou/quran-asr-tiny').catch(() => {})}
            />
            <ListRow
              title="Tarteel tlog"
              subtitle="Recitations the model learned from, by Tarteel AI. CC BY 4.0."
              accessibilityHint="Opens the dataset and its license"
              onPress={() => Linking.openURL('https://huggingface.co/datasets/tarteel-ai/tlog').catch(() => {})}
            />
          </ListGroup>
          <SectionHeader title="City search" />
          <ListGroup>
            <ListRow
              title="Open-Meteo"
              subtitle="City search, from GeoNames. CC BY 4.0."
              accessibilityHint="Opens the service and its terms"
              onPress={() => Linking.openURL('https://open-meteo.com/en/license').catch(() => {})}
            />
            <ListRow
              title="Photon and OpenStreetMap"
              subtitle="City search that forgives typos. Map data © OpenStreetMap contributors, ODbL."
              accessibilityHint="Opens the map data's copyright"
              onPress={() => Linking.openURL('https://www.openstreetmap.org/copyright').catch(() => {})}
            />
          </ListGroup>
          <SectionHeader title="The sky" />
          <ListGroup>
            <ListRow
              title="MET Norway"
              subtitle="Weather data from MET Norway. CC BY 4.0."
              accessibilityHint="Opens the weather service and its terms"
              onPress={() => Linking.openURL('https://api.met.no/doc/License').catch(() => {})}
            />
          </ListGroup>
        </ScrollView>
      </Sheet>

    </>
  );
}

/** A short single-choice list in a sheet, with a checkmark on the current value. */
function PickerSheet<T extends string | number>({
  visible,
  onClose,
  title,
  options,
  value,
  onChange,
  size,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  options: { value: T; label: string; subtitle?: string }[];
  value: T;
  onChange: (v: T) => void;
  size?: 'small' | 'medium' | 'large' | 'fit';
}) {
  const dt = useDesignTheme();
  const insets = useSafeAreaInsets();
  return (
    <Sheet visible={visible} onClose={onClose} title={title} size={size}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: dt.spacing.xl, paddingTop: dt.spacing.md, paddingBottom: insets.bottom + dt.spacing.xl }}>
        <ListGroup>
          {options.map((o) => (
            <ListRow
              key={String(o.value)}
              title={o.label}
              subtitle={o.subtitle}
              accessory={o.value === value ? <SymbolView name="checkmark" size={space.lg} weight="semibold" tintColor={dt.c.accentText} /> : undefined}
              selected={o.value === value}
              onPress={() => {
                onChange(o.value);
                onClose();
              }}
            />
          ))}
        </ListGroup>
      </ScrollView>
    </Sheet>
  );
}

/** The app's appearance, each choice shown as its colours: the same swatches as the page colours. */
function AppearanceSheet({ visible, onClose, value, onChange }: { visible: boolean; onClose: () => void; value: Appearance; onChange: (v: Appearance) => void }) {
  const dt = useDesignTheme();
  const light = colorTokens.light;
  const dark = colorTokens.dark;
  return (
    <Sheet visible={visible} onClose={onClose} title="Appearance" size="fit">
      <View style={{ flexDirection: 'row', paddingHorizontal: dt.spacing.xl, paddingTop: dt.spacing.lg, paddingBottom: dt.spacing.xl }}>
        <Swatch name="System" fill={light.bg} ink={light.text} split={{ fill: dark.bg, ink: dark.text }} chosen={value === 'system'} onChoose={() => onChange('system')} />
        <Swatch name="Light" fill={light.bg} ink={light.text} chosen={value === 'light'} onChoose={() => onChange('light')} />
        <Swatch name="Dark" fill={dark.bg} ink={dark.text} chosen={value === 'dark'} onChoose={() => onChange('dark')} />
      </View>
    </Sheet>
  );
}

/**
 * Choose the athan recording, like picking a ringtone: tapping a sound selects it and plays it, tapping
 * the playing one again stops it. The choice is saved as you tap, so leaving keeps whatever is selected.
 * Previews stop when the sheet closes.
 */
function AthanSoundSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const dt = useDesignTheme();
  const insets = useSafeAreaInsets();
  const settings = useSettings();
  const [playing, setPlaying] = useState<string | null>(null);
  const [previewsUnavailable, setPreviewsUnavailable] = useState(false);
  const selected = settings.notifications.athanSound ? athanVoice(settings.notifications.athanVoice).id : 'silent';

  useEffect(() => {
    if (!visible) {
      stopAthanPreview();
      setPlaying(null);
    }
  }, [visible]);
  useEffect(() => () => stopAthanPreview(), []);

  const toggle = (v: AthanVoice) => {
    if (playing === v.id) {
      stopAthanPreview();
      setPlaying(null);
      return;
    }
    const file = v.file && athanVoice(v.id).file;
    if (!file) return;
    const ok = playAthanPreview(file, () => setPlaying(null));
    setPreviewsUnavailable(!ok);
    setPlaying(ok ? v.id : null);
  };
  const choose = (v: AthanVoice) => {
    haptic.select();
    settings.updateNotifications({ athanSound: true, athanVoice: v.id });
    toggle(v);
  };
  const close = () => {
    stopAthanPreview();
    setPlaying(null);
    onClose();
  };

  const check = <SymbolView name="checkmark" size={space.lg} weight="semibold" tintColor={dt.c.accentText} />;
  return (
    <Sheet visible={visible} onClose={close} title="Athan sound">
      <ScrollView contentContainerStyle={{ paddingHorizontal: dt.spacing.xl, paddingTop: dt.spacing.md, paddingBottom: insets.bottom + dt.spacing.xl }}>
        <ListGroup>
          <ListRow
            title="Silent"
            accessory={selected === 'silent' ? check : undefined}
            selected={selected === 'silent'}
            onPress={() => {
              stopAthanPreview();
              setPlaying(null);
              settings.updateNotifications({ athanSound: false });
            }}
          />
          {ATHAN_VOICES.map((v, i) => {
            const isPlaying = playing === v.id;
            const isDefault = i === 0;
            const label = [v.name, v.region, isDefault ? 'default' : null].filter(Boolean).join(', ');
            return (
              <Pressable
                key={v.id}
                onPress={() => choose(v)}
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityHint={isPlaying ? 'Stops the preview' : 'Selects it and plays a preview'}
                accessibilityState={{ selected: selected === v.id }}
                style={({ pressed }) => [styles.soundRow, pressed && { backgroundColor: dt.c.surface2 }]}
              >
                <Pressable onPress={withTap(() => toggle(v))} hitSlop={10} accessibilityRole="button" accessibilityLabel={isPlaying ? `Stop ${v.name}` : `Play ${v.name}`}>
                  <SymbolView name={isPlaying ? 'stop.circle.fill' : 'play.circle.fill'} size={space.xxl - space.xxs} tintColor={isPlaying ? dt.c.accent : dt.c.textSecondary} style={{ width: space.xxl, height: space.xxl }} />
                </Pressable>
                <View style={{ flex: 1 }}>
                  <Text variant="body">{v.name}</Text>
                  {v.region || isDefault ? (
                    <View style={styles.voiceMeta}>
                      {v.region ? (
                        <Text variant="footnote" color="textSecondary">
                          {v.region}
                        </Text>
                      ) : null}
                      {isDefault ? (
                        <Text variant="footnote" color="textTertiary">
                          Default
                        </Text>
                      ) : null}
                    </View>
                  ) : null}
                </View>
                {selected === v.id ? check : null}
              </Pressable>
            );
          })}
        </ListGroup>
        {previewsUnavailable && (
          <Text variant="footnote" color="textSecondary" style={{ paddingHorizontal: dt.spacing.lg, paddingTop: dt.spacing.sm }}>
            Update MyDeen from the App Store to hear previews.
          </Text>
        )}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  soundRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52, paddingHorizontal: space.lg, paddingVertical: space.sm },
  voiceMeta: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
});
