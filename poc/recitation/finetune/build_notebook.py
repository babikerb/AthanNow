"""Builds finetune.ipynb (for Kaggle) around finetune.py, so the script stays the one source.

    python build_notebook.py
"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))


def md(text):
    return {"cell_type": "markdown", "metadata": {}, "source": text.strip().splitlines(keepends=True)}


def code(text):
    return {"cell_type": "code", "metadata": {}, "execution_count": None, "outputs": [],
            "source": text.strip().splitlines(keepends=True)}


script = open(os.path.join(HERE, "finetune.py"), encoding="utf-8").read()

cells = [
    md("""
# Fine-tune quran-asr-tiny for MyDeen's follow-along

Before running: in the right panel, set **Accelerator** to a GPU (T4 or P100), turn **Internet** on,
and under **Add-ons > Secrets** add `HF_TOKEN` (a *read* token from huggingface.co/settings/tokens,
on the account that accepted tarteel-ai/tlog's terms) and tick it for this notebook.

Then **Save Version > Save & Run All**. It runs in the background (about 3 to 5 hours) and the
results land in the version's **Output**: `out/model.int8.onnx`, `out/results.json`, and the rest.
To check everything first, change the last cell to `--quick` (about 20 minutes).
"""),
    code("""
!pip install -q soxr rapidfuzz sherpa-onnx onnx onnxruntime soundfile pyarrow huggingface_hub
"""),
    code("""
import os
from kaggle_secrets import UserSecretsClient

os.environ["HF_TOKEN"] = UserSecretsClient().get_secret("HF_TOKEN")
print("token set")
"""),
    code("%%writefile finetune.py\n" + script),
    code("""
!python finetune.py --work /tmp/ft --out /kaggle/working/out
"""),
    code("""
import json
print(json.dumps(json.load(open("/kaggle/working/out/results.json")), indent=2))
"""),
]

nb = {"cells": cells, "metadata": {"kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
                                   "language_info": {"name": "python"}},
      "nbformat": 4, "nbformat_minor": 5}
with open(os.path.join(HERE, "finetune.ipynb"), "w", encoding="utf-8", newline="\n") as f:
    json.dump(nb, f, ensure_ascii=False, indent=1)
print("wrote finetune.ipynb")
