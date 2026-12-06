"""Receives what the phone heard while following along (development builds only), so it can be checked
here: every clip the app transcribed, with what whisper.rn made of it.

    .venv\\Scripts\\python clip_server.py          -> listens on the LAN, port 4332, saves to cache/phone/

POST /clip   body: base64 float32 16 kHz mono (or empty: the hearing without its audio)
             headers: X-Session (one folder per session), X-Index, X-Heard (URL-encoded), X-Info (URL-encoded JSON)"""
import base64
import json
import os
import urllib.parse
from http.server import BaseHTTPRequestHandler, HTTPServer

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'cache', 'phone')
os.makedirs(OUT, exist_ok=True)


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        n = int(self.headers.get('Content-Length', 0))
        body = self.rfile.read(n)
        i = int(self.headers.get('X-Index', '0'))
        session = ''.join(c for c in self.headers.get('X-Session', 'loose') if c.isalnum() or c in '-_') or 'loose'
        out = os.path.join(OUT, session)
        os.makedirs(out, exist_ok=True)
        heard = urllib.parse.unquote(self.headers.get('X-Heard', ''))
        info = json.loads(urllib.parse.unquote(self.headers.get('X-Info', '{}')) or '{}')
        audio = np.frombuffer(base64.b64decode(body), dtype=np.float32) if body else np.zeros(0, np.float32)
        if len(audio):
            audio.tofile(os.path.join(out, f'{i:04d}.f32'))
        with open(os.path.join(out, f'{i:04d}.json'), 'w', encoding='utf-8') as f:
            json.dump({'heard': heard, 'samples': len(audio), **info}, f, ensure_ascii=False)
        print(session, i, len(audio), info.get('cursor', ''), info.get('lead', ''), heard, flush=True)
        self.send_response(200)
        self.send_header('Content-Length', '0')
        self.end_headers()

    def log_message(self, *a):
        pass


print('listening on 4332', flush=True)
HTTPServer(('0.0.0.0', 4332), Handler).serve_forever()
