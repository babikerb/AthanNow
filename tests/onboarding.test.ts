import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cardinalWord, compassSide, compassUnder, composeGroup, countdown, faceSide, facingQibla, homeArc, isCompact, layoutOf, nextIndex, periodNow, prevIndex, rowsOf, rowSizes, shortName, STEPS, sunArc, wrap180, type Flow } from '../src/components/onboarding/logic.ts';

const at = (i: number) => STEPS[i];

const flow = (notificationsOn = false, recitation = true): Flow => ({ notificationsOn, recitation });
const walk = (f: Flow) => {
  const seen = [STEPS[0]];
  for (let i = 0; STEPS[i] !== 'ready'; ) {
    i = nextIndex(i, f);
    seen.push(STEPS[i]);
  }
  return seen;
};

test('the sound step is shown only with notifications on, both ways', () => {
  const athan = STEPS.indexOf('athan');
  assert.equal(at(nextIndex(athan, flow(true, false))), 'sound');
  assert.equal(at(nextIndex(athan, flow(false, false))), 'ready');
  const home = STEPS.indexOf('ready');
  assert.equal(at(prevIndex(home, flow(true, false))), 'sound');
  assert.equal(at(prevIndex(home, flow(false, false))), 'athan');
  assert.equal(nextIndex(home, flow(true, false)), home);
  assert.equal(prevIndex(0, flow(true, false)), 0);
});

test('every step is shown, but the sound and the reciter', () => {
  assert.deepEqual(walk(flow(true)), ['welcome', 'qibla', 'asr', 'athan', 'sound', 'reciter', 'ready']);
  assert.deepEqual(walk(flow(false)), ['welcome', 'qibla', 'asr', 'athan', 'reciter', 'ready']);
  assert.deepEqual(walk(flow(false, false)), ['welcome', 'qibla', 'asr', 'athan', 'ready']);
  assert.equal(at(prevIndex(STEPS.indexOf('reciter'), flow(false))), 'athan');
});

