import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cardinalWord, compassSide, compassUnder, composeColumn, countdown, faceSide, facingQibla, homeArc, isCompact, layoutOf, nextIndex, periodNow, prevIndex, rowsOf, rowSizes, STEPS, sunArc, wrap180, type Flow } from '../src/components/onboarding/logic.ts';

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

test('the sound step is shown only with notifications on, both ways', () => {
  const athan = STEPS.indexOf('athan');
  assert.equal(at(nextIndex(athan, flow(true, false))), 'sound');
  assert.equal(at(nextIndex(athan, flow(false, false))), 'ready');
  const home = STEPS.indexOf('ready');
  assert.equal(at(prevIndex(home, flow(true, false))), 'sound');
  assert.equal(at(prevIndex(home, flow(false, false))), 'athan');
  assert.equal(nextIndex(home, flow(true, false)), home);
  assert.equal(prevIndex(0, flow(true, false)), 0);
});

test('every step is shown, but the sound and the reciter', () => {
  assert.deepEqual(walk(flow(true)), ['welcome', 'qibla', 'asr', 'athan', 'sound', 'reciter', 'ready']);
  assert.deepEqual(walk(flow(false)), ['welcome', 'qibla', 'asr', 'athan', 'reciter', 'ready']);
  assert.deepEqual(walk(flow(false, false)), ['welcome', 'qibla', 'asr', 'athan', 'ready']);
  assert.equal(at(prevIndex(STEPS.indexOf('reciter'), flow(false))), 'athan');
});

test('the place always has the compass', () => {
  assert.equal(layoutOf('qibla'), 'instrument');
  assert.equal(layoutOf('welcome'), 'statement');
  assert.equal(layoutOf('reciter'), 'choice');
  // The last word is a statement too: Ready to go, then Bismillah.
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

const bottomOf = (c: { tops: number[]; heights: number[] }, i: number) => c.tops[i] + c.heights[i];

test('a step is one centred column: as much room above the words as under the last block', () => {
  const c = composeColumn({ top: 100, bottom: 600, floor: 700, gap: 16, blocks: [150, 60, 120], grow: 1 });
  const above = c.tops[0] - 100;
  const below = 600 - bottomOf(c, 2);
  assert.ok(Math.abs(above - below) < 1e-9);
  assert.ok(above > 0);
  // The sky takes the other half of the spare room, and the blocks keep their gaps.
  assert.ok(Math.abs(c.heights[1] - 60 - 2 * above) < 1e-9);
  assert.equal(c.tops[1], bottomOf(c, 0) + 16);
  assert.equal(c.tops[2], bottomOf(c, 1) + 16);
  assert.deepEqual([c.heights[0], c.heights[2]], [150, 120]);
});

test('a column too tall runs on toward the ground, then the sky gives way, never past the floor', () => {
  // 150 + 60 + 300 + 2 gaps = 542: past the bottom (400 of room), within the floor (600).
  const over = composeColumn({ top: 100, bottom: 500, floor: 700, gap: 16, blocks: [150, 60, 300], grow: 1 });
  assert.equal(over.tops[0], 100);
  assert.equal(bottomOf(over, 2), 642);
  assert.equal(over.heights[1], 60);
  // Past the floor too: the sky shrinks so the faces still end on it.
  const tight = composeColumn({ top: 100, bottom: 500, floor: 620, gap: 16, blocks: [150, 60, 300], grow: 1 });
  assert.equal(bottomOf(tight, 2), 620);
  assert.equal(tight.heights[1], 38);
});

test('a statement: the sky over the words, the words lifted off the hills by a quarter of the room', () => {
  const c = composeColumn({ top: 100, bottom: 600, floor: 600, gap: 16, blocks: [50, 150], grow: 0 });
  const free = 500 - 216;
  assert.equal(bottomOf(c, 1), 600 - free / 4);
  assert.equal(c.tops[0], 100 + free / 4);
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

// The reciters' step on each phone, worked out as Onboarding does at the default text size: the words
// at the head, the moon's sky, then 3, 4, 3 faces, all above the button's ground and the moon's sky
// never squeezed below the moon itself.
test('the reciters fit with the moon clear on an SE, a 6.1 inch phone and a Pro Max', () => {
  const phones = [
    { w: 375, h: 667, top: 20, bottom: 0, compact: true },
    { w: 390, h: 844, top: 47, bottom: 34, compact: false },
    { w: 430, h: 932, top: 59, bottom: 34, compact: false },
  ];
  for (const p of phones) {
    const s = p.w / 390;
    const words = p.compact ? 2 * 41 + 12 + 20 : 2 * 44 + 16 + 24;
    const footer = p.bottom + 16 + 48 + 2 + 44;
    const hills = Math.round(88 * s);
    const contentTop = p.top + 44 + (p.compact ? 8 : 20);
    const hillsTop = p.h - footer - hills;
    const ground = p.h - footer - 8;
    const moon = 15 * s;
    const sky = 2 * (moon + 8) + 16;
    const colW = Math.floor((p.w - 32) / 4);
    const rows = rowSizes(10, 4);
    const face = faceSide({ room: hillsTop + hills / 2 - contentTop - words - 32 - sky, rows: rows.length, rowGap: 8, extra: 30, colW, inset: 8, min: 56, max: 88 });
    const gallery = rows.length * (face + 30) + (rows.length - 1) * 8;
    const c = composeColumn({ top: contentTop, bottom: hillsTop - 16, floor: ground, gap: 16, blocks: [words, sky, gallery], grow: 1 });
    assert.ok(bottomOf(c, 2) <= ground + 1e-9, `${p.w}: the faces end above the ground`);
    assert.ok(c.heights[1] >= 2 * moon + 8, `${p.w}: the moon has its sky`);
    assert.ok(face >= 56 && face <= colW - 8, `${p.w}: faces sized ${face}`);
  }
});
