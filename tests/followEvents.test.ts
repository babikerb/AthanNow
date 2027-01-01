/**
 * The follower's event plumbing: hearings handled one at a time and in order, a backlog never built
 * up, progress set only when something shows differently, and a silent loop noticed.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { nextProgress, sameProgress, serialHandler, slipCount, timeout, watchdog, type Progress } from '../src/recitation/follow/followEvents';
import type { Status } from '../src/recitation/follow/tracker';

const base = (): Progress => ({ status: ['ok', 'ok', 'todo', 'todo'] as Status[], cursor: 2, lead: 2, at: 1, begun: 0, letters: new Map(), vowels: new Map() });
const tick = () => new Promise((r) => setTimeout(r, 0));

test('progress that says nothing new is the same object, so nothing redraws', () => {
  const a = nextProgress(null, base());
  const b = nextProgress(a, base());
  assert.equal(b, a);
});

test('a word reached, a mark, or a haraka makes new progress', () => {
  const a = nextProgress(null, base());
  assert.notEqual(nextProgress(a, { ...base(), at: 2 }), a);
  assert.notEqual(nextProgress(a, { ...base(), status: ['ok', 'missed', 'todo', 'todo'] }), a);
  assert.notEqual(nextProgress(a, { ...base(), vowels: new Map([[1, 'x']]) }), a);
  assert.equal(sameProgress(null, base()), false);
});

test('new progress is a copy: the tracker changing its arrays later never changes what shows', () => {
  const live = base();
  const shown = nextProgress(null, live);
  live.status[2] = 'ok';
  live.vowels!.set(3, 'y');
  assert.equal(shown.status[2], 'todo');
  assert.equal(shown.vowels!.size, 0);
  assert.equal(sameProgress(shown, live), false);
});

test('slips count once for marks next to each other', () => {
  assert.equal(slipCount(['ok', 'missed', 'missed', 'ok', 'wrong', 'ok'] as Status[]), 2);
  assert.equal(slipCount(['ok', 'ok'] as Status[]), 0);
  assert.equal(slipCount(['wrong', 'missed'] as Status[]), 1);
});

test('hearings are handled one at a time, in order', async () => {
  const seen: number[] = [];
  let inside = 0;
  let most = 0;
  const h = serialHandler<number>(async (n) => {
    inside++;
    most = Math.max(most, inside);
    await tick();
    seen.push(n);
    inside--;
  });
  h.push(1);
  h.push(2);
  h.push(3);
  await h.idle();
  assert.deepEqual(seen, [1, 2, 3]);
  assert.equal(most, 1);
});

test('a burst past the backlog drops the oldest, never piles up', async () => {
  const seen: number[] = [];
  const h = serialHandler<number>(async (n) => {
    await tick();
    seen.push(n);
  }, 2);
  for (let n = 1; n <= 10; n++) h.push(n);
  await h.idle();
  // The first was already being handled; of the rest only the last two waited.
  assert.deepEqual(seen, [1, 9, 10]);
});

test('nothing is handled after close, and a failing hearing never stops the next', async () => {
  const seen: number[] = [];
  const h = serialHandler<number>(async (n) => {
    if (n === 1) throw new Error('bad hearing');
    seen.push(n);
  });
  h.push(1);
  h.push(2);
  await h.idle();
  assert.deepEqual(seen, [2]);
  h.close();
  h.push(3);
  await h.idle();
  assert.deepEqual(seen, [2]);
  assert.equal(h.closed, true);
});

test('a wait that never settles gives its fallback', async () => {
  const never = new Promise<string>(() => {});
  assert.equal(await timeout(never, 10, 'gave up'), 'gave up');
  assert.equal(await timeout(Promise.reject(new Error('no')), 10, 'failed'), 'failed');
  assert.equal(await timeout(Promise.resolve('said'), 10, 'gave up'), 'said');
});

test('the watchdog barks once after silence, and never while petted or stopped', async () => {
  let now = 0;
  let barks = 0;
  const dog = watchdog(100, () => barks++, () => now, 5);
  now = 50;
  dog.pet();
  now = 120;
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(barks, 0);
  now = 200;
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(barks, 1);
  now = 400;
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(barks, 1);

  let quiet = 0;
  const off = watchdog(100, () => quiet++, () => now, 5);
  off.stop();
  now = 1000;
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(quiet, 0);
});
