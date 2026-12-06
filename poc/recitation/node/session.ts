/**
 * A session the test build sent (cache/phone/<session>): each hearing, where the marker was on the
 * phone, and the same hearings replayed through the tracker as it is now.
 *
 *   npx tsx poc/recitation/node/session.ts [session folder name]   (default: the newest)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expectedFromQuranCom } from "../../../src/recitation/follow/session";
import { Tracker } from "../../../src/recitation/follow/tracker";

async function main() {
  const root = join(__dirname, "..", "cache", "phone");
  const name = process.argv[2] ?? readdirSync(root).filter((d) => statSync(join(root, d)).isDirectory()).sort().pop()!;
  const dir = join(root, name);
  const surah = +(name.match(/-s(\d+)a/)?.[1] ?? 1);
  const ayah = +(name.match(/a(\d+)$/)?.[1] ?? 1);
  const res = await fetch(`https://api.quran.com/api/v4/verses/by_chapter/${surah}?words=true&word_fields=text_uthmani,text_imlaei&per_page=50`);
  const words = expectedFromQuranCom((await res.json()).verses);
  const first = Math.max(0, words.findIndex((w) => w.ayah >= ayah));
  const tr = new Tracker(words, first);
  const w = (i: number) => (i < words.length ? `${i}:${words[i].heard}` : "END");
  console.log(`${name}: ${words.length} words from ${first}`);
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    const d = JSON.parse(readFileSync(join(dir, f), "utf8"));
    if (d.start) continue;
    tr.update(d.heard);
    const marks = tr.status.map((s, i) => (s === "missed" || s === "wrong" ? `${i}${s[0]}` : "")).filter(Boolean).join(",");
    console.log(`${f.slice(0, 4)} ${d.samples ? "A" : " "} phone cur ${String(d.cursor).padStart(2)} lead ${w(d.lead).padEnd(16)} | now cur ${String(tr.cursor).padStart(2)} lead ${w(tr.lead).padEnd(16)} say ${w(tr.saying).padEnd(16)} | ${d.heard}${d.marks?.length ? "  phone marks " + d.marks.join(",") : ""}${marks ? "  now marks " + marks : ""}`);
  }
}
main();
