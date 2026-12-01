export interface SpeechModelChoice {
  id: 'tiny' | 'base';
  repo: string;
  label: string;
  sizeLabel: string;
  bytes: number;
  note: string;
}

/** q8 encoder + merged decoder + tokenizer, measured from the Hugging Face files. */
export const SPEECH_MODELS: SpeechModelChoice[] = [
  {
    id: 'tiny',
    repo: 'Xenova/whisper-tiny.en',
    label: 'Tiny English',
    sizeLabel: '43 MB',
    bytes: 43_000_000,
    note: 'Faster and smaller. This is the default, and the safer choice on iPhone Safari.',
  },
  {
    id: 'base',
    repo: 'Xenova/whisper-base.en',
    label: 'Base English',
    sizeLabel: '79 MB',
    bytes: 79_000_000,
    note: 'More accurate, slower, and heavier. iPhone Safari can run out of memory and reload the tab.',
  },
];

export const DEFAULT_SPEECH_MODEL = SPEECH_MODELS[0];

export function speechModelById(id: string | null | undefined): SpeechModelChoice {
  return SPEECH_MODELS.find((model) => model.id === id) ?? DEFAULT_SPEECH_MODEL;
}

/** Plain option label. Technical notes stay behind Learn more. */
export function speechModelOption(model: SpeechModelChoice): string {
  if (model.id === 'base') return `More accurate (Base, ${model.sizeLabel})`;
  return `Faster (Tiny, ${model.sizeLabel})`;
}
