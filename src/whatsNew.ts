import Constants from 'expo-constants';

/**
 * What's new in each release, keyed by the app's marketing version (app.json's `version`): each change
 * (biggest first) a heading with its lines under it, plain text as patch notes are. A release with notes shows them once,
 * over Home, to people who updated from an earlier version; one without shows nothing. Add an entry
 * for the next version here and that's all.
 */
export interface WhatsNewSection {
  title: string;
  lines: string[];
}

export const WHATS_NEW: Record<string, WhatsNewSection[]> = {
  '5.0.0': [
    {
      title: 'Memorization',
      lines: ['Recite from memory and watch the words appear', 'Mistakes show in red', 'Test yourself on a page or a range of surahs'],
    },
    {
      title: 'Home',
      lines: ['The sky matches the weather where you are', 'A live countdown to the next prayer', 'See how many days until Ramadan', 'See when the last third of the night starts', 'A new ayah every day'],
    },
    {
      title: 'Quran',
      lines: ['Tajweed colors in the mushaf', 'A new tab to search the whole Quran', 'Hold an ayah to play or share it'],
    },
    {
      title: 'Calendar',
      lines: ['Prayer times for every day of the month with Hijri dates'],
    },
    {
      title: 'Notifications',
      lines: ['Choose what notifies you', 'Get a reminder before each prayer'],
    },
    {
      title: 'Widgets',
      lines: ['New Lock Screen widgets with the Hijri date'],
    },
    {
      title: 'Polish',
      lines: ['A cleaner look across the app', 'Lots of small fixes'],
    },
  ],
};

/** This build's marketing version, as app.json has it (what the App Store shows). */
export const APP_VERSION: string = Constants.expoConfig?.version ?? '';

/** The version as people read it: 5.0.0 is "5.0". */
export const VERSION_LABEL = APP_VERSION.replace(/\.0$/, '');

/** This version's notes, or none. */
export function currentWhatsNew(): WhatsNewSection[] {
  return WHATS_NEW[APP_VERSION] ?? [];
}
