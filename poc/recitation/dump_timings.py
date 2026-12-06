"""Writes each as-recited test case's word timings (quran.com segments) next to it, so node/run.ts can
measure how far the marker runs ahead of or behind the reciter.

    .venv\Scripts\python -I dump_timings.py      -> cache/cases/<name>.timings.json"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from data import CACHE, recitation  # noqa: E402

OUT = os.path.join(CACHE, 'cases')
for name, surah, reciter in (('mulk-alafasy', 67, 7), ('naba-alafasy', 78, 7), ('naba-husary', 78, 6), ('naba-noisy', 78, 7)):
    _, words = recitation(surah, reciter)
    with open(os.path.join(OUT, f'{name}.timings.json'), 'w') as f:
        json.dump([[w.start, w.end] for w in words], f)
    print(name, len(words), sum(w.start is not None for w in words), flush=True)
