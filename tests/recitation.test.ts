/**
 * The recitation follower's marks, from recitations simulated as text (what the model writes, a few
 * hearings a word): no mark on a word said right, a mark that shows stays, and a skipped stretch is
 * marked whole.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { asHeard, skeleton } from '../src/recitation/follow/arabic';
import { settledStatus } from '../src/recitation/follow/settle';
import { Tracker, type ExpectedWord } from '../src/recitation/follow/tracker';

/** Words as [ayah, Uthmani, plain] (the plain spelling is what the model writes). */
function expected(list: [number, string, string][]): ExpectedWord[] {
  const pos = new Map<number, number>();
  return list.map(([ayah, uthmani, plain]) => {
    pos.set(ayah, (pos.get(ayah) ?? 0) + 1);
    return { ayah, pos: pos.get(ayah)!, key: skeleton(uthmani), heard: asHeard(plain), text: uthmani };
  });
}

/** Recites the spoken words in order, three hearings of the last ten for each, then once as final.
 *  Returns the marks at the end and the words whose mark showed and then went. */
function recite(words: ExpectedWord[], spoken: string[]) {
  const tr = new Tracker(words, 0);
  let on = new Set<number>();
  const flickered = new Set<number>();
  for (let n = 1; n <= spoken.length; n++) {
    for (let k = 0; k < 3; k++) {
      const text = spoken.slice(Math.max(0, n - 10), n).join(' ');
      const check = tr.update(text);
      if (check) tr.confirm(check.flagged, check.from, text);
      const now = new Set<number>();
      settledStatus(tr.status, false).forEach((s, i) => (s === 'missed' || s === 'wrong') && now.add(i));
      for (const i of on) if (!now.has(i)) flickered.add(i);
      on = now;
    }
  }
  tr.update(spoken.slice(-10).join(' '), true);
  const marks = tr.status.map((s, i) => (s === 'missed' || s === 'wrong' ? i : -1)).filter((i) => i >= 0);
  return { marks, flickered: [...flickered] };
}

// Al-Baqarah 251, its start: داود is written with one و in the mushaf, two as the model writes it.
const DAWUD = expected([
  [1, 'فَهَزَمُوهُم', 'فهزموهم'], [1, 'بِإِذْنِ', 'بإذن'], [1, 'ٱللَّهِ', 'الله'], [1, 'وَقَتَلَ', 'وقتل'],
  [1, 'دَاوُۥدُ', 'داوود'], [1, 'جَالُوتَ', 'جالوت'], [1, 'وَءَاتَىٰهُ', 'وآتاه'], [1, 'ٱللَّهُ', 'الله'],
  [1, 'ٱلْمُلْكَ', 'الملك'], [1, 'وَٱلْحِكْمَةَ', 'والحكمة'], [1, 'وَعَلَّمَهُۥ', 'وعلمه'], [1, 'مِمَّا', 'مما'],
  [1, 'يَشَآءُ', 'يشاء'],
]);

// Al-Ikhlas.
const IKHLAS = expected([
  [1, 'قُلْ', 'قل'], [1, 'هُوَ', 'هو'], [1, 'ٱللَّهُ', 'الله'], [1, 'أَحَدٌ', 'أحد'],
  [2, 'ٱللَّهُ', 'الله'], [2, 'ٱلصَّمَدُ', 'الصمد'],
  [3, 'لَمْ', 'لم'], [3, 'يَلِدْ', 'يلد'], [3, 'وَلَمْ', 'ولم'], [3, 'يُولَدْ', 'يولد'],
  [4, 'وَلَمْ', 'ولم'], [4, 'يَكُن', 'يكن'], [4, 'لَّهُۥ', 'له'], [4, 'كُفُوًا', 'كفوا'], [4, 'أَحَدٌۢ', 'أحد'],
]);

test('a word the mushaf spells with a letter fewer, said right, is not marked', () => {
  const { marks } = recite(DAWUD, DAWUD.map((w) => w.heard));
  assert.deepEqual(marks, []);
});

test('a recitation said right has no marks', () => {
  const { marks, flickered } = recite(IKHLAS, IKHLAS.map((w) => w.heard));
  assert.deepEqual(marks, []);
  assert.deepEqual(flickered, []);
});

test('a skipped ayah is marked whole, and its marks never flicker', () => {
  const spoken = IKHLAS.filter((w) => w.ayah !== 3).map((w) => w.heard);
  const { marks, flickered } = recite(IKHLAS, spoken);
  assert.deepEqual(marks, [6, 7, 8, 9]);
  assert.deepEqual(flickered, []);
});

test('a mark that has shown stays when another slip follows it', () => {
  // Shown: a stretch with three words said after it.
  const before = settledStatus(['ok', 'missed', 'missed', 'ok', 'ok', 'ok', 'todo'], false);
  assert.equal(before[1], 'missed');
  // One of those three later heard as changed (the next slip, close behind): the stretch still shows,
  // once three words in all have been said after it.
  const after = settledStatus(['ok', 'missed', 'missed', 'ok', 'ok', 'wrong', 'ok', 'todo'], false);
  assert.equal(after[1], 'missed');
  // Not yet three words said after it: not shown.
  assert.equal(settledStatus(['ok', 'missed', 'ok', 'wrong', 'todo'], false)[1], 'unsure');
});

/** As recite, held at a mistake (Tracker hold): the marks at the end and where the reciter is. */
function reciteHeld(words: ExpectedWord[], spoken: string[]) {
  const tr = new Tracker(words, 0, { hold: true });
  for (let n = 1; n <= spoken.length; n++) {
    for (let k = 0; k < 3; k++) {
      const text = spoken.slice(Math.max(0, n - 10), n).join(' ');
      const check = tr.update(text);
      if (check) tr.confirm(check.flagged, check.from, spoken.slice(Math.max(0, n - 10), n).join(' '));
    }
  }
  const marks = tr.status.map((s, i) => (s === 'missed' || s === 'wrong' ? i : -1)).filter((i) => i >= 0);
  return { marks, cursor: tr.cursor };
}

test('held: a recitation said right goes all the way with no marks', () => {
  const { marks, cursor } = reciteHeld(IKHLAS, IKHLAS.map((w) => w.heard));
  assert.deepEqual(marks, []);
  assert.equal(cursor, IKHLAS.length);
});

test('held: a skipped ayah holds the reciter in it, at the word marked', () => {
  const spoken = IKHLAS.filter((w) => w.ayah !== 3).map((w) => w.heard);
  const { marks, cursor } = reciteHeld(IKHLAS, spoken);
  // لم is heard in the ولم said next, so the reciter may be held at يلد rather than at لم.
  assert.ok(cursor === 6 || cursor === 7, `held at ${cursor}`);
  assert.deepEqual(marks, [cursor]);
});

test('held: a word said wrong holds the reciter until it is said right, its mark kept', () => {
  const said = IKHLAS.map((w) => w.heard);
  // الصمد said as something else (السند), on into the next ayah, then that ayah again, right, and on.
  const spoken = [...said.slice(0, 5), 'السند', said[6], said[7], ...said.slice(4)];
  const tr = new Tracker(IKHLAS, 0, { hold: true });
  let heldAt = -1;
  for (let n = 1; n <= spoken.length; n++) {
    for (let k = 0; k < 3; k++) tr.update(spoken.slice(Math.max(0, n - 10), n).join(' '));
    if (n === 8) heldAt = tr.cursor;
  }
  assert.equal(heldAt, 5);
  assert.equal(tr.status[5], 'wrong');
  assert.equal(tr.cursor, IKHLAS.length);
});
