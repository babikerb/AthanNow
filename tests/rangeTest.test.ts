/**
 * The memorization quiz: the questions it asks, each question's steps (always a way on, whatever the
 * microphone or the voice do), the score, and the words written in with or without the sheikh.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  actions,
  bare,
  clockMoves,
  planQuiz,
  reshuffle,
  splitAyah,
  startQuestion,
  stepQuestion,
  tally,
  verdict,
  VOICE_GRACE_MS,
  VOICE_PAUSE_MS,
  written,
  type QEvent,
  type QState,
  type Question,
} from '../src/quran/rangeTest';
import { passageOf, WHOLE_AYAH } from '../src/recitation/testSpans';
import type { SurahAudio } from '../src/recitation/surahAudio';

// A made-up surah of 12 ayahs, each of distinct words.
const SURAH = 99;
const AYAHS = Array.from({ length: 12 }, (_, i) => ({ surah: SURAH, ayah: i + 1 }));
const WORDS = (a: { surah: number; ayah: number }) =>
  a.surah === SURAH && a.ayah >= 1 && a.ayah <= 12 ? Array.from({ length: 4 + (a.ayah % 3) }, (_, k) => `كلم${'ة'.repeat(1 + ((a.ayah * 7 + k) % 4))}${String.fromCharCode(0x0628 + a.ayah)}${String.fromCharCode(0x0628 + k)}`) : [];
const input = (over: Partial<Parameters<typeof planQuiz>[0]> = {}) => ({
  ayahs: AYAHS,
  picks: [AYAHS[2], AYAHS[7]],
  words: WORDS,
  versesOf: () => 12,
  count: 8,
  canRecite: true,
  seed: 42,
  ...over,
});

test('splitting an ayah leaves off its number and keeps a pause mark with its word', () => {
  assert.deepEqual(splitAyah('قُلْ هُوَ ٱللَّهُ أَحَدٌ\u00A0١'), ['قُلْ', 'هُوَ', 'ٱللَّهُ', 'أَحَدٌ']);
  assert.deepEqual(splitAyah('ذَٰلِكَ ٱلْكِتَٰبُ لَا رَيْبَ ۛ فِيهِ ٢'), ['ذَٰلِكَ', 'ٱلْكِتَٰبُ', 'لَا', 'رَيْبَ ۛ', 'فِيهِ']);
  assert.deepEqual(splitAyah(''), []);
  assert.equal(bare('رَيْبَ ۛ'), 'ريب');
});

test('a quiz mixes its kinds, the picks first, and every question can be answered', () => {
  const qs = planQuiz(input());
  assert.equal(qs.length, 8);
  const kinds = new Set(qs.map((q) => q.kind));
  assert.ok(kinds.has('recite') && kinds.has('next') && kinds.has('missing'), [...kinds].join());
  assert.deepEqual(qs[0].kind === 'missing' ? qs[0].ayah : qs[0].prompt, AYAHS[2]);
  for (const q of qs) {
    if (q.kind === 'recite') assert.equal(q.target.ayah, q.prompt.ayah + 1);
    if (q.kind === 'next') {
      assert.ok(q.options.length >= 3);
      assert.equal(q.options[q.answer].ayah, q.prompt.ayah + 1);
      assert.equal(new Set(q.options.map((o) => o.ayah)).size, q.options.length);
      assert.ok(!q.options.some((o) => o.ayah === q.prompt.ayah));
    }
    if (q.kind === 'missing') {
      assert.equal(q.options[q.answer], WORDS(q.ayah)[q.blank]);
      assert.equal(new Set(q.options.map(bare)).size, q.options.length);
      assert.ok(q.blank > 0);
    }
  }
});

test('the same seed makes the same quiz', () => {
  assert.deepEqual(planQuiz(input()), planQuiz(input()));
});

test('without the microphone nothing asks for reciting', () => {
  const qs = planQuiz(input({ canRecite: false }));
  assert.ok(qs.length > 0);
  assert.ok(qs.every((q) => q.kind !== 'recite'));
});

test('the last ayah of a range is never asked what comes after it', () => {
  const qs = planQuiz(input({ ayahs: AYAHS.slice(0, 4), picks: [AYAHS[3]], count: 6 }));
  for (const q of qs) if (q.kind !== 'missing') assert.ok(q.prompt.ayah < 4);
});

test('a range with no words has no quiz; a tiny one a short quiz', () => {
  assert.deepEqual(planQuiz(input({ words: () => [] })), []);
  const one = planQuiz(input({ ayahs: [AYAHS[0]], picks: [], count: 10 }));
  assert.ok(one.length <= 2);
});

test('reviewing asks the same question, its choices in a new order', () => {
  const q = planQuiz(input()).find((x) => x.kind === 'next') as Extract<Question, { kind: 'next' }>;
  const again = reshuffle(q, 7) as typeof q;
  assert.deepEqual(again.options[again.answer], q.options[q.answer]);
  assert.deepEqual([...again.options].sort((a, b) => a.ayah - b.ayah), [...q.options].sort((a, b) => a.ayah - b.ayah));
});

const RECITE: Question = { kind: 'recite', prompt: AYAHS[0], target: AYAHS[1] };
const NEXT: Question = { kind: 'next', prompt: AYAHS[0], options: [AYAHS[5], AYAHS[1], AYAHS[8]], answer: 1 };
const run = (q: Question, s: QState, ...events: QEvent[]) => events.reduce((x, e) => stepQuestion(q, x, e), s);

test('a choice: right, wrong, or shown, and then only on', () => {
  const s = startQuestion(NEXT, false);
  assert.deepEqual(actions(NEXT, s), ['choose', 'show']);
  assert.deepEqual(run(NEXT, s, { type: 'choose', index: 1, correct: true }).step, { kind: 'answered', outcome: 'right', chosen: 1 });
  const wrong = run(NEXT, s, { type: 'choose', index: 0, correct: false });
  assert.deepEqual(wrong.step, { kind: 'answered', outcome: 'wrong', chosen: 0 });
  // Answered: a second tap changes nothing.
  assert.deepEqual(run(NEXT, wrong, { type: 'choose', index: 1, correct: true }), wrong);
  assert.deepEqual(actions(NEXT, wrong), ['next']);
  assert.deepEqual(run(NEXT, s, { type: 'show' }).step, { kind: 'answered', outcome: 'shown' });
});

test('reciting: listened to the end, clean or with a slip', () => {
  const s = run(RECITE, startQuestion(RECITE, false), { type: 'listening' });
  assert.equal(s.step.kind, 'listening');
  assert.deepEqual(run(RECITE, s, { type: 'heard', slips: 0 }).step, { kind: 'answered', outcome: 'right' });
  assert.deepEqual(run(RECITE, s, { type: 'heard', slips: 2 }).step, { kind: 'answered', outcome: 'wrong' });
  assert.equal(run(RECITE, s, { type: 'hint' }, { type: 'hint' }).hints, 2);
});

test('"Show me" writes the ayah in, and it always comes to an end', () => {
  // Before the microphone has started, while it listens, or with none: Show me is always there.
  for (const s of [startQuestion(RECITE, false), run(RECITE, startQuestion(RECITE, false), { type: 'listening' }), startQuestion(RECITE, true)]) {
    assert.ok(actions(RECITE, s).includes('show'));
    const shown = run(RECITE, s, { type: 'show' });
    assert.equal(shown.step.kind, 'revealing');
    // While it's written in, Continue finishes it at once.
    assert.deepEqual(actions(RECITE, shown), ['finish']);
    const done = run(RECITE, shown, { type: 'revealed' });
    assert.ok(done.step.kind === 'answered' || done.step.kind === 'checking');
    // The microphone's news after it changes nothing.
    assert.deepEqual(run(RECITE, shown, { type: 'heard', slips: 0 }, { type: 'listening' }, { type: 'micFailed' }).step, shown.step);
  }
});

test('the microphone failing or never starting turns the question into a self check', () => {
  for (const s of [startQuestion(RECITE, false), run(RECITE, startQuestion(RECITE, false), { type: 'listening' })]) {
    const off = run(RECITE, s, { type: 'micFailed' });
    assert.ok(off.self);
    assert.equal(off.step.kind, 'asking');
    assert.deepEqual(actions(RECITE, off), ['hint', 'show']);
    // A late "listening" doesn't take it back.
    assert.equal(run(RECITE, off, { type: 'listening' }).step.kind, 'asking');
    const checking = run(RECITE, off, { type: 'hint' }, { type: 'show' }, { type: 'revealed' });
    assert.equal(checking.step.kind, 'checking');
    assert.equal(checking.hints, 1);
    assert.deepEqual(actions(RECITE, checking), ['grade']);
    assert.deepEqual(run(RECITE, checking, { type: 'grade', had: true }).step, { kind: 'answered', outcome: 'right' });
    assert.deepEqual(run(RECITE, checking, { type: 'grade', had: false }).step, { kind: 'answered', outcome: 'wrong' });
  }
});

test('from every step there is a way on, and it reaches an answer', () => {
  // Every reachable step, by any events in any order: an action is always offered, and following the
  // forward ones (show, finish, grade) always ends answered within a few taps.
  const events: QEvent[] = [
    { type: 'listening' },
    { type: 'micFailed' },
    { type: 'heard', slips: 1 },
    { type: 'hint' },
    { type: 'show' },
    { type: 'revealed' },
    { type: 'grade', had: true },
    { type: 'choose', index: 0, correct: false },
  ];
  for (const q of [RECITE, NEXT]) {
    for (const self of [false, true]) {
      const seen: QState[] = [startQuestion(q, self)];
      for (let n = 0; n < seen.length && n < 200; n++) {
        for (const e of events) {
          const next = stepQuestion(q, seen[n], e);
          if (!seen.some((x) => JSON.stringify(x) === JSON.stringify(next))) seen.push(next);
        }
      }
      for (const s of seen) {
        assert.ok(actions(q, s).length > 0, JSON.stringify(s));
        let x = s;
        for (let k = 0; k < 4 && x.step.kind !== 'answered'; k++) {
          const a = actions(q, x);
          x = stepQuestion(q, x, a.includes('grade') ? { type: 'grade', had: false } : a.includes('finish') ? { type: 'revealed' } : { type: 'show' });
        }
        assert.equal(x.step.kind, 'answered', JSON.stringify(s));
      }
    }
  }
});

test('the score: right first time, the best run, and the ones to review', () => {
  const t = tally(['right', 'right', 'wrong', 'right', 'right', 'right', 'shown']);
  assert.equal(t.right, 5);
  assert.equal(t.best, 3);
  assert.equal(t.streak, 0);
  assert.deepEqual(t.missed, [2, 6]);
  assert.equal(verdict(10, 10), 'Every one, masha Allah');
  assert.equal(verdict(8, 10), 'Well remembered');
  assert.equal(verdict(5, 10), 'Getting there');
  assert.equal(verdict(2, 10), 'Worth another go');
});

test('the words are written in with the sheikh, and never held up by his voice', () => {
  // Muted: at once, a word a tick.
  assert.ok(clockMoves({ now: 0, lastVoiceAt: null, muted: true }));
  // Waiting for the voice to start, then going on without it.
  assert.ok(!clockMoves({ now: VOICE_GRACE_MS - 1, lastVoiceAt: null, muted: false }));
  assert.ok(clockMoves({ now: VOICE_GRACE_MS, lastVoiceAt: null, muted: false }));
  // The voice moving them on; a pause in it waited out, then on.
  assert.ok(!clockMoves({ now: 5000, lastVoiceAt: 4000, muted: false }));
  assert.ok(clockMoves({ now: 4000 + VOICE_PAUSE_MS, lastVoiceAt: 4000, muted: false }));
  // As far as either has got, never past the ayah.
  assert.equal(written(6, 2, 4), 4);
  assert.equal(written(6, 5, 1), 5);
  assert.equal(written(6, Number.MAX_SAFE_INTEGER, 0), 6);
});

// A recording's timings for five ayahs.
const AUDIO = {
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

test('an ayah heard is named word by word as the sheikh says it', () => {
  const span = passageOf(AUDIO, 4, 4);
  assert.ok(span);
  assert.equal(span.from, 3000);
  assert.equal(span.to, 4500);
  assert.deepEqual(span.refs, [{ ayah: 4, word: 1 }, { ayah: 4, word: 2 }, { ayah: 4, word: 3 }]);
});

test('an ayah without word timing has no words to follow (the clock writes them in)', () => {
  const untimed = { ...AUDIO, words: [[], [], [], [], []] } as SurahAudio;
  const span = passageOf(untimed, 4, 4);
  assert.ok(span);
  assert.equal(span.words.length, 0);
  const gap = { ...AUDIO, words: [[0, 300, 600], [1000, 1500], [2000, 2500], [], [4500, 5000, 5500]] } as SurahAudio;
  assert.deepEqual(passageOf(gap, 3, 5)?.refs?.[2], { ayah: 4, word: WHOLE_AYAH });
});
