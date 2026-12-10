"""
Fine-tunes quran-asr-tiny (Abdou/quran-asr-tiny, MIT) for the app's follow-along, on a Kaggle GPU.

What it trains on: tarteel-ai/tlog (CC-BY-4.0), ordinary people reciting into their phones, only
the shards the base model never saw (and never the 60 shards eval_tlog.py tests on). Every clip's
label is checked against what the base model hears, as upstream's prepare.py does.

What it teaches, on top of plain recitation:
  - quiet voices: lower gains and a microphone noise floor under them;
  - mistakes: a word cut out (the model must not write the memorised word back), a word swapped
    for one from another clip, and two ayahs that aren't consecutive joined together.

What it reports: letter and word error on held-out tlog clips (eval_tlog's test set), and how
often the model "fills in" a word that was cut out of the audio, for the shipped model and the
new one, both as int8 ONNX through sherpa-onnx (as the phone runs them).

    python finetune.py                      # the whole run (Kaggle: about 3 to 5 hours)
    python finetune.py --quick              # 2 shards and 300 steps, to check everything works
    python finetune.py --selftest clips.jsonl   # no download, CPU: tests the code paths locally

Output (--out): model.int8.onnx, tokens.txt, model.pt (fine-tuned weights), results.json,
NOTICE.txt (attribution for tlog), train_log.csv.
"""
import argparse
import copy
import csv
import json
import math
import os
import random
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from types import SimpleNamespace

import numpy as np

BASE_REPO = "Abdou/quran-asr-tiny"
BASE_REVISION = "a291b33fd5a31cc4f212363ee1ba2d56d9710b49"  # what the app ships (src/recitation/follow/model.ts)
TLOG_REPO = "tarteel-ai/tlog"
FRAME = 640  # samples per model output frame (10 ms features, 4x subsampling, 16 kHz)


def log(*args):
    print(time.strftime("%H:%M:%S"), *args, flush=True)


# ----------------------------------------------------------------------------------------------
# Setup


def fetch_base(work):
    """The shipped model (weights + int8 ONNX) and its training code, at the pinned revision."""
    from huggingface_hub import snapshot_download

    base = snapshot_download(BASE_REPO, revision=BASE_REVISION, local_dir=os.path.join(work, "base"),
                             allow_patterns=["code/*", "model.pt", "model.int8.onnx", "tokens.txt", "LICENSE"])
    sys.path.insert(0, os.path.join(base, "code"))
    return base


def load_model(path, device):
    import torch
    from quran_asr import config as config_mod, model as model_mod, text

    ckpt = torch.load(path, map_location="cpu", weights_only=True)
    cfg = dict(ckpt["model_config"])
    cfg.setdefault("subsampling_channels", 256)
    model = model_mod.build(config_mod._wrap(cfg), len(text.VOCAB))
    model.load_state_dict(ckpt["model"])
    return model.to(device), cfg, ckpt


# ----------------------------------------------------------------------------------------------
# Data


def pick_shards(n):
    """n tlog shards the base model never trained on, spread over the dataset (sorted by surah)."""
    import eval_tlog

    test, _ = eval_tlog.test_shards(0)
    usable = [s for s in range(eval_tlog.SHARDS) if s not in set(test)]

    def spread(k):
        k = min(k, len(usable))
        return {usable[int(i * len(usable) / k)] for i in range(k)}

    seen = set()
    for k in (73, 150, 200):  # the README and full.yaml give different counts: avoid all of them
        seen |= spread(k)
    fresh = [s for s in usable if s not in seen]
    n = min(n, len(fresh))
    log(f"tlog: {len(usable)} usable shards, {len(seen)} possibly seen by the base model, "
        f"{len(fresh)} fresh; taking {n}")
    return [fresh[int(i * len(fresh) / n)] for i in range(n)]


