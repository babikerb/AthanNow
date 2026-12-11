/**
 * The harakat check (src/recitation/follow/harakat.ts) over whole ayahs heard by the vowelled model
 * (cache/sherpa/<case>.ayahs.json, from cache/sherpa/ayahs.py): every word it flags in a recitation said
 * right is a false flag.
 *
 *   npx tsx poc/recitation/node/harakat.ts [case ...]
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { harakatSlips } from "../../../src/recitation/follow/harakat";

const CACHE = join(__dirname, "..", "cache");
for (const name of process.argv.slice(2)) {
  const path = join(CACHE, "sherpa", `${name}${process.env.TAG ?? ""}.ayahs.json`);
  if (!existsSync(path)) continue;
  const heard: Record<string, string> = JSON.parse(readFileSync(path, "utf8"));
  // TWICE=1: a second hearing of each ayah from a little earlier (<case>.b.ayahs.json); a word counts
  // only if both flag it.
  const second = join(CACHE, "sherpa", `${name}.b.ayahs.json`);
  const again: Record<string, string> | null = process.env.TWICE && existsSync(second) ? JSON.parse(readFileSync(second, "utf8")) : null;
  const meta = JSON.parse(readFileSync(join(CACHE, "cases", `${name}.json`), "utf8"));
  let words = 0, flags = 0;
  for (const v of meta.verses) {
    const expected = (v.words as any[]).filter((w) => w.char_type_name === "word").map((w) => w.text_uthmani as string);
    words += expected.length;
    const also = again ? new Set(harakatSlips(expected, again[v.verse_number] ?? "").map((s) => s.index)) : null;
    for (const s of harakatSlips(expected, heard[v.verse_number] ?? "").filter((s) => !also || also.has(s.index))) {
      flags++;
      console.log(`   ${v.verse_key}:${s.index + 1} ${expected[s.index]}  heard ${s.heardAs}`);
    }
  }
  console.log(`${name}: ${flags} words flagged of ${words}`);
}
