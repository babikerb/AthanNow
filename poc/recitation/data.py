"""The test material, from the same public sources the app already uses: each surah's words (quran.com),
a reciter's recording with the time of every word (quran.com's recitation timings), and the whole
Quran's text for finding an ayah (the quran-json package on jsDelivr). Everything is cached."""
import io
import json
import os
import urllib.request

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

from arabic import skeleton

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, 'cache')
os.makedirs(CACHE, exist_ok=True)
SR = 16000


def _get(url: str, name: str, binary=False):
    path = os.path.join(CACHE, name)
    if not os.path.exists(path):
        req = urllib.request.Request(url, headers={'User-Agent': 'recitation-poc'})
        with urllib.request.urlopen(req, timeout=60) as r:
            data = r.read()
        with open(path, 'wb') as f:
            f.write(data)
    if binary:
        with open(path, 'rb') as f:
            return f.read()
    with open(path, encoding='utf-8') as f:
        return json.load(f)


class Word:
    __slots__ = ('ayah', 'pos', 'text', 'plain', 'show', 'key', 'start', 'end')

    def __init__(self, ayah, pos, text, plain, show=''):
        self.ayah, self.pos, self.text, self.plain = ayah, pos, text, plain
        self.show = show or text  # in the KFGQPC Hafs encoding, for the mushaf's font
        k = skeleton(text)
        self.key = k or skeleton(plain) or text
        self.start = self.end = None  # in the reciter's recording, seconds


def surah_words(surah: int) -> list[Word]:
    d = _get(f'https://api.quran.com/api/v4/verses/by_chapter/{surah}?words=true&word_fields=text_uthmani,text_imlaei,text_qpc_hafs&per_page=300',
             f'words-{surah}.json')
    out = []
    for v in d['verses']:
        for w in v['words']:
            if w.get('char_type_name') != 'word':
                continue
            out.append(Word(v['verse_number'], w['position'], w.get('text_uthmani') or w['text'], w.get('text_imlaei') or '',
                            w.get('text_qpc_hafs') or ''))
    return out


def recitation(surah: int, reciter: int = 7):
    """The recording (16 kHz mono) and the words with the reciter's timing on each."""
    meta = _get(f'https://api.qurancdn.com/api/qdc/audio/reciters/{reciter}/audio_files?chapter={surah}&segments=true',
                f'audio-{reciter}-{surah}.json')
    f = meta['audio_files'][0]
    raw = _get(f['audio_url'], f'audio-{reciter}-{surah}.mp3', binary=True)
    audio, sr = sf.read(io.BytesIO(raw), dtype='float32', always_2d=True)
    audio = audio.mean(axis=1)
    if sr != SR:
        from math import gcd
        g = gcd(sr, SR)
        audio = resample_poly(audio, SR // g, sr // g).astype(np.float32)
    words = surah_words(surah)
    by = {(w.ayah, w.pos): w for w in words}
    for vt in f['verse_timings']:
        ayah = int(vt['verse_key'].split(':')[1])
        for s in vt.get('segments') or []:
            if len(s) < 3:
                continue
            w = by.get((ayah, int(s[0])))
            if w:
                w.start, w.end = s[-2] / 1000, s[-1] / 1000
    return audio, words


def corpus():
    """Every ayah of the Quran as (surah, ayah, text)."""
    d = _get('https://cdn.jsdelivr.net/npm/quran-json@3.1.2/dist/quran_en.json', 'quran.json')
    return [(c['id'], v['id'], v['text']) for c in d for v in c['verses']]
