/**
 * Do marks flicker? A recitation simulated as text, heard as the phone hears it (the last ten words, a
 * few times a word, the last word sometimes cut off, the model slipping on a letter now and then, a
 * different slip each hearing), with real mistakes put in. Each hearing, the marks the test would show
 * (settled, up to the word reached) are noted: a mark that shows and then goes is a flicker; a mark on
 * a word said right is a false one; a real mistake unmarked at the end is a miss.
 *
 *   node --import ./tests/register.mjs poc/recitation/node/flicker.ts [surah ...]
 */
import { expectedFromQuranCom } from "../../../src/recitation/follow/session";
import { Tracker } from "../../../src/recitation/follow/tracker";
import { settledStatus } from "../../../src/recitation/follow/settle";

type Plan = { label: string; say: (words: string[], ayahs: number[]) => { spoken: { text: string; at: number | null }[]; wrong: Set<number> } };

let seed = 1;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const slip = (w: string) => {
  const r = rand();
  if (w.length > 3 && r < 0.06) return w.slice(0, -1);
  if (r < 0.1) return w.replace(/ا/g, "");
  return w;
};

async function surahWords(surah: number) {
  const res = await fetch(`https://api.quran.com/api/v4/verses/by_chapter/${surah}?words=true&word_fields=text_uthmani,text_imlaei&per_page=300`, { headers: { "User-Agent": "recitation-sim" } });
  return expectedFromQuranCom((await res.json()).verses);
}

function simulate(surah: number, words: ReturnType<typeof expectedFromQuranCom>, plan: Plan, noisy: boolean) {
  const plain = words.map((w) => w.heard);
  const { spoken, wrong } = plan.say(plain, words.map((w) => w.ayah));
  const tr = new Tracker(words, 0);
  let reached = -1;
  const shownEver = new Set<number>();
  const flick = new Set<number>();
  let on = new Set<number>();
  const hearing = (n: number, cut: boolean) => {
    const win = spoken.slice(Math.max(0, n - 10), n).map((s) => (noisy ? slip(s.text) : s.text));
    if (cut && win.length && win[win.length - 1].length > 3) win[win.length - 1] = win[win.length - 1].slice(0, -2);
    const check = tr.update(win.join(" "));
    if (check) tr.confirm(check.flagged, check.from, win.join(" "));
    reached = Math.max(reached, Math.min(tr.lead - 1, tr.cursor));
    const st = settledStatus(tr.status, false);
    if (process.env.RAW && n >= +process.env.RAW && n <= +process.env.RAW + 10) console.log(`  n=${n} c${tr.cursor} l${tr.lead} [${win.slice(-5).join(" ")}] ${tr.status.slice(54, 76).map((x, i) => `${54 + i}${x[0]}`).join(" ")}`);
    const now = new Set<number>();
    st.forEach((s, i) => (s === "missed" || s === "wrong") && i <= reached && now.add(i));
    for (const i of on) if (!now.has(i)) flick.add(i);
    if (process.env.TRACE && (now.size !== on.size || [...now].some((i) => !on.has(i)))) console.log(`  n=${n} cursor ${tr.cursor} lead ${tr.lead} reached ${reached} heard [${win.join(" ")}] shown ${[...now].join(",")} raw ${tr.status.map((x, i) => (x === "missed" || x === "wrong" || x === "unsure" ? i + x[0] : "")).filter(Boolean).join(",")}`);
    for (const i of now) shownEver.add(i);
    on = now;
  };
  for (let n = 1; n <= spoken.length; n++) {
    hearing(n, true);
    hearing(n, false);
    hearing(n, false);
  }
  for (let k = 0; k < 4; k++) hearing(spoken.length, false);
  const last = spoken.slice(-10).map((s) => s.text).join(" ");
  tr.update(last, true);
  if (process.env.WORD) { const t = tr as any, e = +process.env.WORD; console.log("word", e, plain[e], tr.status[e], "best", t.best.get(e), "hits", t.hits.get(e), [...(t.heardAsCount.get(e) ?? [])], "letters", tr.letters.get(e), "heardAs", tr.heardAs.get(e)); }
  const end = new Set(tr.status.map((s, i) => (s === "missed" || s === "wrong" ? i : -1)).filter((i) => i >= 0));
  const falseEver = [...shownEver].filter((i) => !wrong.has(i));
  const falseEnd = [...end].filter((i) => !wrong.has(i));
  const missed = [...wrong].filter((i) => !end.has(i));
  const name = (i: number) => `${i}:${plain[i]}`;
  console.log(
    `${`${surah} ${plan.label}${noisy ? " (slips)" : ""}`.padEnd(34)} flicker ${flick.size}${flick.size ? " [" + [...flick].map(name).join(" ") + "]" : ""}; false shown ${falseEver.length}${falseEver.length ? " [" + falseEver.map(name).join(" ") + "]" : ""}; false at end ${falseEnd.length}${falseEnd.length ? " [" + falseEnd.map(name).join(" ") + "]" : ""}; real unmarked ${missed.length}/${wrong.size}${missed.length ? " [" + missed.map((i) => name(i) + "=" + tr.status[i]).join(" ") + "]" : ""}`,
  );
  return { flick: flick.size, falseEver: falseEver.length, falseEnd: falseEnd.length, missed: missed.length };
}

const plans = (len: number): Plan[] => {
  const mid = Math.floor(len / 2);
  return [
    { label: "clean", say: (w) => ({ spoken: w.map((t, i) => ({ text: t, at: i })), wrong: new Set() }) },
    { label: "one word left out", say: (w) => ({ spoken: w.map((t, i) => ({ text: t, at: i })).filter((s) => s.at !== mid), wrong: new Set([mid]) }) },
    { label: "one word changed", say: (w) => ({ spoken: w.map((t, i) => ({ text: i === mid ? "فقالوا" : t, at: i })), wrong: new Set([mid]) }) },
    {
      label: "an ayah left out",
      say: (w, ay) => {
        const a = ay[mid];
        const out = new Set(ay.map((x, i) => (x === a ? i : -1)).filter((i) => i >= 0));
        return { spoken: w.map((t, i) => ({ text: t, at: i })).filter((s) => !out.has(s.at!)), wrong: out };
      },
    },
  ];
};

async function main() {
  const surahs = process.argv.slice(2).map(Number);
  const total = { flick: 0, falseEver: 0, falseEnd: 0, missed: 0 };
  for (const s of surahs.length ? surahs : [1, 78, 87, 89, 112, 67, 36]) {
    const only = process.env.ONLY;
    const words = (await surahWords(s)).slice(0, 120);
    for (const p of plans(words.length)) for (const noisy of [false, true]) {
      if (only && !p.label.includes(only)) continue;
      if (process.env.CLEANONLY && noisy) continue;
      seed = s * 7 + 1;
      const r = simulate(s, words.map((w) => ({ ...w })), p, noisy);
      for (const k of Object.keys(total) as (keyof typeof total)[]) total[k] += r[k];
    }
  }
  console.log("total", total);
}
main();
