import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cardinalWord, compassSide, countdown, facingQibla, homeArc, isCompact, nextIndex, periodNow, prevIndex, progressOf, STEPS, sunArc, wrap180 } from '../src/components/onboarding/logic.ts';

const at = (i: number) => STEPS[i];

test('the sound step is shown only with notifications on, both ways', () => {
  const athan = STEPS.indexOf('athan');
  assert.equal(at(nextIndex(athan, true)), 'sound');
  assert.equal(at(nextIndex(athan, false)), 'ready');
  const home = STEPS.indexOf('ready');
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

test('the bar counts only the steps shown, with none on the welcome or the last screen', () => {
  const i = (s: string) => STEPS.indexOf(s as never);
  assert.equal(progressOf(i('welcome'), true), null);
  assert.equal(progressOf(i('ready'), true), null);
  assert.deepEqual(progressOf(i('qibla'), false), { step: 1, total: 3 });
  assert.deepEqual(progressOf(i('athan'), false), { step: 3, total: 3 });
  assert.deepEqual(progressOf(i('athan'), true), { step: 3, total: 4 });
  assert.deepEqual(progressOf(i('sound'), true), { step: 4, total: 4 });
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
});
