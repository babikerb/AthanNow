import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cardinalWord, compassSide, compassUnder, composeGroup, countdown, faceSide, facingQibla, galleryShape, homeArc, isCompact, layoutOf, nextIndex, notificationSamples, onboardingGrid, periodNow, prevIndex, rowsOf, rowSizes, fullName, nameLines, penAt, GREETING_WORD_BREAK, greetingSize, GREETING_EMS, statementTop, STEPS, stepGrid, sunArc, welcomeGrid, wordsClearOf, wrap180, type Flow } from '../src/components/onboarding/logic.ts';

const at = (i: number) => STEPS[i];

const flow = (notificationsOn = false, recitation = true): Flow => ({ notificationsOn, recitation });
const walk = (f: Flow) => {
  const seen = [STEPS[0]];
  for (let i = 0; STEPS[i] !== 'ready'; ) {
    i = nextIndex(i, f);
    seen.push(STEPS[i]);
  }
  return seen;
};

test('the reminders and the sound are shown only with notifications on, both ways', () => {
  const athan = STEPS.indexOf('athan');
  assert.equal(at(nextIndex(athan, flow(true, false))), 'reminders');
  assert.equal(at(nextIndex(STEPS.indexOf('reminders'), flow(true, false))), 'sound');
  assert.equal(at(nextIndex(athan, flow(false, false))), 'ready');
  assert.equal(at(prevIndex(STEPS.indexOf('sound'), flow(true, false))), 'reminders');
  const home = STEPS.indexOf('ready');
  assert.equal(at(prevIndex(home, flow(true, false))), 'sound');
  assert.equal(at(prevIndex(home, flow(false, false))), 'athan');
  assert.equal(nextIndex(home, flow(true, false)), home);
  assert.equal(prevIndex(0, flow(true, false)), 0);
});

test('every step is shown, but the reminders, the sound and the reciter', () => {
  assert.deepEqual(walk(flow(true)), ['welcome', 'qibla', 'asr', 'athan', 'reminders', 'sound', 'reciter', 'ready']);
  assert.deepEqual(walk(flow(false)), ['welcome', 'qibla', 'asr', 'athan', 'reciter', 'ready']);
  assert.deepEqual(walk(flow(false, false)), ['welcome', 'qibla', 'asr', 'athan', 'ready']);
  assert.equal(at(prevIndex(STEPS.indexOf('reciter'), flow(false))), 'athan');
});

test('the place always has the compass', () => {
  assert.equal(layoutOf('qibla'), 'instrument');
  // The welcome has its few lines on what's inside in the band, as a choice has its rows.
  assert.equal(layoutOf('welcome'), 'choice');
  assert.equal(layoutOf('reminders'), 'choice');
  assert.equal(layoutOf('reciter'), 'choice');
  // The last word is a statement too: Bismillah, then Begin.
  assert.equal(layoutOf('ready'), 'statement');
});

test('the sun runs from sunrise to maghrib', () => {
  const rise = new Date('2026-06-01T05:00:00Z');
  const set = new Date('2026-06-01T19:00:00Z');
  assert.equal(sunArc(rise, rise, set), 0);
  assert.equal(sunArc(new Date('2026-06-01T12:00:00Z'), rise, set), 0.5);
  assert.equal(sunArc(new Date('2026-06-01T23:00:00Z'), rise, set), 1);
  assert.equal(homeArc(new Date('2026-06-01T12:00:00Z'), rise, set), 0.5);
  // After sunset the moon's arc, part way to the next sunrise.
  const night = homeArc(new Date('2026-06-02T00:00:00Z'), rise, set);
  assert.ok(night > 0 && night < 1);
});

test('between midnight and Fajr it is night', () => {
  const now = new Date('2026-06-01T01:00:00Z');
  assert.equal(periodNow(now, 'isha', new Date('2026-06-01T21:00:00Z')), 'night');
  assert.equal(periodNow(now, 'fajr', new Date('2026-06-01T00:30:00Z')), 'fajr');
});

test('the countdown reads hours and minutes, never zero', () => {
  const now = new Date('2026-06-01T10:00:00Z');
  assert.equal(countdown(now, new Date('2026-06-01T16:12:00Z')), '6h 12m');
  assert.equal(countdown(now, new Date('2026-06-01T11:00:00Z')), '1h');
  assert.equal(countdown(now, new Date('2026-06-01T10:09:05Z')), '9m 05s');
  assert.equal(countdown(now, new Date('2026-06-01T10:00:10Z')), '10s');
  assert.equal(countdown(now, new Date('2026-06-01T10:00:00Z')), '1s');
});

