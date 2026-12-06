/**
 * The speech model for following a recitation: quran-asr-tiny (MIT licence, by Abdou), a 16M parameter
 * conformer CTC trained on Quran recitation, including ordinary people reciting into phones. 19 MB with
 * 8 bit weights. Downloaded once to the documents folder on first use and run by sherpa-onnx inside the
 * recitation-mic module; it runs on the phone, so audio never leaves it.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { loadHearing } from 'recitation-mic';

/** A fixed commit of the model's repository, so the files can't change under the app. */
const BASE = 'https://huggingface.co/Abdou/quran-asr-tiny/resolve/a291b33fd5a31cc4f212363ee1ba2d56d9710b49';

/** The files, with their exact sizes to tell a whole download from a cut-off one. */
const FILES = [
  { name: 'model.int8.onnx', bytes: 18_850_806 },
  { name: 'tokens.txt', bytes: 180 },
] as const;
const TOTAL = FILES.reduce((n, f) => n + f.bytes, 0);

const dir = new Directory(Paths.document, 'recitation', 'quran-asr-tiny');
const fileOf = (name: string) => new File(dir, name);

let loaded: Promise<void> | null = null;

export function modelDownloaded(): boolean {
  return FILES.every((f) => {
    const file = fileOf(f.name);
    return file.exists && file.size === f.bytes;
  });
}

/** Downloads the model if it isn't already here. onProgress gets 0 to 1. */
export async function downloadModel(onProgress?: (fraction: number) => void, signal?: AbortSignal): Promise<void> {
  if (modelDownloaded()) return;
  // The Whisper model an earlier build downloaded (82 MB) is no longer used.
  for (const old of ['ggml-tarteel-base-ar-quran-q8_0.bin', 'model.part']) {
    const f = new File(Paths.document, 'recitation', old);
    if (f.exists) f.delete();
  }
  if (!dir.exists) dir.create({ intermediates: true });
  let done = 0;
  for (const f of FILES) {
    const file = fileOf(f.name);
    if (file.exists && file.size === f.bytes) {
      done += f.bytes;
      continue;
    }
    if (file.exists) file.delete();
    const part = fileOf(`${f.name}.part`);
    if (part.exists) part.delete();
    const task = File.createDownloadTask(`${BASE}/${f.name}`, part, {
      signal,
      onProgress: ({ bytesWritten }) => onProgress?.((done + bytesWritten) / TOTAL),
    });
    const got = await task.downloadAsync();
    if (!got || got.size !== f.bytes) {
      if (part.exists) part.delete();
      throw new Error('The model download was incomplete');
    }
    await part.move(file);
    done += f.bytes;
  }
  onProgress?.(1);
}

/** The model loaded into the microphone module, once per launch. */
export function loadModel(): Promise<void> {
  if (!loaded) {
    loaded = loadHearing(fileOf('model.int8.onnx').uri, fileOf('tokens.txt').uri).catch((e) => {
      loaded = null;
      throw e;
    });
  }
  return loaded;
}

export function deleteModel(): void {
  if (dir.exists) dir.delete();
  loaded = null;
}
