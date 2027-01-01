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

test('the table fits 320 to 430 points wide, times at one shared size the headers never drive', async () => {
  const { estimateTextWidth, HIJRI_MARK_LABELS, layoutMonthTable, MIN_TIME_SIZE, TABLE_PRAYERS, WEEKDAY_SHORT, widestTimes } = await import('../src/utils/monthTable.ts');
  // Every month's first is short ("Ram 1", "Rab II 1"), so the column stays narrow.
  for (const l of HIJRI_MARK_LABELS) assert.ok(l.length <= 8, l);
  // The widest time per column, figures as zeros: a 12 hour month where Dhuhr and Isha reach two digits.
  const times = widestTimes([
    ['6:22', '7:58', '12:09', '2:01', '4:12', '5:51'],
    ['5:02', '6:40', '11:58', '3:11', '7:30', '10:05'],
  ]);
  assert.deepEqual(times, ['0:00', '0:00', '00:00', '0:00', '0:00', '00:00']);
  const months = [
    { name: 'a typical month', content: { times, hijri: ['Sha 1', '29', '30'] } },
    { name: 'a Rabi II month', content: { times, hijri: ['Rab II 1', '29', '30'] } },
    { name: 'the widest it could hold', content: {} },
  ];
  for (const { name, content } of months) {
    for (const scale of [1, 1.2]) {
      let last = 0;
      for (const width of [320, 375, 393, 430]) {
        const gutter = width <= 375 ? 16 : 20;
        // Subheadline times, caption headers, caption2 weekday and Hijri day.
        const base = { value: 15 * scale, head: 12 * scale, small: 11 * scale, smallTracking: 0.2 * scale };
        const g = layoutMonthTable(width, gutter, base, content);
        const at = `${name}, ${width} at ${scale}x`;
        // One factor for the whole table: times, headers and lead columns step down together.
        assert.ok(g.fit > 0 && g.fit <= 1, at);
        assert.equal(g.value, base.value * g.fit, at);
        assert.equal(g.head, base.head * g.fit, at);
        assert.ok(g.head < g.value, at);
        assert.equal(g.small, base.small * g.fit, at);
        // Short names only once the times would drop below the floor with the full ones.
        if (g.short) assert.deepEqual(g.labels, TABLE_PRAYERS.map((p) => p.short), at);
        else assert.ok(g.value >= MIN_TIME_SIZE - 1e-9, `${at}: ${g.value}`);
        // The columns fill the row exactly, and never spill past it.
        const total = g.date + g.hijri + g.columns.reduce((a, b) => a + b, 0);
        assert.ok(Math.abs(total - (width - 2 * gutter)) < 0.01, `${at}: ${total}`);
        // Each time column holds its widest time and its header, at their shared sizes.
        assert.equal(g.columns.length, TABLE_PRAYERS.length);
        TABLE_PRAYERS.forEach((p, i) => {
          assert.ok(g.columns[i] >= estimateTextWidth(content.times?.[i] ?? '00:00', g.value), `${at} ${p.id} time`);
          assert.ok(g.columns[i] >= estimateTextWidth(g.labels[i], g.head), `${at} ${g.labels[i]}`);
        });
        // The date column holds "28" and the widest weekday; the Hijri column the month's labels.
        const weekday = Math.max(...WEEKDAY_SHORT.map((d) => estimateTextWidth(d, g.small, true, g.smallTracking)));
        assert.ok(g.date >= g.number + g.dateGap + weekday && g.number >= estimateTextWidth('28', g.value, true), at);
        for (const l of content.hijri ?? HIJRI_MARK_LABELS) assert.ok(g.hijri >= estimateTextWidth(l, g.small, true, g.smallTracking), `${at} ${l}`);
        assert.ok(g.hijri >= estimateTextWidth('Hijri', g.head), at);
        // Wider screens never set the table smaller.
        assert.ok(g.value >= last - 1e-9, at);
        last = g.value;
      }
    }
  }
  // The targets, at the default text size in a typical month: 15 points at 393 and 14 at 375, full names.
  const typical = { value: 15, head: 12, small: 11, smallTracking: 0.2 };
  const at393 = layoutMonthTable(393, 20, typical, months[0].content);
  const at375 = layoutMonthTable(375, 16, typical, months[0].content);
  assert.ok(at393.value >= 15 - 1e-9 && !at393.short, `393: ${at393.value}`);
  assert.ok(at375.value >= 14 - 1e-9 && !at375.short, `375: ${at375.value}`);
  assert.equal(at375.labels[1], 'Sunrise');
  // At 320 the short names come in before the times drop under the floor.
  const at320 = layoutMonthTable(320, 16, typical, months[0].content);
  assert.ok(at320.short && at320.value >= MIN_TIME_SIZE - 1e-9, `320: ${at320.value}`);
});
