import { env, pipeline } from '@huggingface/transformers';
import { assertUserInitiatedNetwork } from '@core/domain/networkPolicy';
import { speechModelById, speechModelOption, DEFAULT_SPEECH_MODEL } from '@core/domain/speechModels';
import { mapTimestampedChunks, type SpeechResult } from '@core/services/speech/mapResult';
import { whisperModelAccess } from '@core/services/speech/whisperAccess';
import { whisperGenerationOptions } from '@core/services/speech/whisperOptions';

export const WHISPER_MODEL = DEFAULT_SPEECH_MODEL.repo;

type AsrOutput = {
  text: string;
  chunks?: Array<{ text: string; timestamp: [number, number | null] }>;
};

type Asr = ((audio: Float32Array, options?: Record<string, unknown>) => Promise<AsrOutput>) & {
  tokenizer?: (text: string, options?: { add_special_tokens?: boolean }) => { input_ids?: { tolist?: () => Array<number[] | bigint[]> } };
};

let transcriber: Promise<Asr> | null = null;
let loadedRepo: string | null = null;

export function configureWhisperRuntime(): void {
  const access = whisperModelAccess();
  env.allowLocalModels = access.allowLocalModels;
  env.allowRemoteModels = access.allowRemoteModels;
  env.useBrowserCache = access.useBrowserCache;
  env.useWasmCache = true;
  const onnx = env.backends.onnx as { wasm?: { numThreads?: number; wasmPaths?: unknown } };
  if (!onnx.wasm) return;
  onnx.wasm.numThreads = 1;
  const base = new URL(`${import.meta.env.BASE_URL}ort/`, window.location.href);
  onnx.wasm.wasmPaths = {
    mjs: new URL('ort-wasm-simd-threaded.mjs', base).href,
    wasm: new URL('ort-wasm-simd-threaded.wasm', base).href,
  };
}

export async function downloadWhisperModel(
  userInitiated: boolean,
  onProgress?: (message: string) => void,
  modelId = DEFAULT_SPEECH_MODEL.id,
): Promise<void> {
  assertUserInitiatedNetwork('download-speech-model', userInitiated);
  const model = speechModelById(modelId);
  configureWhisperRuntime();
  onProgress?.(`Downloading ${speechModelOption(model)} onto this phone.`);
  loadedRepo = model.repo;
  transcriber = loadModel(model.repo, onProgress);
  await transcriber;
  onProgress?.(`${speechModelOption(model)} is saved on this phone. Later transcription stays offline.`);
}

export async function deleteCachedSpeechModel(modelId: string): Promise<boolean> {
  const model = speechModelById(modelId);
  if (loadedRepo === model.repo) {
    transcriber = null;
    loadedRepo = null;
  }
  if (typeof caches === 'undefined') return false;
  const names = await caches.keys();
  let removed = false;
  for (const name of names) {
    const cache = await caches.open(name);
    for (const request of await cache.keys()) {
      if (!request.url.includes(model.repo)) continue;
      removed = await cache.delete(request) || removed;
    }
  }
  return removed;
}

export async function transcribeSamples(samples: Float32Array, prompt: string, modelId = DEFAULT_SPEECH_MODEL.id): Promise<SpeechResult> {
  const model = speechModelById(modelId);
  configureWhisperRuntime();
  if (!transcriber || loadedRepo !== model.repo) {
    loadedRepo = model.repo;
    transcriber = loadModel(model.repo);
  }
  const asr = await transcriber;
  const promptIds = vocabularyPromptIds(asr, prompt);
  const options = whisperGenerationOptions({ modelId: model.repo, promptIds });
  let output: AsrOutput;
  try {
    output = await asr(samples, { ...options });
  } catch (error) {
    if (!options.prompt_ids) throw error;
    output = await asr(samples, { ...whisperGenerationOptions({ modelId: model.repo }) });
  }
  return mapTimestampedChunks({
    text: output.text,
    engine: 'transformers.js',
    chunks: output.chunks?.map((chunk) => ({
      text: chunk.text,
      startSec: chunk.timestamp[0] ?? 0,
      endSec: chunk.timestamp[1],
    })),
  });
}

function loadModel(repo: string, onProgress?: (message: string) => void): Promise<Asr> {
  return pipeline('automatic-speech-recognition', repo, {
    dtype: 'q8',
    device: 'wasm',
    progress_callback: (event: { status?: string; file?: string; progress?: number }) => {
      if (!onProgress) return;
      const file = event.file ? ` ${event.file}` : '';
      const progress = typeof event.progress === 'number' ? ` ${Math.round(event.progress)}%` : '';
      onProgress(`${event.status ?? 'working'}${file}${progress}`);
    },
  }) as Promise<Asr>;
}

function vocabularyPromptIds(asr: Asr, prompt: string): number[] | undefined {
  if (!prompt.trim() || !asr.tokenizer) return undefined;
  try {
    const encoded = asr.tokenizer(`<|startofprev|> ${prompt}`, { add_special_tokens: false });
    const raw = encoded.input_ids?.tolist?.();
    const row = Array.isArray(raw?.[0]) ? raw[0] : raw;
    if (!Array.isArray(row) || row.length === 0) return undefined;
    return row.map((id) => Number(id));
  } catch {
    return undefined;
  }
}
