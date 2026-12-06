"""The recitation engine, in three parts:

Transcriber  turns a few seconds of audio into Arabic words, with Tarteel's Quran speech model.
Tracker      follows a recitation through the expected words: it hears the last few seconds again every
             step, lines what it heard up against the words around where the reciter is, and moves on
             only when two hearings in a row agree. Words passed over are missed; words heard as
             something else are wrong.
Finder       finds the ayah a few seconds of recitation come from, anywhere in the Quran.
"""
import time
from collections import defaultdict

import numpy as np
import torch
from transformers import GenerationConfig, WhisperForConditionalGeneration, WhisperProcessor

import arabic

MODEL = 'tarteel-ai/whisper-base-ar-quran'
SR = 16000


class Transcriber:
    def __init__(self, model=MODEL):
        torch.set_num_threads(4)
        self.proc = WhisperProcessor.from_pretrained(model)
        self.model = WhisperForConditionalGeneration.from_pretrained(model).eval()
        # the fine-tune ships an old generation config: take the one of the model it was trained from
        self.model.generation_config = GenerationConfig.from_pretrained('openai/whisper-base')
        self.calls, self.seconds = 0, 0.0

    @torch.inference_mode()
    def __call__(self, audio: np.ndarray) -> str:
        t = time.perf_counter()
        feats = self.proc(audio, sampling_rate=SR, return_tensors='pt').input_features
        ids = self.model.generate(feats, language='ar', task='transcribe', num_beams=1, max_new_tokens=120)
        text = self.proc.batch_decode(ids, skip_special_tokens=True)[0]
        self.calls += 1
        self.seconds += time.perf_counter() - t
        return text.strip()


class FastTranscriber:
    """The same model converted to CTranslate2 with 8 bit weights (cache/ct2): several times faster on a
    CPU, closer to what the phone's Neural Engine will do."""

    def __init__(self, path=None):
        import os
        from faster_whisper import WhisperModel
        path = path or os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cache', 'ct2')
        if not os.path.exists(os.path.join(path, 'tokenizer.json')):
            from huggingface_hub import hf_hub_download
            import shutil
            shutil.copy(hf_hub_download('openai/whisper-base', 'tokenizer.json'), os.path.join(path, 'tokenizer.json'))
        self.model = WhisperModel(path, device='cpu', compute_type='int8', cpu_threads=8)
        self.calls, self.seconds = 0, 0.0

    def __call__(self, audio: np.ndarray) -> str:
        t = time.perf_counter()
        segs, _ = self.model.transcribe(audio, language='ar', task='transcribe', beam_size=1, best_of=1,
                                        temperature=0.0, condition_on_previous_text=False, vad_filter=False,
                                        without_timestamps=True)
        text = ' '.join(s.text for s in segs)
        self.calls += 1
        self.seconds += time.perf_counter() - t
        return text.strip()


# ---------------------------------------------------------------- alignment

MATCH_AT = 0.6  # how alike two skeletons must be to count as the same word (0 to 1)
MERGE_AT = 0.8  # stricter when two words are joined into one: a short word next to a long one is otherwise swallowed


def _pair_score(sim):
    return 2.0 if sim >= MATCH_AT else -0.6


def align(heard: list[str], expected: list[str]):
    """Local alignment of the words heard against a stretch of the expected words, allowing two heard
    words to stand for one expected word and the other way round (the model and the mushaf split
    some words differently). Returns [(heard span, expected span, similarity)] in order."""
    n, m = len(heard), len(expected)
    if not n or not m:
        return []
    S = np.zeros((n + 1, m + 1))
    back = {}
    best, at = 0.0, None
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            opts = [(0.0, None)]
            sim = arabic.similarity(heard[i - 1], expected[j - 1])
            opts.append((S[i - 1, j - 1] + _pair_score(sim), (i - 1, j - 1, sim)))
            if i >= 2:
                s2 = arabic.similarity(heard[i - 2] + heard[i - 1], expected[j - 1])
                if s2 >= MERGE_AT:
                    opts.append((S[i - 2, j - 1] + 2.2, (i - 2, j - 1, s2)))
            if j >= 2:
                s2 = arabic.similarity(heard[i - 1], expected[j - 2] + expected[j - 1])
                if s2 >= MERGE_AT:
                    opts.append((S[i - 1, j - 2] + 3.2, (i - 1, j - 2, s2)))
            opts.append((S[i - 1, j] - 1.0, (i - 1, j, None)))  # an extra word heard
            opts.append((S[i, j - 1] - 1.0, (i, j - 1, None)))  # an expected word not heard
            s, b = max(opts, key=lambda o: o[0])
            S[i, j] = s
            back[i, j] = b
            if s > best + 1e-9:  # the first best, so the nearest stretch wins a tie
                best, at = s, (i, j)
    out = []
    i, j = at if at else (0, 0)
    while at and S[i, j] > 0:
        pi, pj, sim = back[i, j]
        if sim is not None:
            out.append(((pi, i), (pj, j), sim))
        i, j = pi, pj
    return out[::-1]