test('the place always has the compass', () => {
  assert.equal(layoutOf('qibla'), 'instrument');
  assert.equal(layoutOf('welcome'), 'statement');
  assert.equal(layoutOf('reciter'), 'choice');
  // The last word is a statement too: Ready to go, then Bismillah.
  assert.equal(layoutOf('ready'), 'statement');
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

test('the compass notch keeps well clear of the sun on every phone', () => {
  // Where the sky draws the Qibla step's sun (its lowest point) and the hills' top less a margin, as
  // the onboarding works them out: iPhone SE, a 6.1 inch phone and a Pro Max.
  const phones = [
    { width: 375, sunBottom: 248.2, floor: 464, gap: 32 },
    { width: 390, sunBottom: 317, floor: 604, gap: 64 },
    { width: 430, sunBottom: 332.9, floor: 683, gap: 64 },
  ];
  for (const p of phones) {
    const d = compassUnder({ bodyBottom: p.sunBottom, gap: p.gap, floor: p.floor, width: p.width, margin: 20, notchAt: 0.05, bottomAt: 0.92 });
    // The notch is drawn about 0.057 of the side down; the badge's lowest point about 0.907.
    assert.ok(d.top + d.side * 0.057 - p.sunBottom >= Math.max(24, p.gap), `notch clear on ${p.width}`);
    assert.ok(d.top + d.side * 0.907 <= p.floor, `dial above the hills on ${p.width}`);
    assert.ok(d.side >= 200 && d.side <= p.width);
  }
  // With room to spare it sits further down, never nearer the sun.
  const roomy = compassUnder({ bodyBottom: 100, gap: 64, floor: 1000, width: 390, margin: 20, notchAt: 0.05, bottomAt: 0.92 });
  assert.equal(roomy.side, 390);
  assert.ok(roomy.top + 390 * 0.05 > 164);
});

test('a choice sits a little above the middle, with the sun in the sky above it', () => {
  const g = composeGroup({ top: 100, bottom: 700, floor: 690, height: 300, split: 0.45, body: 60, gap: 16, skyFloor: 600 });
  // 300 spare: 135 above, 165 below.
  assert.equal(g.top, 235);
  assert.equal(700 - g.bottom, 165);
  assert.deepEqual(g.zone, { top: 100, bottom: 219 });
});

test('a statement has its middle 40% of the way down', () => {
  const g = composeGroup({ top: 100, bottom: 700, floor: 580, height: 100, centre: 0.4, body: 60, gap: 16, skyFloor: 600 });
  assert.equal((g.top + g.bottom) / 2, 340);
  // Never past its floor.
  const low = composeGroup({ top: 100, bottom: 700, floor: 300, height: 100, centre: 0.4, body: 60, gap: 16, skyFloor: 600 });
  assert.equal(low.bottom, 300);
});

test('no room above: the sun moves under the group, and only then does the group move down', () => {
  // Too little sky above (4 for a 60 body) but plenty under it.
  const under = composeGroup({ top: 100, bottom: 700, floor: 690, height: 400, split: 0.1, body: 60, gap: 16, skyFloor: 690 });
  assert.equal(under.top, 120);
  assert.deepEqual(under.zone, { top: 536, bottom: 690 });
  // Under it is too short too: the group moves down to open the sky above, never past the floor.
  const pushed = composeGroup({ top: 100, bottom: 700, floor: 690, height: 500, split: 0.45, body: 60, gap: 16, skyFloor: 650 });
  assert.equal(pushed.top, 176);
  assert.deepEqual(pushed.zone, { top: 100, bottom: 160 });
  // Or, given the top bar's band, the sky reaches up into it before the group moves.
  const band = composeGroup({ top: 100, bottom: 700, floor: 690, height: 500, split: 0.45, body: 60, gap: 16, skyFloor: 650, skyTop: 60 });
  assert.equal(band.top, 145);
  assert.deepEqual(band.zone, { top: 60, bottom: 129 });
  const tight = composeGroup({ top: 100, bottom: 700, floor: 620, height: 500, split: 0.45, body: 60, gap: 16, skyFloor: 600 });
  assert.equal(tight.bottom, 620);
  assert.equal(tight.top, 120);
});

test('ten reciters at four a row: three, four, three', () => {
  assert.deepEqual(rowSizes(10, 4), [3, 4, 3]);
  assert.deepEqual(rowSizes(10, 5), [5, 5]);
  assert.deepEqual(rowSizes(9, 4), [3, 3, 3]);
  assert.deepEqual(rowSizes(11, 4), [4, 4, 3]);
  assert.deepEqual(rowSizes(0, 4), []);
});

test('the faces fill their room, within their column and the bounds', () => {
  const face = (room: number, colW: number) => faceSide({ room, rows: 3, rowGap: 8, extra: 30, colW, inset: 8, min: 56, max: 88 });
  // A 6.1 inch phone: 323 points for three rows of 89 point columns.
  assert.equal(face(323, 89), 72);
  // An SE: the room is short, the faces stay as big as they were at five a row.
  assert.equal(face(215, 85), 56);
  // A Pro Max: as big as the column allows, up to the cap.
  assert.equal(face(500, 99), 88);
  assert.equal(face(500, 80), 72);
});

// Every step but the Qibla on each phone, worked out as Onboarding does at the default text size.
const PHONES = [
  { name: 'SE', w: 375, h: 667, top: 20, bottom: 0, compact: true },
  { name: '6.1', w: 390, h: 844, top: 47, bottom: 34, compact: false },
  { name: 'Pro Max', w: 430, h: 932, top: 59, bottom: 34, compact: false },
];
const RADII = { welcome: 11, asr: 20, athan: 0, sound: 18, reciter: 15, ready: 18 } as const;

function layout(p: (typeof PHONES)[number]) {
  const s = p.w / 390;
  const head = p.compact ? 41 : 44;
  const line = p.compact ? 20 : 24;
  const headGap = p.compact ? 12 : 16;
  const words = 2 * head + headGap + 2 * line;
  const reciterWords = words - line;
  const statement = head + headGap + line;
  const footer = p.bottom + 16 + 48 + 2 + 44;
  const chrome = p.top + 44;
  const top = chrome + 8;
  const buttonTop = p.h - footer;
  const hillsTop = p.h - footer - Math.round(88 * s);
  const ground = p.h - footer - 8;
  const groupGap = p.compact ? 16 : 24;
  const body = (r: number) => (r ? 2 * (r * s + 8) + 16 : 0);
  const clear = 60 * s;
  const colW = Math.floor((p.w - 32) / 4);
  const face = faceSide({ room: ground - top - body(15) - 16 - reciterWords - groupGap, rows: 3, rowGap: 8, extra: 30, colW, inset: 8, min: 56, max: 88 });
  const gallery = 3 * (face + 30) + 2 * 8;
  const heights = {
    welcome: statement + 50,
    ready: statement,
    asr: words + groupGap + 2 * 50 + 18 + 4,
    athan: words + groupGap + 18 + 2 + 26,
    sound: words + groupGap + 3 * 50 + 8,
    reciter: reciterWords + groupGap + gallery,
  };
  const steps = Object.fromEntries(
    (Object.keys(heights) as (keyof typeof heights)[]).map((k) => {
      const statementStep = k === 'welcome' || k === 'ready';
      const athan = k === 'athan';
      const g = composeGroup({
        top,
        bottom: buttonTop,
        floor: statementStep ? hillsTop - 24 : athan ? hillsTop - clear - 12 : ground,
        height: heights[k],
        ...(statementStep ? { centre: 0.4 } : { split: 0.45 }),
        body: body(RADII[k]),
        gap: 16,
        skyFloor: athan ? hillsTop - clear : hillsTop,
        skyTop: statementStep ? undefined : p.top,
      });
      return [k, { ...g, above: g.top - chrome, below: buttonTop - g.bottom, centre: (g.top + g.bottom) / 2 - chrome, span: buttonTop - chrome }];
    }),
  );
  return { s, face, colW, ground, hillsTop, clear, chrome, steps, body };
}

test('every step is balanced on an SE, a 6.1 inch phone and a Pro Max', () => {
  for (const p of PHONES) {
    const l = layout(p);
    for (const [k, g] of Object.entries(l.steps)) {
      const at = `${p.name} ${k}`;
      // The group never runs past the button's ground, and the sun or moon has its slot, clear of it.
      assert.ok(g.bottom <= l.ground + 1e-9, `${at}: ends above the ground`);
      if (RADII[k as keyof typeof RADII]) {
        assert.ok(g.zone.bottom - g.zone.top >= l.body(RADII[k as keyof typeof RADII]) - 1e-9, `${at}: the sky body has its room`);
        assert.ok(g.zone.bottom <= g.top - 16 + 1e-9 || g.zone.top >= g.bottom + 16 - 1e-9, `${at}: the sky body is clear of the words`);
      }
      if (k === 'welcome' || k === 'ready') {
        // The words' middle about 40% of the way down.
        assert.ok(Math.abs(g.centre / g.span - 0.4) < 0.02, `${at}: centred at ${(g.centre / g.span).toFixed(2)}`);
      } else {
        // Never more room above than below: a little above the middle, never top heavy nor low.
        assert.ok(g.above <= g.below + 1e-9, `${at}: ${g.above} above, ${g.below} below`);
        assert.ok(g.above >= 0.5 * g.below, `${at}: not crammed at the top (${g.above} above, ${g.below} below)`);
      }
    }
    // The times stand clear above the setting sun.
    assert.ok(l.steps.athan.bottom <= l.hillsTop - l.clear - 12 + 1e-9, `${p.name}: the times above the sun`);
    assert.ok(l.face >= 56 && l.face <= l.colW - 8, `${p.name}: faces sized ${l.face}`);
  }
});

test('reciters go by short names that fit a face\'s column', () => {
  const names = ['Mishary Alafasy', 'Maher Al-Muaiqly', 'Abdur-Rahman As-Sudais', 'Saud Ash-Shuraim', 'Yasser Ad-Dossary', 'Abu Bakr Ash-Shatri', 'Al-Minshawi', 'Mahmoud Al-Husary', 'Abdul Basit', 'Hani Ar-Rifai'];
  const short = names.map(shortName);
  assert.deepEqual(short, ['Alafasy', 'Muaiqly', 'Sudais', 'Shuraim', 'Dossary', 'Shatri', 'Minshawi', 'Husary', 'Abdul Basit', 'Rifai']);
  // The footnote face is about 0.55 of its 13 point size a letter: every name fits the SE's 85 point
  // column less its padding at 1.1x, the longest after shrinking no more than to 0.8.
  for (const n of short) {
    const w = n.length * 13 * 0.55 * 1.1;
    assert.ok(w * (n.length > 8 ? 0.8 : 1) <= 85 - 4, `${n} fits`);
  }
});
