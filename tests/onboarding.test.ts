import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cardinalWord, countdown, facingQibla, homeArc, isCompact, nextIndex, periodNow, prevIndex, STEPS, sunArc, wrap180, zoneHeight } from '../src/components/onboarding/logic.ts';

const at = (i: number) => STEPS[i];

test('the sound step is shown only with notifications on, both ways', () => {
  const athan = STEPS.indexOf('athan');
  assert.equal(at(nextIndex(athan, true)), 'sound');
  assert.equal(at(nextIndex(athan, false)), 'home');
  const home = STEPS.indexOf('home');
  assert.equal(at(prevIndex(home, true)), 'sound');
  assert.equal(at(prevIndex(home, false)), 'athan');
  assert.equal(nextIndex(home, true), home);
  assert.equal(prevIndex(0, true), 0);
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
  assert.equal(countdown(now, new Date('2026-06-01T10:00:10Z')), '1m');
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

test('the open sky is one height for the whole flow, smaller on a short phone', () => {
  const sizes = { short: 112, min: 128, max: 192 };
  assert.equal(zoneHeight(852, 502, sizes), 181);
  assert.equal(zoneHeight(932, 700, sizes), 192);
  assert.equal(zoneHeight(800, 200, sizes), 128);
  assert.equal(zoneHeight(667, 394, sizes), 112);
});

test('compact on a short phone, with large text, or once the words overflowed', () => {
  assert.equal(isCompact(852, 1, false), false);
  assert.equal(isCompact(667, 1, false), true);
  assert.equal(isCompact(852, 1.3, false), true);
  assert.equal(isCompact(852, 1, true), true);
});