test('bearings fold the short way round', () => {
  assert.equal(wrap180(0), 0);
  assert.equal(wrap180(190), -170);
  assert.equal(wrap180(-190), 170);
  assert.equal(wrap180(720 + 30), 30);
  assert.equal(wrap180(-3600 - 45), -45);
});

test('the Kaaba named by the nearest compass point', () => {
  assert.equal(cardinalWord(0), 'north');
  assert.equal(cardinalWord(118), 'south-east');
  assert.equal(cardinalWord(359), 'north');
  assert.equal(cardinalWord(-90), 'west');
  assert.equal(cardinalWord(58), 'north-east');
});

test('facing the Qibla holds on until twice the tolerance', () => {
  assert.equal(facingQibla(115, 118, 5, false), true);
  assert.equal(facingQibla(111, 118, 5, false), false);
  assert.equal(facingQibla(111, 118, 5, true), true);
  assert.equal(facingQibla(106, 118, 5, true), false);
  assert.equal(facingQibla(358, 2, 5, false), true);
});

test('compact on a short phone or with large text', () => {
  assert.equal(isCompact(852, 1), false);
  assert.equal(isCompact(667, 1), true);
  assert.equal(isCompact(852, 1.3), true);
});

test('the compass fits the width less its margins and its room', () => {
  assert.equal(compassSide(390, 48, 400), 294);
  assert.equal(compassSide(375, 48, 161.6), 161);
  assert.equal(compassSide(390, 48, -10), 0);
  // Sized for the dial, which fills only part of its square.
  assert.equal(compassSide(390, 20, 300, 0.75), 400);
});

test('a grid takes as many rows as it needs', () => {
  assert.equal(rowsOf(10, 5), 2);
  assert.equal(rowsOf(3, 2), 2);
  assert.equal(rowsOf(4, 2), 2);
  assert.equal(rowsOf(1, 0), 0);
});

test('the compass notch keeps well clear of the sun on every phone', () => {
  // Where the sky draws the Qibla step's sun (its lowest point) and the hills' top less a margin, as
  // the onboarding works them out: iPhone SE, a 6.1 inch phone and a Pro Max.
  const phones = [
    { width: 375, sunBottom: 248.2, floor: 464, gap: 32 },
    { width: 390, sunBottom: 317, floor: 604, gap: 64 },
    { width: 430, sunBottom: 332.9, floor: 683, gap: 64 },
  ];
  for (const p of phones) {
    const d = compassUnder({ bodyBottom: p.sunBottom, gap: p.gap, floor: p.floor, width: p.width, margin: 20, notchAt: 0.05, bottomAt: 0.92 });
    // The notch is drawn about 0.057 of the side down; the badge's lowest point about 0.907.
    assert.ok(d.top + d.side * 0.057 - p.sunBottom >= Math.max(24, p.gap), `notch clear on ${p.width}`);
    assert.ok(d.top + d.side * 0.907 <= p.floor, `dial above the hills on ${p.width}`);
    assert.ok(d.side >= 200 && d.side <= p.width);
  }
  // With room to spare it sits further down, never nearer the sun.
  const roomy = compassUnder({ bodyBottom: 100, gap: 64, floor: 1000, width: 390, margin: 20, notchAt: 0.05, bottomAt: 0.92 });
  assert.equal(roomy.side, 390);
  assert.ok(roomy.top + 390 * 0.05 > 164);
});

test('a choice sits a little above the middle, with the sun in the sky above it', () => {
  const g = composeGroup({ top: 100, bottom: 700, floor: 690, height: 300, split: 0.45, body: 60, gap: 16, skyFloor: 600 });
  // 300 spare: 135 above, 165 below.
  assert.equal(g.top, 235);
  assert.equal(700 - g.bottom, 165);
  assert.deepEqual(g.zone, { top: 100, bottom: 219 });
});

test('a statement has its middle 40% of the way down', () => {
  const g = composeGroup({ top: 100, bottom: 700, floor: 580, height: 100, centre: 0.4, body: 60, gap: 16, skyFloor: 600 });
  assert.equal((g.top + g.bottom) / 2, 340);
  // Never past its floor.
  const low = composeGroup({ top: 100, bottom: 700, floor: 300, height: 100, centre: 0.4, body: 60, gap: 16, skyFloor: 600 });
  assert.equal(low.bottom, 300);
});

