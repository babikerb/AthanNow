# Hears each ayah of a case whole (from quran.com's word timings) with the vowelled model, as the app's
# harakat check does, and writes what was heard: cache/sherpa/<case><TAG>.ayahs.json. Run from poc/recitation:
#   MODEL_DIR=cache/sherpa2 LEAD=3 TAIL=1.5 TAG=.w .venv\Scripts\python hear_ayahs.py naba-alafasy ...
import sys, json, time, numpy as np, sherpa_onnx
D = __import__('os').environ.get('MODEL_DIR', 'cache/sherpa'); OUTD = 'cache/sherpa'; LEAD = float(__import__('os').environ.get('LEAD', '0.3')); TAG = __import__('os').environ.get('TAG', ''); TAIL = float(__import__('os').environ.get('TAIL', '0.4'))
r = sherpa_onnx.OfflineRecognizer.from_whisper(encoder=f'{D}/tarteel-base-ar-quran-encoder.int8.onnx', decoder=f'{D}/tarteel-base-ar-quran-decoder.int8.onnx', tokens=f'{D}/tarteel-base-ar-quran-tokens.txt', language='ar', task='transcribe', num_threads=2)
for name in sys.argv[1:]:
    a = np.fromfile(f'cache/cases/{name}.f32', dtype=np.float32)
    meta = json.load(open(f'cache/cases/{name}.json', encoding='utf-8'))
    tim = json.load(open(f'cache/cases/{name}.timings.json'))
    out, i, times = {}, 0, []
    for v in meta['verses']:
        n = sum(1 for w in v['words'] if w['char_type_name'] == 'word')
        t0, t1 = tim[i][0], tim[i + n - 1][1]; i += n
        seg = a[int(max(0, t0 - LEAD) * 16000):int((t1 + TAIL) * 16000)]
        texts = []
        for k in range(0, len(seg), 16000 * 28):  # Whisper hears at most 30 s
            s = r.create_stream(); s.set_option('max_tokens_per_second', '25'); s.accept_waveform(16000, seg[k:k + 16000 * 28])
            t = time.time(); r.decode_stream(s); times.append((time.time() - t, len(seg[k:k + 16000 * 28]) / 16000))
            texts.append(s.result.text.strip())
        out[v['verse_number']] = ' '.join(texts)
    json.dump(out, open(f'{OUTD}/{name}{TAG}.ayahs.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    print(name, len(out), 'ayahs;', f'{sum(t for t, _ in times):.1f} s to hear {sum(d for _, d in times):.0f} s of recitation')
