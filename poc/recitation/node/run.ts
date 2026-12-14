/**
 * Runs the app's follow-along engine (src/recitation/follow) over real reciters, the recording fed in a
 * second at a time as if from the microphone, every hearing made by whisper.cpp (hear_server.py) with
 * the model the app downloads. Hearings are cached, so a rerun after a change to the engine is quick.
 *
 *   npx tsx poc/recitation/node/run.ts [case ...]      (hear_server.py must be running)
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { settledStatus } from "../../../src/recitation/follow/settle";
import { expectedFromQuranCom, FollowSession, rms, SAMPLE_RATE, STEP_SECONDS, WINDOW_SECONDS } from "../../../src/recitation/follow/session";

const CASES = join(__dirname, "..", "cache", "cases");
// STEP=0.5 hears every half second, as the app does (STEP_SECONDS); hearings at the same instants are shared.
const STEP = +(process.env.STEP ?? STEP_SECONDS);
// HEAR=tiny hears with quran-asr-tiny (tiny_server.py, port 4333) instead of whisper (hear_server.py).
const WINDOW = +(process.env.WINDOW ?? WINDOW_SECONDS);
const HEAR = process.env.HEAR ?? "whisper";
const PORT = HEAR === "tiny" ? 4333 : 4331;
const ALL = ["mulk-alafasy", "naba-alafasy", "naba-husary", "naba-noisy", "mulk-planted", "naba-planted"];

async function main() {
  const which = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const out: unknown[] = [];
  for (const name of which.length ? which : ALL) out.push(await run(name));
  writeFileSync(join(CASES, "..", "node-results.json"), JSON.stringify(out, null, 1));
}

async function run(name: string) {
  const meta = JSON.parse(readFileSync(join(CASES, `${name}.json`), "utf8"));
  const buf = readFileSync(join(CASES, `${name}.f32`));
  const audio = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  const words = expectedFromQuranCom(meta.verses);
  const cachePath = join(CASES, HEAR === "whisper" ? `${name}.hearings.json` : `${name}.${HEAR}.hearings.json`);
  const cache: Record<string, string> = existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, "utf8")) : {};
  let end = 0, served = 0, fresh = 0;
  const hear = async (pcm: Float32Array, prompt = "") => {
    const key = `${WINDOW === 8 ? "" : `w${WINDOW}:`}${end}|${createHash("md5").update(prompt).digest("hex").slice(0, 10)}`;
    if (key in cache) return served++, cache[key];
    const r = await fetch(`http://127.0.0.1:${PORT}/hear`, {
      method: "POST",
      headers: { "X-Prompt": encodeURIComponent(prompt) },
      body: new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength),
    });
    fresh++;
    return (cache[key] = await r.text());
  };
  const session = new FollowSession<Float32Array>(words, 0, hear);
  const t0 = Date.now();
  // The lead (what the screen shows): how far it runs ahead of the cursor, and how often it steps back.
  let lastLead = 0, back = 0, backWords = 0, aheadSum = 0, ticks = 0;
  // Against the truth (each word's start in the recording, from quran.com): how far the marker runs
  // ahead of the words begun so far, and how far it trails them.
  const timingPath = join(CASES, `${name}.timings.json`);
  const starts: number[] | null = existsSync(timingPath) ? JSON.parse(readFileSync(timingPath, "utf8")).map((t: [number, number]) => t[0]) : null;
  // Words shown as a mistake at any moment, even if put right later (what the reciter sees flash).
  const everFlagged = new Set<number>();
  // ...and with the app's rule for what it shows (settle.ts).
  const everShown = new Set<number>();
  let truthTicks = 0, aheadMax = 0, ahead2 = 0, lagSum = 0;
  for (let i = 1; ; i++) {
    const t = i * STEP;
    end = Math.min(Math.round(t * SAMPLE_RATE), audio.length);
    const last = end >= audio.length;
    const clip = audio.subarray(Math.max(0, end - WINDOW * SAMPLE_RATE), end);
    await session.step(clip, rms(clip.subarray(Math.max(0, clip.length - SAMPLE_RATE))), last);
    const tr = session.tracker;
    tr.status.forEach((x, k) => (x === "missed" || x === "wrong") && everFlagged.add(k));
    settledStatus(tr.status, false).forEach((x, k) => (x === "missed" || x === "wrong") && everShown.add(k));
    if (tr.lead < lastLead) back++, backWords += lastLead - tr.lead;
    lastLead = tr.lead;
    aheadSum += tr.lead - tr.cursor;
    ticks++;
    if (starts && starts.length === words.length && session.hearings > 0) {
      const said = starts.filter((x) => x <= t).length; // words begun by now
      const ahead = tr.lead - said; // > 0: the marker is on a word not yet begun, past the next one
      aheadMax = Math.max(aheadMax, ahead);
      if (ahead >= 2) ahead2++;
      if (process.env.WHY === "all" && t <= +(process.env.UNTIL ?? 12)) console.log(`   t ${t.toFixed(1)} said ${said} lead ${tr.lead} cursor ${tr.cursor} st ${tr.status.slice(0, 16).map((x) => x[0]).join("")} | ${session.lastHeard}`);
      if (process.env.WHY && ahead >= 2) console.log(`   ahead ${ahead} at ${t.toFixed(1)}s: said ${said} (${words[said - 1]?.heard}), lead ${tr.lead} (${words[tr.lead]?.heard}), cursor ${tr.cursor}; heard: ${session.lastHeard}`);
      lagSum += Math.max(0, said - 1 - tr.lead);
      truthTicks++;
    }
    if (fresh && fresh % 50 === 0) writeFileSync(cachePath, JSON.stringify(cache));
    if (last) break;
  }
  writeFileSync(cachePath, JSON.stringify(cache));

  const st = session.tracker.status;
  const count = (s: string) => st.filter((x) => x === s).length;
  const r: Record<string, unknown> = {
    name: meta.title,
    words: words.length,
    followed: +((100 * st.filter((s) => s !== "todo").length) / words.length).toFixed(1),
    ok: count("ok"), missed: count("missed"), wrong: count("wrong"), unsure: count("unsure"), todo: count("todo"),
    hearings: session.hearings,
    ...(truthTicks ? { true_ahead_max: aheadMax, true_ahead2_pct: +((100 * ahead2) / truthTicks).toFixed(1), true_lag: +(lagSum / truthTicks).toFixed(2) } : {}),
    lead_ahead: +(aheadSum / ticks).toFixed(2), lead_back: back, lead_back_words: backWords, fresh, cached: served, took_s: Math.round((Date.now() - t0) / 1000),
  };
  const planted = meta.planted as { missed: number[]; wrong: number[] } | null;
  if (planted) {
    const all = new Set([...planted.missed, ...planted.wrong]);
    r.caught_missed = `${planted.missed.filter((i) => st[i] === "missed").length}/${planted.missed.length}`;
    r.caught_wrong = `${planted.wrong.filter((i) => st[i] === "wrong" || st[i] === "missed").length}/${planted.wrong.length}`;
    r.unsure_on_mistakes = [...all].filter((i) => st[i] === "unsure").length;
    r.false_flags = st.filter((s, i) => (s === "missed" || s === "wrong") && !all.has(i)).length;
    r.flashed = [...everFlagged].filter((i) => !all.has(i)).length;
    r.shown_false = [...everShown].filter((i) => !all.has(i)).length;
    r.unsure_on_correct = st.filter((s, i) => s === "unsure" && !all.has(i)).length;
  } else {
    r.false_flags = count("missed") + count("wrong");
    r.flashed = everFlagged.size;
    r.shown_false = everShown.size;
  }
  console.log(JSON.stringify(r));
  const plantedSet = new Set(planted ? [...planted.missed, ...planted.wrong] : []);
  st.forEach((s, i) => {
    if (s === "missed" || s === "wrong" || s === "unsure" || plantedSet.has(i)) {
      const w = words[i];
      console.log(`   ${i} ${w.ayah}:${w.pos} ${w.heard}  ${s}${plantedSet.has(i) ? " (planted)" : ""}${session.tracker.heardAs.has(i) ? "  heard " + session.tracker.heardAs.get(i) : ""}`);
    }
  });
  return { ...r, status: st };
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
