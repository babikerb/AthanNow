/**
 * Finding where in the Quran a reciter is, from hearings: one place found at once, and the mutashabihat
 * (ayahs said alike in two places) left until the words that tell them apart are heard.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Locator } from '../src/recitation/follow/locate';

// Two ayahs alike in their opening words (as Al-Baqarah 2:5 and Luqman 31:5 are), then others.
const AYAHS = [
  { surahId: 2, ayah: 5, text: 'أولئك على هدى من ربهم وأولئك هم المفلحون' },
  { surahId: 2, ayah: 6, text: 'إن الذين كفروا سواء عليهم أأنذرتهم أم لم تنذرهم لا يؤمنون' },
  { surahId: 19, ayah: 1, text: 'كهيعص ذكر رحمت ربك عبده زكريا إذ نادى ربه نداء خفيا' },
  { surahId: 31, ayah: 5, text: 'أولئك على هدى من ربهم وأولئك هم المفلحون' },
  { surahId: 31, ayah: 6, text: 'ومن الناس من يشتري لهو الحديث ليضل عن سبيل الله بغير علم' },
];

async function hearAll(loc: Locator, said: string[], each = 2) {
  const out = [];
  for (let n = 4; n <= said.length; n++) for (let k = 0; k < each; k++) out.push(await loc.hear(said.slice(Math.max(0, n - 8), n).join(' ')));
  return out;
}

test('a reciter somewhere else is found, once two hearings agree', async () => {
  const said = 'كهيعص ذكر رحمت ربك عبده زكريا'.split(' ');
  const found = (await hearAll(new Locator(AYAHS), said)).filter(Boolean);
  assert.deepEqual(found[0], { surah: 19, ayah: 1 });
});

test('the mutashabihat: no place while both fit, the right one once they part', async () => {
  const shared = 'أولئك على هدى من ربهم وأولئك هم المفلحون'.split(' ');
  const loc = new Locator(AYAHS);
  const during = await hearAll(loc, shared);
  assert.ok(during.every((x) => x === null), 'nothing taken while both fit');
  const after = [...shared, ...'ومن الناس من يشتري لهو'.split(' ')];
  const found = (await hearAll(loc, after)).filter(Boolean);
  assert.equal(found[0]?.surah, 31);
});
