import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cardinalWord, compassSide, compassUnder, countdown, facingQibla, homeArc, isCompact, layoutOf, nextIndex, periodNow, prevIndex, rowsOf, STEPS, sunArc, wrap180, type Flow } from '../src/components/onboarding/logic.ts';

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
