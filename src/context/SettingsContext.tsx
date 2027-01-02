import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_ATHAN_VOICE } from '../config/athanVoices';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

const STORAGE_KEY = 'athannow.settings.v1';
/** Same key, exported so the background-refresh task can read saved settings. */
export const SETTINGS_STORAGE_KEY = STORAGE_KEY;

export type CalcMethod =
  | 'MuslimWorldLeague'
  | 'Egyptian'
  | 'Karachi'
  | 'UmmAlQura'
  | 'Dubai'
  | 'MoonsightingCommittee'
  | 'NorthAmerica'
  | 'Kuwait'
  | 'Qatar'
  | 'Singapore'
  | 'Turkey'
  | 'Tehran';

export type AsrMadhab = 'Standard' | 'Hanafi';
export type QuranLineMode = '15' | '13';
export type ScrollDirection = 'horizontal' | 'vertical';

/** App appearance preference. It follows the iPhone by default; Home and Qibla keep their sky regardless. */
export type Appearance = 'system' | 'light' | 'dark';

export type PrayerKey = 'fajr' | 'sunrise' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';

export interface NotificationSettings {
  /** Per-prayer athan (adhan) notification toggles. */
  athanEnabled: Record<PrayerKey, boolean>;
  /** Plays an athan recording at each prayer; off means a silent notification. */
  athanSound: boolean;
  /** Which athan recording (src/config/athanVoices.ts). */
  athanVoice: string;
  /** Minutes before each prayer to fire the reminder (0 = exactly at athan). */
  reminderMinutesBefore: number;
  /** "Good morning, start your day with Quran" notification around sunrise. */
  quranMorningEnabled: boolean;
  /** When the last third of the night begins. */
  tahajjudEnabled: boolean;
  /** The ayah of the day, its meaning, once a day. */
  ayahEnabled: boolean;
}

/** The app's own accessibility options, on top of the ones it follows from iOS. */
export interface AccessibilitySettings {
  /** Holds the sky still, as Reduce Motion does, for this app only. */
  calmSky: boolean;
  /** Home's sky shows the weather outside (clouds, rain, snow, fog), from MET Norway. */
  skyWeather: boolean;
  /** Stronger contrast throughout, as Increase Contrast does, for this app only. */
  strongContrast: boolean;
  /** Heavier text, as Bold Text does, for this app only. */
  boldText: boolean;
  /** Vibrations that quicken as the phone turns towards the Qibla. */
  qiblaVibration: boolean;
  /** Spoken turns towards the Qibla while VoiceOver is on. */
  qiblaSpoken: boolean;
}

export interface Settings {
  /** 12-hour clock by default; toggle to 24-hour. */
  use24Hour: boolean;
  calcMethod: CalcMethod;
  asrMadhab: AsrMadhab;
  notifications: NotificationSettings;
  quranLineMode: QuranLineMode;
  quranScrollDirection: ScrollDirection;
  onboardingComplete: boolean;
  /** The app version whose What's new has been seen (src/whatsNew.ts); null before any. */
  whatsNewSeen: string | null;
  appearance: Appearance;
  accessibility: AccessibilitySettings;
}

export const DEFAULT_SETTINGS: Settings = {
  use24Hour: false,
  calcMethod: 'NorthAmerica',
  asrMadhab: 'Standard',
  notifications: {
    athanEnabled: { fajr: true, sunrise: true, dhuhr: true, asr: true, maghrib: true, isha: true },
    athanSound: true,
    athanVoice: DEFAULT_ATHAN_VOICE,
    reminderMinutesBefore: 10,
    quranMorningEnabled: false,
    tahajjudEnabled: false,
    ayahEnabled: false,
  },
  quranLineMode: '15',
  quranScrollDirection: 'horizontal',
  onboardingComplete: false,
  whatsNewSeen: null,
  appearance: 'system',
  accessibility: { calmSky: false, skyWeather: true, strongContrast: false, boldText: false, qiblaVibration: false, qiblaSpoken: true },
};

export interface SettingsContextValue extends Settings {
  /** True once persisted settings have loaded from storage. */
  ready: boolean;
  update: (partial: Partial<Settings>) => void;
  updateNotifications: (partial: Partial<NotificationSettings>) => void;
  updateAccessibility: (partial: Partial<AccessibilitySettings>) => void;
  /** Resets everything to defaults, including onboarding (the "clear all data" action). */
  resetAllData: () => Promise<void>;
}

const SettingsContext = createContext<SettingsContextValue>({
  ...DEFAULT_SETTINGS,
  ready: false,
  update: () => {},
  updateNotifications: () => {},
  updateAccessibility: () => {},
  resetAllData: async () => {},
});

export function mergeSettings(base: Settings, stored: Partial<Settings> | null): Settings {
  if (!stored) return base;
  return {
    ...base,
    ...stored,
    accessibility: { ...base.accessibility, ...(stored.accessibility ?? {}) },
    notifications: {
      ...base.notifications,
      ...(stored.notifications ?? {}),
      athanEnabled: {
        ...base.notifications.athanEnabled,
        ...(stored.notifications?.athanEnabled ?? {}),
      },
    },
  };
}

export const SettingsProvider = ({ children }: { children: React.ReactNode }) => {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (raw) setSettings(mergeSettings(DEFAULT_SETTINGS, JSON.parse(raw)));
      } catch {
        // Corrupt or missing storage falls back to defaults.
      } finally {
        setReady(true);
      }
    })();
  }, []);

  const persist = useCallback((next: Settings) => {
    setSettings(next);
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
  }, []);

  const update = useCallback(
    (partial: Partial<Settings>) => {
      setSettings((prev) => {
        const next = mergeSettings(prev, partial);
        AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
        return next;
      });
    },
    [],
  );

  const updateNotifications = useCallback(
    (partial: Partial<NotificationSettings>) => {
      setSettings((prev) => {
        const next: Settings = {
          ...prev,
          notifications: {
            ...prev.notifications,
            ...partial,
            athanEnabled: { ...prev.notifications.athanEnabled, ...(partial.athanEnabled ?? {}) },
          },
        };
        AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
        return next;
      });
    },
    [],
  );

  const updateAccessibility = useCallback((partial: Partial<AccessibilitySettings>) => {
    setSettings((prev) => {
      const next: Settings = { ...prev, accessibility: { ...prev.accessibility, ...partial } };
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const resetAllData = useCallback(async () => {
    // Saved data only. Settings' Reset all data uses resetApp (src/utils/resetApp), which also
    // clears notifications, the widget, files and caches, and restarts the app so nothing held in
    // memory is saved back.
    await AsyncStorage.clear().catch(() => {});
    persist(DEFAULT_SETTINGS);
  }, [persist]);

  const value = useMemo<SettingsContextValue>(
    () => ({ ...settings, ready, update, updateNotifications, updateAccessibility, resetAllData }),
    [settings, ready, update, updateNotifications, updateAccessibility, resetAllData],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
};

export const useSettings = () => useContext(SettingsContext);
