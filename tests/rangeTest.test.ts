/**
 * The range test's opening words and skip: what a round gives never runs into the next ayah, a short
 * ayah is given whole, skip plays the passage word by word before it moves on, and every state a round
 * can be in has a way out.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { afterHearing, givenCount, givenWords, heardAll, heardYet, HINT, isShortAyah, roundPhase, roundStep, skipAction, type RoundEvent, type RoundPhase } from '../src/quran/rangeTest';
import { openingOf, passageOf, WHOLE_AYAH } from '../src/recitation/testSpans';
import type { SurahAudio } from '../src/recitation/surahAudio';

// Al-Buruj 3 to 5 as the mushaf prints them: 3 has two words, 4 three, 5 three; each with its end marker.
const word = (ayah: number, pos: number) => ({ surah: 85, ayah, pos, end: false });
const end = (ayah: number) => ({ surah: 85, ayah, pos: 0, end: true });
const BURUJ = [word(3, 1), word(3, 2), end(3), word(4, 1), word(4, 2), word(4, 3), end(4), word(5, 1), word(5, 2), word(5, 3), end(5)];

test('a short ayah is given whole, a longer one its opening', () => {
  assert.equal(givenCount(2), 2);
  assert.equal(givenCount(5), 5);
  assert.equal(givenCount(6), HINT);
  assert.equal(givenCount(40), HINT);
  assert.equal(givenCount(0), HINT);
  assert.ok(isShortAyah(5) && !isShortAyah(6) && !isShortAyah(0));
});

test('no word of the next ayah is given with a short one (Al-Buruj 3)', () => {
  // The old count ran three words on from the round's start, the third being 85:4's first.
  const given = givenWords(BURUJ, { surah: 85, ayah: 3 }, HINT);
  assert.deepEqual(
    BURUJ.filter((_, k) => given[k]).map((w) => `${w.ayah}:${w.pos}`),
    ['3:1', '3:2'],
  );
  // End markers are never counted as words.
  assert.ok(!given[2]);
});

test('the opening is given word by word in the lead-in', () => {
  const given = givenWords(BURUJ, { surah: 85, ayah: 3 }, 1);
  assert.deepEqual(given.filter(Boolean).length, 1);
});

// A recording's timings for three ayahs: 3 (two words), 4 (three), 5 (three).
const AUDIO: SurahAudio = {
  url: 'x',
  ayahs: [
    [0, 1000],
    [1000, 2000],
    [2000, 3000],
    [3000, 4500],
    [4500, 6000],
  ],
  words: [[0, 300, 600], [1000, 1500], [2000, 2500], [3000, 3500, 4000], [4500, 5000, 5500]],
} as SurahAudio;

test('the voice of the opening stops at its ayah\'s end, never into the next', () => {
  const span = openingOf(AUDIO, { surah: 85, ayah: 3 }, HINT);
  assert.ok(span);
  assert.deepEqual(span.words, [2000, 2500]);
  assert.ok(span.to <= 3000, `ends at ${span.to}, past 85:4's start`);
});

test('a longer ayah\'s opening stops before its next word', () => {
  const span = openingOf(AUDIO, { surah: 85, ayah: 4 }, 2);
  assert.ok(span);
  assert.deepEqual(span.words, [3000, 3500]);
  assert.ok(span.to < 4000);
});

test('a skipped passage is heard whole, each word named', () => {
  const span = passageOf(AUDIO, 3, 5);
  assert.ok(span);
  assert.equal(span.from, 2000);
  assert.equal(span.to, 6000);
  assert.equal(span.words.length, 8);
  assert.deepEqual(span.refs?.[2], { ayah: 4, word: 1 });
});

test('heard words show up to where the sheikh is, and every ayah before it', () => {
  const h = { from: 4, ayah: 4, word: 2 };
  assert.ok(heardYet({ ayah: 3, pos: 2 }, h));
  assert.ok(heardYet({ ayah: 4, pos: 2 }, h));
  assert.ok(!heardYet({ ayah: 4, pos: 3 }, h));
  assert.ok(!heardYet({ ayah: 5, pos: 1 }, h));
  assert.ok(!heardYet({ ayah: 4, pos: 1 }, { from: 4, ayah: 4, word: 0 }));
});

test('skip: nothing in the count, listen first, then on', () => {
  assert.equal(skipAction('counting', false), 'none');
  assert.equal(skipAction('counting', true), 'none');
  assert.equal(skipAction('listening', false), 'hear');
  assert.equal(skipAction('leading', false), 'hear');
  assert.equal(skipAction('hearing', false), 'next');
  assert.equal(skipAction('waiting', false), 'next');
  assert.equal(skipAction('showing', false), 'next');
  assert.equal(skipAction('listening', true), 'end');
  assert.equal(skipAction('loading', false), 'none');
});

test('a passage with no word timing has no words to follow, so it shows at once', () => {
  const untimed = { ...AUDIO, words: [[], [], [], [], []] } as SurahAudio;
  const span = passageOf(untimed, 3, 5);
  assert.ok(span);
  assert.equal(span.words.length, 0);
  assert.equal(span.from, 2000);
  assert.equal(span.to, 6000);
  // Shown all at once: every word of every ayah of it.
  const h = heardAll(3);
  for (const w of BURUJ) assert.ok(heardYet(w, h), `${w.ayah}:${w.pos} hidden`);
});

test('an ayah without word timing in a timed passage comes whole as it begins', () => {
  const gap = { ...AUDIO, words: [[0, 300, 600], [1000, 1500], [2000, 2500], [], [4500, 5000, 5500]] } as SurahAudio;
  const span = passageOf(gap, 3, 5);
  assert.ok(span);
  assert.deepEqual(span.refs?.[2], { ayah: 4, word: WHOLE_AYAH });
  assert.equal(span.words[2], 3000);
  assert.equal(span.words.length, 6);
  // Its words in order still: the sheikh's place never steps back.
  assert.ok(span.words.every((ms, i) => i === 0 || ms >= span.words[i - 1]));
  const at = span.refs![2];
  assert.ok(heardYet({ ayah: 4, pos: 3 }, { from: 3, ...at }));
  assert.ok(!heardYet({ ayah: 5, pos: 1 }, { from: 3, ...at }));
});

test('a skipped passage never moves on before the voice has finished', () => {
  assert.equal(afterHearing(true), 'pause');
  // Not heard (no recording, or it stopped): it waits for skip again, every word showing.
  assert.equal(afterHearing(false), 'wait');
  const failed = heardAll(4, true);
  assert.ok(failed.failed);
  assert.ok(heardYet({ ayah: 5, pos: 3 }, failed));
  assert.equal(heardAll(4).failed, undefined);
  // And while it waits (or plays), skip moves on.
  assert.equal(skipAction('waiting', false), 'next');
  assert.equal(skipAction('hearing', false), 'next');
});

const PHASES: RoundPhase[] = ['loading', 'counting', 'leading', 'listening', 'hearing', 'waiting', 'showing', 'stuck'];
const EVENTS: RoundEvent[] = ['skip', 'loaded', 'failedToLoad', 'retry', 'counted', 'ledIn', 'recited', 'heard', 'notHeard', 'rested'];

test('every state a round is in has a way on', () => {
  for (const muted of [false, true]) {
    for (const start of PHASES) {
      // From any phase, some run of events reaches the next round (closing aside, which always works).
      const seen = new Set<RoundPhase>();
      const queue: RoundPhase[] = [start];
      let out = false;
      while (queue.length && !out) {
        const p = queue.shift()!;
        if (seen.has(p)) continue;
        seen.add(p);
        for (const e of EVENTS) {
          const n = roundStep(p, e, muted);
          if (n === 'next') out = true;
          else if (!seen.has(n)) queue.push(n);
        }
      }
      assert.ok(out, `${start} (muted ${muted}) has no way on`);
    }
  }
});

test('skip twice always moves on, whatever the round is doing', () => {
  for (const muted of [false, true]) {
    for (const p of PHASES) {
      if (skipAction(p, muted) === 'none') continue;
      const once = roundStep(p, 'skip', muted);
      const twice = once === 'next' ? 'next' : roundStep(once, 'skip', muted);
      assert.equal(twice, 'next', `${p} (muted ${muted}): skip twice left it ${twice}`);
    }
  }
});

test('the voice failing never strands a skipped round', () => {
  // Heard: shown, then on after the pause. Not heard: every word shows, and skip moves on.
  assert.equal(roundStep('hearing', 'heard', false), 'showing');
  assert.equal(roundStep('showing', 'rested', false), 'next');
  assert.equal(roundStep('hearing', 'notHeard', false), 'waiting');
  assert.equal(roundStep('waiting', 'skip', false), 'next');
  // A round whose page can't be had: try again, or close.
  assert.equal(roundStep('loading', 'failedToLoad', false), 'stuck');
  assert.equal(roundStep('stuck', 'retry', false), 'loading');
});

test('no skip in the count: the count goes on to the lead-in', () => {
  assert.equal(roundStep('counting', 'skip', false), 'counting');
  assert.equal(roundStep('counting', 'counted', false), 'leading');
  assert.equal(roundStep('leading', 'ledIn', false), 'listening');
  assert.equal(roundStep('listening', 'recited', false), 'showing');
});

test('the phase read from the screen', () => {
  const base = { stuck: false, hasRound: true, counting: false, showing: false, hearing: false, failed: false, leading: false };
  assert.equal(roundPhase(base), 'listening');
  assert.equal(roundPhase({ ...base, counting: true }), 'counting');
  assert.equal(roundPhase({ ...base, leading: true }), 'leading');
  assert.equal(roundPhase({ ...base, hearing: true }), 'hearing');
  assert.equal(roundPhase({ ...base, hearing: true, failed: true }), 'waiting');
  // Heard to its end: shown, even with the hearing still held.
  assert.equal(roundPhase({ ...base, hearing: true, showing: true }), 'showing');
  assert.equal(roundPhase({ ...base, hasRound: false }), 'loading');
  assert.equal(roundPhase({ ...base, stuck: true, counting: true }), 'stuck');
});

test('an ayah without word timing is written in word by word, spread over its time', () => {
  const untimed = { ...AUDIO, words: [[], [], [], [], []] } as SurahAudio;
  // 85:3 two words, 4 three, 5 three, as the page prints them.
  const counts: Record<number, number> = { 3: 2, 4: 3, 5: 3 };
  const span = passageOf(untimed, 3, 5, (a) => counts[a] ?? 0);
  assert.ok(span);
  assert.equal(span.words.length, 8);
  assert.deepEqual(span.refs?.map((r) => `${r.ayah}:${r.word}`), ['3:1', '3:2', '4:1', '4:2', '4:3', '5:1', '5:2', '5:3']);
  // Each within its own ayah's time, in order.
  assert.equal(span.words[0], 2000);
  assert.equal(span.words[1], 2500);
  assert.equal(span.words[2], 3000);
  assert.ok(span.words[4] > 3500 && span.words[4] < 4500);
  assert.ok(span.words.every((ms, i) => i === 0 || ms >= span.words[i - 1]));
  // A timed ayah keeps its own timings beside them.
  const mixed = passageOf({ ...AUDIO, words: [[0, 300, 600], [1000, 1500], [2000, 2500], [], [4500, 5000, 5500]] } as SurahAudio, 3, 5, (a) => counts[a] ?? 0);
  assert.deepEqual(mixed?.words, [2000, 2500, 3000, 3500, 4000, 4500, 5000, 5500]);
});
