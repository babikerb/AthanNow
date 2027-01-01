import assert from 'node:assert/strict';
import { test } from 'node:test';

import { FIXED_MAX_SCALE, homeFit } from '../src/screens/homeLayout.ts';

// Every iPhone shape from the first SE to the largest Pro Max: width, height, top inset, tab bar.
const PHONES = [
  { name: 'SE (1st)', w: 320, h: 568, top: 20, bar: 49 },
  { name: 'SE (3rd)', w: 375, h: 667, top: 20, bar: 49 },
  { name: '13 mini', w: 375, h: 812, top: 50, bar: 83 },
  { name: '16', w: 393, h: 852, top: 59, bar: 83 },
  { name: '17 Pro Max', w: 440, h: 956, top: 62, bar: 83 },
  { name: '14 Plus', w: 428, h: 926, top: 47, bar: 83 },
];
const SCALES = [0.82, 1, 1.12, 1.235, FIXED_MAX_SCALE];

test('Home fits on one fixed screen on every iPhone up to the largest standard text size', () => {
  for (const p of PHONES) {
    for (const fontScale of SCALES) {
      for (const trustLine of [false, true]) {
        const f = homeFit({ winH: p.h, fontScale, insetTop: p.top, tabBarHeight: p.bar, stackDates: fontScale > 1.15 || p.w <= 375, trustLine });
        assert.equal(f.scroll, false, `${p.name} at ${fontScale} scrolls`);
        assert.ok(f.needs <= p.h + 0.5, `${p.name} at ${fontScale}: needs ${f.needs} of ${p.h}`);
        assert.ok(f.fs >= 1 && f.textCap >= 1);
      }
    }
  }
});

test('Home keeps the full text size and its roomiest step where there is room', () => {
  const f = homeFit({ winH: 932, fontScale: 1, insetTop: 59, tabBarHeight: 83, stackDates: false, trustLine: false });
  assert.equal(f.heroScale, 1);
  assert.equal(f.fs, 1);
  assert.ok(f.rowMin >= 44);
});

test('Home scrolls only at the accessibility text sizes', () => {
  const f = homeFit({ winH: 852, fontScale: 2, insetTop: 59, tabBarHeight: 83, stackDates: true, trustLine: false });
  assert.equal(f.scroll, true);
});