def save_shard(parquet, shard, data_dir):
    """Writes a tlog parquet file's clips to data_dir/audio/<shard>/ and returns their entries."""
    import pyarrow.parquet as pq
    import soundfile as sf
    from quran_asr import text

    folder = os.path.join(data_dir, "audio", f"{shard:05d}")
    os.makedirs(folder, exist_ok=True)
    kept = []
    for batch in pq.ParquetFile(parquet).iter_batches(batch_size=128, columns=["audio", "label"]):
        for row in batch.to_pylist():
            a = row["audio"] or {}
            name = os.path.basename(a.get("path") or "")
            try:
                sura, aya = (int(v) for v in name.split("_")[:2])
            except ValueError:
                continue
            label = text.normalize(row["label"] or "")
            if not a.get("bytes") or not label:
                continue
            path = os.path.join(folder, name)
            with open(path, "wb") as f:
                f.write(a["bytes"])
            try:
                duration = sf.info(path).duration
            except Exception:  # noqa: BLE001 (unreadable)
                os.remove(path)
                continue
            if 1.0 <= duration <= 30.0:
                kept.append(dict(path=path, shard=shard, sura=sura, aya=aya, text=label,
                                 duration=round(duration, 3), riwaya="hafs", source="tlog"))
            else:
                os.remove(path)
    os.remove(parquet)
    return kept


def download_tlog(shards, data_dir, token):
    from huggingface_hub import hf_hub_download

    listing = os.path.join(data_dir, "clips.jsonl")
    if os.path.exists(listing):
        entries = [json.loads(l) for l in open(listing, encoding="utf-8")]
        if {e["shard"] for e in entries} >= set(shards) - {-1}:
            log(f"tlog: {len(entries)} clips already downloaded")
            return entries
    parquet_dir = os.path.join(data_dir, "parquet")

    def fetch(shard):
        name = f"data/clean-{shard:05d}-of-00411.parquet"
        return shard, hf_hub_download(TLOG_REPO, name, repo_type="dataset", token=token, local_dir=parquet_dir)

    # Each shard's clips are listed as it's saved, so a run stopped part way (a cloud machine
    # restarting) picks up with the shards it hadn't finished.
    def done_list(shard):
        return os.path.join(data_dir, "audio", f"{shard:05d}", "clips.jsonl")

    entries, started = [], time.time()
    todo = []
    for sh in shards:
        if os.path.exists(done_list(sh)):
            entries += [json.loads(l) for l in open(done_list(sh), encoding="utf-8")]
        else:
            todo.append(sh)
    if len(todo) < len(shards):
        log(f"tlog: {len(shards) - len(todo)} shards already downloaded, {len(todo)} to go")
    with ThreadPoolExecutor(4) as pool:
        futures = [pool.submit(fetch, s) for s in todo]
        for k, future in enumerate(as_completed(futures), 1):
            shard, parquet = future.result()
            got = save_shard(parquet, shard, data_dir)
            with open(done_list(shard), "w", encoding="utf-8") as f:
                for e in got:
                    f.write(json.dumps(e, ensure_ascii=False) + "\n")
            entries += got
            log(f"  shard {shard}: {len(got)} clips [{k}/{len(todo)}, {(time.time() - started) / 60:.0f} min]")
    with open(listing, "w", encoding="utf-8") as f:
        for e in entries:
            f.write(json.dumps(e, ensure_ascii=False) + "\n")
    return entries


# ----------------------------------------------------------------------------------------------
# Forced alignment: where each word is in a clip (for cutting and swapping words)


def ctc_align(lp, tokens):
    """Viterbi CTC alignment. lp: [T, V] log-probs; tokens: label ids. Returns the state per frame
    (odd = tokens[(state - 1) // 2], even = blank), or None if the label can't fit."""
    L, T = len(tokens), lp.shape[0]
    if L == 0 or T < L:
        return None
    S = 2 * L + 1
    ext = np.zeros(S, dtype=np.int64)
    ext[1::2] = tokens
    skip = np.zeros(S, dtype=bool)
    skip[3::2] = ext[3::2] != ext[1:-2:2]
    emit = lp[:, ext]
    neg = -1e30
    dp = np.full(S, neg)
    dp[0], dp[1] = emit[0, 0], emit[0, 1]
    back = np.zeros((T, S), dtype=np.int8)
    for t in range(1, T):
        one = np.concatenate(([neg], dp[:-1]))
        two = np.where(skip, np.concatenate(([neg, neg], dp[:-2])), neg)
        stack = np.stack([dp, one, two])
        arg = stack.argmax(0)
        back[t] = arg
        dp = stack[arg, np.arange(S)] + emit[t]
    end = S - 1 if dp[S - 1] >= dp[S - 2] else S - 2
    if dp[end] < -1e20:
        return None
    path = np.empty(T, dtype=np.int64)
    s = end
    for t in range(T - 1, -1, -1):
        path[t] = s
        s -= int(back[t, s])  # int(): NumPy 2 would keep the result int8, which overflows past 127 states
    return path


