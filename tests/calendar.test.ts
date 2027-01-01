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
  const { dateLine, DATE_HEADS, estimateTextWidth, HEAD_COLUMN_PAD, hijriLine, HIJRI_MARK, HIJRI_MARK_LABELS, layoutMonthTable, MIN_TIME_SIZE, TABLE_COLUMN_PAD, TABLE_PRAYERS, WEEKDAY_SHORT, widestTimes } = await import('../src/utils/monthTable.ts');
  const { HIJRI_MONTHS } = await import('../src/utils/hijri.ts');
  // Every month's short form is short ("Ram 1", "Rab II 1"), so the Hijri line can always stay narrow.
  for (const l of HIJRI_MARK_LABELS) assert.ok(l.length <= 8, l);
  assert.equal(dateLine('Fri', 23), 'Fri 23');
  assert.equal(hijriLine('Rajab', 23), 'Rajab 23');
  // The widest time per column, figures as zeros: a 12 hour month where Dhuhr and Isha reach two digits.
  const times = widestTimes([
    ['6:22', '7:58', '12:09', '2:01', '4:12', '5:51'],
    ['5:02', '6:40', '11:58', '3:11', '7:30', '10:05'],
  ]);
  assert.deepEqual(times, ['0:00', '0:00', '00:00', '0:00', '0:00', '00:00']);
  const lines = (months: number[]) => ({
    hijriLines: months.flatMap((m) => [1, 29, 30].map((d) => hijriLine(HIJRI_MONTHS[m], d))),
    hijriShortLines: months.flatMap((m) => [1, 29, 30].map((d) => hijriLine(HIJRI_MARK[m], d))),
  });
  const months = [
    { name: 'a typical month', content: { times, ...lines([6, 7]) } },
    { name: 'a Rabi II month', content: { times, ...lines([3, 4]) } },
    { name: 'the widest it could hold', content: {} as { times?: string[]; hijriLines?: string[]; hijriShortLines?: string[] } },
  ];
  const anyLines = lines(HIJRI_MONTHS.map((_, i) => i));
  for (const { name, content } of months) {
    for (const scale of [1, 1.2]) {
      let last = 0;
      for (const width of [320, 375, 393, 430]) {
        const gutter = width <= 375 ? 16 : 20;
        // Body times and date numbers, caption headers, caption2 weekday and Hijri date.
        const base = { value: 17 * scale, head: 12 * scale, small: 11 * scale, smallTracking: 0.2 * scale };
        const g = layoutMonthTable(width, gutter, base, content);
        const at = `${name}, ${width} at ${scale}x`;
        // One factor for the whole table: times, headers and the date column step down together.
        assert.ok(g.fit > 0 && g.fit <= 1, at);
        assert.equal(g.value, base.value * g.fit, at);
        assert.ok(g.head <= base.head * g.fit + 1e-9, at);
        assert.ok(g.head < g.value, at);
        assert.equal(g.small, base.small * g.fit, at);
        // The prayers' full names, always.
        assert.deepEqual(g.labels, TABLE_PRAYERS.map((p) => p.label), at);
        // The date and Hijri columns and the six times fill the line exactly, and never spill past it.
        const total = g.date + g.hijri + g.columns.reduce((a, b) => a + b, 0);
        assert.ok(Math.abs(total - (width - 2 * gutter)) < 0.01, `${at}: ${total}`);
        // Each time column holds its widest time with the times' air; the centred headers never meet.
        assert.equal(g.columns.length, TABLE_PRAYERS.length);
        const heads = g.labels.map((l) => estimateTextWidth(l, g.head));
        TABLE_PRAYERS.forEach((p, i) => {
          assert.ok(g.columns[i] >= estimateTextWidth(content.times?.[i] ?? '00:00', g.value) + TABLE_COLUMN_PAD, `${at} ${p.id} time`);
          if (i < TABLE_PRAYERS.length - 1) assert.ok((g.columns[i] + g.columns[i + 1]) / 2 >= (heads[i] + heads[i + 1]) / 2 + HEAD_COLUMN_PAD - 1e-9, `${at} ${g.labels[i]}`);
        });
        assert.ok(g.columns[0] >= heads[0] && g.columns[g.columns.length - 1] >= heads[heads.length - 1], at);
        // The date's cell holds every weekday beside "28", the Hijri column the month's widest, always short.
        assert.equal(g.hijriFull, false, at);
        assert.ok(g.number >= estimateTextWidth('28', g.value, true), at);
        for (const d of WEEKDAY_SHORT) assert.ok(g.weekday >= estimateTextWidth(d, g.small, false, g.smallTracking), `${at} ${d}`);
        assert.ok(g.date >= g.weekday + g.number && g.date >= estimateTextWidth(DATE_HEADS[0], g.head), at);
        const hijri = content.hijriShortLines ?? anyLines.hijriShortLines;
        for (const l of hijri) assert.ok(g.hijri >= estimateTextWidth(l, g.small, false, g.smallTracking), `${at} ${l}`);
        assert.ok(g.hijri >= estimateTextWidth('Hijri', g.head), at);
        // Wider screens never set the table smaller.
        assert.ok(g.value >= last - 1e-9, at);
        last = g.value;
      }
    }
  }
  // The targets, at the default text size in a typical month, with clear air between the times: at least
  // 14.5 points at 375 and 15 at 393, the date and Hijri columns beside them, full names.
  const typical = { value: 17, head: 12, small: 11, smallTracking: 0.2 };
  const at393 = layoutMonthTable(393, 20, typical, months[0].content);
  const at375 = layoutMonthTable(375, 16, typical, months[0].content);
  assert.ok(at393.value >= 15 - 1e-9, `393: ${at393.value}`);
  assert.ok(at375.value >= 14.5 - 1e-9, `375: ${at375.value}`);
  assert.ok(at375.value >= MIN_TIME_SIZE, `375: ${at375.value}`);
  assert.equal(at375.labels[1], 'Sunrise');
  // At 320 the headers give way first, keeping their full names, so the times stay up.
  const at320 = layoutMonthTable(320, 16, typical, months[0].content);
  assert.equal(at320.labels[4], 'Maghrib');
  assert.ok(at320.head < at375.head, `320 head: ${at320.head}`);
  // 320 is narrower than any iPhone that runs the app (375 is the least): the times may dip a little.
  assert.ok(at320.value >= 11.5 - 1e-9, `320: ${at320.value}`);
});

test('each row carries its date, the weekday then the day, and its Hijri date with the month', () => {
  const table = buildMonthTable({ coords: london, year: 2027, month: 0, calcMethod: 'MuslimWorldLeague', asrMadhab: 'Shafi', today: new Date(2027, 0, 13, 12) });
  for (const r of table.rows) {
    assert.equal(r.dateLine, `${r.weekday} ${r.day}`);
    assert.equal(r.hijriLine, `${r.hijriMonth} ${r.hijriDay}`);
  }
  const start = table.rows.find((r) => r.hijriMonthStart)!;
  assert.equal(start.hijriLine, 'Shaban 1');
  assert.equal(start.hijriLineShort, 'Sha 1');
});
