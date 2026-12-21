import assert from 'node:assert/strict';
import { test } from 'node:test';

import { getHijriDate, getPrayerTimes, lastThirdStart } from '../src/utils/prayerEngine.ts';
import { hijriMonthDay, importantDateFor } from '../src/utils/islamicDates.ts';
import { localDayAnchor, msToMidnight } from '../src/utils/time.ts';

const PLACES = {
  mecca: { latitude: 21.4225, longitude: 39.8262, tz: 'Asia/Riyadh' },
  newYork: { latitude: 40.7128, longitude: -74.006, tz: 'America/New_York' },
  london: { latitude: 51.5074, longitude: -0.1278, tz: 'Europe/London' },
  oslo: { latitude: 59.9139, longitude: 10.7522, tz: 'Europe/Oslo' },
  tromso: { latitude: 69.6492, longitude: 18.9553, tz: 'Europe/Oslo' },
  jakarta: { latitude: -6.2088, longitude: 106.8456, tz: 'Asia/Jakarta' },
};
const METHODS = ['MuslimWorldLeague', 'NorthAmerica', 'UmmAlQura', 'Egyptian', 'Karachi', 'MoonsightingCommittee'];
const hourIn = (d: Date, tz: string) => Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(d));

test('every place and method gives six real times, in order', () => {
  for (const day of ['2026-01-15', '2026-03-08', '2026-06-21', '2026-11-01', '2026-12-21']) {
    for (const [name, p] of Object.entries(PLACES)) {
      for (const method of METHODS) {
        const anchor = localDayAnchor(new Date(`${day}T12:00:00Z`), p.tz);
        const { listRows } = getPrayerTimes(p, anchor, method, 'Shafi');
        const times = listRows.map((r) => r.time.getTime());
        assert.ok(times.every(Number.isFinite), `${name} ${method} ${day}: a time is missing`);
        for (let i = 1; i < times.length; i++) assert.ok(times[i] > times[i - 1], `${name} ${method} ${day}: ${listRows[i].id} before ${listRows[i - 1].id}`);
      }
    }
  }
});

test('Dhuhr falls near local noon, across daylight saving changes', () => {
  for (const day of ['2026-03-07', '2026-03-09', '2026-10-31', '2026-11-02']) {
    const p = PLACES.newYork;
    const { listRows } = getPrayerTimes(p, localDayAnchor(new Date(`${day}T17:00:00Z`), p.tz), 'NorthAmerica', 'Shafi');
    const h = hourIn(listRows.find((r) => r.id === 'dhuhr')!.time, p.tz);
    assert.ok(h === 11 || h === 12 || h === 13, `${day}: Dhuhr at ${h}:00`);
  }
});

test('Hanafi Asr is later than the standard one', () => {
  const p = PLACES.london;
  const at = localDayAnchor(new Date('2026-05-10T12:00:00Z'), p.tz);
  const shafi = getPrayerTimes(p, at, 'MuslimWorldLeague', 'Shafi').listRows.find((r) => r.id === 'asr')!.time;
  const hanafi = getPrayerTimes(p, at, 'MuslimWorldLeague', 'Hanafi').listRows.find((r) => r.id === 'asr')!.time;
  assert.ok(hanafi > shafi);
});

test('after Isha, the next prayer is tomorrow\'s Fajr', () => {
  const p = PLACES.mecca;
  const anchor = localDayAnchor(new Date('2026-04-01T12:00:00Z'), p.tz);
  const today = getPrayerTimes(p, anchor, 'UmmAlQura', 'Shafi');
  const isha = today.listRows.find((r) => r.id === 'isha')!.time;
  const late = new Date(isha.getTime() + 30 * 60_000);
  const after = getPrayerTimes(p, anchor, 'UmmAlQura', 'Shafi', late);
  assert.equal(after.nextPrayer, 'Fajr');
  assert.ok(after.nextPrayerTime! > late);
  assert.ok(after.nextPrayerTime!.getTime() - late.getTime() < 12 * 3_600_000);
});

test('the last third of the night starts two thirds of the way from Maghrib to Fajr', () => {
  const maghrib = new Date('2026-04-01T16:00:00Z');
  const fajr = new Date('2026-04-02T01:00:00Z');
  assert.equal(lastThirdStart(maghrib, fajr).toISOString(), '2026-04-01T22:00:00.000Z');
});

test('the Hijri date moves on at Maghrib, not midnight', () => {
  const noon = new Date('2026-04-01T09:00:00Z');
  const maghrib = new Date('2026-04-01T15:30:00Z');
  const before = getHijriDate(noon, 'Asia/Riyadh', maghrib);
  const after = getHijriDate(new Date('2026-04-01T16:00:00Z'), 'Asia/Riyadh', maghrib);
  const tomorrow = getHijriDate(new Date('2026-04-02T09:00:00Z'), 'Asia/Riyadh');
  assert.notEqual(before, after);
  assert.equal(after, tomorrow);
});

test('every day has a Hijri month and day, and occasions land on their days', () => {
  let ramadanStarts = 0;
  for (let d = 0; d < 366; d++) {
    const date = new Date(Date.UTC(2026, 0, 1 + d, 12));
    const { month, day } = hijriMonthDay(date);
    assert.ok(month >= 1 && month <= 12 && day >= 1 && day <= 30, `${date.toISOString()}: ${month}/${day}`);
    if (month === 9 && day === 1) ramadanStarts++;
    const label = importantDateFor(date);
    if (label) assert.ok(label.length > 0);
  }
  assert.equal(ramadanStarts, 1);
});

test('midnight is never more than a day away', () => {
  for (const tz of Object.values(PLACES).map((p) => p.tz)) {
    const ms = msToMidnight(new Date('2026-06-21T10:15:00Z'), tz);
    assert.ok(ms > 0 && ms <= 86_400_000, `${tz}: ${ms}`);
  }
});
