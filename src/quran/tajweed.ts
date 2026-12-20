import { palette } from '../theme/theme';

// The tajweed rules the page colours, with a few words on how each is read. The same list as the key at
// the foot of the page (QuranReaderView.swift, TajweedKey).
const c = palette.tajweed;
export const TAJWEED_RULES: { name: string; light: string; dark: string; meaning: string }[] = [
  { name: 'Madd', ...c.madd, meaning: 'Stretch the vowel.' },
  { name: 'Qalqalah', ...c.qalqalah, meaning: 'Bounce the letter lightly.' },
  { name: 'Ghunnah', ...c.ghunnah, meaning: 'Hum through the nose for two counts.' },
  { name: 'Tafkheem', ...c.tafkheem, meaning: 'Read the letter full and deep.' },
  { name: 'Silent', ...c.silent, meaning: 'Written but not read, or merged into the next letter.' },
];
