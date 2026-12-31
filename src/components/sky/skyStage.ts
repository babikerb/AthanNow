// Which sky Home draws, from where the sun really is rather than which prayer it is: the sunset sky
// while the sun is near the horizon, not for the whole of Maghrib; dark before Isha comes in if the
// sky is dark by then. Pure, so every minute of a day can be checked without drawing it.
import { colorLimit, type SkyBlend } from './blend';
import type { ScenePeriod } from './palettes';

const RAD = Math.PI / 180;

/** The sun's height above the horizon (degrees) at `date`, seen from `lat`, `lon`, and whether it is
 *  still climbing (morning). Low-precision solar position, well under a degree: enough for a sky. */
export function sunPosition(date: Date, lat: number, lon: number): { altitude: number; rising: boolean } {
  const n = date.getTime() / 86400000 + 2440587.5 - 2451545;
  const L = (280.46 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * RAD;
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const eps = (23.439 - 0.0000004 * n) * RAD;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24;
  const ha = (gmst * 15 + lon) * RAD - ra;
  const phi = lat * RAD;
  const altitude = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha)) / RAD;
  // West of the meridian (hour angle 0 to 180) the sun is going down.
  return { altitude, rising: Math.sin(ha) < 0 };
}

// The sun heights (degrees) where one sky gives way to the next, each over a band, as the real sky
// does: astronomical dawn at -18, the sun up at 0, the colour gone from the west by about -11; the
// afternoon sky warms from about 16 degrees down.
const NIGHT_TO_FAJR: [number, number] = [-18, -12];
const FAJR_TO_SUNRISE: [number, number] = [-6, 1];
const SUNRISE_TO_DAY: [number, number] = [4, 14];
const DAY_TO_SUNSET: [number, number] = [16, 3];
const SUNSET_TO_ISHA: [number, number] = [-2, -11];

// The fade moves in steps, so the sky redraws now and then rather than every second.
const STEPS = 120;

function across(from: ScenePeriod, to: ScenePeriod, alt: number, [a, b]: [number, number]): { period: ScenePeriod; blend: SkyBlend | null } | null {
  const k = (alt - a) / (b - a);
  if (k <= 0 || k >= 1) return null;
  const stepped = Math.round(k * STEPS) / STEPS;
  if (stepped <= 0) return { period: from, blend: null };
  const eased = stepped * stepped * (3 - 2 * stepped);
  return { period: from, blend: { to, k: eased, colorK: eased * colorLimit(from, to) } };
}

/**
 * The sky for this moment. `afterAsr` picks the afternoon sky over the midday one; `isha` is the night
 * that follows the evening twilight until `nightBlend` (Isha turning to night at midnight) takes over.
 */
export function skyStage(
  date: Date,
  lat: number,
  lon: number,
  { afterAsr, toAsr, nightBlend, beforeMidnight }: { afterAsr: boolean; toAsr: SkyBlend | null; nightBlend: SkyBlend | null; beforeMidnight: boolean },
): { period: ScenePeriod; blend: SkyBlend | null } {
  const { altitude: alt, rising } = sunPosition(date, lat, lon);
  if (rising) {
    if (alt < NIGHT_TO_FAJR[0]) return { period: 'night', blend: null };
    if (alt < NIGHT_TO_FAJR[1]) return across('night', 'fajr', alt, NIGHT_TO_FAJR) ?? { period: 'fajr', blend: null };
    if (alt < FAJR_TO_SUNRISE[0]) return { period: 'fajr', blend: null };
    if (alt < FAJR_TO_SUNRISE[1]) return across('fajr', 'sunrise', alt, FAJR_TO_SUNRISE) ?? { period: 'sunrise', blend: null };
    if (alt < SUNRISE_TO_DAY[0]) return { period: 'sunrise', blend: null };
    if (alt < SUNRISE_TO_DAY[1]) return across('sunrise', 'dhuhr', alt, SUNRISE_TO_DAY) ?? { period: 'dhuhr', blend: null };
    return { period: 'dhuhr', blend: null };
  }
  const day: ScenePeriod = afterAsr ? 'asr' : 'dhuhr';
  if (alt > DAY_TO_SUNSET[0]) return { period: day, blend: afterAsr ? null : toAsr };
  if (alt > DAY_TO_SUNSET[1]) return across(day, 'maghrib', alt, DAY_TO_SUNSET) ?? { period: 'maghrib', blend: null };
  if (alt > SUNSET_TO_ISHA[0]) return { period: 'maghrib', blend: null };
  if (alt > SUNSET_TO_ISHA[1]) return across('maghrib', 'isha', alt, SUNSET_TO_ISHA) ?? { period: 'isha', blend: null };
  // Dark: Isha's sky until midnight, then night.
  if (!beforeMidnight) return { period: 'night', blend: null };
  return { period: 'isha', blend: nightBlend };
}

