// The tajweed rules the coloured page font marks, in its own colours (the Dar al-Maarifah scheme,
// read from the font's CPAL table: palette 0 on light pages, 1 on dark), with a few words on how each
// is read. The same list as the key at the foot of the page (QuranReaderView.swift, TajweedKey).
export const TAJWEED_RULES: { name: string; light: string; dark: string; meaning: string }[] = [
  { name: 'Madd 6', light: '#B50000', dark: '#E30000', meaning: 'Necessary madd. Hold for six counts.' },
  { name: 'Madd 4-5', light: '#F40000', dark: '#FF5E8E', meaning: 'Obligatory madd. Hold for four or five counts.' },
  { name: 'Madd 2-6', light: '#FF7B00', dark: '#FF8E3B', meaning: 'Permissible madd. Hold for two, four or six counts.' },
  { name: 'Madd 2', light: '#CE9E00', dark: '#FFC1E0', meaning: 'Natural madd. Hold for two counts.' },
  { name: 'Ghunnah', light: '#09B000', dark: '#26B55D', meaning: 'Ikhfa and ghunnah. Hum through the nose for two counts.' },
  { name: 'Tafkheem', light: '#3F48E6', dark: '#3C84D5', meaning: 'Heavy. Read the letter full and deep.' },
  { name: 'Qalqalah', light: '#2FADFF', dark: '#00DEFF', meaning: 'Echo. A light bounce on the letter.' },
  { name: 'Idgham', light: '#A5A5A5', dark: '#9D9999', meaning: 'Merged into the next letter, or written but not read.' },
];
