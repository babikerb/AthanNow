"""Writes the Tarteel model (whisper-base-ar-quran, Apache-2.0) as sherpa-onnx's Whisper encoder and
decoder, the format the app's recitation-mic module runs on the phone.

    .venv\\Scripts\\python to_sherpa.py
        -> cache/sherpa/tarteel-base-ar-quran-{encoder,decoder}[.int8].onnx, -tokens.txt

The Hugging Face weights are renamed into an OpenAI Whisper model (the reverse of transformers'
conversion), then exported as sherpa-onnx's scripts/whisper/export-onnx.py exports one (Apache-2.0,
Xiaomi Corp., itself after TadaoYamaoka's to_onnx.py): an encoder giving every decoder layer's cross
attention keys and values, a decoder that keeps its own self attention cache, sherpa's metadata, and
int8 MatMul weights."""
import os
import sys

import torch
import whisper
from transformers import WhisperForConditionalGeneration
from whisper.model import ModelDimensions, Whisper

HERE = os.path.dirname(os.path.abspath(__file__))
NAME = 'tarteel-base-ar-quran'
OUT = os.path.join(HERE, 'cache', os.environ.get('OUT_DIR', 'sherpa'))

RENAME = [
    ('model.', ''),
    ('encoder.layers.', 'encoder.blocks.'), ('decoder.layers.', 'decoder.blocks.'),
    ('self_attn.k_proj', 'attn.key'), ('self_attn.q_proj', 'attn.query'), ('self_attn.v_proj', 'attn.value'),
    ('self_attn.out_proj', 'attn.out'), ('self_attn_layer_norm', 'attn_ln'),
    ('encoder_attn.k_proj', 'cross_attn.key'), ('encoder_attn.q_proj', 'cross_attn.query'),
    ('encoder_attn.v_proj', 'cross_attn.value'), ('encoder_attn.out_proj', 'cross_attn.out'),
    ('encoder_attn_layer_norm', 'cross_attn_ln'),
    ('fc1', 'mlp.0'), ('fc2', 'mlp.2'), ('final_layer_norm', 'mlp_ln'),
    ('encoder.layer_norm.', 'encoder.ln_post.'), ('decoder.layer_norm.', 'decoder.ln.'),
    ('encoder.embed_positions.weight', 'encoder.positional_embedding'),
    ('decoder.embed_positions.weight', 'decoder.positional_embedding'),
    ('decoder.embed_tokens.weight', 'decoder.token_embedding.weight'),
]


def openai_model() -> Whisper:
    hf = WhisperForConditionalGeneration.from_pretrained('tarteel-ai/whisper-base-ar-quran')
    c = hf.config
    dims = ModelDimensions(
        n_mels=c.num_mel_bins, n_audio_ctx=c.max_source_positions, n_audio_state=c.d_model,
        n_audio_head=c.encoder_attention_heads, n_audio_layer=c.encoder_layers, n_vocab=c.vocab_size,
        n_text_ctx=c.max_target_positions, n_text_state=c.d_model, n_text_head=c.decoder_attention_heads,
        n_text_layer=c.decoder_layers,
    )
    state = {}
    for k, v in hf.state_dict().items():
        if k == 'proj_out.weight':
            continue  # tied to the token embedding
        for a, b in RENAME:
            k = k.replace(a, b)
        state[k] = v
    model = Whisper(dims)
    missing, unexpected = model.load_state_dict(state, strict=False)
    # The audio encoder's sinusoidal positions are a buffer in OpenAI's model, kept as it computes them.
    missing = [m for m in missing if m != 'encoder.positional_embedding']
    unexpected = [u for u in unexpected if u != 'encoder.positional_embedding']
    assert not missing and not unexpected, (missing, unexpected)
    return model.eval()