test('no room above: the sun moves under the group, and only then does the group move down', () => {
  // Too little sky above (4 for a 60 body) but plenty under it.
  const under = composeGroup({ top: 100, bottom: 700, floor: 690, height: 400, split: 0.1, body: 60, gap: 16, skyFloor: 690 });
  assert.equal(under.top, 120);
  assert.deepEqual(under.zone, { top: 536, bottom: 690 });
  // Under it is too short too: the group moves down to open the sky above, never past the floor.
  const pushed = composeGroup({ top: 100, bottom: 700, floor: 690, height: 500, split: 0.45, body: 60, gap: 16, skyFloor: 650 });
  assert.equal(pushed.top, 176);
  assert.deepEqual(pushed.zone, { top: 100, bottom: 160 });
  // Or, given the top bar's band, the sky reaches up into it before the group moves.
  const band = composeGroup({ top: 100, bottom: 700, floor: 690, height: 500, split: 0.45, body: 60, gap: 16, skyFloor: 650, skyTop: 60 });
  assert.equal(band.top, 145);
  assert.deepEqual(band.zone, { top: 60, bottom: 129 });
  const tight = composeGroup({ top: 100, bottom: 700, floor: 620, height: 500, split: 0.45, body: 60, gap: 16, skyFloor: 600 });
  assert.equal(tight.bottom, 620);
  assert.equal(tight.top, 120);
});

test('ten reciters at four a row: three, four, three', () => {
  assert.deepEqual(rowSizes(10, 4), [3, 4, 3]);
  assert.deepEqual(rowSizes(10, 5), [5, 5]);
  assert.deepEqual(rowSizes(9, 4), [3, 3, 3]);
  assert.deepEqual(rowSizes(11, 4), [4, 4, 3]);
  assert.deepEqual(rowSizes(0, 4), []);
});

test('the faces fill their room, within their column and the bounds', () => {
  const face = (room: number, colW: number) => faceSide({ room, rows: 3, rowGap: 8, extra: 30, colW, inset: 8, min: 56, max: 88 });
  // A 6.1 inch phone: 323 points for three rows of 89 point columns.
  assert.equal(face(323, 89), 72);
  // An SE: the room is short, the faces stay as big as they were at five a row.
  assert.equal(face(215, 85), 56);
  // A Pro Max: as big as the column allows, up to the cap.
  assert.equal(face(500, 99), 88);
  assert.equal(face(500, 80), 72);
});

// Three phones: an SE, a 15 and a Pro Max (points, with their safe areas).
const PHONES = [
  { name: 'SE', w: 375, h: 667, top: 20, bottom: 0 },
  { name: '15', w: 393, h: 852, top: 59, bottom: 34 },
  { name: 'Pro Max', w: 440, h: 956, top: 62, bottom: 34 },
];
// Words as a 15 lays them out: two lines of headline and two of the line under it.
const WORDS = { welcome: 150, qibla: 152, asr: 88, athan: 152, sound: 128, reciter: 128, ready: 84 };

test('one grid: the headline and the band start at the same place on every step', () => {
  for (const p of PHONES) {
    const g = onboardingGrid({ width: p.w, height: p.h, insetTop: p.top, insetBottom: p.bottom, compact: p.h < 700, hillsH: Math.round(88 * (p.w / 390)), maghribClear: 100, words: WORDS });
    assert.equal(g.chromeH, p.top + 44, `${p.name}: the top bar`);
    assert.equal(g.bandTop, g.headTop + 152 + g.gap, `${p.name}: the band starts under the tallest words`);
    assert.ok(g.gap >= 20, `${p.name}: at least xl between the content and the hills or the actions`);
    assert.equal(g.floor, Math.min(g.hillsTop, g.buttonTop) - g.gap, `${p.name}: the content stops above the hills and the actions`);
    assert.equal(g.buttonTop, p.h - g.footerH);
    // The button at the safe area plus md (lg with no home indicator), the second action's slot over it.
    assert.equal(g.footerH, (p.bottom > 0 ? p.bottom + 12 : 16) + 50 + 44, `${p.name}: the actions`);
    // The hills run to the bottom edge: lifted only enough to show the near ridge, never the flat ground.
    assert.ok(g.groundLift > 0 && g.groundLift < 20, `${p.name}: the skyline's lift`);
    assert.equal(g.hillsTop, p.h - g.groundLift - Math.round(88 * (p.w / 390)));
    assert.ok(g.setAt >= p.h, `${p.name}: a body with no room goes below the edge`);
  }
});

