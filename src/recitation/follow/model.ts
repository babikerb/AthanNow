/**
 * The speech model for following a recitation: quran-asr-tiny (MIT licence, by Abdou), a 16M parameter
 * conformer CTC trained on Quran recitation, including ordinary people reciting into phones. 19 MB with
 * 8 bit weights. Downloaded once to the documents folder on first use and run by sherpa-onnx inside the
 * recitation-mic module; it runs on the phone, so audio never leaves it.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { loadHearing, loadVowelHearing, vowelHearingAvailable } from 'recitation-mic';

/** A fixed commit of the model's repository, so the files can't change under the app. */
const BASE = 'https://huggingface.co/Abdou/quran-asr-tiny/resolve/a291b33fd5a31cc4f212363ee1ba2d56d9710b49';

type ModelFile = { name: string; bytes: number };

/** The files, with their exact sizes to tell a whole download from a cut-off one. */
const FILES: readonly ModelFile[] = [
  { name: 'model.int8.onnx', bytes: 18_850_806 },
  { name: 'tokens.txt', bytes: 180 },
];

/**
 * The model that hears the harakat, checking each ayah once it's finished: Tarteel's whisper-base-ar-
 * quran (Apache-2.0), converted to sherpa-onnx's Whisper format by poc/recitation/to_sherpa.py and
 * kept as a release of this app's repository (Hugging Face has no copy in that format).
 */
const VOWEL_BASE = 'https://github.com/babikerb/AthanNow/releases/download/recitation-harakat-1';
const VOWEL_FILES: readonly ModelFile[] = [
  { name: 'tarteel-base-ar-quran-encoder.int8.onnx', bytes: 29_065_050 },
  { name: 'tarteel-base-ar-quran-decoder.int8.onnx', bytes: 77_535_920 },
  { name: 'tarteel-base-ar-quran-tokens.txt', bytes: 866_987 },
];

const dir = new Directory(Paths.document, 'recitation', 'quran-asr-tiny');
const vowelDir = new Directory(Paths.document, 'recitation', 'tarteel-base-ar-quran');
const fileOf = (name: string) => new File(dir, name);
const vowelFileOf = (name: string) => new File(vowelDir, name);

/** Every file to download: the harakat model's too, where this build can run it. */
const wanted = (): { file: (name: string) => File; base: string; dir: Directory; f: ModelFile }[] => [
  ...FILES.map((f) => ({ file: fileOf, base: BASE, dir, f })),
  ...(vowelHearingAvailable ? VOWEL_FILES.map((f) => ({ file: vowelFileOf, base: VOWEL_BASE, dir: vowelDir, f })) : []),
];

let loaded: Promise<void> | null = null;

const whole = (file: File, f: ModelFile) => file.exists && file.size === f.bytes;

export function modelDownloaded(): boolean {
  return wanted().every((w) => whole(w.file(w.f.name), w.f));
}

/** Whether the harakat model is here to load. */
export function vowelModelDownloaded(): boolean {
  return vowelHearingAvailable && VOWEL_FILES.every((f) => whole(vowelFileOf(f.name), f));
}

/** The download under way, shared: a recitation started while it runs waits on it, never a second one. */
let downloading: Promise<void> | null = null;

/**
 * Downloads the model if it isn't already here, once however many ask. onProgress gets 0 to 1 (only
 * for the one that started it).
 */
export function downloadModel(onProgress?: (fraction: number) => void, signal?: AbortSignal): Promise<void> {
  if (modelDownloaded()) return Promise.resolve();
  if (!downloading) {
    downloading = fetchModel(onProgress, signal).finally(() => {
      downloading = null;
    });
  }
  return downloading;
}

/**
 * Made ready ahead, quietly, as soon as the Quran tab is opened: downloaded if it isn't here, then
 * loaded, so a recitation or a test starts at once. Never throws; a recitation started later tries again.
 */
export function prepareModelInBackground(): void {
  downloadModel()
    .then(() => loadModel())
    .then(() => (vowelModelDownloaded() ? loadVowelModel() : undefined))
    .catch(() => {});
}

async function fetchModel(onProgress?: (fraction: number) => void, signal?: AbortSignal): Promise<void> {
  if (modelDownloaded()) return;
  // The Whisper model an earlier build downloaded (82 MB) is no longer used.
  for (const old of ['ggml-tarteel-base-ar-quran-q8_0.bin', 'model.part']) {
    const f = new File(Paths.document, 'recitation', old);
    if (f.exists) f.delete();
  }
  const all = wanted();
  const total = all.reduce((n, w) => n + w.f.bytes, 0);
  let done = 0;
  for (const { file: fileIn, base, dir: into, f } of all) {
    if (!into.exists) into.create({ intermediates: true });
    const file = fileIn(f.name);
    if (whole(file, f)) {
      done += f.bytes;
      continue;
    }
    if (file.exists) file.delete();
    const part = fileIn(`${f.name}.part`);
    if (part.exists) part.delete();
    const task = File.createDownloadTask(`${base}/${f.name}`, part, {
      signal,
      onProgress: ({ bytesWritten }) => onProgress?.((done + bytesWritten) / total),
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

let vowelsLoaded: Promise<void> | null = null;

/** The harakat model loaded into the microphone module, once per launch. */
export function loadVowelModel(): Promise<void> {
  if (!vowelsLoaded) {
    const [enc, dec, tok] = VOWEL_FILES.map((f) => vowelFileOf(f.name).uri);
    vowelsLoaded = loadVowelHearing(enc, dec, tok).catch((e) => {
      vowelsLoaded = null;
      throw e;
    });
  }
  return vowelsLoaded;
}

export function deleteModel(): void {
  if (dir.exists) dir.delete();
  if (vowelDir.exists) vowelDir.delete();
  loaded = null;
  vowelsLoaded = null;
}
