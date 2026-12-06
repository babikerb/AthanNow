/** Statuses of chosen words after replaying a phone session:  npx tsx statusdump.ts <session> i j ... */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expectedFromQuranCom } from "../../../src/recitation/follow/session";
import { Tracker } from "../../../src/recitation/follow/tracker";
import { similarity, skeleton } from "../../../src/recitation/follow/arabic";
async function main() {
  const name = process.argv[2];
  const dir = join(__dirname, "..", "cache", "phone", name);
  const surah = +(name.match(/-s(\d+)a/)?.[1] ?? 1), ayah = +(name.match(/a(\d+)$/)?.[1] ?? 1);
  const pages = [1, 2];
  let verses: any[] = [];
  for (const p of pages) verses = verses.concat((await (await fetch(`https://api.quran.com/api/v4/verses/by_chapter/${surah}?words=true&word_fields=text_uthmani,text_imlaei&per_page=50&page=${p}`)).json()).verses);
  const words = expectedFromQuranCom(verses);
  const tr = new Tracker(words, Math.max(0, words.findIndex((w) => w.ayah >= ayah)));
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    const d = JSON.parse(readFileSync(join(dir, f), "utf8"));
    if (d.start) continue;
    const r = tr.update(d.heard);
    if (r) tr.confirm(r.flagged, r.from, d.heard);
  }
  const [a, b] = [+process.argv[3], +process.argv[4]];
  const T = tr as any;
  if (process.env.DBG) for (let i = a; i <= b; i++) console.log("dbg", i, T.best.get(i), T.hits.get(i), JSON.stringify([...(T.heardAsCount.get(i) ?? [])]));
  for (let i = a; i <= b; i++) console.log(i, words[i].ayah + ":" + words[i].pos, words[i].heard, tr.status[i], tr.heardAs.get(i) ?? "");
  for (const [x, y] of [["الكافرين", "الكذبين"], ["السماء", "الارض"], ["البرق", "الارض"], ["اذانهم", "اثرهم"]]) console.log(x, y, similarity(skeleton(x), skeleton(y)).toFixed(2));
}
main();
