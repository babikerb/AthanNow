/**
 * The range test: what a round gives never runs into the next ayah, a short ayah is given whole, the
 * sheikh's spans stop where they should, the voice and the microphone never overlap, a round is scored
 * from what was heard, and every step of the test always has a way on.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { actionsOf, givenCount, givenWords, HINT, INITIAL, isFinished, isShortAyah, resultLabel, scoreRound, SKIPPED, testStep, type Heard, type TestEvent, type TestState } from '../src/quran/rangeTest';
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

test('a passage with no word timing has no words to follow, so it shows at once', () => {
  const untimed = { ...AUDIO, words: [[], [], [], [], []] } as SurahAudio;
  const span = passageOf(untimed, 3, 5);
  assert.ok(span);
  assert.equal(span.words.length, 0);
  assert.equal(span.from, 2000);
  assert.equal(span.to, 6000);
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
});

const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8');

test('the voice and the microphone never overlap, and nothing changes the audio session from JS', () => {
  const session = read('src/components/quran/RangeTestSession.tsx');
  const voice = read('src/recitation/testVoice.ts');
  // No player or audio mode of the session's own, and no reader player for "Listen".
  for (const banned of ['expo-audio', 'createAudioPlayer', 'useAudioPlayer', 'setAudioModeAsync', 'playSurah(']) {
    assert.ok(!session.includes(banned), `the session uses ${banned}`);
  }
  // The voice: native (playClip), no expo-audio at all, never the audio mode; the microphone paused as
  // it starts (its feed is shut natively while the clip plays).
  for (const banned of ['expo-audio', 'createAudioPlayer', 'setAudioModeAsync(', '.play()']) {
    assert.ok(!voice.includes(banned), `the voice uses ${banned}`);
  }
  assert.ok(voice.includes('playClip(id, audio.url'), 'the voice plays natively');
  assert.ok(voice.indexOf('quiet()') > 0 && voice.indexOf('quiet()') < voice.indexOf('playClip(id'), 'plays before the microphone is paused');
  assert.ok(session.includes('quiet: () => followNow.current.stop()'));
  // The session held natively for the whole test, let go of as it closes.
  assert.ok(session.includes('holdAudioSession(true)') && session.includes('holdAudioSession(false)'));
  // The voice paused before the microphone starts.
  const begin = session.indexOf('followNow.current.begin(');
  const effect = session.lastIndexOf('useEffect(', begin);
  assert.ok(begin > 0 && session.lastIndexOf('voice.stop();', begin) > effect, 'the microphone starts with the voice playing');
  // Never while the sheikh recites: the listening waits for him to end.
  assert.ok(session.lastIndexOf('playing != null) return', begin) > effect, 'the microphone listens while the sheikh recites');
});

test('the test screen has no glass buttons, timers or locks', () => {
  const session = read('src/components/quran/RangeTestSession.tsx');
  for (const banned of ['GlassButton', 'setInterval(', 'going.current', 'createTapGuard']) {
    assert.ok(!session.includes(banned), `the session uses ${banned}`);
  }
  // The one timer: the cap on loading a round's words, never a wait before a tap is answered.
  assert.equal(session.split('setTimeout(').length - 1, 1, 'a timer of its own');
  assert.equal(session.split('wait(').length - 1, 1, 'waits on something besides loading');
});

// What the microphone heard of a passage's words, in order.
const heardOf = (...h: Heard[]) => h.map((heard, k) => ({ surah: 85, ayah: 4 + Math.floor(k / 3), pos: (k % 3) + 1, heard }));

test('a round is scored from what was heard', () => {
  const clean = scoreRound(heardOf('ok', 'ok', 'unsure', 'ok'));
  assert.equal(clean.result.kind, 'clean');
  assert.equal(resultLabel(clean.result), 'Clean');
  assert.ok(clean.marked.every((m) => !m));

  const slips = scoreRound(heardOf('ok', 'missed', 'missed', 'ok', 'wrong', 'ok'));
  assert.equal(slips.result.kind, 'wrong');
  assert.equal(slips.result.missed, 2);
  assert.equal(slips.result.wrong, 1);
  // Words next to each other are one slip; where it first slipped, the word.
  assert.equal(slips.result.slips, 2);
  assert.deepEqual(slips.result.at, { surah: 85, ayah: 4, word: 2 });
  assert.equal(resultLabel(slips.result), '2 missed, 1 wrong');
  assert.deepEqual(slips.marked, [false, true, true, false, true, false]);
});

test('revealed part way, the words never reached count as missed; nothing heard, not recited', () => {
  const part = scoreRound(heardOf('ok', 'ok', 'todo', 'todo'));
  assert.equal(part.result.kind, 'missed');
  assert.equal(resultLabel(part.result), '2 missed');
  assert.equal(part.result.slips, 1);
  assert.deepEqual(part.marked, [false, false, true, true]);
  // A word not yet settled before one heard isn't counted past.
  assert.equal(scoreRound(heardOf('todo', 'ok')).result.kind, 'clean');

  const none = scoreRound(heardOf('todo', 'todo', 'todo'));
  assert.deepEqual(none.result, SKIPPED);
  assert.equal(resultLabel(none.result), 'Skipped');
  assert.ok(none.marked.every((m) => !m));
  assert.deepEqual(scoreRound([]).result, SKIPPED);
});

const CLEAN = { kind: 'clean', slips: 0, missed: 0, wrong: 0 } as const;

test('a round: its page comes, it is revealed, then next', () => {
  let s = testStep(INITIAL, { type: 'start', total: 2 });
  assert.equal(s.phase, 'loading');
  assert.deepEqual(actionsOf(s), { reveal: false, skip: true, next: false });
  s = testStep(s, { type: 'loaded', id: s.id, round: 0 });
  assert.equal(s.phase, 'reciting');
  assert.deepEqual(actionsOf(s), { reveal: true, skip: true, next: false });
  // Next before the reveal does nothing.
  assert.equal(testStep(s, { type: 'next', result: CLEAN }), s);
  s = testStep(s, { type: 'reveal' });
  assert.equal(s.phase, 'revealed');
  assert.deepEqual(actionsOf(s), { reveal: false, skip: false, next: true });
  // Skip and reveal again do nothing once revealed.
  assert.equal(testStep(s, { type: 'skip' }), s);
  assert.equal(testStep(s, { type: 'reveal' }), s);
  s = testStep(s, { type: 'next', result: CLEAN });
  assert.equal(s.round, 1);
  assert.equal(s.phase, 'loading');
  assert.deepEqual(s.results, [CLEAN]);
  // Skipped at once, the last round: the results.
  s = testStep(s, { type: 'skip' });
  assert.ok(isFinished(s));
  assert.deepEqual(s.results, [CLEAN, SKIPPED]);
  assert.deepEqual(actionsOf(s), { reveal: false, skip: false, next: false });
  assert.equal(testStep(s, { type: 'skip' }), s);
});

test('a late page for an earlier round or test is ignored', () => {
  const s = testStep(INITIAL, { type: 'start', total: 3 });
  assert.equal(testStep(s, { type: 'loaded', id: s.id, round: 1 }), s);
  assert.equal(testStep(s, { type: 'loaded', id: s.id - 1, round: 0 }), s);
  // A new test (Retry missed rounds) starts afresh, its own id.
  const again = testStep(testStep(s, { type: 'skip' }), { type: 'start', total: 1 });
  assert.equal(again.id, s.id + 1);
  assert.equal(again.round, 0);
  assert.deepEqual(again.results, []);
});

test('whatever is tapped, in any order, a round can always move on and the test always ends', () => {
  const events: TestEvent[] = [{ type: 'reveal' }, { type: 'next', result: CLEAN }, { type: 'skip' }];
  // Every state reached by any three taps from a round just loaded, each still has a tap that moves on.
  const start = (): TestState => {
    const s = testStep(INITIAL, { type: 'start', total: 4 });
    return testStep(s, { type: 'loaded', id: s.id, round: 0 });
  };
  const walk = (s: TestState, depth: number) => {
    if (!isFinished(s)) {
      const a = actionsOf(s);
      assert.ok(a.skip || a.next, `stuck at round ${s.round}, ${s.phase}`);
      // The tap offered does move on.
      const on = testStep(s, a.next ? { type: 'next', result: CLEAN } : { type: 'skip' });
      assert.equal(on.round, s.round + 1);
    }
    if (depth) for (const e of events) walk(testStep(s, e), depth - 1);
  };
  walk(start(), 3);
  // Skip, tapped again and again, ends the test.
  let s = start();
  for (let k = 0; k < 4; k++) s = testStep(s, { type: 'skip' });
  assert.ok(isFinished(s));
  assert.equal(s.results.length, 4);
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
