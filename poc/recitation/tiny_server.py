"""quran-asr-tiny (MIT, a 16M conformer-CTC trained on Quran recitation, 19 MB int8) behind the same
HTTP interface as hear_server.py, so node/run.ts can compare it with whisper (HEAR=tiny).

    .venv\\Scripts\\python -I tiny_server.py          -> http://127.0.0.1:4333

POST /hear   body: 16 kHz mono float32 samples -> the letters heard (bare Uthmani; X-Prompt is ignored,
             a CTC model takes no prompt)
GET  /       calls and seconds spent."""
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer

import numpy as np
import sherpa_onnx

HERE = os.path.dirname(os.path.abspath(__file__))
M = os.path.join(HERE, 'models', 'quran-asr-tiny')
PORT = 4333

rec = sherpa_onnx.OfflineRecognizer.from_zipformer_ctc(
    model=os.path.join(M, 'model.int8.onnx'), tokens=os.path.join(M, 'tokens.txt'), num_threads=2)
stats = {'calls': 0, 'seconds': 0.0}
lock = threading.Lock()


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        n = int(self.headers.get('Content-Length', 0))
        audio = np.frombuffer(self.rfile.read(n), dtype=np.float32).copy()
        t = time.perf_counter()
        with lock:
            s = rec.create_stream()
            s.accept_waveform(16000, audio)
            rec.decode_stream(s)
            text = s.result.text.replace('▁', ' ').split()
        stats['calls'] += 1
        stats['seconds'] += time.perf_counter() - t
        self._send(' '.join(text).encode('utf-8'))

    def do_GET(self):
        self._send(f"{stats['calls']} {stats['seconds']:.2f}".encode())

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
