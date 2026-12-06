"""Confidence from the text we already know: instead of only writing down what it hears, the model is
asked how likely each expected word is in the audio, given the words before it. A word recited properly
scores high; a word left out or said differently scores low."""
import re
import time

import numpy as np
import torch
from transformers import WhisperForConditionalGeneration, WhisperProcessor

MODEL = 'tarteel-ai/whisper-base-ar-quran'
SR = 16000
_PAUSE = re.compile('[ۖ-ۭ]')  # the mushaf's pause and small marks


def plain(word: str) -> str:
    """The word as the model writes it: no pause marks, no dagger alef (هَذَا, عَلَى), and no shadda on
    the first letter, which the mushaf carries over from the word before (لَّا is written لَا)."""
    w = _PAUSE.sub('', word).replace('ٰ', '').replace('ـ', '').strip()
    m = re.match('^(.)([ً-ْ]*)', w)  # the first letter and its marks, in either order
    if m and 'ّ' in m.group(2):
        w = m.group(1) + m.group(2).replace('ّ', '') + w[m.end():]
    return add_sukun(w)


_HARAKAT = set('ًٌٍَُِّْ')
_SUN = set('تثدذرزسشصضطظلن')


def add_sukun(w: str) -> str:
    """The model writes a sukun on every letter that has no vowel (جُنْدٌ, أَمِنْتُمْ, مَنْ); the plain
    spelling often leaves it off. Long vowels, alef and the silent lam before a sun letter get none."""
    units = []  # [letter, marks]
    for ch in w:
        if ch in _HARAKAT and units:
            units[-1][1] += ch
        else:
            units.append([ch, ''])
    out = []
    for k, (ch, marks) in enumerate(units):
        prev = units[k - 1] if k else None
        nxt = units[k + 1] if k + 1 < len(units) else None
        bare = not (set(marks) & _HARAKAT)
        if bare and 'ء' <= ch <= 'ي' and ch not in 'اآىء':
            long_vowel = prev and ((ch == 'و' and 'ُ' in prev[1]) or (ch == 'ي' and 'ِ' in prev[1]))
            sun_lam = ch == 'ل' and prev and prev[0] in 'اٱ' and k <= 2 and nxt and (nxt[0] in _SUN or 'ّ' in nxt[1])
            plural_waw = ch == 'و' and nxt and nxt[0] == 'ا' and k + 2 == len(units)
            if not (long_vowel or sun_lam or plural_waw):
                marks += 'ْ'
        out.append(ch + marks)
    return ''.join(out)


class Scorer:
    def __init__(self, model=MODEL):
        torch.set_num_threads(8)
        self.proc = WhisperProcessor.from_pretrained(model)
        self.model = WhisperForConditionalGeneration.from_pretrained(model).eval()
        tok = self.proc.tokenizer
        self.prefix = tok.convert_tokens_to_ids(['<|startoftranscript|>', '<|ar|>', '<|transcribe|>', '<|notimestamps|>'])
        self.tok = tok
        self.calls, self.seconds = 0, 0.0

    @torch.inference_mode()
    def __call__(self, audio: np.ndarray, words: list[str], before: list[str] = ()) -> list[dict]:
        """For each word: the mean log probability of its tokens, the log probability of its first
        token, and how far the first token falls behind the model's own first choice there. before are
        words that come first in the audio (what the model itself heard), given but not scored."""
        t = time.perf_counter()
        feats = self.proc(audio, sampling_rate=SR, return_tensors='pt').input_features
        ids, owner = list(self.prefix), []
        for w in before:
            piece = self.tok.encode(' ' + w, add_special_tokens=False)
            ids += piece
            owner += [-1] * len(piece)
        for k, w in enumerate(words):
            piece = self.tok.encode(' ' + plain(w), add_special_tokens=False)
            ids += piece
            owner += [k] * len(piece)
        inp = torch.tensor([ids[:-1]])
        logits = self.model(input_features=feats, decoder_input_ids=inp).logits[0]
        logp = torch.log_softmax(logits.float(), -1)
        tgt = torch.tensor(ids[len(self.prefix):])
        rows = logp[len(self.prefix) - 1:]
        lp = rows.gather(1, tgt[:, None])[:, 0]
        best = rows.max(1).values
        out = [{'mean': 0.0, 'first': None, 'gap': None, 'n': 0} for _ in words]
        for j, k in enumerate(owner):
            if k < 0:
                continue
            o = out[k]
            if o['first'] is None:
                o['first'] = float(lp[j])
                o['gap'] = float(best[j] - lp[j])
            o['mean'] += float(lp[j])
            o['n'] += 1
        for o in out:
            o['mean'] /= max(1, o['n'])
            o['p'] = float(np.exp(o['mean']))
        self.calls += 1
        self.seconds += time.perf_counter() - t
        return out
