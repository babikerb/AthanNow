/**
 * Does the marker ever get ahead of the reciter? A recitation simulated as text: the reciter says one
 * word at a time (optionally after the isti'adha, and with the model's slips), and every word brings
 * two hearings of the last few words said. The marker (tracker.lead) must never pass the next word.
 *
 *   npx tsx poc/recitation/node/runahead.ts [surah ...]
 */
import { expectedFromQuranCom } from "../../../src/recitation/follow/session";
import { Tracker } from "../../../src/recitation/follow/tracker";

const ISTIADHA = "اعوذ بالله من الشيطان الرجيم";

async function run(surah: number, opening: string, slip: (w: string, i: number) => string, label: string) {
  const res = await fetch(`https://api.quran.com/api/v4/verses/by_chapter/${surah}?words=true&word_fields=text_uthmani,text_imlaei&per_page=50`);
  const words = expectedFromQuranCom((await res.json()).verses);
  const plain = words.map((w) => w.heard);
  const spoken = [...(opening ? opening.split(" ") : []), ...plain.map(slip)];
  const before = opening ? opening.split(" ").length : 0;
  const tr = new Tracker(words, 0);
  let worst = 0, where = "";
  for (let n = 1; n <= spoken.length; n++) {
    const window = spoken.slice(Math.max(0, n - 7), n).join(" ");
    for (let k = 0; k < 2; k++) {
      tr.update(window);
      const said = Math.max(0, n - before); // surah words said so far
      const ahead = tr.lead - said;
      if (ahead > worst) (worst = ahead), (where = `after "${spoken[n - 1]}" (${said} said): marker on ${tr.lead} "${plain[tr.lead] ?? "end"}"`);
    }
  }
  tr.update(spoken.slice(-7).join(" "), true);
  const flags = tr.status.map((s, i) => (s === "missed" || s === "wrong" ? `${plain[i]}:${s}` : "")).filter(Boolean);
  console.log(`${label.padEnd(44)} ahead at most ${worst}${worst > 0 ? "  " + where : ""}; end ${tr.cursor}/${words.length}; flags ${flags.join(" ") || "none"}`);
}

async function main() {
  const surahs = process.argv.slice(2).map(Number);
  // The slips the phone model makes: letters dropped or changed in a word now and then.
  const slip = (w: string, i: number) => (i % 4 === 2 && w.length > 3 ? w.slice(0, -1) : i % 5 === 3 ? w.replace(/ا/g, "") : w);
  for (const s of surahs.length ? surahs : [1, 78, 112, 55]) {
    await run(s, "", (w) => w, `surah ${s}, clean`);
    await run(s, ISTIADHA, (w) => w, `surah ${s}, isti'adha first`);
    await run(s, ISTIADHA, slip, `surah ${s}, isti'adha first, with slips`);
  }
}
main();
