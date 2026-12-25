import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';

// quran.ts reads its JSON with require, as Metro does.
(globalThis as any).require = createRequire(import.meta.url.replace(/tests\/qul\.test\.ts$/, 'src/explore/quran.ts'));
const { similarTo, tafsirFor, topicsFor } = await import('../src/explore/quran.ts');

test('a passage gets the topics its ayahs speak to', () => {
  // Al-Baqarah 153: seek help through patience and prayer.
  const t = topicsFor(2, 153, 157);
  assert.ok(t.includes('patience') || t.includes('prayer'), t.join(','));
  assert.ok(t.length <= 3);
  // Muqatta'at alone speak to no topic: the passage is just Quran.
  assert.deepEqual(topicsFor(2, 1, 1), ['quran']);
});

test('the ayah most like a passage is outside it', () => {
  const like = similarTo(1, 1, 7);
  assert.ok(like);
  assert.notEqual(like![0], 1);
});

test('the explanation comes a part per ayah, ayahs explained together once', () => {
  const parts = tafsirFor(2, 3, 5);
  assert.ok(parts.length >= 1 && parts.length <= 3);
  assert.ok(parts.every((p) => p.text.length > 20 && !/<p>/.test(p.text)));
  // 2:4 is explained with 2:3.
  assert.ok(parts.some((p) => p.ayahs.startsWith('Ayahs 3 to')), parts.map((p) => p.ayahs).join(','));
});
