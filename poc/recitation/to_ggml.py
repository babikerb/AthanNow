"""Writes the Tarteel model in whisper.cpp's ggml format, the format whisper.rn loads on the phone.

    .venv\\Scripts\\python to_ggml.py            -> cache/ggml/ggml-tarteel-base-ar-quran.bin

The layout follows whisper.cpp's own converter for Hugging Face models: a header of the model's sizes,
the mel filter bank, the vocabulary, then every weight with its whisper.cpp name (16 bit floats, small
tensors 32 bit). With --q8 the matrices are stored as ggml's Q8_0 instead (blocks of 32 weights: a 16 bit
scale and 32 signed bytes), as whisper.cpp's own quantize tool writes them: about half the size."""
import json
import os
import struct
import sys

import numpy as np
from huggingface_hub import snapshot_download
from transformers import WhisperForConditionalGeneration

HERE = os.path.dirname(os.path.abspath(__file__))
MODEL = 'tarteel-ai/whisper-base-ar-quran'
MEL = os.path.join(HERE, 'vendor', 'openai-whisper', 'whisper', 'assets', 'mel_filters.npz')
Q8 = '--q8' in sys.argv
OUT = os.path.join(HERE, 'cache', 'ggml', 'ggml-tarteel-base-ar-quran' + ('-q8_0' if Q8 else '') + '.bin')
SKIP = ('encoder.conv1.bias', 'encoder.conv2.bias', 'encoder.positional_embedding', 'decoder.positional_embedding')
F32, F16, Q8_0 = 0, 1, 8  # ggml tensor types
FTYPE_Q8_0, QNT_VERSION = 7, 2  # the header's file type, and ggml's quantization format version

RENAME = {
    'self_attn.k_proj': 'attn.key', 'self_attn.q_proj': 'attn.query', 'self_attn.v_proj': 'attn.value',
    'self_attn.out_proj': 'attn.out', 'self_attn_layer_norm': 'attn_ln',
    'encoder_attn.q_proj': 'cross_attn.query', 'encoder_attn.v_proj': 'cross_attn.value',
    'encoder_attn.out_proj': 'cross_attn.out', 'encoder_attn_layer_norm': 'cross_attn_ln',
    'fc1': 'mlp.0', 'fc2': 'mlp.2', 'final_layer_norm': 'mlp_ln',
    'encoder.layer_norm.bias': 'encoder.ln_post.bias', 'encoder.layer_norm.weight': 'encoder.ln_post.weight',
    'encoder.embed_positions.weight': 'encoder.positional_embedding',
    'decoder.layer_norm.bias': 'decoder.ln.bias', 'decoder.layer_norm.weight': 'decoder.ln.weight',
    'decoder.embed_positions.weight': 'decoder.positional_embedding',
    'decoder.embed_tokens.weight': 'decoder.token_embedding.weight',
}


def byte_decoder():
    """GPT-2's map from the printable characters in vocab.json back to the bytes they stand for."""
    bs = list(range(ord('!'), ord('~') + 1)) + list(range(ord('¡'), ord('¬') + 1)) + list(range(ord('®'), ord('ÿ') + 1))
    cs, n = bs[:], 0
    for b in range(256):
        if b not in bs:
            bs.append(b)
            cs.append(256 + n)
            n += 1
    return {chr(c): b for b, c in zip(bs, cs)}


def ggml_name(name: str) -> str:
    parts = name.split('.')[1:]  # drop the leading "model."
    if parts[1] == 'layers':
        parts[1] = 'blocks'
        inner = '.'.join(parts[3:-1])
        if inner == 'encoder_attn.k_proj':
            mapped = 'cross_attn.key'
        elif inner == 'self_attn.k_proj':
            mapped = 'attn.key'
        else:
            mapped = RENAME[inner]
        return '.'.join(parts[:3] + [mapped] + parts[-1:])
    joined = '.'.join(parts)
    return RENAME.get(joined, joined)


def q8_0(data: np.ndarray) -> bytes:
    """ggml's Q8_0: each run of 32 weights along a row as a 16 bit scale (largest magnitude / 127) and the
    weights divided by it, rounded to signed bytes."""
    x = data.astype(np.float32).reshape(-1, 32)
    d = np.abs(x).max(axis=1) / 127
    inv = np.divide(1.0, d, out=np.zeros_like(d), where=d > 0)
    q = np.clip(np.trunc(x * inv[:, None] + np.copysign(0.5, x)), -127, 127)  # rounds half away from zero, as roundf
    blocks = np.empty(len(x), dtype=[('d', '<f2'), ('q', 'i1', 32)])
    blocks['d'] = d.astype(np.float16)
    blocks['q'] = q.astype(np.int8)
    return blocks.tobytes()


def main():
    src = snapshot_download(MODEL)
    hp = json.load(open(os.path.join(src, 'config.json'), encoding='utf-8'))
    vocab = json.load(open(os.path.join(src, 'vocab.json'), encoding='utf-8'))
    max_len = hp.get('max_target_positions') or 448  # the decoder's positions (max_length is a generation setting)
    with np.load(MEL, allow_pickle=False) as f:
        filters = f[f"mel_{hp['num_mel_bins']}"].astype(np.float32)
    model = WhisperForConditionalGeneration.from_pretrained(src)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    dec = byte_decoder()
    with open(OUT, 'wb') as out:
        out.write(struct.pack('i', 0x67676D6C))  # "ggml"
        for v in (hp['vocab_size'], hp['max_source_positions'], hp['d_model'], hp['encoder_attention_heads'],
                  hp['encoder_layers'], int(max_len), hp['d_model'], hp['decoder_attention_heads'],
                  hp['decoder_layers'], hp['num_mel_bins'],
                  FTYPE_Q8_0 + 1000 * QNT_VERSION if Q8 else 1):  # 1: 16 bit weights
            out.write(struct.pack('i', v))
        out.write(struct.pack('ii', *filters.shape))
        out.write(filters.tobytes())
        out.write(struct.pack('i', len(vocab)))
        for tok, _ in sorted(vocab.items(), key=lambda kv: kv[1]):
            b = bytes(dec[c] for c in tok)
            out.write(struct.pack('i', len(b)))
            out.write(b)
        count = 0
        for name, t in model.state_dict().items():
            if name == 'proj_out.weight':  # tied to the token embedding
                continue
            gname = ggml_name(name)
            data = t.squeeze().numpy()
            if gname in ('encoder.conv1.bias', 'encoder.conv2.bias'):
                data = data.reshape(data.shape[0], 1)
            small = data.ndim < 2 or gname in SKIP
            ttype = F32 if small else Q8_0 if Q8 and data.ndim == 2 and data.shape[-1] % 32 == 0 else F16
            key = gname.encode('utf-8')
            out.write(struct.pack('iii', data.ndim, len(key), ttype))
            for k in range(data.ndim):
                out.write(struct.pack('i', data.shape[data.ndim - 1 - k]))
            out.write(key)
            out.write(q8_0(data) if ttype == Q8_0 else data.astype(np.float32 if small else np.float16).tobytes())
            count += 1
    print(f'{count} tensors, {os.path.getsize(OUT) / 1e6:.1f} MB -> {OUT}')


if __name__ == '__main__':
    main()
