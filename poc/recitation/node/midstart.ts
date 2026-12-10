/**
 * A reciter beginning mid-page: replays a phone session from a later clip on, with following started
 * at word 0 (the top of the page), and shows where the tracker decides they began.
 *
 *   npx tsx poc/recitation/node/midstart.ts <session folder> <first clip>
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { skeleton } from "../../../src/recitation/follow/arabic";
import { Tracker } from "../../../src/recitation/follow/tracker";

const dir = join(__dirname, "..", "cache", "phone", process.argv[2]);
const from = +(process.argv[3] ?? 0);
const files = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
const head = JSON.parse(readFileSync(join(dir, files[0]), "utf8"));
const words = (head.words as string[]).map((w, i) => ({ key: skeleton(w), heard: w, ayah: 0, pos: i + 1 }));
const tr = new Tracker(words as never, 0);
const clips = files.slice(1).map((f) => JSON.parse(readFileSync(join(dir, f), "utf8"))).filter((c) => !c.prompt);
// Where the reciter really was at that clip: where following had got to in the original session.
console.log(`starting from clip ${from}; there the original session was at word ${clips[from]?.cursor}`);
for (const c of clips.slice(from)) {
  const check = tr.update(c.heard);
  if (check) tr.confirm(check.flagged, check.from, "");
  if (tr.begun >= 0) break;
}
console.log(`began at word ${tr.begun} (${words[tr.begun]?.heard}); flagged before it: ${tr.status.slice(0, Math.max(tr.begun, 0)).filter((s) => s !== "todo").length}`);
