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
  const { CELL_PAD, dateLine, DATE_HEADS, estimateTextWidth, GRID_LINE, HEAD_PAD, hijriLine, HIJRI_MARK_LABELS, layoutMonthTable, MIN_HEAD_SIZE, MIN_TIME_SIZE, TABLE_PRAYERS, WEEKDAY_SHORT, widestTimes } = await import('../src/utils/monthTable.ts');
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
  const months = [
    { name: 'a typical month', content: { times } },
    { name: 'a 24 hour month', content: { times: times.map(() => '00:00') } },
    { name: 'the widest it could hold', content: {} as { times?: string[] } },
  ];
  for (const { name, content } of months) {
    for (const scale of [1, 1.2]) {
      let last = 0;
      for (const width of [320, 375, 393, 430]) {
        const gutter = width <= 375 ? 8 : 12;
        // Body times and days, caption headers (semibold), the footnote weekday.
        const base = { value: 17 * scale, head: 12 * scale, small: 13 * scale, smallTracking: 0 };
        const g = layoutMonthTable(width, gutter, base, content);
        const at = `${name}, ${width} at ${scale}x`;
        // One factor for the whole table: times, headers and the date column step down together.
        assert.ok(g.fit > 0 && g.fit <= 1, at);
        assert.equal(g.value, base.value * g.fit, at);
        assert.ok(g.head <= base.head + 1e-9, at);
        assert.ok(g.head < g.value, at);
        assert.equal(g.small, Math.max(base.small * g.fit, Math.min(base.small, MIN_HEAD_SIZE)), at);
        // The prayers' full names, always.
        assert.deepEqual(g.labels, TABLE_PRAYERS.map((p) => p.label), at);
        // The Hijri day, weekday and date columns and the six times fill the line exactly, and never spill past it.
        const total = g.hijri + g.weekday + g.date + g.columns.reduce((a, b) => a + b, 0);
        assert.ok(Math.abs(total - (width - 2 * gutter)) < 0.01, `${at}: ${total}`);
        // Each column holds its widest content with the cell's air and its header whole, inside its grid lines.
        assert.equal(g.columns.length, TABLE_PRAYERS.length);
        const holds = (w: number, content: number, label: string, lines = 1) =>
          w + 1e-9 >= Math.max(content + 2 * CELL_PAD, estimateTextWidth(label, g.head, true) + 2 * HEAD_PAD) + lines * GRID_LINE;
        TABLE_PRAYERS.forEach((p, i) => {
          assert.ok(holds(g.columns[i], estimateTextWidth(content.times?.[i] ?? '00:00', g.value), g.labels[i]), `${at} ${p.id}`);
        });
        // The Hijri day ("30", with the table's left edge), every weekday, and the day of the month ("28").
        assert.ok(holds(g.hijri, estimateTextWidth('30', g.value), DATE_HEADS[0], 2), at);
        assert.ok(holds(g.weekday, Math.max(...WEEKDAY_SHORT.map((d) => estimateTextWidth(d, g.small, false, g.smallTracking))), DATE_HEADS[1]), at);
        assert.ok(holds(g.date, estimateTextWidth('28', g.value, true), DATE_HEADS[2]), at);
        // Wider screens never set the table smaller.
        assert.ok(g.value >= last - 1e-9, at);
        last = g.value;
      }
    }
  }
  // The targets, at the default text size in a typical 12 hour month, in the grid with each cell's air: at
  // least 14 points at 375 and 15 at 393, the three date columns beside them, full names.
  const typical = { value: 17, head: 12, small: 13, smallTracking: 0 };
  // Dhuhr's hour in two figures (11 or 12), the rest in one.
  const month = { times: ['0:00', '0:00', '00:00', '0:00', '0:00', '0:00'] };
  const at393 = layoutMonthTable(393, 12, typical, month);
  const at375 = layoutMonthTable(375, 8, typical, month);
  assert.ok(at393.value >= 15 - 1e-9, `393: ${at393.value}`);
  assert.ok(at375.value >= 14 - 1e-9, `375: ${at375.value}`);
  assert.ok(at375.value >= MIN_TIME_SIZE, `375: ${at375.value}`);
  assert.equal(at375.labels[1], 'Sunrise');
  // The headers give way first, keeping their full names, never below their floor on a real phone.
  assert.ok(at375.head >= MIN_HEAD_SIZE - 1e-9 && at375.head < typical.head, `375 head: ${at375.head}`);
  const at320 = layoutMonthTable(320, 8, typical, month);
  assert.equal(at320.labels[4], 'Maghrib');
  // 320 is narrower than any iPhone that runs the app (375 is the least): the times may dip.
  assert.ok(at320.value >= 10.5 - 1e-9, `320: ${at320.value}`);
  // A summer month with Isha past 10 too, and a 24 hour month, stay readable at 375.
  assert.ok(layoutMonthTable(375, 8, typical, months[0].content).value >= 13.5, '375 wide');
  assert.ok(layoutMonthTable(375, 8, typical, months[1].content).value >= 12.4, '375 24 hour');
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