def align_all(heard, expected, min_words=2):
    """align(), then again on what was heard before the stretch it found, so that a hearing that runs
    across a skipped ayah keeps the words before the gap too. What comes after the stretch is left
    to the next hearings: matched here it could pull the reciter ahead onto a phrase that repeats."""
    got = align(heard, expected)
    if sum(1 for *_, sim in got if sim >= MATCH_AT) < min_words:
        return []
    (h0, _), (e0, _), _ = got[0]
    left = align_all(heard[:h0], expected[:e0], min_words) if h0 and e0 else []
    return left + got


# ---------------------------------------------------------------- following a recitation

class Tracker:
    BEHIND, AHEAD = 15, 30  # how far either side of the reciter the heard words are looked for
    # How sure the model is of each expected word (mean log probability of its tokens, see scorer.py):
    OK_AT = -1.0     # a word flagged by the hearing but scoring at least this was recited: the hearing slipped
    FLAG_AT = -2.0   # flagged and scoring below this: shown as a mistake; in between: shown as not sure
    RUN = 3          # this many missed words in a row is a skipped stretch, sure without a score
    ALONE_AT = -3.5  # heard as right but scoring below this: a mistake all the same (no recited word in the
                     # probe scored under -2.4; in the tracker a few scored down to -3.4)

    def __init__(self, words, start=0):
        self.words = words
        self.keys = [w.key for w in words]
        self.cursor = start
        self.status = ['todo'] * len(words)  # todo | ok | missed | wrong | unsure
        self.score = {}
        self.by_score = set()  # flagged on the score alone: a later hearing that seems to hear it doesn't undo it
        self.heard = {}
        self.when = [None] * len(words)
        self.prev = {}
        self.seen = set()  # words heard properly in some hearing, even if not in two in a row
        self.exact = set()  # words heard letter for letter in some hearing: the score doesn't overrule these

    def update(self, text: str, t: float, final=False, score=None):
        """score, if given, is score(before, i0, i1) -> the confidence of words i0..i1-1 in the current audio, after the
        words before (as heard)."""
        raw = [t for t in text.split() if arabic.skeleton(t)]  # as heard, vowelled; one per entry of heard
        heard = arabic.words(text)
        if not heard:
            return
        lo = max(0, self.cursor - self.BEHIND)
        hi = min(len(self.keys), self.cursor + self.AHEAD)
        cur = {}
        for (h0, h1), (e0, e1), sim in align_all(heard, self.keys[lo:hi]):
            if not final and h1 >= len(heard):
                continue  # the last word heard may be cut off mid-word: wait for the next hearing
            kind = 'ok' if sim >= MATCH_AT else 'wrong'
            for e in range(e0, e1):
                cur[lo + e] = (kind, ' '.join(heard[h0:h1]), h0, h1)
                if sim >= 0.999 and e1 - e0 == 1:
                    self.exact.add(lo + e)
        self.seen.update(e for e, (k, *_) in cur.items() if k == 'ok')
        sure = [e for e, (k, *_) in cur.items()
                if k == 'ok' and e >= self.cursor and (final or self.prev.get(e, ('',))[0] == 'ok')]
        # a word already passed over but heard properly now was not missed after all
        for e, (k, *_) in cur.items():
            if k == 'ok' and e < self.cursor and self.status[e] in ('missed', 'wrong', 'unsure') and e not in self.by_score and (final or self.prev.get(e, ('',))[0] == 'ok'):
                self.status[e] = 'ok'
                self.heard.pop(e, None)
        if sure:
            new = max(sure) + 1
            for e in range(self.cursor, new):
                now, before = cur.get(e, ('',))[0], self.prev.get(e, ('',))[0]
                if now == 'ok' or before == 'ok' or e in self.seen:
                    self.status[e] = 'ok'
                elif now == 'wrong' and (final or before == 'wrong'):
                    self.status[e] = 'wrong'
                    self.heard[e] = cur[e][1]
                else:
                    self.status[e] = 'missed'
                self.when[e] = t
            if score:
                self._confirm(score, self.cursor, new, cur, raw)
            self.cursor = new
        self.prev = cur

    def _confirm(self, score, c0, c1, cur, raw):
        """Check the words just committed against how sure the model is of each. The model is given what
        it heard itself up to a word it heard properly just before them (the anchor), so that the text
        lines up with the audio, and the expected words are scored from there."""
        anchors = [e for e, (k, *_) in cur.items() if k == 'ok' and e < c0]
        anchored = bool(anchors)
        if anchors:
            a = max(anchors)
            before, i0 = raw[:cur[a][3]], a + 1
        else:  # nothing heard before them: start at the first of them that was heard
            first = [e for e in cur if e >= c0]
            a = min(first) if first else c1
            before, i0 = raw[:cur[a][2]] if first else [], a
            if first and cur[a][2] == 0:
                # the clip opens on that word, so the words passed over before it can be scored from the
                # start of the clip, with nothing before them
                before, i0, anchored = [], c0, True
        # a flag that can't be checked against the score is only a "not sure", unless it is part of a run
        # of missed words (a skipped ayah): a mishearing doesn't make several words in a row vanish
        unscored = range(c0, min(max(c0, i0), c1))
        for e in unscored:
            if self.status[e] in ('missed', 'wrong'):
                run = 1
                for d in (-1, 1):
                    k = e + d
                    while 0 <= k < len(self.status) and self.status[k] == 'missed':
                        run += 1
                        k += d
                if not (self.status[e] == 'missed' and run >= self.RUN):
                    self.status[e] = 'unsure'
        if i0 >= c1:
            return
        i1 = max([c1] + [e + 1 for e in cur])
        got = score(before, i0, i1)
        for e in range(max(c0, i0), c1):
            m = got[e - i0]
            self.score[e] = round(m, 2)
            s = self.status[e]
            if s in ('missed', 'wrong'):
                if m >= self.OK_AT:
                    self.status[e] = 'ok'
                    self.heard.pop(e, None)
                elif m > self.FLAG_AT:
                    self.status[e] = 'unsure'
            elif s == 'ok' and m < self.ALONE_AT and anchored and e not in self.exact:
                self.status[e] = 'wrong' if e in cur else 'missed'
                self.by_score.add(e)


