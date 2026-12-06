"""Writes the test recitations for the Node tests (node/run.ts): each as raw 16 kHz float32 samples, with
the surah's words as quran.com gives them and, for the planted runs, which words were cut or swapped.
The same cases eval.py runs (same seed), so the Python and app engines can be compared.

    .venv\\Scripts\\python export_cases.py         -> cache/cases/*.f32, *.json"""
import json
import os
import random

import numpy as np

import arabic
from data import CACHE, SR, _get, recitation

random.seed(7)
OUT = os.path.join(CACHE, 'cases')
os.makedirs(OUT, exist_ok=True)


def plant(audio, words, skip=6, swap=4, skip_ayah=True):
    """As eval.plant: words cut out, words replaced by another word's sound, one whole ayah left out."""
    timed = [i for i, w in enumerate(words) if w.start is not None and w.end - w.start > 0.3 and w.pos > 1]
    chosen = []
    for i in random.sample(timed, len(timed)):
        if all(abs(i - j) > 12 for j in chosen):
            chosen.append(i)
        if len(chosen) == skip + swap:
            break
    missed, wrong = sorted(chosen[:skip]), sorted(chosen[skip:])
    cuts = [(words[i].start, words[i].end, None) for i in missed]
    for i in wrong:
        d = words[i].end - words[i].start
        pool = [j for j in timed if abs((words[j].end - words[j].start) - d) < 0.25 and arabic.similarity(words[j].key, words[i].key) < 0.35]
        j = random.choice(pool)
        cuts.append((words[i].start, words[i].end, audio[int(words[j].start * SR):int(words[j].end * SR)]))
    if skip_ayah:
        ayahs = sorted({w.ayah for w in words})
        a = random.choice([x for x in ayahs[2:-2] if all(words[i].ayah != x for i in chosen)])
        span = [i for i, w in enumerate(words) if w.ayah == a]
        if all(words[i].start is not None for i in span):
            cuts.append((words[span[0]].start, words[span[-1]].end, None))
            missed += span
    out, at = [], 0.0
    for s, e, repl in sorted(cuts, key=lambda c: c[0]):
        out.append(audio[int(at * SR):int(s * SR)])
        if repl is not None:
            out.append(repl)
        at = e
    out.append(audio[int(at * SR):])
    return np.concatenate(out), {'missed': sorted(missed), 'wrong': wrong}


def save(name, title, surah, audio, planted=None):
    verses = _get('', f'words-{surah}.json')['verses']  # cached by recitation()
    audio.astype(np.float32).tofile(os.path.join(OUT, f'{name}.f32'))
    with open(os.path.join(OUT, f'{name}.json'), 'w', encoding='utf-8') as f:
        json.dump({'title': title, 'surah': surah, 'verses': verses, 'planted': planted}, f, ensure_ascii=False)
    print(name, f'{len(audio) / SR / 60:.1f} min', flush=True)


if __name__ == '__main__':
    a, _ = recitation(67)
    save('mulk-alafasy', 'Al-Mulk, Alafasy, as recited', 67, a)
    a, _ = recitation(78)
    save('naba-alafasy', "An-Naba', Alafasy, as recited", 78, a)
    a, _ = recitation(78, reciter=6)
    save('naba-husary', "An-Naba', Al-Husary, as recited", 78, a)
    a, _ = recitation(78)
    rng = np.random.default_rng(1)
    save('naba-noisy', "An-Naba', Alafasy, with room noise (12 dB)", 78,
         (a + rng.normal(0, np.sqrt(np.mean(a ** 2) / 10 ** 1.2), len(a))).astype(np.float32))
    for surah, reciter, name, title in ((67, 7, 'mulk-planted', 'Al-Mulk, Alafasy, with mistakes planted'),
                                        (78, 6, 'naba-planted', "An-Naba', Al-Husary, with mistakes planted")):
        a, w = recitation(surah, reciter)
        b, mistakes = plant(a, w)
        save(name, title, surah, b, mistakes)
