import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildMonthTable } from '../src/utils/monthTable.ts';

const london = { latitude: 51.5074, longitude: -0.1278 };

test('the month table has a row per day, marks the Hijri month start and finds today', () => {
  // January 2027: Shaban 1448 begins within it (Umm al-Qura).
  const today = new Date(2027, 0, 13, 12);
  const now = Date.UTC(2027, 0, 13, 0, 1); // just after midnight in London
  const table = buildMonthTable({ coords: london, year: 2027, month: 0, calcMethod: 'MuslimWorldLeague', asrMadhab: 'Shafi', today, now });

  assert.equal(table.rows.length, 31);
  assert.equal(table.todayIndex, 12);
  assert.ok(table.rows[12].isToday);
  assert.ok(table.rows[11].isPast && !table.rows[13].isPast);
  // Just after midnight, the next prayer is Fajr.
  assert.equal(table.rows[12].nextId, 'fajr');

  const starts = table.rows.filter((r) => r.hijriMonthStart);
  assert.equal(starts.length, 1);
  assert.equal(starts[0].hijriLabel, `Sha 1`);
  assert.equal(starts[0].hijriDay, 1);
  assert.deepEqual(table.hijriMonths.map((m) => m.name), ['Rajab', 'Shaban']);
  assert.equal(table.hijriEnglish, 'Rajab and Shaban 1448');
  assert.ok(!('hijriArabic' in table));
  // Fridays read as Fri, never as a special label.
  assert.equal(table.rows[0].weekday, 'Fri');
  assert.equal(table.rows[0].weekdayIndex, 5);
  assert.equal(table.rows[2].weekdayIndex, 0);
  for (const r of table.rows) assert.equal(Object.values(r.times).filter(Boolean).length, 6);
});

test('another month has no today, and February has its own length', () => {
  const table = buildMonthTable({ coords: london, year: 2027, month: 1, calcMethod: 'MuslimWorldLeague', asrMadhab: 'Shafi', today: new Date(2027, 0, 13, 12) });
  assert.equal(table.rows.length, 28);
  assert.equal(table.todayIndex, -1);
  assert.ok(table.rows.every((r) => r.isPast === false && r.nextId === undefined));
});

test('the Hijri column and the date column fit what they hold at 375 points', async () => {
  const { estimateTextWidth, HIJRI_MARK_LABELS, WEEKDAY_SHORT } = await import('../src/utils/monthTable.ts');
  // Every month's first is short ("Ram 1", "Rab II 1"), so the column stays narrow.
  for (const l of HIJRI_MARK_LABELS) assert.ok(l.length <= 8, l);
  const hijri = Math.max(...HIJRI_MARK_LABELS.map((l) => estimateTextWidth(l, 11, true, 0.2))) + 4;
  const date = estimateTextWidth('28', 13, true) + 4 + Math.max(...WEEKDAY_SHORT.map((d) => estimateTextWidth(d, 11, true, 0.2))) + 4;
  // What's left for each of the six times at 375 wide (16 point gutters) still holds "12:09".
  const column = (375 - 32 - hijri - date) / 6;
  assert.ok(column >= estimateTextWidth('12:09', 13), `column ${column}`);
});
