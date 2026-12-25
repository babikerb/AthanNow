"""
Builds Explore's Quran data from three resources of QUL (the Quranic Universal Library,
qul.tarteel.ai), downloaded by hand (they need a QUL account):

  - Topics (ayah topics, SQLite, CC BY 4.0): which of the feed's topics each ayah speaks to.
  - Similar Ayah (JSON, CC BY 4.0): for an ayah, the one most like it.
  - English Al-Mukhtasar (tafsir, JSON, QuranEnc terms: unchanged, source and version credited).

  python -X utf8 -I scripts/build-qul.py <folder with topics.db, matching-ayah.json,
                                           abridged-explanation-of-the-quran.json>

Writes src/explore/qul/topics.json, similar.json and tafsir.json. Formatting (HTML tags) is taken
off the tafsir; its words are kept as they are, as its terms ask.
"""
import json
import re
import sqlite3
import sys
from collections import Counter
from pathlib import Path

src = Path(sys.argv[1])
out = Path(__file__).resolve().parent.parent / 'src' / 'explore' / 'qul'
out.mkdir(parents=True, exist_ok=True)

# QUL's topic names (lower case), and the feed's topic each stands for. Names alone: QUL has 2,512
# topics, most of them things named in the Quran (places, people, parts of the body) that say
# nothing of what a passage teaches.
FEED_TOPICS = {
    'faith': ['belief', 'faith', 'piety', 'pious', 'guidance', 'monotheism', 'tawheed', 'oneness of allah'],
    'names': ['allah names', 'names of allah', 'attributes of allah'],
    'akhirah': ['judgment', 'judgement day', 'day of resurrection', 'last day', 'resurrection', 'hereafter', 'paradise',
                'heaven', 'hell', 'hell (the fire, the blazing flame)', 'death', 'grave', 'destination', 'retribution', 'repayment'],
    'prayer': ['prayer', 'salat', 'namaz', 'prostration', 'mosque', 'ablution'],
    'dua': ['dua', 'supplication'],
    'patience': ['patience', 'patient', 'endurance', 'trial', 'hardship', 'affliction'],
    'remembrance': ['remembrance', 'praise', 'glorification', 'dhikr'],
    'repentance': ['repentance', 'forgiveness', 'mercy'],
    'gratitude': ['grateful', 'gratitude', 'thankfulness', 'blessing'],
    'charity': ['charity', 'zakat', 'spending'],
    'provision': ['provision', 'sustenance', 'wealth', 'money'],
    'family': ['parents', 'child', 'children', 'spouse', 'wives', 'marriage', 'orphan', 'kinship'],
    'character': ['arrogance', 'lie', 'honesty', 'justice', 'kindness', 'humility', 'envy', 'backbiting', 'anger', 'brotherhood', 'love'],
    'trust': ['trust', 'reliance', 'tawakkul'],
    'reflection': ['creation', 'sky', 'earth', 'astronomy', 'signs', 'wisdom', 'knowledge', 'example', 'parable'],
    'worship': ['worship', 'commandments', 'obedience'],
    'night': ['night', 'night prayer'],
    'ramadan': ['fasting', 'ramadan', 'laylat al-qadr'],
    'hajj': ['hajj', 'pilgrimage', 'kaaba', 'umrah', 'sacrifice'],
    'protection': ['refuge', 'protection', 'satan', 'shaitan', 'iblis', 'devil', 'magic', 'sorcery'],
}
by_name = {n: t for t, names in FEED_TOPICS.items() for n in names}

db = sqlite3.connect(src / 'topics.db')
counts: dict[str, Counter] = {}
for name, ayahs in db.execute("select name, ayahs from topics where ayahs != ''"):
    topic = by_name.get(name.strip().lower())
    if not topic:
        continue
    for key in ayahs.split(','):
        key = key.strip()
        if re.fullmatch(r'\d+:\d+', key):
            counts.setdefault(key, Counter())[topic] += 1
topics = {k: [t for t, _ in c.most_common(3)] for k, c in counts.items()}
(out / 'topics.json').write_text(json.dumps(topics, separators=(',', ':')), encoding='utf-8')

# For each ayah, the one most like it, if they share enough (QUL's score, out of 100).
SIMILAR_FROM = 60
matches = json.loads((src / 'matching-ayah.json').read_text(encoding='utf-8'))
similar = {}
for key, found in matches.items():
    best = max((m for m in found if m['score'] >= SIMILAR_FROM and m['matched_ayah_key'] != key), key=lambda m: m['score'], default=None)
    if best:
        similar[key] = best['matched_ayah_key']
(out / 'similar.json').write_text(json.dumps(similar, separators=(',', ':')), encoding='utf-8')

# The tafsir, ayah by ayah: an ayah explained with others points to the first of them.
raw = json.loads((src / 'abridged-explanation-of-the-quran.json').read_text(encoding='utf-8'))
plain = lambda s: re.sub(r'\s*<br\s*/?>\s*|\s*</p>\s*<p>\s*', '\n\n', s).replace('<p>', '').replace('</p>', '').strip()
tafsir = {}
for key, v in raw.items():
    tafsir[key] = v if isinstance(v, str) else plain(re.sub(r'<(?!/?p\b|br\b)[^>]+>', '', v['text']))
(out / 'tafsir.json').write_text(json.dumps(tafsir, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')

print('topics', len(topics), 'ayahs;', Counter(t for v in topics.values() for t in v).most_common())
print('similar', len(similar))
print('tafsir', len(tafsir), sum(isinstance(v, str) and ':' in v and len(v) < 9 for v in tafsir.values()), 'pointers')
