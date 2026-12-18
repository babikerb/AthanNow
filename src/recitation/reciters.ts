export interface Reciter {
  id: string;
  /** quran.com's audio reciter id: one continuous recording per surah, with every ayah's and word's timing. */
  qdc?: number;
  /** Or the Quranic Universal Library's recitation id: the same, for reciters quran.com doesn't carry. */
  qul?: number;
  name: string;
  arabic: string;
  origin: string;
  style: 'Murattal' | 'Mujawwad' | 'Muallim';
}

export const RECITERS: Reciter[] = [
  // Mishary from quran.com's recording (the user's choice over the Quranic Universal Library's).
  { id: 'mishary', qdc: 7, name: 'Mishary Alafasy', arabic: 'مشاري العفاسي', origin: 'Kuwait', style: 'Murattal' },
  { id: 'mahermuaiqly', qul: 65, name: 'Maher Al-Muaiqly', arabic: 'ماهر المعيقلي', origin: 'Saudi Arabia', style: 'Murattal' },
  { id: 'sudais', qdc: 3, name: 'Abdur-Rahman As-Sudais', arabic: 'عبد الرحمن السديس', origin: 'Saudi Arabia', style: 'Murattal' },
  // Shuraim from Tarteel's copy in the Quranic Universal Library (recitation 10): the same recording as
  // quran.com's, without the silences cut in where its ayahs were joined (heard as a pop after each).
  { id: 'saoodshuraym', qul: 10, qdc: 10, name: 'Saud Ash-Shuraim', arabic: 'سعود الشريم', origin: 'Saudi Arabia', style: 'Murattal' },
  { id: 'dossary', qdc: 97, name: 'Yasser Ad-Dossary', arabic: 'ياسر الدوسري', origin: 'Saudi Arabia', style: 'Murattal' },
  { id: 'shaatree', qdc: 4, name: 'Abu Bakr Ash-Shatri', arabic: 'أبو بكر الشاطري', origin: 'Saudi Arabia', style: 'Murattal' },
  { id: 'minshawi', qdc: 9, name: 'Al-Minshawi', arabic: 'محمد صديق المنشاوي', origin: 'Egypt', style: 'Murattal' },
  { id: 'husary', qdc: 6, name: 'Mahmoud Al-Husary', arabic: 'محمود خليل الحصري', origin: 'Egypt', style: 'Murattal' },
  { id: 'abdulbasit', qdc: 2, name: 'Abdul Basit', arabic: 'عبد الباسط عبد الصمد', origin: 'Egypt', style: 'Murattal' },
  { id: 'hanirifai', qdc: 5, name: 'Hani Ar-Rifai', arabic: 'هاني الرفاعي', origin: 'Syria', style: 'Murattal' },
];

export const DEFAULT_RECITER = RECITERS[0];

export function getReciter(id: string): Reciter {
  // Abdul Basit's Mujawwad recording is no longer listed: whoever had it chosen keeps his voice.
  const kept = id === 'abdulbasitmujawwad' ? 'abdulbasit' : id;
  return RECITERS.find((r) => r.id === kept) ?? DEFAULT_RECITER;
}
