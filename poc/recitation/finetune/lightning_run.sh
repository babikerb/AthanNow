#!/usr/bin/env bash
# Fine-tunes quran-asr-tiny in a Lightning AI Studio (GPU), in the background. Run it again after the
# Studio restarts: downloads and training carry on from where they stopped (out/last.pt).
#
#   bash lightning_run.sh            the full run (a few hours)
#   bash lightning_run.sh --quick    a 20 minute check first
#
# Before the first run, sign in to Hugging Face once (the account that accepted tarteel-ai/tlog's
# terms):  hf auth login
set -e
cd "$(dirname "$0")"
pip install -q soxr rapidfuzz sherpa-onnx onnx onnxruntime soundfile pyarrow huggingface_hub
out=out; [ "$1" = "--quick" ] && out=out-quick
nohup python finetune.py --work work --out "$out" "$@" >> "train-$out.log" 2>&1 &
echo "running (pid $!). Follow it with:  tail -f $(pwd)/train-$out.log"
