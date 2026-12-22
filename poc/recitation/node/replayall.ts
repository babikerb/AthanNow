/**
 * Replays every session the phone sent (cache/phone/<session>) through the tracker, as the test shows
 * it: the marks shown each hearing (settled, up to the word reached), the marks that showed and went
 * (flicker), and the marks at the end.
 *
 *   node --experimental-transform-types --import ./tests/register.mjs poc/recitation/node/replayall.ts
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expectedFromQuranCom } from "../../../src/recitation/follow/session";
import { Tracker } from "../../../src/recitation/follow/tracker";
import { settledStatus } from "../../../src/recitation/follow/settle";

const root = join(import.meta.dirname, "..", "cache", "phone");
const cache = new Map<number, ReturnType<typeof expectedFromQuranCom>>();
let flickTotal = 0, endTotal = 0;
for (const s of readdirSync(root).filter((d) => existsSync(join(root, d, "0000.json"))).sort()) {
  const files = readdirSync(join(root, s)).filter((f) => f.endsWith(".json")).sort();
  const start = JSON.parse(readFileSync(join(root, s, files[0]), "utf8"));
  if (!start.start) continue;
  if (!cache.has(start.surah)) {
    const r = await fetch(`https://api.quran.com/api/v4/verses/by_chapter/${start.surah}?words=true&word_fields=text_uthmani,text_imlaei&per_page=300`, { headers: { "User-Agent": "recitation-sim" } });
    cache.set(start.surah, expectedFromQuranCom((await r.json()).verses));
  }
  const words = cache.get(start.surah)!.map((w) => ({ ...w }));
  const tr = new Tracker(words, start.first ?? 0);
  let reached = (start.first ?? 0) - 1, on = new Set<number>();
  const flick = new Set<number>();
  for (const f of files.slice(1)) {
    const h = JSON.parse(readFileSync(join(root, s, f), "utf8"));
    if (!h.heard) continue;
    const check = tr.update(h.heard);
    if (check) tr.confirm(check.flagged, check.from, h.heard);
    reached = Math.max(reached, Math.min(tr.lead - 1, tr.cursor));
    const now = new Set<number>();
    settledStatus(tr.status, false).forEach((x, i) => (x === "missed" || x === "wrong") && i <= reached && now.add(i));
    for (const i of on) if (!now.has(i)) flick.add(i);
    on = now;
  }
  const end = tr.status.map((x, i) => (x === "missed" || x === "wrong" ? `${words[i].heard}:${x[0]}` : "")).filter(Boolean);
  flickTotal += flick.size; endTotal += end.length;
  console.log(`${s.slice(11, 19)} s${start.surah} ${String(files.length - 1).padStart(4)} hearings, to ${tr.cursor}: flicker ${flick.size}${flick.size ? " [" + [...flick].map((i) => words[i].heard).join(" ") + "]" : ""}; end ${end.join(" ") || "none"}`);
}
console.log({ flickTotal, endTotal });
