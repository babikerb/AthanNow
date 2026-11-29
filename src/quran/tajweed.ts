// The tajweed rules the coloured page font marks, each in the colour it is drawn in (the font's own
// palette, as on quran.com), with a few words on how it is read. The same list as the key at the foot
// of the page (modules/quran-reader/ios/QuranReaderView.swift, TajweedKey).
export const TAJWEED_RULES: { name: string; color: string; meaning: string }[] = [
  { name: 'Madd', color: '#2145C2', meaning: 'Hold. Stretch the vowel, two to six counts.' },
  { name: 'Ghunnah', color: '#FF7D1F', meaning: 'Hum. A nasal sound held for two counts.' },
  { name: 'Qalqalah', color: '#DE0008', meaning: 'Echo. A light bounce on the letter as it stops.' },
  { name: 'Ikhfa', color: '#9400A8', meaning: 'Hide. The noon is half hidden, with a nasal sound.' },
  { name: 'Idgham', color: '#179778', meaning: 'Merge. The noon or meem blends into the next letter.' },
  { name: 'Iqlab', color: '#26BFFC', meaning: 'Turn. The noon is read as a meem.' },
  { name: 'Silent', color: '#A1A1A1', meaning: 'Written, but not read aloud.' },
];
