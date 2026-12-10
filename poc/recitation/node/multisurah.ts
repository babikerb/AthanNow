/**
 * Following on a page with several surahs (604: Al-Ikhlas, Al-Falaq, An-Nas): the words of all three,
 * following started at the top, the reciter beginning at Al-Falaq. Prints where it settles.
 *
 *   npx tsx poc/recitation/node/multisurah.ts
 */
import { expectedFromQuranCom } from "../../../src/recitation/follow/session";
import { Tracker } from "../../../src/recitation/follow/tracker";

async function words(surah: number) {
  const d = await (await fetch(`https://api.quran.com/api/v4/verses/by_chapter/${surah}?words=true&word_fields=text_uthmani,text_imlaei&per_page=50`)).json();
  return expectedFromQuranCom(d.verses).map((w) => ({ ...w, surah }));
}

async function main() {
  const list = [...(await words(112)), ...(await words(113)), ...(await words(114))];
  const t = new Tracker(list, 0);
  const heard = ["بسم الله الرحمن الرحيم قل اعوذ", "قل اعوذ برب الفلق من شر", "قل اعوذ برب الفلق من شر ما خلق", "برب الفلق من شر ما خلق ومن شر غاسق"];
  for (const h of heard) t.update(h);
  const w = list[t.begun];
  console.log(`begun ${t.begun}: ${w ? `${w.surah}:${w.ayah}:${w.pos} ${w.text}` : "none"}, cursor at ${list[t.cursor]?.surah}:${list[t.cursor]?.ayah}:${list[t.cursor]?.pos}`);
  console.log("marked:", t.status.map((s, i) => (s === "missed" || s === "wrong" ? i : -1)).filter((i) => i >= 0).join(",") || "none");
}
main();
