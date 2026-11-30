/**
 * How the in-browser Whisper loader is allowed to find Xenova/whisper-tiny.en.
 *
 * `allowLocalModels` means a `/models/` directory on this origin. The phone
 * does not have one, so that stays off. The weights that were downloaded
 * earlier live in the browser cache, and transformers.js only consults that
 * cache while remote models are allowed. With both flags false it throws
 * before the cache lookup. Remote stays on: a cached file is reused, and a
 * missing file comes from the Hugging Face hub.
 */
export interface WhisperModelAccess {
  allowLocalModels: false;
  allowRemoteModels: true;
  useBrowserCache: true;
}

export function whisperModelAccess(): WhisperModelAccess {
  return {
    allowLocalModels: false,
    allowRemoteModels: true,
    useBrowserCache: true,
  };
}
