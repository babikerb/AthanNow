/**
 * How much the harakat check can see: each word of a recitation said right, in turn, given one short
 * vowel other than the mushaf's in what is expected (a fatha for a kasra, say), as if the reciter had
 * said the mushaf's and the mushaf were the other. The share caught is the share of such slips the
 * check would flag, if the model writes the vowel said.
 *
 *   npx tsx poc/recitation/node/harakat-cover.ts [case ...]
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { harakatSlips } from "../../../src/recitation/follow/harakat";

const CACHE = join(__dirname, "..", "cache");
const SWAP: Record<string, string> = { "َ": "ِ", "ِ": "ُ", "ُ": "َ" };
for (const name of process.argv.slice(2)) {
  const heard: Record<string, string> = JSON.parse(readFileSync(join(CACHE, "sherpa", `${name}${process.env.TAG ?? ""}.ayahs.json`), "utf8"));
  const meta = JSON.parse(readFileSync(join(CACHE, "cases", `${name}.json`), "utf8"));
  let tried = 0, caught = 0;
  for (const v of meta.verses) {
    const expected = (v.words as any[]).filter((w) => w.char_type_name === "word").map((w) => w.text_uthmani as string);
    expected.forEach((word, i) => {
      const chars = [...word];
      const at = chars.findIndex((c) => c in SWAP); // the word's first short vowel
      if (at < 0) return;
      tried++;
      const changed = [...expected];
      changed[i] = chars.map((c, k) => (k === at ? SWAP[c] : c)).join("");
      if (harakatSlips(changed, heard[v.verse_number] ?? "").some((s) => s.index === i)) caught++;
    });
  }
  console.log(`${name}: a vowel changed in ${tried} words, ${caught} caught (${((100 * caught) / tried).toFixed(0)}%)`);
}
