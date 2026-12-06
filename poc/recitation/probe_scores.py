"""Do the confidence scores separate words recited properly from words left out or said differently?
Scores the same word three ways at many places: as recited, cut out, and swapped for another word."""
import json
import os
import random

import numpy as np

import arabic
from data import CACHE, SR, recitation
from scorer import Scorer

random.seed(3)
S = Scorer()
rows = []
for surah, reciter in ((67, 7), (78, 6), (56, 7)):
    audio, w = recitation(surah, reciter)
    timed = [i for i, x in enumerate(w) if x.start is not None and x.end - x.start > 0.25]
    for i in random.sample([i for i in timed if 6 <= i < len(w) - 3], 25):
        if any(w[k].start is None for k in range(i - 5, i + 3)):
            continue
        s, e = w[i - 5].start, w[i + 2].end
        expected = [x.plain or x.text for x in w[i - 5:i + 3]]
        pool = [j for j in timed if abs((w[j].end - w[j].start) - (w[i].end - w[i].start)) < 0.3
                and arabic.similarity(w[j].key, w[i].key) < 0.35]
        j = random.choice(pool)
        cases = {
            'recited': audio[int(s * SR):int(e * SR)],
            'missed': np.concatenate([audio[int(s * SR):int(w[i].start * SR)], audio[int(w[i].end * SR):int(e * SR)]]),
            'wrong': np.concatenate([audio[int(s * SR):int(w[i].start * SR)], audio[int(w[j].start * SR):int(w[j].end * SR)],
                                     audio[int(w[i].end * SR):int(e * SR)]]),
        }
        for kind, clip in cases.items():
            sc = S(clip, expected)[5]
            rows.append({'kind': kind, 'word': w[i].text, **sc})
    print(surah, len(rows), flush=True)

with open(os.path.join(CACHE, 'probe.json'), 'w', encoding='utf-8') as f:
    json.dump(rows, f, ensure_ascii=False)
for kind in ('recited', 'missed', 'wrong'):
    r = [x for x in rows if x['kind'] == kind]
    for m in ('mean', 'first', 'gap'):
        v = np.array([x[m] for x in r])
        print(kind, m, 'p10 %.2f  median %.2f  p90 %.2f' % tuple(np.percentile(v, [10, 50, 90])))
print('seconds per scoring', round(S.seconds / S.calls, 2))
