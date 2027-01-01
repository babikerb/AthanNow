/**
 * Skip in a range test: every word shows the moment it's tapped, whatever the voice does; a double tap
 * is one tap; the round moves on by itself after the voice, or after a time to read without it; and the
 * diagnostics log keeps its last 200 lines.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { revealDone, roundStep, skipAction, startReveal } from '../src/quran/rangeTest';
import { AFTER_VOICE_MS, afterSkip, createTapGuard, READ_MAX_MS, READ_MIN_MS, READ_WORD_MS, saidOf, shownWords, SKIP_REPEAT_MS } from '../src/recitation/skipFlow';
import { createDiagLog, DIAG_LINES } from '../src/recitation/diagLog';

const word = (ayah: number, pos: number) => ({ surah: 85, ayah, pos, end: false });
const end = (ayah: number) => ({ surah: 85, ayah, pos: 0, end: true });
const BURUJ = [word(3, 1), word(3, 2), end(3), word(4, 1), word(4, 2), word(4, 3), end(4), word(5, 1), word(5, 2), word(5, 3), end(5)];
const none = BURUJ.map(() => false);

test('skipped, every word shows at once, before any voice', () => {
  const given = BURUJ.map((_, k) => k < 2);
  const before = shownWords(BURUJ, { given, said: none, showing: false, skipped: false });
  // Before: the opening and the end markers only.
  assert.deepEqual(before.map((x, k) => (x ? k : -1)).filter((k) => k >= 0), [0, 1, 2, 6, 10]);
  // Skipped: all of it, with no progress from the voice at all.
  assert.ok(shownWords(BURUJ, { given, said: none, showing: false, skipped: true }).every(Boolean));
  // The reveal it starts from still knows what was there and what it adds.
  const r = startReveal(BURUJ, before);
  assert.equal(r.kept.size, 2);
  assert.equal(r.order.length, 6);
});

test('the words said, and a round over, show as they did', () => {
  const said = BURUJ.map((_, k) => k === 3);
  const s = shownWords(BURUJ, { given: none, said, showing: false, skipped: false });
  assert.ok(s[3] && !s[4] && s[2]);
  assert.ok(shownWords(BURUJ, { given: none, said: none, showing: true, skipped: false }).every(Boolean));
  assert.deepEqual(shownWords([], { given: [], said: [], showing: false, skipped: true }), []);
});

test('a double tap is one tap; a real second tap gets through', () => {
  let now = 1000;
  const ok = createTapGuard(SKIP_REPEAT_MS, () => now);
  assert.equal(ok(), true);
  now += 80;
  assert.equal(ok(), false, 'a double tap went through');
  now += SKIP_REPEAT_MS - 100;
  assert.equal(ok(), false);
  now += SKIP_REPEAT_MS;
  assert.equal(ok(), true, 'a second tap was lost');
  // A tap held back doesn't push the next one further away.
  now += 100;
  assert.equal(ok(), false);
  now += SKIP_REPEAT_MS - 100;
  assert.equal(ok(), true);
});

test('skip once reveals, skip again moves on: the guard never blocks the second', () => {
  assert.equal(skipAction('listening'), 'reveal');
  assert.equal(roundStep('listening', 'skip'), 'revealing');
  assert.equal(skipAction('revealing'), 'next');
  assert.equal(skipAction('leading'), 'reveal');
  assert.equal(skipAction('counting'), 'none');
});

test('after the voice the round moves on; without it, a time to read; stopped, nothing', () => {
  assert.equal(afterSkip('done', 30), AFTER_VOICE_MS);
  assert.equal(afterSkip('failed', 30), 30 * READ_WORD_MS);
  assert.equal(afterSkip('failed', 1), READ_MIN_MS);
  assert.equal(afterSkip('failed', 0), READ_MIN_MS);
  assert.equal(afterSkip('failed', 10_000), READ_MAX_MS);
  assert.equal(afterSkip('stopped', 30), null);
  // Nothing left to write in (it all showed): done, on after a moment.
  assert.ok(revealDone(startReveal(BURUJ, BURUJ.map(() => true))));
});

test("the clip player's endings read as the round's", () => {
  assert.equal(saidOf('done'), 'done');
  assert.equal(saidOf('stopped'), 'stopped');
  assert.equal(saidOf('failed'), 'failed');
  assert.equal(saidOf('timeout'), 'failed');
  assert.equal(saidOf('anything else'), 'failed');
});

test('the diagnostics log keeps its last lines, stamped, oldest first out', () => {
  const at = new Date(2027, 0, 1, 9, 5, 7, 42);
  const log = createDiagLog(3, () => at);
  let heard = 0;
  const off = log.subscribe(() => heard++);
  for (const l of ['a', 'b', 'c', 'd']) log.add(l);
  assert.deepEqual(log.lines(), ['09:05:07.042 b', '09:05:07.042 c', '09:05:07.042 d']);
  assert.equal(heard, 4);
  off();
  log.add('e');
  assert.equal(heard, 4, 'told after unsubscribing');
  assert.equal(log.text('head').split('\n')[0], 'head');
  log.clear();
  assert.deepEqual(log.lines(), []);
  assert.equal(DIAG_LINES, 200);
  const big = createDiagLog();
  for (let i = 0; i < 450; i++) big.add(String(i));
  assert.equal(big.lines().length, 200);
  assert.ok(big.lines()[0].endsWith(' 250'));
});
