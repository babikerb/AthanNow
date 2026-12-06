"""whisper.cpp (the decoder whisper.rn runs on the phone) behind a local HTTP port, for the Node tests of
the app's follow-along engine (node/run.ts). Same converted model the app downloads.

    .venv\\Scripts\\python hear_server.py          -> http://127.0.0.1:4331

POST /hear   body: 16 kHz mono float32 samples   header X-Prompt: URL-encoded prompt (optional)
             -> the text heard
POST /stop   ends the server."""
import os
import sys
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, HTTPServer

import numpy as np
from pywhispercpp.model import Model

HERE = os.path.dirname(os.path.abspath(__file__))
MODEL = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'cache', 'ggml', 'ggml-tarteel-base-ar-quran.bin')
PORT = 4331

model = Model(MODEL, n_threads=4, language='ar', print_progress=False, print_realtime=False,
              no_context=True, single_segment=False, redirect_whispercpp_logs_to=None)
stats = {'calls': 0, 'seconds': 0.0}


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.path == '/stop':
            self._send(b'bye')
            threading.Thread(target=server.shutdown).start()
            return
        n = int(self.headers.get('Content-Length', 0))
        audio = np.frombuffer(self.rfile.read(n), dtype=np.float32).copy()
        prompt = urllib.parse.unquote(self.headers.get('X-Prompt', ''))
        t = time.perf_counter()
        segs = model.transcribe(audio, initial_prompt=prompt)
        stats['calls'] += 1
        stats['seconds'] += time.perf_counter() - t
        self._send(' '.join(s.text for s in segs).strip().encode('utf-8'))

    def do_GET(self):
        self._send(f"{stats['calls']} {stats['seconds']:.1f}".encode())

    def _send(self, body: bytes):
        self.send_response(200)
        self.send_header('Content-Type', 'text/plain; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


server = HTTPServer(('127.0.0.1', PORT), Handler)
print(f'listening on {PORT}', flush=True)
server.serve_forever()
