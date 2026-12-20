import { palette } from '../theme/theme';

// The tajweed rules the page colours, with a few words on how each is read. The same list as the key at
// the foot of the page (QuranReaderView.swift, TajweedKey). Madd has a shade for each length.
const c = palette.tajweed;
export const TAJWEED_RULES: { name: string; shades: { light: string; dark: string }[]; meaning: string }[] = [
  { name: 'Madd', shades: [c.madd6, c.madd45, c.madd26, c.madd2], meaning: 'Stretch the vowel: dark red for six counts, then red, orange, and gold for two.' },
  { name: 'Qalqalah', shades: [c.qalqalah], meaning: 'Bounce the letter lightly.' },
  { name: 'Ghunnah', shades: [c.ghunnah], meaning: 'Hum through the nose for two counts.' },
  { name: 'Tafkheem', shades: [c.tafkheem], meaning: 'Read the letter full and deep.' },
  { name: 'Silent', shades: [c.silent], meaning: 'Written but not read, or merged into the next letter.' },
];