def word_spans(path, label):
    """[(first frame, last frame)] of each word of the label, from an alignment."""
    from quran_asr import text

    word_of, w = [], 0
    for c in label:
        if c == " ":
            word_of.append(-1)
            w += 1
        else:
            word_of.append(w)
    spans = [[None, None] for _ in range(w + 1)]
    for t, s in enumerate(path):
        if s % 2:
            k = word_of[(s - 1) // 2]
            if k >= 0:
                if spans[k][0] is None:
                    spans[k][0] = t
                spans[k][1] = t
    if any(a is None for a, _ in spans):
        return None
    assert len(text.encode(label)) == len(word_of)
    return [tuple(s) for s in spans]


def check_labels(model, entries, hafs, device, max_error, workers):
    """Keeps the clips whose audio matches a label (their file's ayah, a neighbour, or two, with a
    basmala/isti'adha), as upstream's prepare.py does, and aligns their words."""
    import torch
    from torch.utils.data import DataLoader

    import prepare
    from quran_asr import data, model as model_mod, text

    model.eval()
    loader = DataLoader(data.RecitationDataset(entries), batch_sampler=data.DurationBatchSampler(entries, 400, 1.0, False),
                        collate_fn=data.collate, num_workers=workers)
    kept, aligned, started = [], 0, time.time()
    amp = device.type == "cuda"
    with torch.no_grad(), torch.autocast(device.type, dtype=torch.float16, enabled=amp):
        for x, lens, _t, _tl, idx in loader:
            lp, out_lens = model(x.to(device), lens.to(device))
            lp = lp.float().cpu().numpy()
            for row, (ids, i) in enumerate(zip(model_mod.greedy_decode(torch.from_numpy(lp), out_lens), idx)):
                e = dict(entries[i])
                err, label = prepare.best_label(e, text.decode(ids), hafs)
                if err > max_error:
                    continue
                e["text"], e["error"] = label, round(err, 3)
                if err <= 0.12:  # a confident read: its word positions are trustworthy
                    path = ctc_align(lp[row, : int(out_lens[row])], text.encode(label))
                    spans = word_spans(path, label) if path is not None else None
                    if spans:
                        e["spans"] = spans
                        aligned += 1
                kept.append(e)
    log(f"labels: kept {len(kept)} of {len(entries)} clips (error <= {max_error}), {aligned} aligned, "
        f"{(time.time() - started) / 60:.0f} min")
    return kept


# ----------------------------------------------------------------------------------------------
# Mistakes made on purpose


def frame_sample(f):
    return int(f * FRAME + FRAME // 2)


def crossfade(a, b, n=160):
    n = min(n, len(a), len(b))
    if n < 2:
        return np.concatenate([a, b])
    ramp = np.linspace(0, 1, n, dtype=np.float32)
    mid = a[-n:] * (1 - ramp) + b[:n] * ramp
    return np.concatenate([a[:-n], mid, b[n:]])


def word_bounds(spans, k, n_samples):
    """Sample range of word k: from halfway between it and the previous word to halfway between it
    and the next one."""
    lo = 0 if k == 0 else frame_sample((spans[k - 1][1] + spans[k][0] + 1) / 2)
    hi = n_samples if k == len(spans) - 1 else frame_sample((spans[k][1] + spans[k + 1][0] + 1) / 2)
    return max(0, lo), min(n_samples, hi)


def cut_word(wave, e, rng):
    """Drops a word from the middle of the clip: the audio runs straight from the word before to
    the word after, and the label leaves it out (the model must not write it back from memory)."""
    words, spans = e["text"].split(), e["spans"]
    if len(words) < 3:
        return None
    k = int(rng.integers(1, len(words) - 1))
    lo, hi = word_bounds(spans, k, len(wave))
    if hi - lo < FRAME:
        return None
    return crossfade(wave[:lo], wave[hi:]), " ".join(words[:k] + words[k + 1:]), k


def swap_word(wave, e, other_wave, other, rng):
    """Replaces a word with a different word from another clip (a changed word)."""
    from quran_asr import text

    words, spans = e["text"].split(), e["spans"]
    owords, ospans = other["text"].split(), other["spans"]
    k = int(rng.integers(0, len(words)))
    choices = [j for j, w in enumerate(owords)
               if len(text.skeleton(w)) >= 2 and text.skeleton(w) != text.skeleton(words[k])]
    if not choices:
        return None
    j = choices[int(rng.integers(0, len(choices)))]
    lo, hi = word_bounds(spans, k, len(wave))
    olo, ohi = word_bounds(ospans, j, len(other_wave))
    if ohi - olo < FRAME:
        return None
    piece = other_wave[olo:ohi]
    piece = piece * (np.sqrt(np.mean(wave[lo:hi] ** 2) + 1e-9) / (np.sqrt(np.mean(piece ** 2)) + 1e-9))
    out = crossfade(crossfade(wave[:lo], piece.astype(np.float32)), wave[hi:])
    return out, " ".join(words[:k] + [owords[j]] + words[k + 1:])


# ----------------------------------------------------------------------------------------------
# Training data


class FineTuneSet:
    """(features, tokens, index) with phone-like degradation, quiet voices and planted mistakes."""

    def __init__(self, entries, aug, spec, seed, mistakes):
        self.entries, self.aug, self.spec, self.seed, self.mistakes = entries, aug, spec, seed, mistakes
        self.epoch = 0
        self.aligned = [i for i, e in enumerate(entries) if e.get("spans")]
        self.by_sura = {}
        for i, e in enumerate(entries):
            self.by_sura.setdefault(e["sura"], []).append(i)

    def __len__(self):
        return len(self.entries)

    def set_epoch(self, epoch):
        self.epoch = epoch

    def __getitem__(self, i):
        for j in range(i, i + 8):
            try:
                return self._item(j % len(self.entries))
            except Exception as err:  # noqa: BLE001
                print(f"  skipping {self.entries[j % len(self.entries)]['path']}: {type(err).__name__}: {err}",
                      flush=True)
        return self._item(i)

    def _item(self, i):
        import soxr
        import torch
        from quran_asr import audio, data, features, text

        e = self.entries[i]
        rng = audio.rng_for((self.seed, self.epoch, i))
        wave, label = audio.load(e["path"]), e["text"]
        r = rng.random()
        m = self.mistakes
        if e.get("spans") and r < m.cut:
            got = cut_word(wave, e, rng)
            if got:
                wave, label, _ = got
        elif e.get("spans") and r < m.cut + m.swap and self.aligned:
            other = self.entries[self.aligned[int(rng.integers(0, len(self.aligned)))]]
            got = swap_word(wave, e, audio.load(other["path"]), other, rng)
            if got:
                wave, label = got
        elif r < m.cut + m.swap + m.join:
            # Two ayahs of the same surah that aren't consecutive: a skipped stretch.
            later = [j for j in self.by_sura.get(e["sura"], []) if self.entries[j]["aya"] > e["aya"] + 1
                     and self.entries[j]["duration"] + e["duration"] < 28]
            if later:
                other = self.entries[later[int(rng.integers(0, len(later)))]]
                second = audio.load(other["path"])
                second *= (np.sqrt(np.mean(wave ** 2)) + 1e-9) / (np.sqrt(np.mean(second ** 2)) + 1e-9)
                gap = np.zeros(int(rng.uniform(0.2, 0.9) * audio.SAMPLE_RATE), dtype=np.float32)
                wave, label = np.concatenate([wave, gap, second.astype(np.float32)]), label + " " + other["text"]

        speed = audio.pick_speed(self.aug, rng)
        if speed != 1.0:
            wave = soxr.resample(wave, audio.SAMPLE_RATE, audio.SAMPLE_RATE / speed, quality="HQ")
        letters = len(label.replace(" ", ""))
        wave = audio.time_stretch(wave, audio.pick_tempo(self.aug, rng, len(wave) / audio.SAMPLE_RATE, letters))
        wave = audio.augment(wave, self.aug, rng)
        if rng.random() < self.aug.floor_prob:
            # A phone microphone's own hiss under a quiet voice: fixed level, so it matters more
            # the quieter the voice is.
            level = 10 ** (rng.uniform(*self.aug.floor_db) / 20)
            wave = np.clip(wave + rng.standard_normal(len(wave)).astype(np.float32) * level, -1, 1)
        feats = features.fbank(torch.from_numpy(np.ascontiguousarray(wave, dtype=np.float32)))
        feats = data.spec_augment(feats, self.spec, rng)
        return feats, torch.tensor(text.encode(label), dtype=torch.long), i


def worker_init(_):
    import torch

    torch.set_num_threads(1)


# ----------------------------------------------------------------------------------------------
# Evaluation


def planted_cuts(clips, model, device, seed=7):
    """For held-out clips: the same clip with one word cut out, its label, and the words around the
    cut ({wave, label, before, word, after}). Aligned with the base model, once."""
    import torch
    from quran_asr import audio, features, model as model_mod, text

    rng = np.random.default_rng(seed)
    out = []
    model.eval()
    for c in clips:
        if len(c["text"].split()) < 4:
            continue
        wave = audio.load(c["path"])
        f = features.fbank(torch.from_numpy(wave))
        with torch.no_grad():
            lp, lens = model(f[None].to(device), torch.tensor([f.shape[0]], device=device))
        lp = lp[0, : int(lens[0])].float().cpu().numpy()
        heard = text.decode(model_mod.greedy_decode(torch.from_numpy(lp)[None], lens.cpu())[0])
        c_err = text.error_counts(heard, c["text"])
        if c_err[4] / max(1, c_err[5]) > 0.12:
            continue
        path = ctc_align(lp, text.encode(c["text"]))
        spans = word_spans(path, c["text"]) if path is not None else None
        if not spans:
            continue
        got = cut_word(wave, dict(c, spans=spans), rng)
        if not got:
            continue
        words = c["text"].split()
        cut_wave, label, k = got
        out.append(dict(wave=cut_wave, label=label, before=words[k - 1], word=words[k], after=words[k + 1]))
    return out


def filled_in(hyp, cut):
    """True if the transcript has the cut word back between its neighbours."""
    from quran_asr import text

    sk = [text.skeleton(w) for w in hyp.split()]
    want = [text.skeleton(cut["before"]), text.skeleton(cut["word"]), text.skeleton(cut["after"])]
    return any(sk[i: i + 3] == want for i in range(len(sk) - 2))


def evaluate(run, clips, cuts):
    """run(wave) -> text. Letter/word error on clips, and the share of cut words written back."""
    import eval_tlog
    from quran_asr import audio

    pairs = [(run(audio.load(c["path"])), c["text"]) for c in clips]
    s = eval_tlog.scores(pairs)
    if cuts:
        s["filled_in"] = 100 * sum(filled_in(run(c["wave"]), c) for c in cuts) / len(cuts)
    return {k: round(float(v), 2) for k, v in s.items()}


def torch_runner(model, device):
    import torch
    from quran_asr import features, model as model_mod, text

    def run(wave):
        f = features.fbank(torch.from_numpy(np.ascontiguousarray(wave, dtype=np.float32)))
        with torch.no_grad():
            lp, lens = model(f[None].to(device), torch.tensor([f.shape[0]], device=device))
        return text.decode(model_mod.greedy_decode(lp.float(), lens)[0])
    return run


def sherpa_runner(onnx_path, tokens):
    import export
    from quran_asr import text

    rec = export.sherpa_recognizer(onnx_path, tokens)
    return lambda wave: text.normalize(export.sherpa_text(rec, np.ascontiguousarray(wave, dtype=np.float32)))


# ----------------------------------------------------------------------------------------------


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--work", default="/tmp/ft", help="downloads and clips (not kept)")
    p.add_argument("--out", default="/kaggle/working/out", help="results (kept)")
    p.add_argument("--shards", type=int, default=60, help="fresh tlog shards (~970 clips, ~165 MB each)")
    p.add_argument("--epochs", type=float, default=4)
    p.add_argument("--lr", type=float, default=1.0e-4)
    p.add_argument("--warmup", type=int, default=300)
    p.add_argument("--batch-seconds", type=float, default=200, help="audio per batch (360 runs out of a T4's 15 GB)")
    p.add_argument("--workers", type=int, default=os.cpu_count() or 4)
    p.add_argument("--max-error", type=float, default=0.35)
    p.add_argument("--test-clips", type=int, default=200)
    p.add_argument("--hours", type=float, default=8.0, help="stop training after this long, then export")
    p.add_argument("--eval-every", type=int, default=1000)
    p.add_argument("--save-every", type=int, default=250, help="steps between resume checkpoints (last.pt)")
    p.add_argument("--quick", action="store_true", help="2 shards, 300 steps")
    p.add_argument("--selftest", help="a jsonl of local clips {path, sura, aya, text}: no download, tiny run")
    args = p.parse_args()
    if args.quick:
        args.shards, args.eval_every, args.test_clips = 2, 150, 40
    os.makedirs(args.work, exist_ok=True)
    os.makedirs(args.out, exist_ok=True)

    import torch

    base = fetch_base(args.work)
    import export
    from quran_asr import audio, data, model as model_mod, quran, text

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    log(f"device: {torch.cuda.get_device_name(0) if device.type == 'cuda' else 'cpu'}, "
        f"{args.workers} data workers")
    token = os.environ.get("HF_TOKEN")
    data_dir = os.path.join(args.work, "data")
    os.makedirs(data_dir, exist_ok=True)
    hafs = quran.load_hafs(data_dir)

    model, model_cfg, ckpt = load_model(os.path.join(base, "model.pt"), device)
    log(f"base model: step {ckpt.get('step')}, {model_mod.count_parameters(model) / 1e6:.1f}M parameters")

    # Clips: tlog's fresh shards (or local ones for --selftest), held-out validation, test set.
    if args.selftest:
        raw = [dict(json.loads(l), riwaya="hafs", source="local", shard=-1) for l in open(args.selftest, encoding="utf-8")]
        for e in raw:
            e["text"] = text.normalize(e["text"])
            e["duration"] = len(audio.load(e["path"])) / audio.SAMPLE_RATE
        test = raw[:6]
        raw = raw[6:]
    else:
        import eval_tlog

        test_dir = os.path.join(data_dir, "tlog_test")
        if not os.path.exists(os.path.join(test_dir, "manifest.jsonl")):
            log("building the test set from eval_tlog's 60 test shards")
            eval_tlog.build(test_dir, args.test_clips, 0)
        test = [dict(json.loads(l)) for l in open(os.path.join(test_dir, "manifest.jsonl"), encoding="utf-8")]
        for c in test:
            c["path"], c["riwaya"] = os.path.join(test_dir, c["file"]), "hafs"
        raw = download_tlog(pick_shards(args.shards), data_dir, token)

    labelled_path = os.path.join(data_dir, "labelled.jsonl")
    if os.path.exists(labelled_path) and not args.selftest:
        entries = [json.loads(l) for l in open(labelled_path, encoding="utf-8")]
    else:
        entries = check_labels(model, raw, hafs, device, 1.0 if args.selftest else args.max_error, args.workers)
        with open(labelled_path, "w", encoding="utf-8") as f:
            for e in entries:
                f.write(json.dumps(e, ensure_ascii=False) + "\n")
    shards = sorted({e["shard"] for e in entries})
    if len(shards) > 2:
        held = shards[len(shards) // 2]  # one whole shard for validation: other speakers than training
        valid = [e for e in entries if e["shard"] == held][:300]
        train = [e for e in entries if e["shard"] != held]
    else:
        random.Random(0).shuffle(entries)
        valid, train = entries[: max(2, len(entries) // 20)], entries[max(2, len(entries) // 20):]
    log(f"train {len(train)} clips ({data.hours(train):.1f} h), valid {len(valid)}, test {len(test)}")

    # tlog's file names often give the wrong ayah, which swamps the test score for both models: also
    # score a relabelled copy (each clip's ayah or a neighbour, as for training; no match, left out).
    test_clean = test if args.selftest else check_labels(model, test, hafs, device, args.max_error, 0)
    cuts_valid = planted_cuts(valid, model, device)
    cuts_test = planted_cuts(test, model, device, seed=11)
    log(f"planted cuts: {len(cuts_valid)} valid, {len(cuts_test)} test")

    # A run stopped part way (a cloud machine restarting) carries on from its last checkpoint.
    last_path = os.path.join(args.out, "last.pt")
    resume = torch.load(last_path, map_location="cpu", weights_only=True) if os.path.exists(last_path) else None
    if resume:
        before = resume["before"]
        log(f"resuming from step {resume['step']} (epoch {resume['epoch']})")
    else:
        before = evaluate(torch_runner(model.eval(), device), valid, cuts_valid)
    log(f"base model on valid: {before}")

    # Training.
    aug = SimpleNamespace(speeds=[0.9, 1.0, 1.1], speed_prob=0.5, tempo_prob=0.35, tempo_range=[0.8, 2.0],
                          max_letters_per_second=12, gain_db=[-26, 6], noise_prob=0.5, noise_snr_db=[5, 35],
                          reverb_prob=0.4, reverb_rt60=[0.15, 0.8], lowpass_prob=0.4, lowpass_hz=[3400, 7500],
                          floor_prob=0.35, floor_db=[-66, -48])
    spec = SimpleNamespace(freq_masks=2, freq_mask_max=24, time_masks=8, time_mask_max=40, time_mask_ratio=0.05)
    mistakes = SimpleNamespace(cut=0.15, swap=0.10, join=0.10)
    train_set = FineTuneSet(train, aug, spec, 42, mistakes)
    sampler = data.DurationBatchSampler(train, args.batch_seconds, 1.0, True, 42)
    loader = torch.utils.data.DataLoader(train_set, batch_sampler=sampler, collate_fn=data.collate,
                                         num_workers=args.workers, worker_init_fn=worker_init,
                                         pin_memory=device.type == "cuda", persistent_workers=False,  # each epoch: fresh workers see the new epoch
                                         prefetch_factor=4 if args.workers > 0 else None)
    total = int(args.epochs * len(sampler))
    if args.quick:
        total = 300
    if args.selftest:
        total, args.eval_every, args.save_every = 6, 3, 3
    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-3)
    amp = device.type == "cuda"
    scaler = torch.amp.GradScaler("cuda", enabled=amp)

    def lr_at(step):
        if step < args.warmup:
            return args.lr * (step + 1) / args.warmup
        prog = min(1.0, (step - args.warmup) / max(1, total - args.warmup))
        return args.lr * (0.1 + 0.9 * 0.5 * (1 + math.cos(math.pi * prog)))

    def save(path, step, score):
        torch.save({"model": {k: v.detach().cpu() for k, v in model.state_dict().items()},
                    "model_config": model_cfg, "step": step, "valid": score}, path)

    best_path = os.path.join(args.out, "model.pt")
    best_score = before["words"] + 0.5 * before.get("filled_in", 0)
    best = dict(before, step=0)
    started, step, epoch, losses = time.time(), 0, 0, []
    if resume:
        model.load_state_dict(resume["model"])
        opt.load_state_dict(resume["opt"])
        scaler.load_state_dict(resume["scaler"])
        step, best_score, best = resume["step"], resume["best_score"], resume["best"]
        # The stopped epoch is not finished part way: the next one begins (its clips shuffled anew).
        epoch = resume["epoch"] + 1
        started = time.time() - resume["elapsed"]
    else:
        save(best_path, 0, before)
    log_file = open(os.path.join(args.out, "train_log.csv"), "a" if resume else "w", newline="")
    writer = csv.writer(log_file)
    if not resume:
        writer.writerow(["step", "loss", "lr", "valid_letters", "valid_words", "valid_filled_in"])

    def checkpoint():
        tmp = last_path + ".tmp"
        torch.save({"model": {k: v.detach().cpu() for k, v in model.state_dict().items()}, "opt": opt.state_dict(),
                    "scaler": scaler.state_dict(), "step": step, "epoch": epoch, "best_score": best_score,
                    "best": best, "before": before, "elapsed": time.time() - started}, tmp)
        os.replace(tmp, last_path)
    log(f"training: {total} steps ({len(sampler)} per epoch), lr {args.lr}")
    stop = False
    while step < total and not stop:
        sampler.set_epoch(epoch)
        train_set.set_epoch(epoch)
        model.train()
        for x, lens, targets, target_lens, _idx in loader:
            for g in opt.param_groups:
                g["lr"] = lr_at(step)
            x, lens = x.to(device, non_blocking=True), lens.to(device, non_blocking=True)
            opt.zero_grad(set_to_none=True)
            try:
                with torch.autocast(device.type, dtype=torch.float16, enabled=amp):
                    lp, out_lens = model(x, lens)
                loss = torch.nn.functional.ctc_loss(lp.float().transpose(0, 1), targets.to(device), out_lens,
                                                    target_lens.to(device), blank=0, reduction="sum",
                                                    zero_infinity=True) / target_lens.sum().clamp(min=1)
                scaler.scale(loss).backward()
            except torch.OutOfMemoryError:
                lp = out_lens = loss = None  # drop the half-built graph, or every later batch runs out too
                opt.zero_grad(set_to_none=True)
                torch.cuda.empty_cache()
                log("  skipped a batch that ran out of GPU memory")
                continue
            scaler.unscale_(opt)
            torch.nn.utils.clip_grad_norm_(model.parameters(), 5.0)
            scaler.step(opt)
            scaler.update()
            step += 1
            losses.append(loss.item())
            if step % 100 == 0 or args.selftest:
                rate = step / (time.time() - started)
                log(f"step {step}/{total}  loss {sum(losses) / len(losses):.3f}  lr {lr_at(step):.2e}  "
                    f"~{(total - step) / max(rate, 1e-6) / 60:.0f} min left")
            if step % args.eval_every == 0 or step >= total:
                s = evaluate(torch_runner(model.eval(), device), valid, cuts_valid)
                model.train()
                score = s["words"] + 0.5 * s.get("filled_in", 0)
                writer.writerow([step, round(sum(losses) / max(1, len(losses)), 4), lr_at(step), s["letters"],
                                 s["words"], s.get("filled_in", "")])
                log_file.flush()
                losses = []
                mark = ""
                if score < best_score:
                    best_score, best = score, dict(s, step=step)
                    save(best_path, step, s)
                    mark = "  (best so far, saved)"
                log(f"valid at step {step}: {s}{mark}")
            if step % args.save_every == 0:
                checkpoint()
            if step >= total or time.time() - started > args.hours * 3600:
                stop = True
                break
        epoch += 1
    log_file.close()
    log(f"best: {best}")

    # Export the best weights like upstream does: ONNX for sherpa-onnx, int8.
    model, _, _ = load_model(best_path, torch.device("cpu"))
    model_mod.use_plain_attention(model).eval()
    fp32 = os.path.join(args.work, "model.onnx")
    export.export_onnx(copy.deepcopy(model), fp32)
    final = os.path.join(args.out, "model.int8.onnx")
    export.quantize(fp32, final)
    tokens = os.path.join(args.out, "tokens.txt")
    text.write_tokens(tokens)

    # Parity: sherpa-onnx (the phone's engine) reads the int8 model like PyTorch reads the weights.
    new = sherpa_runner(final, tokens)
    ref = torch_runner(model, torch.device("cpu"))
    same = sum(text.skeleton(new(audio.load(c["path"]))) == text.skeleton(ref(audio.load(c["path"])))
               for c in test[:20])
    log(f"parity: int8 sherpa-onnx matches PyTorch on {same}/{min(20, len(test))} test clips")

    # The real comparison: the shipped int8 model against the new one, on unseen phone recordings.
    shipped = sherpa_runner(os.path.join(base, "model.int8.onnx"), os.path.join(base, "tokens.txt"))
    old = evaluate(shipped, test, cuts_test)
    newer = evaluate(new, test, cuts_test)
    old_clean, new_clean = evaluate(shipped, test_clean, []), evaluate(new, test_clean, [])
    log(f"test, shipped model: {old}")
    log(f"test, fine-tuned:    {newer}")
    log(f"relabelled test ({len(test_clean)} clips), shipped: {old_clean}")
    log(f"relabelled test ({len(test_clean)} clips), fine-tuned: {new_clean}")
    results = dict(base_revision=BASE_REVISION, shards=shards, train_clips=len(train),
                   train_hours=round(data.hours(train), 2), steps=step, best=best,
                   test_clips=len(test), test_cuts=len(cuts_test), test_shipped=old, test_finetuned=newer,
                   test_relabelled_clips=len(test_clean), test_relabelled_shipped=old_clean,
                   test_relabelled_finetuned=new_clean,
                   parity=f"{same}/{min(20, len(test))}", args=vars(args))
    json.dump(results, open(os.path.join(args.out, "results.json"), "w"), indent=2)
    with open(os.path.join(args.out, "NOTICE.txt"), "w", encoding="utf-8") as f:
        f.write("Fine-tuned from quran-asr-tiny by Abdou (MIT licence), "
                f"https://huggingface.co/{BASE_REPO} at {BASE_REVISION}.\n"
                "Fine-tuning data: tlog by Tarteel AI, https://huggingface.co/datasets/tarteel-ai/tlog, "
                "licensed CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Clips were filtered, "
                "relabelled by ayah and altered (cut, joined, degraded) for training.\n")
    log(f"done: {args.out}")


if __name__ == "__main__":
    main()