/** Where a sun or moon sits in the open sky: `x` 0..1 across (facing the equator, east to west),
 *  `h` its height as a share of the highest it climbs today (below 0 under the horizon). */
export interface SkyLight {
  x: number;
  h: number;
  /** Where it really is: altitude and azimuth (from north, clockwise), in degrees. */
  alt?: number;
  az?: number;
}
export interface SkyLights {
  sun: SkyLight;
  moon: SkyLight;
}

function placeOf(ra: number, dec: number, date: Date, lat: number, lon: number): SkyLight {
  const n = date.getTime() / 86400000 + 2440587.5 - 2451545;
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24;
  const ha = (gmst * 15 + lon) * RAD - ra;
  const phi = lat * RAD;
  const sinAlt = Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha);
  const alt = Math.asin(sinAlt) / RAD;
  // Azimuth from north, clockwise.
  const az = (Math.atan2(-Math.sin(ha) * Math.cos(dec), Math.cos(phi) * Math.sin(dec) - Math.sin(phi) * Math.cos(dec) * Math.cos(ha)) / RAD + 360) % 360;
  // Facing south in the north (east on the left), north in the south (east on the right).
  const rel = lat >= 0 ? az - 180 : ((az + 180) % 360) - 180;
  const x = Math.min(1, Math.max(0, 0.5 + (lat >= 0 ? rel : -rel) / 240));
  const peak = Math.max(10, 90 - Math.abs(lat - dec / RAD));
  const step = (v: number) => Math.round(v * 400) / 400;
  return { x: step(x), h: step(alt / peak), alt: Math.round(alt), az: Math.round(az) };
}

/** The real sun and moon for this moment and place (low precision: about a degree, plenty for a drawing). */
export function skyLights(date: Date, lat: number, lon: number): SkyLights {
  const n = date.getTime() / 86400000 + 2440587.5 - 2451545;
  const eps = (23.439 - 0.0000004 * n) * RAD;
  const toEq = (lambda: number, beta: number) => {
    const ra = Math.atan2(Math.sin(lambda) * Math.cos(eps) - Math.tan(beta) * Math.sin(eps), Math.cos(lambda));
    const dec = Math.asin(Math.sin(beta) * Math.cos(eps) + Math.cos(beta) * Math.sin(eps) * Math.sin(lambda));
    return [ra, dec] as const;
  };
  // Sun
  const L = (280.46 + 0.9856474 * n) * RAD;
  const g = (357.528 + 0.9856003 * n) * RAD;
  const [sra, sdec] = toEq(L + (1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD, 0);
  // Moon
  const Lm = (218.316 + 13.176396 * n) * RAD;
  const Mm = (134.963 + 13.064993 * n) * RAD;
  const F = (93.272 + 13.22935 * n) * RAD;
  const [mra, mdec] = toEq(Lm + 6.289 * RAD * Math.sin(Mm), 5.128 * RAD * Math.sin(F));
  return { sun: placeOf(sra, sdec, date, lat, lon), moon: placeOf(mra, mdec, date, lat, lon) };
}
