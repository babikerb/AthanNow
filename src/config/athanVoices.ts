/**
 * Athan recordings the user can choose for prayer notifications.
 *
 * Each `file` (IMA4 in CAF, a quarter the size of the WAV it was, and a format iOS plays for
 * notifications) must also be listed in app.json under the expo-notifications plugin `sounds`, so iOS has it
 * in the app bundle, and must be 30 seconds or shorter (iOS plays nothing for longer notification sounds).
 * Previews in Settings play that same copy from the app bundle (athanPreview.ts), so each recording
 * ships once.
 *
 * Settings › Credits lists every reciter; give a recording a `credit` once its source and licence are
 * known, and its row links there.
 */
export interface AthanCredit {
  title: string;
  author: string;
  license: string;
  licenseUrl?: string;
  sourceUrl: string;
}

export interface AthanVoice {
  id: string;
  /** The reciter. */
  name: string;
  /** Where the reciter is known from, shown under the name. */
  region?: string;
  file?: string;
  credit?: AthanCredit;
}

export const ATHAN_VOICES: AthanVoice[] = [
  // The original AthanNow recording; the id stays 'classic' so existing choices are kept.
  { id: 'classic', name: 'Ali Ahmed Mulla', region: 'Makkah', file: 'adhan.caf' },
  { id: 'qassas', name: 'Muhammad Marwan Qassas', region: 'Medina', file: 'athan-medina.caf' },
  { id: 'abdussamad', name: 'Abdulbasit Abdussamad', region: 'Egypt', file: 'athan-egypt.caf' },
  { id: 'siddiq', name: 'Noreen Mohamad Siddiq', region: 'Sudan', file: 'athan-sudan.caf' },
  { id: 'youssef', name: 'Almajd Youssef', file: 'athan-almajd.caf' },
];

export const DEFAULT_ATHAN_VOICE = ATHAN_VOICES[0].id;

/** The voice to use: the chosen one if it has a recording, otherwise the default. */
export function athanVoice(id: string | undefined): AthanVoice {
  const v = ATHAN_VOICES.find((x) => x.id === id);
  const voice = v?.file ? v : ATHAN_VOICES[0];
  return { ...voice, file: inBundle(voice.file) };
}

/**
 * The recording as this build has it: builds before the CAF recordings shipped them as WAV, under the
 * same names, so an update reaching one of those still names a sound it has.
 */
function inBundle(file: string | undefined): string | undefined {
  if (!file) return file;
  try {
    const { File, Paths } = require('expo-file-system') as typeof import('expo-file-system');
    if (new File(Paths.bundle, file).exists) return file;
    const wav = file.replace(/\.caf$/, '.wav');
    if (new File(Paths.bundle, wav).exists) return wav;
  } catch {}
  return file;
}
