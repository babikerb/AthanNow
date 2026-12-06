"""Proof of concept: can Tarteel's Quran speech model follow a recitation, catch mistakes, and find an
ayah? Run against professional recitations whose every word is timed, so the right answer is known.

    .venv\\Scripts\\python eval.py

Writes cache/results.json and prints a summary."""
import json
import os
import random
import sys
import time

import numpy as np

import arabic
from data import CACHE, SR, corpus, recitation
from engine import Finder, FastTranscriber, follow
from scorer import Scorer

random.seed(7)
T = FastTranscriber()
S = None if '--no-score' in sys.argv else Scorer()
results = {'runs': [], 'find': None}


def run(name, audio, words, inject=None):
    t0 = time.perf_counter()
    calls0, secs0 = T.calls, T.seconds
    tr = follow(T, audio, words, scorer=S)
    took = time.perf_counter() - t0
    st = tr.status
    lat = [tr.when[i] - w.end for i, w in enumerate(words) if st[i] == 'ok' and w.end is not None and not inject]
    r = {
        'name': name,
        'minutes': round(len(audio) / SR / 60, 1),
        'words': len(words),
        'followed': round(sum(s != 'todo' for s in st) / len(words) * 100, 1),
        'ok': st.count('ok'), 'missed': st.count('missed'), 'wrong': st.count('wrong'), 'unsure': st.count('unsure'),
        'todo': st.count('todo'),
        'latency_median_s': round(float(np.median(lat)), 2) if lat else None,
        'latency_p90_s': round(float(np.percentile(lat, 90)), 2) if lat else None,
        'per_hearing_s': round((T.seconds - secs0) / max(1, T.calls - calls0), 3),
        'took_s': round(took),
        'flags': [{'i': i, 'ayah': words[i].ayah, 'word': words[i].text, 'as': st[i], 'heard': tr.heard.get(i, ''),
                   'score': tr.score.get(i)} for i in range(len(words)) if st[i] in ('missed', 'wrong', 'unsure')],
        'status': st,
        'text': [[w.ayah, w.text] for w in words],
    }
    if inject:
        planted = inject
        r['planted'] = planted
        hit_m = sum(1 for i in planted['missed'] if st[i] == 'missed')
        hit_w = sum(1 for i in planted['wrong'] if st[i] in ('wrong', 'missed'))
        wrong_exact = sum(1 for i in planted['wrong'] if st[i] == 'wrong')
        planted_all = set(planted['missed']) | set(planted['wrong'])
        r['caught_missed'] = f'{hit_m}/{len(planted["missed"])}'
        r['caught_wrong'] = f'{hit_w}/{len(planted["wrong"])} ({wrong_exact} named as wrong)'
        r['false_flags'] = sum(1 for i, s in enumerate(st) if s in ('missed', 'wrong') and i not in planted_all)
        r['unsure_on_mistakes'] = sum(1 for i in planted_all if st[i] == 'unsure')
        r['unsure_on_correct'] = sum(1 for i, s in enumerate(st) if s == 'unsure' and i not in planted_all)
    else:
        r['false_flags'] = r['missed'] + r['wrong']
    results['runs'].append(r)
    print(json.dumps({k: v for k, v in r.items() if k not in ('status', 'text', 'flags')}, ensure_ascii=False), flush=True)
    for f in r['flags'][:12]:
        print('   ', f, flush=True)
    return tr


def plant(audio, words, skip=6, swap=4, skip_ayah=True):
    """A recitation with mistakes in it: words cut out, words replaced by a different word's sound,
    and one whole ayah left out."""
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


def find_test(clips=30):
    quran = corpus()
    F = Finder(quran)
    text_of = {(s, a): ' '.join(arabic.words(t)) for s, a, t in quran}
    hits = top3 = 0
    rows = []
    for surah, reciter in ((67, 7), (78, 6), (56, 7)):
        audio, words = recitation(surah, reciter)
        timed = [w for w in words if w.start is not None]
        for w in random.sample(timed, clips // 3):
            clip = audio[int(w.start * SR):int((w.start + 5) * SR)]
            text = T(clip)
            got = F(text)
            # an ayah word for word the same as the one wanted (some repeat) counts as found
            want = text_of[(surah, w.ayah)]
            same = lambda s, a: (s, a) == (surah, w.ayah) or text_of.get((s, a)) == want
            ok1 = bool(got) and same(got[0][0], got[0][1])
            ok3 = any(same(s, a) for s, a, _ in got)
            hits += ok1
            top3 += ok3
            rows.append({'want': f'{surah}:{w.ayah}', 'heard': text, 'got': [f'{s}:{a}' for s, a, _ in got], 'ok': ok1})
            print('find', rows[-1], flush=True)
    results['find'] = {'clips': len(rows), 'top1': hits, 'top3': top3, 'rows': rows}


def clean():
    a, w = recitation(67)
    run('Al-Mulk, Alafasy, as recited', a, w)
    a, w = recitation(78)
    run("An-Naba', Alafasy, as recited", a, w)


def voice2():
    a, w = recitation(78, reciter=6)
    run("An-Naba', Al-Husary, as recited", a, w)


def noisy():
    a, w = recitation(78)
    rng = np.random.default_rng(1)
    p = np.mean(a ** 2)
    run("An-Naba', Alafasy, with room noise (12 dB)", (a + rng.normal(0, np.sqrt(p / 10 ** (12 / 10)), len(a))).astype(np.float32), w)


def planted():
    for surah, reciter in ((67, 7), (78, 6)):  # Alafasy's An-Naba' timings run a word or two late
        a, w = recitation(surah, reciter)
        b, mistakes = plant(a, w)
        run(f'{"Al-Mulk, Alafasy" if surah == 67 else "An-Naba, Al-Husary"}, with mistakes planted', b, w, inject=mistakes)


if __name__ == '__main__':
    which = [a for a in sys.argv[1:] if not a.startswith('--')] or ['clean', 'voice2', 'noisy', 'planted', 'find']
    tests = {'clean': clean, 'voice2': voice2, 'noisy': noisy, 'planted': planted, 'find': find_test}
    for name in which:  # in the order asked for
        tests[name]()
    with open(os.path.join(CACHE, 'results.json'), 'w', encoding='utf-8') as f:
        json.dump(results, f, ensure_ascii=False)
    print('done', flush=True)
