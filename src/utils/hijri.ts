/**
 * Hijri (Umm al-Qura) dates with one spelling of the month names, shared by Home and the Calendar.
 * The date is read as numbers (the form Hermes reliably splits into parts on iOS; spelled-out months
 * come back unsplit), and the month's name comes from the table here.
 */
export const HIJRI_MONTHS = ['Muharram', 'Safar', 'Rabi I', 'Rabi II', 'Jumada I', 'Jumada II', 'Rajab', 'Shaban', 'Ramadan', 'Shawwal', 'Dhul Qadah', 'Dhul Hijjah'];
/** Short forms for the Calendar's date column, so every row's Hijri date carries its month. */
export const HIJRI_SHORT = ['Muh', 'Saf', 'Rab I', 'Rab II', 'Jum I', 'Jum II', 'Raj', 'Sha', 'Ram', 'Shaw', 'Dhul Q', 'Dhul H'];

const LOCALE = 'en-TN-u-ca-islamic-umalqura';
const NUMERIC = { day: 'numeric', month: 'numeric', year: 'numeric' } as const;
const plain = new Intl.DateTimeFormat(LOCALE, NUMERIC);
const byZone = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone?: string): Intl.DateTimeFormat {
  if (!timeZone) return plain;
  let f = byZone.get(timeZone);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat(LOCALE, { ...NUMERIC, timeZone });
    } catch {
      f = plain;
    }
    byZone.set(timeZone, f);
  }
  return f;
}

export interface HijriParts {
  day: number;
  /** 1 to 12. */
  monthIndex: number;
  month: string;
  short: string;
  year: string;
}

export function hijriParts(d: Date, timeZone?: string): HijriParts {
  const parts = formatter(timeZone).formatToParts(d);
  const num = (type: string) => Number(parts.find((p) => p.type === type)?.value.replace(/\D/g, ''));
  const monthIndex = num('month') || 0;
  return { day: num('day') || 0, monthIndex, month: HIJRI_MONTHS[monthIndex - 1] ?? '', short: HIJRI_SHORT[monthIndex - 1] ?? '', year: String(num('year') || '') };
}

/** "Rajab 21, 1448 AH". */
export function formatHijri(d: Date, timeZone?: string): string {
  const h = hijriParts(d, timeZone);
  return `${h.month} ${h.day}, ${h.year} AH`;
}