test('content sits straight under its words, with the sun or moon in the open sky under it', () => {
  const o = { contentTop: 300, floor: 600, hardFloor: 700, bodyGap: 12, setAt: 900 };
  // Room for both: the content at its place, the body in the middle of the sky under it.
  const both = stepGrid({ ...o, content: 160, body: 68 });
  assert.equal(both.contentTop, 300);
  assert.equal(both.zone.top - (300 + 160 + 12), 600 - both.zone.bottom);
  assert.equal(both.zone.bottom - both.zone.top, 68);
  // No room for the body: set below the edge.
  const full = stepGrid({ ...o, content: 260, body: 68 });
  assert.equal(full.contentTop, 300);
  assert.deepEqual(full.zone, { top: 900, bottom: 968 });
  // No content: the whole room is open sky.
  assert.deepEqual(stepGrid({ ...o, content: 0, body: 68 }).zone, { top: 300, bottom: 600 });
  // No body of its own (the setting sun): the sky under the content.
  const dusk = stepGrid({ ...o, content: 160, body: 0 });
  assert.deepEqual(dusk.zone, { top: 472, bottom: 600 });
});

test('the last word sits in the middle of the sky, clear of the sun or moon', () => {
  const o = { top: 100, floor: 700, height: 80, gap: 20 };
  assert.equal(statementTop({ ...o, body: null }), 100 + 600 * 0.4 - 40);
  assert.equal(statementTop({ ...o, body: { top: 100, bottom: 160 } }), 100 + 600 * 0.4 - 40);
  assert.equal(statementTop({ ...o, body: { top: 280, bottom: 340 } }), 360);
  assert.equal(statementTop({ ...o, floor: 330, body: { top: 200, bottom: 260 } }), 250);
});

test('the greeting is written right to left, a breath between the words', () => {
  assert.equal(penAt(0), 1);
  assert.equal(penAt(1), 0);
  let last = 1;
  for (let i = 1; i <= 100; i++) {
    const p = penAt(i / 100);
    assert.ok(p <= last + 1e-9, 'never back');
    last = p;
  }
  // It rests at the gap for a while.
  const held = Array.from({ length: 101 }, (_, i) => penAt(i / 100)).filter((p) => Math.abs(p - GREETING_WORD_BREAK) < 1e-9).length;
  assert.ok(held >= 10);
  // Large, and inside the width.
  for (const w of [327, 345, 392]) {
    const size = greetingSize(w);
    assert.ok(size >= 60, `${w}: ${size}`);
    assert.ok(size * GREETING_EMS <= w, `${w}: fits`);
  }
});

test('the reciters take four or five to a row, whichever gives bigger faces that fit', () => {
  const at = (room: number) => galleryShape({ count: 10, width: 361, room, rowGap: 8, extra: 30, inset: 8, min: 56, max: 88 });
  const roomy = at(400);
  assert.equal(roomy.cols, 4);
  assert.deepEqual(roomy.rows, [3, 4, 3]);
  assert.ok(roomy.height <= 400);
  const short = at(230);
  assert.equal(short.cols, 5);
  assert.deepEqual(short.rows, [5, 5]);
  assert.ok(short.height <= 230);
});

test("the last words keep clear of Home's sun or moon", () => {
  assert.equal(wordsClearOf({ top: 120, height: 80, body: null, gap: 20, limit: 600 }), 120);
  assert.equal(wordsClearOf({ top: 120, height: 80, body: { top: 240, bottom: 280 }, gap: 20, limit: 600 }), 120);
  assert.equal(wordsClearOf({ top: 120, height: 80, body: { top: 150, bottom: 190 }, gap: 20, limit: 600 }), 210);
  assert.equal(wordsClearOf({ top: 120, height: 80, body: { top: 150, bottom: 190 }, gap: 20, limit: 250 }), 170);
});

test('the reciters\' columns keep a real gap between them', () => {
  const g = galleryShape({ count: 10, width: 345, room: 400, rowGap: 12, colGap: 8, extra: 48, inset: 8, min: 56, max: 88 });
  assert.equal(g.cols, 4);
  assert.equal(g.colW, Math.floor((345 - 3 * 8) / 4));
  assert.ok(g.cols * g.colW + (g.cols - 1) * 8 <= 345, 'the row fits inside the gutters');
});

