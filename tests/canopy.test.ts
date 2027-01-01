import assert from 'node:assert/strict';
import { test } from 'node:test';

import { mix } from '../src/components/sky/blend.ts';
import { CANOPY, CANOPY_INK, canopyCover, canopyDepth, canopyLayer, canopyLevels, canopyTones, contrast, luminance } from '../src/components/sky/canopy.ts';
import { CLOUDS, SCENES, SKY_TONES, WEATHER, type ScenePeriod } from '../src/components/sky/palettes.ts';

const periods = Object.keys(SCENES) as ScenePeriod[];
// The Hijri line's ink: the secondary tone laid over the bank.
const secondaryOver = (bg: string) => mix(bg, CANOPY_INK, 0.78);

test('the words over the bank read at 4.5:1 or better at every time of day, clear to overcast', () => {
  for (const p of periods) {
    for (const heavy of [0, 0.5, 1]) {
      const c = CLOUDS[p];
      const toward = heavy ? WEATHER.cloudShade : c.body;
      const look = { shade: mix(c.shade, toward, 0.3 * heavy), body: mix(c.body, toward, 0.3 * heavy), lit: mix(c.lit, toward, 0.3 * heavy) };
      for (const tone of canopyTones(look, SCENES[p].full.sky[0][0])) {
        assert.ok(contrast(luminance(tone), luminance(SKY_TONES.light.text)) >= 4.5, `${p} ${tone}`);
        assert.ok(contrast(luminance(tone), luminance(secondaryOver(tone))) >= 4.5, `${p} ${tone} secondary`);
      }
    }
  }
});

test('a bank only under an overcast sky or rain and snow; lighter skies keep their drifting clouds', () => {
  assert.equal(canopyDepth(0.1, 160, 40), 0);
  assert.equal(canopyDepth(0.45, 160, 40), 0);
  assert.equal(canopyDepth(0.75, 160, 40), 0);
  assert.deepEqual(canopyLevels(0.6), [0, 0, 0]);
  const overcast = canopyDepth(1, 160, 40);
  assert.ok(overcast >= 160 && overcast <= 170, `${overcast}`);
  assert.deepEqual(canopyLevels(1), [1, 1, 1]);
  // Rain out of a partly cloudy sky still hangs the whole bank.
  const rain = canopyCover(0.4, true);
  assert.ok(canopyDepth(rain, 160, 40) >= 160);
  assert.deepEqual(canopyLevels(rain), [1, 1, 1]);
  assert.equal(canopyCover(0.4, false), 0.4);
});

test('each layer runs past both edges of the sky for its sway, its heaps overlapping', () => {
  CANOPY.forEach((l, i) => {
    const { puffs, bottom } = canopyLayer(i, 160, l.drift + 12);
    assert.ok(puffs[0].x <= -(l.drift + 12));
    const last = puffs[puffs.length - 1];
    assert.ok(last.x + last.w >= 390 + l.drift + 12);
    for (let j = 1; j < puffs.length; j++) assert.ok(puffs[j].x < puffs[j - 1].x + puffs[j - 1].w);
    assert.ok(bottom <= 160);
  });
});
