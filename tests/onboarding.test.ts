import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cardinalWord, compassSide, countdown, DEFAULT_INTERESTS, facingQibla, homeArc, isCompact, layoutOf, nextIndex, parseInterests, periodNow, prevIndex, rowsOf, STEPS, sunArc, toggleInterest, wrap180, type Flow, type Interest } from '../src/components/onboarding/logic.ts';

const at = (i: number) => STEPS[i];

const flow = (interests: Interest[], notificationsOn = false, recitation = true): Flow => ({ interests, notificationsOn, recitation });
const walk = (f: Flow) => {
  const seen = [STEPS[0]];
  for (let i = 0; STEPS[i] !== 'ready'; ) {
    i = nextIndex(i, f);
    seen.push(STEPS[i]);
  }
  return seen;
};

test('the sound step is shown only with notifications on, both ways', () => {
  const all: Interest[] = ['prayer', 'athan'];
  const athan = STEPS.indexOf('athan');
  assert.equal(at(nextIndex(athan, flow(all, true))), 'sound');
  assert.equal(at(nextIndex(athan, flow(all, false))), 'ready');
  const home = STEPS.indexOf('ready');
  assert.equal(at(prevIndex(home, flow(all, true))), 'sound');
  assert.equal(at(prevIndex(home, flow(all, false))), 'athan');
  assert.equal(nextIndex(home, flow(all, true)), home);
  assert.equal(prevIndex(0, flow(all, true)), 0);
});

test('the answers decide the steps, and the place is always asked', () => {
  assert.deepEqual(walk(flow(['prayer', 'athan'], true)), ['welcome', 'interests', 'qibla', 'asr', 'athan', 'sound', 'ready']);
  assert.deepEqual(walk(flow(['quran'])), ['welcome', 'interests', 'qibla', 'reciter', 'ready']);
  assert.deepEqual(walk(flow(['quran'], false, false)), ['welcome', 'interests', 'qibla', 'ready']);
  assert.deepEqual(walk(flow(['qibla', 'athan'])), ['welcome', 'interests', 'qibla', 'athan', 'ready']);
  assert.deepEqual(walk(flow(['prayer', 'athan', 'quran', 'qibla'], true)), ['welcome', 'interests', 'qibla', 'asr', 'athan', 'sound', 'reciter', 'ready']);
  assert.equal(at(prevIndex(STEPS.indexOf('reciter'), flow(['quran']))), 'qibla');
});

test('the compass only for finding the Qibla', () => {
  assert.equal(layoutOf('qibla', ['qibla']), 'instrument');
  assert.equal(layoutOf('qibla', ['prayer']), 'statement');
  assert.equal(layoutOf('interests', ['prayer']), 'choice');
  assert.equal(layoutOf('reciter', ['quran']), 'choice');
});

test('interests toggle in order, never down to none', () => {
  assert.deepEqual(toggleInterest(['athan'], 'prayer'), ['prayer', 'athan']);
  assert.deepEqual(toggleInterest(['prayer', 'athan'], 'prayer'), ['athan']);
  assert.deepEqual(toggleInterest(['quran'], 'quran'), ['quran']);
  assert.deepEqual(parseInterests(['qibla', 'nope', 'prayer']), ['prayer', 'qibla']);
  assert.deepEqual(parseInterests('junk'), DEFAULT_INTERESTS);
  assert.deepEqual(parseInterests([]), DEFAULT_INTERESTS);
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