def export(model: Whisper):
    import onnx
    import torch.nn.functional as F
    from onnxruntime.quantization import QuantType, quantize_dynamic
    from torch import nn

    def encode(self, x):
        # Any length up to 30 s, not only 30 s.
        x = F.gelu(self.conv2(F.gelu(self.conv1(x)))).permute(0, 2, 1)
        x = (x + self.positional_embedding[: x.shape[1]]).to(x.dtype)
        for block in self.blocks:
            x = block(x)
        return self.ln_post(x)

    class Encoder(nn.Module):
        def __init__(self):
            super().__init__()
            self.enc, self.dec = model.encoder, model.decoder

        def forward(self, mel):
            a = encode(self.enc, mel)
            return (torch.stack([b.cross_attn.key(a) for b in self.dec.blocks]),
                    torch.stack([b.cross_attn.value(a) for b in self.dec.blocks]))

    class Decoder(nn.Module):
        def __init__(self):
            super().__init__()
            self.dec = model.decoder

        def forward(self, tokens, self_k, self_v, cross_k, cross_v, offset):
            d = self.dec
            n = offset[0] + tokens.shape[-1]
            x = (d.token_embedding(tokens) + d.positional_embedding[offset[0]:n]).to(cross_k[0].dtype)
            for i, b in enumerate(d.blocks):
                h = b.attn_ln(x)
                att = b.attn
                q, k, v = att.query(h), att.key(h), att.value(h)
                kc, vc = self_k[i, :, :n, :], self_v[i, :, :n, :]
                kc[:, -k.shape[1]:, :] = k
                vc[:, -v.shape[1]:, :] = v
                wv, _ = att.qkv_attention(q, kc, vc, d.mask)
                x = x + att.out(wv)
                self_k[i, :, :n, :] = kc
                self_v[i, :, :n, :] = vc
                h = b.cross_attn_ln(x)
                wv, _ = b.cross_attn.qkv_attention(b.cross_attn.query(h), cross_k[i], cross_v[i], None)
                x = x + b.cross_attn.out(wv)
                x = x + b.mlp(b.mlp_ln(x))
            x = d.ln(x)
            # The embedding as the product's second, constant operand, so int8 quantization packs it (as
            # first operand, sherpa's own way, it stays at 32 bits: 106 MB of a 131 MB decoder).
            logits = torch.matmul(x, d.token_embedding.weight.to(x.dtype).t()).float()
            return logits, self_k, self_v

    def meta(path, data):
        m = onnx.load(path)
        while len(m.metadata_props):
            m.metadata_props.pop()
        for k, v in data.items():
            p = m.metadata_props.add()
            p.key, p.value = k, str(v)
        onnx.save(m, path)

    dims = model.dims
    tok = whisper.tokenizer.get_tokenizer(model.is_multilingual, num_languages=model.num_languages)
    # The token table: OpenAI's multilingual vocabulary (Tarteel's is the same), as sherpa reads it.
    assets = os.path.join(os.path.dirname(whisper.__file__), 'assets', 'multilingual.tiktoken')
    with open(assets) as f, open(f'{NAME}-tokens.txt', 'w') as out:
        for line in f.read().splitlines():
            if line:
                t, r = line.split()
                out.write(f'{t} {r}\n')

    mel = whisper.log_mel_spectrogram(whisper.pad_or_trim(torch.rand(16000 * 2)), n_mels=dims.n_mels).unsqueeze(0)
    enc = Encoder()
    cross_k, cross_v = enc(mel)
    torch.onnx.export(enc, mel, f'{NAME}-encoder.onnx', opset_version=17, input_names=['mel'],
                      output_names=['n_layer_cross_k', 'n_layer_cross_v'],
                      dynamic_axes={'mel': {0: 'n_audio', 2: 'T'}, 'n_layer_cross_k': {1: 'n_audio', 2: 'T'},
                                    'n_layer_cross_v': {1: 'n_audio', 2: 'T'}}, dynamo=False)
    meta(f'{NAME}-encoder.onnx', {
        'model_type': f'whisper-{NAME}', 'version': '1', 'maintainer': 'k2-fsa',
        'n_mels': dims.n_mels, 'n_audio_ctx': dims.n_audio_ctx, 'n_audio_state': dims.n_audio_state,
        'n_audio_head': dims.n_audio_head, 'n_audio_layer': dims.n_audio_layer, 'n_vocab': dims.n_vocab,
        'n_text_ctx': dims.n_text_ctx, 'n_text_state': dims.n_text_state, 'n_text_head': dims.n_text_head,
        'n_text_layer': dims.n_text_layer,
        'sot_sequence': ','.join(map(str, tok.sot_sequence)),
        'all_language_tokens': ','.join(map(str, tok.all_language_tokens)),
        'all_language_codes': ','.join(tok.all_language_codes),
        'sot': tok.sot, 'sot_index': tok.sot_sequence.index(tok.sot), 'eot': tok.eot,
        'blank_id': tok.encode(' ')[0], 'is_multilingual': int(model.is_multilingual),
        'no_speech': tok.no_speech, 'non_speech_tokens': ','.join(map(str, tok.non_speech_tokens)),
        'transcribe': tok.transcribe, 'translate': tok.translate, 'sot_prev': tok.sot_prev,
        'sot_lm': tok.sot_lm, 'no_timestamps': tok.no_timestamps,
    })

    dec = Decoder()
    cache = lambda: torch.zeros((dims.n_text_layer, 1, dims.n_text_ctx, dims.n_text_state))
    sk, sv = cache(), cache()
    tokens = torch.tensor([[tok.sot] * 3])
    _, sk, sv = dec(tokens, sk, sv, cross_k, cross_v, torch.zeros(1, dtype=torch.int64))
    args = (torch.tensor([[tok.sot]]), sk, sv, cross_k, cross_v, torch.tensor([3], dtype=torch.int64))
    torch.onnx.export(dec, args, f'{NAME}-decoder.onnx', opset_version=17,
                      input_names=['tokens', 'in_n_layer_self_k_cache', 'in_n_layer_self_v_cache',
                                   'n_layer_cross_k', 'n_layer_cross_v', 'offset'],
                      output_names=['logits', 'out_n_layer_self_k_cache', 'out_n_layer_self_v_cache'],
                      dynamic_axes={'tokens': {0: 'n_audio', 1: 'n_tokens'},
                                    'in_n_layer_self_k_cache': {1: 'n_audio'},
                                    'in_n_layer_self_v_cache': {1: 'n_audio'},
                                    'n_layer_cross_k': {1: 'n_audio', 2: 'T'},
                                    'n_layer_cross_v': {1: 'n_audio', 2: 'T'}}, dynamo=False)
    # The decoder's token lookup too (Gather), else the embedding is kept at 32 bits for it alone.
    for part, ops in (('encoder', ['MatMul']), ('decoder', ['MatMul', 'Gather'])):
        quantize_dynamic(model_input=f'{NAME}-{part}.onnx', model_output=f'{NAME}-{part}.int8.onnx',
                         op_types_to_quantize=ops, weight_type=QuantType.QInt8)


def main():
    model = openai_model()
    os.makedirs(OUT, exist_ok=True)
    os.chdir(OUT)
    torch.set_num_threads(4)
    from whisper.model import disable_sdpa
    with torch.no_grad(), disable_sdpa():
        export(model)


if __name__ == '__main__':
    main()
