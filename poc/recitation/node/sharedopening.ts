/**
 * Skipping an ayah that opens as the next one does: Al-Falaq 3 (ومن شر غاسق اذا وقب) skipped, 4 (ومن
 * شر النفاثات في العقد) recited. All of 3 should be missed, all of 4 right.
 *
 *   npx tsx poc/recitation/node/sharedopening.ts [--full]   (--full: recited whole, nothing should be marked)
 */
import { expectedFromQuranCom } from "../../../src/recitation/follow/session";
import { Tracker } from "../../../src/recitation/follow/tracker";

async function main() {
  const d = await (await fetch("https://api.quran.com/api/v4/verses/by_chapter/113?words=true&word_fields=text_uthmani,text_imlaei&per_page=50")).json();
  const list = expectedFromQuranCom(d.verses);
  const t = new Tracker(list, 0);
  const full = process.argv.includes("--full");
  const said = (full ? "قل اعوذ برب الفلق من شر ما خلق ومن شر غاسق اذا وقب ومن شر النفاثات في العقد ومن شر حاسد اذا حسد" : "قل اعوذ برب الفلق من شر ما خلق ومن شر النفاثات في العقد ومن شر حاسد اذا حسد").split(" ");
  // Hearings of the last few seconds, a word more each time, as the app makes them.
  for (let n = 3; n <= said.length; n++) t.update(said.slice(Math.max(0, n - 7), n).join(" "));
  t.update(said.slice(-7).join(" "), true);
  for (const ayah of [3, 4]) {
    console.log(ayah, list.map((w, i) => (w.ayah === ayah ? `${w.text}:${t.status[i]}` : "")).filter(Boolean).join("  "));
  }
}
main();
