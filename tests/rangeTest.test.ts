/**
 * The range test's opening words and skip: what a round gives never runs into the next ayah, a short
 * ayah is given whole and word by word, skip writes the rest of the round in with the sheikh (or by
 * itself) before it moves on, the voice and the microphone never overlap, a stalled voice falls back
 * to the silent reveal, the eye shows one word a tap, and every state a round can be in has a way out.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterVoice, givenCount, givenWords, HINT, isShortAyah, revealDone, revealed, revealTo, roundPhase, roundStep, skipAction, startReveal, stepOpening, stepReveal, VOICE_WATCHDOG_MS, type RoundEvent, type RoundPhase } from '../src/quran/rangeTest';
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

test('skip: nothing in the count, the rest written in first, then on', () => {
  assert.equal(skipAction('counting'), 'none');
  assert.equal(skipAction('loading'), 'none');
  assert.equal(skipAction('stuck'), 'none');
  assert.equal(skipAction('listening'), 'reveal');
  assert.equal(skipAction('leading'), 'reveal');
  assert.equal(skipAction('revealing'), 'next');
  assert.equal(skipAction('showing'), 'next');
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

test('a skip writes in the rest of the round, a word at a time, and finishes', () => {
  // Al-Buruj 3 given (its two words), 4:1 said; the rest still to come.
  const shown = BURUJ.map((w, k) => w.end || k <= 1 || k === 3);
  let r = startReveal(BURUJ, shown);
  // End markers are never written in; what showed stays.
  assert.deepEqual(r.order.map((k) => `${BURUJ[k].ayah}:${BURUJ[k].pos}`), ['4:2', '4:3', '5:1', '5:2', '5:3']);
  assert.ok(revealed(r, 0) && revealed(r, 3) && !revealed(r, 4));
  let steps = 0;
  while (!revealDone(r)) {
    const before = r.n;
    r = stepReveal(r, false);
    assert.equal(r.n, before + 1, 'one word a step');
    steps++;
    assert.ok(steps <= BURUJ.length, 'the reveal never ends');
  }
  assert.equal(steps, 5);
  BURUJ.forEach((w, k) => assert.ok(w.end || revealed(r, k), `${w.ayah}:${w.pos} still hidden`));
  // Never past its end.
  assert.equal(stepReveal(r, false).n, r.order.length);
});

test('with Reduce Motion the rest shows at once', () => {
  const r = stepReveal(startReveal(BURUJ, BURUJ.map((w) => w.end)), true);
  assert.ok(revealDone(r));
  BURUJ.forEach((w, k) => assert.ok(w.end || revealed(r, k)));
});

test('a round with nothing left to write in is done at once', () => {
  assert.ok(revealDone(startReveal(BURUJ, BURUJ.map(() => true))));
  assert.ok(revealDone(startReveal([], [])));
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
  const begin = session.indexOf('void follow.begin(');
  assert.ok(begin > 0 && session.lastIndexOf('voice.stop();', begin) > session.lastIndexOf('useEffect(', begin), 'the microphone starts with the voice playing');
});

test('the eye shows one word a tap, never an ayah', () => {
  const session = read('src/components/quran/RangeTestSession.tsx');
  assert.ok(session.includes("follow.peek('word', hintEnd)"));
  assert.ok(!session.includes("peek('ayah'") && !session.includes("what = 'ayah'"), 'the eye shows a whole ayah');
  const eye = session.slice(session.indexOf('label="Peek at the next word"') - 300, session.indexOf('label="Peek at the next word"'));
  assert.ok(!eye.includes('onLongPress'), 'holding the eye shows more');
});

test('the opening comes a word at a time, all at once with Reduce Motion', () => {
  let n = 0;
  const steps: number[] = [];
  while (n < 5) steps.push((n = stepOpening(n, 5, false)));
  assert.deepEqual(steps, [1, 2, 3, 4, 5]);
  assert.equal(stepOpening(5, 5, false), 5, 'never past the opening');
  assert.equal(stepOpening(0, 3, true), 3);
});

test('a stalled voice falls back to the silent reveal; stopped, nothing follows it', () => {
  assert.equal(VOICE_WATCHDOG_MS, 3000);
  assert.equal(afterVoice('done'), 'all');
  assert.equal(afterVoice('failed'), 'silent');
  assert.equal(afterVoice('stopped'), 'none');
  // The watchdog giving up leaves the round where it is: its words go on without the voice.
  assert.equal(roundStep('revealing', 'stalled'), 'revealing');
  assert.equal(roundStep('leading', 'stalled'), 'leading');
  // Halfway through with the voice, the silent reveal goes on from there to the end.
  const shown = BURUJ.map((w, k) => w.end || k <= 1);
  let r = revealTo(startReveal(BURUJ, shown), BURUJ, 4, 2);
  assert.equal(r.n, 2);
  let steps = 0;
  while (!revealDone(r)) {
    r = stepReveal(r, false);
    assert.ok(++steps <= BURUJ.length, 'the reveal never ends');
  }
  assert.equal(steps, 4);
});

test('the voice writes the words in as it says them, never back', () => {
  const r0 = startReveal(BURUJ, BURUJ.map((w) => w.end));
  const r1 = revealTo(r0, BURUJ, 3, 2);
  assert.deepEqual(r1.order.slice(0, r1.n).map((k) => `${BURUJ[k].ayah}:${BURUJ[k].pos}`), ['3:1', '3:2']);
  assert.equal(revealTo(r1, BURUJ, 3, 1), r1, 'stepped back');
  // An ayah without word timing comes whole.
  assert.equal(revealTo(r1, BURUJ, 4, WHOLE_AYAH).n, 5);
});

const PHASES: RoundPhase[] = ['loading', 'counting', 'leading', 'listening', 'revealing', 'showing', 'stuck'];
const EVENTS: RoundEvent[] = ['skip', 'loaded', 'failedToLoad', 'retry', 'counted', 'ledIn', 'recited', 'revealed', 'stalled', 'rested'];

test('every state a round is in has a way on', () => {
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
        const n = roundStep(p, e);
        if (n === 'next') out = true;
        else if (!seen.has(n)) queue.push(n);
      }
    }
    assert.ok(out, `${start} has no way on`);
  }
});

test('skip twice always moves on, whatever the round is doing, the voice stalled or not', () => {
  for (const p of PHASES) {
    if (skipAction(p) === 'none') continue;
    const once = roundStep(p, 'skip');
    const twice = once === 'next' ? 'next' : roundStep(once, 'skip');
    assert.equal(twice, 'next', `${p}: skip twice left it ${twice}`);
    // The voice giving up between the taps changes nothing.
    const stalled = once === 'next' ? 'next' : roundStep(roundStep(once, 'stalled') as RoundPhase, 'skip');
    assert.equal(stalled, 'next', `${p}: skip, stall, skip left it ${stalled}`);
  }
});

test('a skipped round moves on by itself once its words are in', () => {
  assert.equal(roundStep('listening', 'skip'), 'revealing');
  assert.equal(roundStep('revealing', 'revealed'), 'showing');
  assert.equal(roundStep('showing', 'rested'), 'next');
  // A round whose page can't be had: try again, or close.
  assert.equal(roundStep('loading', 'failedToLoad'), 'stuck');
  assert.equal(roundStep('stuck', 'retry'), 'loading');
});

test('no skip in the count: the count goes on to the lead-in', () => {
  assert.equal(roundStep('counting', 'skip'), 'counting');
  assert.equal(roundStep('counting', 'counted'), 'leading');
  assert.equal(roundStep('leading', 'ledIn'), 'listening');
  assert.equal(roundStep('listening', 'recited'), 'showing');
});

test('the phase read from the screen', () => {
  const base = { stuck: false, hasRound: true, counting: false, showing: false, revealing: false, leading: false };
  assert.equal(roundPhase(base), 'listening');
  assert.equal(roundPhase({ ...base, counting: true }), 'counting');
  assert.equal(roundPhase({ ...base, leading: true }), 'leading');
  assert.equal(roundPhase({ ...base, revealing: true }), 'revealing');
  // Written in to its end: shown, even with the reveal still held.
  assert.equal(roundPhase({ ...base, revealing: true, showing: true }), 'showing');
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
