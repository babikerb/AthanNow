/** Replays a case from its cached hearings, printing each hearing that touches words lo..hi. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expectedFromQuranCom } from "../../../src/recitation/follow/session";
import { Tracker } from "../../../src/recitation/follow/tracker";

const [name, lo, hi] = [process.argv[2], +process.argv[3], +process.argv[4]];
const CASES = join(__dirname, "..", "cache", "cases");
const meta = JSON.parse(readFileSync(join(CASES, `${name}.json`), "utf8"));
const cache: Record<string, string> = JSON.parse(readFileSync(join(CASES, `${name}.hearings.json`), "utf8"));
const words = expectedFromQuranCom(meta.verses);
const tr = new Tracker(words, 0);
const md5 = (s: string) => createHash("md5").update(s).digest("hex").slice(0, 10);
const ends = [...new Set(Object.keys(cache).filter((k) => k.endsWith("|" + md5(""))).map((k) => +k.split("|")[0]))].sort((a, b) => a - b);
const last = Math.max(...ends);
for (const end of ends) {
  const text = cache[`${end}|${md5("")}`];
  const before = tr.cursor;
  const check = tr.update(text, end === last);
  const near = before <= hi && tr.cursor >= lo - 2;
  if (near) console.log(`${(end / 16000).toFixed(0)}s cur ${before}->${tr.cursor} heard: ${text}`);
  if (check) {
    const prompt = tr.promptBefore(check.from);
    const again = cache[`${end}|${md5(prompt)}`];
    if (near) console.log(`   flag ${check.flagged} from ${check.from}\n   prompt: ${prompt}\n   again: ${again}`);
    tr.confirm(check.flagged, check.from, again ?? "");
    if (near) console.log(`   -> ${check.flagged.map((e) => tr.status[e])}`);
  }
}
console.log(words.slice(lo, hi + 1).map((w, i) => `${lo + i}:${w.heard}`).join(" "));
