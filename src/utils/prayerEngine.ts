import type { SFSymbol } from 'sf-symbols-typescript';
import { CalculationMethod, Coordinates, HighLatitudeRule, Madhab, PrayerTimes } from 'adhan';


/**
 * Per-row icon for the 6 prayer-list entries (the 5 real prayers + the
 * sunrise boundary marker), shared between the Athan/home screen's list and
 * Calendar's day rows so the same prayer always shows the same glyph in both
 * places, one source, not two screens independently picking similar-looking
 * icons. Deliberately distinct from `getCelestialConfig`'s `symbol` field
 * below, which represents the *sky stage* (the celestial-arc body/animation)
 * rather than "which prayer is this row", the two concepts overlap for some
 * prayers but not all (Fajr's sky-stage symbol is a moon, since it's before
 * sunrise; its list icon is a sunrise glyph, since Fajr the *prayer* marks
 * dawn approaching).
 */
export const PRAYER_LIST_ICONS: Record<string, SFSymbol> = {
  fajr: 'sunrise.fill',
  sunrise: 'sunrise', // outline variant, a boundary marker, not one of the 5 prayers
  dhuhr: 'sun.max.fill',
  asr: 'sun.min.fill',
  maghrib: 'sunset.fill',
  isha: 'moon.stars.fill',
};

export interface CelestialConfig {
  angle: number;
  /** SF Symbol name rendered via expo-symbols (no emoji). */
  symbol: string;
  twinkle: boolean;
  arabicName: string;
}

export function getCelestialConfig(prayerName: string): CelestialConfig {
  switch (prayerName.toLowerCase()) {
    case 'fajr':
      return { angle: 152, symbol: 'moon.stars.fill', twinkle: true, arabicName: 'الفجر' };
    case 'sunrise':
      return { angle: 120, symbol: 'sunrise.fill', twinkle: false, arabicName: 'الشروق' };
    case 'dhuhr':
      return { angle: 100, symbol: 'sun.max.fill', twinkle: false, arabicName: 'الظهر' };
    case 'asr':
      return { angle: 65, symbol: 'cloud.sun.fill', twinkle: false, arabicName: 'العصر' };
    case 'maghrib':
      return { angle: 30, symbol: 'sunset.fill', twinkle: true, arabicName: 'المغرب' };
    case 'isha':
    default:
      return { angle: 22, symbol: 'moon.fill', twinkle: true, arabicName: 'العشاء' };
  }
}

export function formatCountdown(now: Date, nextPrayerTime: Date): string {
  const diffMs = nextPrayerTime.getTime() - now.getTime();
  if (diffMs <= 0) return "Now";

  const totalSecs = Math.floor(diffMs / 1000);
  const hours = Math.floor(totalSecs / 3600);
  const minutes = Math.floor((totalSecs % 3600) / 60);
  const seconds = totalSecs % 60;

  const pad = (num: number) => String(num).padStart(2, '0');

  if (hours > 0) {
    return `${hours}h ${pad(minutes)}m`;
  }
  return `${minutes}m ${pad(seconds)}s`;
}

export function getPrayerTimes(
  coords: { latitude: number; longitude: number }, 
  date: Date,
  methodName: string,
  asrRule: string,
  /** The moment "current" and "next" are measured from. */
  at: Date = new Date()
) {
  const coordinates = new Coordinates(coords.latitude, coords.longitude);
  
  const methodKey = methodName as keyof typeof CalculationMethod;
  const factory = CalculationMethod[methodKey] as (() => ReturnType<typeof CalculationMethod.MuslimWorldLeague>) | undefined;
  const params = typeof factory === 'function' ? factory() : CalculationMethod.MuslimWorldLeague();

  params.madhab = asrRule === 'Hanafi' ? Madhab.Hanafi : Madhab.Shafi;
  // Keeps Fajr/Isha sane in high-latitude regions where the sun never reaches the angle.
  params.highLatitudeRule = HighLatitudeRule.TwilightAngle;

  // Far north or south (above the Arctic Circle), the sun can stay up or down all day: some times
  // don't exist, or come out of order. There, as scholars advise, the times are those of the nearest
  // latitude where the sun still rises and sets each day.
  const valid = (t: PrayerTimes) => {
    const list = [t.fajr, t.sunrise, t.dhuhr, t.asr, t.maghrib, t.isha].map((d) => d.getTime());
    return list.every(Number.isFinite) && list.every((v, i) => i === 0 || v > list[i - 1]);
  };
  let pTimes = new PrayerTimes(coordinates, date, params);
  for (const limit of [65, 60, 55, 50]) {
    if (valid(pTimes) || Math.abs(coords.latitude) <= limit) break;
    pTimes = new PrayerTimes(new Coordinates(Math.sign(coords.latitude) * limit, coords.longitude), date, params);
  }

  const rows = [
    { id: 'fajr', label: 'Fajr', time: pTimes.fajr },
    { id: 'sunrise', label: 'Sunrise', time: pTimes.sunrise },
    { id: 'dhuhr', label: 'Dhuhr', time: pTimes.dhuhr },
    { id: 'asr', label: 'Asr', time: pTimes.asr },
    { id: 'maghrib', label: 'Maghrib', time: pTimes.maghrib },
    { id: 'isha', label: 'Isha', time: pTimes.isha },
  ];

  let currentPrayer = pTimes.currentPrayer(at) === 'none' ? 'isha' : pTimes.currentPrayer(at);
  const nextPrayerKey = pTimes.nextPrayer(at);
  
  let nextPrayerName = nextPrayerKey === 'none' ? 'fajr' : nextPrayerKey;
  let nextPrayerTime = pTimes.timeForPrayer(nextPrayerKey);

  if (nextPrayerKey === 'none' || !nextPrayerTime) {
    const tomorrow = new Date(date);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowTimes = new PrayerTimes(new Coordinates(pTimes.coordinates.latitude, coords.longitude), tomorrow, params);
    nextPrayerTime = tomorrowTimes.fajr;
    nextPrayerName = 'fajr';
  }

  return {
    currentPrayer,
    nextPrayer: nextPrayerName.charAt(0).toUpperCase() + nextPrayerName.slice(1),
    nextPrayerTime,
    listRows: rows
  };
}

/** A prayer's name, as shown: Dhuhr is Dhuhr on a Friday too. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function prayerLabel(id: string, _time?: Date, _timeZone?: string): string {
  return id.charAt(0).toUpperCase() + id.slice(1);
}

/** When the last third of a night begins: the night runs from Maghrib to the next Fajr. */
export function lastThirdStart(maghrib: Date, fajr: Date): Date {
  return new Date(fajr.getTime() - (fajr.getTime() - maghrib.getTime()) / 3);
}

/**
 * The Hijri date, in the place's time zone. The Islamic day begins at Maghrib, so from `maghrib`
 * on it is already the next day's date.
 */
export function getHijriDate(date: Date, timeZone?: string, maghrib?: Date): string {
  const at = maghrib && date >= maghrib ? new Date(date.getTime() + 86_400_000) : date;
  const opts = { day: 'numeric', month: 'long', year: 'numeric' } as const;
  try {
    return new Intl.DateTimeFormat('en-TN-u-ca-islamic-umalqura', { ...opts, timeZone }).format(at);
  } catch {
    return new Intl.DateTimeFormat('en-TN-u-ca-islamic-umalqura', opts).format(at);
  }
}