def follow(transcribe, audio, words, step=1.0, window=8.0, start=0, quiet=0.004, scorer=None):
    """Feed a recording through the tracker as if it were arriving live, a step at a time."""
    tr = Tracker(words, start)
    n = len(audio)
    t = step
    while True:
        end = min(int(t * SR), n)
        clip = audio[max(0, end - int(window * SR)):end]
        last = end >= n
        if np.sqrt(np.mean(clip[-int(step * SR):] ** 2)) > quiet or last:
            sc = scoring(scorer, clip, words) if scorer else None
            tr.update(transcribe(clip), end / SR, final=last, score=sc)
        if last:
            break
        t += step
    return tr


def scoring(scorer, clip, words):
    """A score(i0, i1) for the tracker, over this clip."""
    return lambda before, i0, i1: [x['mean'] for x in scorer(clip, [w.plain or w.text for w in words[i0:i1]], before)]


# ---------------------------------------------------------------- finding an ayah

class Finder:
    def __init__(self, corpus):
        self.ayahs = [(s, a, arabic.words(text)) for s, a, text in corpus]
        self.index = defaultdict(set)
        for i, (_, _, ws) in enumerate(self.ayahs):
            for k in range(len(ws) - 1):
                self.index[ws[k] + ' ' + ws[k + 1]].add(i)
            for w in ws:
                if len(w) >= 4:
                    self.index[w].add(i)

    def __call__(self, text: str, top=3):
        heard = arabic.words(text)
        votes = defaultdict(float)
        for k in range(len(heard) - 1):
            for i in self.index.get(heard[k] + ' ' + heard[k + 1], ()):
                votes[i] += 2
        for w in heard:
            hits = self.index.get(w, ())
            if 0 < len(hits) < 400:
                for i in hits:
                    votes[i] += 1 / max(1, len(hits)) ** 0.3
        cands = sorted(votes, key=votes.get, reverse=True)[:40]
        if len(cands) < 3 and heard:
            # spellings differ (hamza seats, small letters): fall back to comparing letters across every ayah
            from difflib import SequenceMatcher
            q = ''.join(heard)
            sm = SequenceMatcher(None, q, autojunk=False)
            ranked = []
            for i, (_, _, ws) in enumerate(self.ayahs):
                sm.set_seq2(''.join(ws))
                if sm.real_quick_ratio() > 0.15 and sm.quick_ratio() > 0.15:
                    # how much of what was heard is found, in order, in this ayah
                    ranked.append((sum(b.size for b in sm.get_matching_blocks()) / len(q), i))
            cands = list(dict.fromkeys(cands + [i for _, i in sorted(ranked, reverse=True)[:40]]))
        scored = []
        for i in cands:
            # an ayah with its neighbours, as a few seconds can run from one ayah into the next
            span = self.ayahs[i][2]
            got = align(heard, span)
            s = sum(sim * (h1 - h0) for (h0, h1), _, sim in got if sim >= MATCH_AT)
            scored.append((s / max(1, len(heard)), -votes.get(i, 0), i))
        scored.sort(key=lambda x: (-x[0], x[1]))
        return [(self.ayahs[i][0], self.ayahs[i][1], round(s, 2)) for s, _, i in scored[:top]]
