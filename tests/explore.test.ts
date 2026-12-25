import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Card, Topic } from '../src/explore/cards.ts';
import { EMPTY_PROFILE, learn, pick, reward, score, seasonTopics } from '../src/explore/rank.ts';
import { ramadanStatus } from '../src/utils/islamicDates.ts';

const NOW = Date.UTC(2026, 11, 25, 12);
const video = (id: number, by: string, topics: Topic[]): Card => ({
  kind: 'video',
  id: `v:${id}`,
  by,
  topics,
  video: { id, title: `Clip ${id}`, by, url: '', image: null, topics },
});
const hadith = (id: number, topics: Topic[]): Card => ({ kind: 'hadith', id: `h:${id}`, by: 'hadith', topics, hadithId: String(id) });
// A fixed sequence, so picks with noise come out the same every run.
const seq = (...xs: number[]) => {
  let i = 0;
  return () => xs[i++ % xs.length];
};

test('a quick skip counts against a card, watching it through and again for it', () => {
  assert.ok(reward({ ms: 900, fraction: 0.05, replays: 0, saved: false }) < 0);
  const through = reward({ ms: 40000, fraction: 1, replays: 0, saved: false });
  assert.ok(through > 0);
  assert.ok(reward({ ms: 80000, fraction: 1, replays: 1, saved: false }) > through);
  assert.ok(reward({ ms: 40000, fraction: 1, replays: 0, saved: true }) > through);
});

test('what is watched through is learned: its topic and speaker rank higher after', () => {
  const a = video(1, 'Sheikh A', ['patience']);
  const b = video(2, 'Sheikh B', ['akhirah']);
  let p = EMPTY_PROFILE;
  for (let i = 0; i < 4; i++) {
    p = learn(p, a, { ms: 40000, fraction: 1, replays: 1, saved: false }, NOW - 30 * 86_400_000);
    p = learn(p, b, { ms: 500, fraction: 0.02, replays: 0, saved: false }, NOW - 30 * 86_400_000);
  }
  // Two cards not seen yet, one like each.
  const likeA = video(3, 'Sheikh A', ['patience']);
  const likeB = video(4, 'Sheikh B', ['akhirah']);
  assert.ok(score(likeA, p, NOW, []) > score(likeB, p, NOW, []));
});

test('a card just seen is held back', () => {
  const a = video(1, 'Sheikh A', ['faith']);
  const p = learn(EMPTY_PROFILE, a, { ms: 40000, fraction: 1, replays: 0, saved: false }, NOW - 3600_000);
  assert.ok(score(a, p, NOW, []) < score(video(5, 'Sheikh A', ['faith']), p, NOW, []));
});

test('a seasonal card shows only in its season', () => {
  const r = video(1, 'Sheikh A', ['ramadan']);
  assert.equal(score(r, EMPTY_PROFILE, NOW, []), -Infinity);
  const fits = seasonTopics({ night: false, friday: false, ramadan: true, hajj: false, muharram: false });
  assert.ok(Number.isFinite(score(r, EMPTY_PROFILE, NOW, fits)));
});

test('the feed never has one speaker twice running', () => {
  const pool: Card[] = [];
  for (let i = 0; i < 12; i++) pool.push(video(i, i < 8 ? 'Sheikh A' : `Sheikh ${i}`, ['faith']));
  for (let i = 0; i < 6; i++) pool.push(hadith(100 + i, ['character']));
  const out = pick(pool, EMPTY_PROFILE, NOW, [], 12, [], seq(0.3, 0.7, 0.1, 0.9, 0.5));
  assert.equal(out.length, 12);
  assert.equal(new Set(out.map((c) => c.id)).size, 12);
  for (let i = 1; i < out.length; i++) assert.notEqual(out[i].by, out[i - 1].by, `${out[i - 1].id} then ${out[i].id}`);
});

test('Ramadan: counted down, begins at Maghrib, then counted through', () => {
  const tz = 'Asia/Riyadh';
  // 1 Ramadan 1448 (Umm al-Qura) is Monday 8 February 2027: its first night is the 7th from Maghrib.
  const before = ramadanStatus(new Date('2027-01-20T09:00:00Z'), tz);
  assert.deepEqual(before, { phase: 'before', days: 19, within: 60 });
  assert.equal(ramadanStatus(new Date('2026-11-01T09:00:00Z'), tz), null);
  const maghrib = new Date('2027-02-07T15:00:00Z');
  assert.deepEqual(ramadanStatus(new Date('2027-02-07T09:00:00Z'), tz, maghrib), { phase: 'tonight' });
  const first = ramadanStatus(new Date('2027-02-07T16:00:00Z'), tz, maghrib);
  assert.equal(first?.phase, 'during');
  assert.equal(first && first.phase === 'during' && first.day, 1);
  const mid = ramadanStatus(new Date('2027-02-22T09:00:00Z'), tz);
  assert.equal(mid && mid.phase === 'during' && mid.day, 15);
});
