"""Live demo of the recitation engine: recite into the microphone (or let a reciter play) and watch the
words of the surah light up, with missed and wrong words marked, or find an ayah from a few seconds.

    .venv\\Scripts\\python server.py      then open http://localhost:4330

The page sends the last few seconds of audio every second; the model runs here on the computer."""
import io
import json
import os
import threading
import uuid
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import numpy as np

from data import SR, corpus, recitation, surah_words
from engine import FastTranscriber, Finder, Tracker, scoring
from scorer import Scorer

HERE = os.path.dirname(os.path.abspath(__file__))
FONT = os.path.join(HERE, '..', '..', 'modules', 'quran-reader', 'ios', 'QuranReaderResources', 'UthmanicHafs.ttf')
PORT = 4330

T = FastTranscriber()
S = Scorer()
lock = threading.Lock()  # one hearing at a time: the model is not shared between threads
sessions: dict[str, Tracker] = {}
words_cache: dict[int, list] = {}
finder = None
quran_text = {}


def words_of(surah):
    if surah not in words_cache:
        words_cache[surah] = surah_words(surah)
    return words_cache[surah]


def get_finder():
    global finder
    if finder is None:
        q = corpus()
        finder = Finder(q)
        quran_text.update({(s, a): t for s, a, t in q})
    return finder


def state(tr: Tracker, text=''):
    return {'status': tr.status, 'cursor': tr.cursor, 'heard': text,
            'wrongAs': {str(k): v for k, v in tr.heard.items()}}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, body, kind='application/json', code=200):
        if isinstance(body, (dict, list)):
            body = json.dumps(body, ensure_ascii=False).encode()
        elif isinstance(body, str):
            body = body.encode()
        self.send_response(code)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def audio(self):
        n = int(self.headers.get('Content-Length') or 0)
        return np.frombuffer(self.rfile.read(n), dtype='<f4').astype(np.float32)

    def do_GET(self):
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        if u.path in ('/', '/index.html'):
            with open(os.path.join(HERE, 'demo.html'), 'rb') as f:
                return self.send(f.read(), 'text/html; charset=utf-8')
        if u.path == '/hafs.ttf':
            with open(FONT, 'rb') as f:
                return self.send(f.read(), 'font/ttf')
        if u.path == '/api/surah':
            ws = words_of(int(q.get('n', 67)))
            return self.send([{'a': w.ayah, 't': w.show} for w in ws])
        if u.path == '/api/reciter':
            audio, ws = recitation(int(q.get('n', 67)), int(q.get('r', 7)))
            ayah = int(q.get('ayah', 1))
            first = next((w.start for w in ws if w.ayah >= ayah and w.start is not None), 0) if ayah > 1 else 0
            audio = audio[int(max(0, first - 0.3) * SR):]
            buf = io.BytesIO()
            with wave.open(buf, 'wb') as w:
                w.setnchannels(1)
                w.setsampwidth(2)
                w.setframerate(SR)
                w.writeframes((np.clip(audio, -1, 1) * 32767).astype('<i2').tobytes())
            return self.send(buf.getvalue(), 'audio/wav')
        self.send({'error': 'not found'}, code=404)

    def do_POST(self):
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        if u.path == '/api/start':
            ws = words_of(int(q.get('n', 67)))
            ayah = int(q.get('ayah', 1))
            start = next((i for i, w in enumerate(ws) if w.ayah >= ayah), 0)
            sid = uuid.uuid4().hex
            sessions[sid] = Tracker(ws, start)
            return self.send({'sid': sid, **state(sessions[sid])})
        if u.path == '/api/hear':
            tr = sessions.get(q.get('sid', ''))
            if not tr:
                return self.send({'error': 'no session'}, code=404)
            clip = self.audio()
            with lock:
                text = T(clip) if len(clip) > SR // 2 else ''
                tr.update(text, 0.0, final=q.get('final') == '1', score=scoring(S, clip, tr.words) if text else None)
            return self.send(state(tr, text))
        if u.path == '/api/find':
            clip = self.audio()
            with lock:
                text = T(clip)
            got = get_finder()(text)
            names = {}
            try:
                for c in _chapters():
                    names[c['id']] = c['transliteration']
            except Exception:
                pass
            return self.send({'heard': text, 'found': [
                {'surah': s, 'ayah': a, 'score': sc, 'name': names.get(s, ''), 'text': quran_text.get((s, a), '')}
                for s, a, sc in got]})
        self.send({'error': 'not found'}, code=404)


def _chapters():
    from data import _get
    return _get('https://cdn.jsdelivr.net/npm/quran-json@3.1.2/dist/quran_en.json', 'quran.json')


if __name__ == '__main__':
    print(f'http://localhost:{PORT}', flush=True)
    ThreadingHTTPServer(('127.0.0.1', PORT), Handler).serve_forever()
