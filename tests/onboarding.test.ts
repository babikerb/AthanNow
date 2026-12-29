import assert from 'node:assert/strict';
import { test } from 'node:test';

import { countdown, curvePoints, dashedPath, homeArc, nextIndex, periodNow, prevIndex, STEPS, sunArc } from '../src/components/onboarding/logic.ts';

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

test('the dashed line draws as far as it has got', () => {
  const pts = curvePoints({ x: 0, y: 100 }, { x: 100, y: 0 }, { x: 200, y: 100 });
  assert.equal(dashedPath(pts, 4, 6, 0), '');
  const half = dashedPath(pts, 4, 6, 0.5).split('M').length;
  const full = dashedPath(pts, 4, 6, 1).split('M').length;
  assert.ok(full > half && half > 2);
});
