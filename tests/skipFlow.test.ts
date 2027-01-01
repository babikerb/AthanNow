/**
 * The range test's voice and log: the clip player's endings read as the round's, and the diagnostics
 * log keeps its last 200 lines.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { saidOf } from '../src/recitation/skipFlow';
import { createDiagLog, DIAG_LINES } from '../src/recitation/diagLog';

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
