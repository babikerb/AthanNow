/** Replays a session the phone sent (cache/phone): its hearings, in order, through the tracker. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expectedFromQuranCom } from "../../../src/recitation/follow/session";
import { Tracker } from "../../../src/recitation/follow/tracker";

(async () => {
const dir = join(__dirname, "..", "cache", "phone");
const surah = +(process.argv[2] ?? 1);
const verses = await (await fetch(`https://api.quran.com/api/v4/verses/by_chapter/${surah}?words=true&word_fields=text_uthmani,text_imlaei&per_page=50`)).json();
const words = expectedFromQuranCom(verses.verses);
const tr = new Tracker(words, 0);
const clips = readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));
for (let i = 0; i < clips.length; i++) {
  if (clips[i].prompt) continue;
  const check = tr.update(clips[i].heard);
  if (check) {
    const again = clips[i + 1]?.prompt ? clips[i + 1].heard : "";
    tr.confirm(check.flagged, check.from, again);
    console.log(`flagged ${check.flagged.map((e) => words[e].heard)} -> ${check.flagged.map((e) => tr.status[e])}`);
  }
}
console.log(`at word ${tr.cursor} of ${words.length}; marks: ${tr.status.map((s, i) => (s !== "ok" && s !== "todo" ? `${words[i].heard}:${s}` : "")).filter(Boolean).join(", ") || "none"}`);
})();