test('a preview of every kind of notification, each at its real time', () => {
  const d = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 31, h, m));
  const prayers = [
    { label: 'Fajr', time: d(6, 25), arabic: 'الفجر' },
    { label: 'Dhuhr', time: d(12, 8) },
    { label: 'Asr', time: d(13, 45) },
    { label: 'Maghrib', time: d(16, 4) },
    { label: 'Isha', time: d(17, 37) },
  ];
  const clock = (x: Date) => `${x.getUTCHours()}:${String(x.getUTCMinutes()).padStart(2, '0')}`;
  const s = notificationSamples({ now: d(19), prayers, fajr: prayers[0].time, maghrib: prayers[3].time, minutesBefore: 0, ayah: 'With hardship comes ease.', clock });
  assert.deepEqual(s.map((x) => x.kind), ['athan', 'before', 'ayah', 'tahajjud']);
  // After Isha the next is Fajr (the first of the day), and the reminder is for the one after it.
  assert.equal(s[0].title, 'Fajr at 6:25');
  assert.equal(s[0].body, "It's time to pray Fajr");
  // Off, the reminder shows what turning it on gives: ten minutes.
  assert.equal(s[1].title, 'Dhuhr at 12:08');
  assert.equal(s[1].body, 'Dhuhr is in 10 mins');
  assert.equal(s[1].when, '11:58');
  assert.equal(s[2].when, '6:55');
  // The night from 16:04 to 06:25 the next day: its last third from 01:38.
  assert.equal(s[3].when, '1:38');
  assert.equal(s[3].body, 'Fajr at 6:25');
});

test('reciters go by their full names, in two lines that fit a column', () => {
  const list = [
    { id: 'mishary', name: 'Mishary Alafasy' }, { id: 'mahermuaiqly', name: 'Maher Al-Muaiqly' }, { id: 'sudais', name: 'Abdur-Rahman As-Sudais' },
    { id: 'saoodshuraym', name: 'Saud Ash-Shuraim' }, { id: 'dossary', name: 'Yasser Ad-Dossary' }, { id: 'shaatree', name: 'Abu Bakr Ash-Shatri' },
    { id: 'minshawi', name: 'Al-Minshawi' }, { id: 'husary', name: 'Mahmoud Al-Husary' }, { id: 'abdulbasit', name: 'Abdul Basit' }, { id: 'hanirifai', name: 'Hani Ar-Rifai' },
  ];
  const names = list.map(fullName);
  assert.equal(names[8], 'Abdul Basit Abdul Samad');
  assert.equal(names[6], 'Muhammad Al-Minshawi');
  assert.equal(nameLines('Abdul Basit Abdul Samad'), 'Abdul Basit\nAbdul Samad');
  assert.equal(nameLines('Abu Bakr Ash-Shatri'), 'Abu Bakr\nAsh-Shatri');
  // The footnote face is about 0.58 of its 13 point size a letter: every line fits the SE's column
  // (327 points in the gutters, three across with 12 between) less its padding, on two lines.
  const col = Math.floor((375 - 48 - 2 * 12) / 3) - 4;
  for (const n of names) {
    const lines = nameLines(n).split('\n');
    assert.ok(lines.length <= 2, `${n} takes two lines at most`);
    for (const l of lines) assert.ok(l.length * 13 * 0.58 <= col, `${l} fits`);
  }
});

test('the welcome sits its greeting a little under the middle, the moon over it', () => {
  const g = welcomeGrid({ headTop: 100, floor: 600, content: 200, gap: 20 });
  assert.equal(g.contentTop, 100 + 300 * 0.55);
  assert.deepEqual(g.zone, { top: 100, bottom: g.contentTop - 20 });
  // Taller than the room: at the top, and the moon's sky closes to nothing rather than going negative.
  const tall = welcomeGrid({ headTop: 100, floor: 250, content: 200, gap: 20 });
  assert.equal(tall.contentTop, 100);
  assert.equal(tall.zone.bottom, 100);
});

test('the reciters can be held to three a row, with real gaps', () => {
  const g = galleryShape({ count: 10, width: 345, room: 400, rowGap: 12, colGap: 12, extra: 48, inset: 8, min: 56, max: 88, cols: [3] });
  assert.equal(g.cols, 3);
  assert.deepEqual(g.rows, [2, 3, 3, 2]);
  assert.equal(g.colW, Math.floor((345 - 2 * 12) / 3));
  assert.ok(g.face <= g.colW - 8);
});

test('the App Store rating reads as the store writes it, and none without ratings', async () => {
  const { ratingCountLabel, storeRating } = await import('../src/components/onboarding/logic.ts');
  assert.equal(ratingCountLabel(1), '1 rating');
  assert.equal(ratingCountLabel(6), '6 ratings');
  assert.equal(ratingCountLabel(999), '999 ratings');
  assert.equal(ratingCountLabel(1000), '1K ratings');
  assert.equal(ratingCountLabel(1250), '1.2K ratings');
  assert.equal(ratingCountLabel(3_400_000), '3.4M ratings');
  assert.deepEqual(storeRating({ averageUserRating: 4.33333, userRatingCount: 6 }), { average: 4.3, averageLabel: '4.3', countLabel: '6 ratings' });
  assert.equal(storeRating({ averageUserRating: 0, userRatingCount: 0 }), null);
  assert.equal(storeRating({}), null);
  assert.equal(storeRating(null), null);
});
