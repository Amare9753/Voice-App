import { useEffect, useState } from 'react';
import { SPEECH_MODELS, speechModelById, type SpeechModelChoice } from '@core/domain/speechModels';
import { useNotebook } from '../notebook';
import { deleteCachedSpeechModel, downloadWhisperModel } from '../speech/whisperWeb';

export function SpeechModelPanel() {
  const db = useNotebook();
  const [choice, setChoice] = useState<SpeechModelChoice>(SPEECH_MODELS[0]);
  const [ready, setReady] = useState<Record<string, boolean>>({});
  const [message, setMessage] = useState('Nothing downloads until you tap Download. Tiny English stays the default.');
  const [busy, setBusy] = useState(false);

  async function refresh(selected = choice.id) {
    const stored = await db.getSetting('whisperModel');
    const model = speechModelById(stored ?? selected);
    const flags: Record<string, boolean> = {};
    for (const item of SPEECH_MODELS) {
      const key = item.id === 'tiny' ? 'whisperReady' : `whisperReady:${item.id}`;
      flags[item.id] = (await db.getSetting(key)) === '1';
    }
    setChoice(model);
    setReady(flags);
  }

  useEffect(() => {
    void refresh();
    // Load the saved choice once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db]);

  async function choose(model: SpeechModelChoice) {
    setChoice(model);
    await db.setSetting('whisperModel', model.id);
  }

  async function download(model: SpeechModelChoice) {
    setBusy(true);
    try {
      await downloadWhisperModel(true, setMessage, model.id);
      const key = model.id === 'tiny' ? 'whisperReady' : `whisperReady:${model.id}`;
      await db.setSetting(key, '1');
      await db.setSetting('whisperModel', model.id);
      setMessage(`${model.label} is saved in this browser. Later transcription stays offline.`);
      await refresh(model.id);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The model download failed.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(model: SpeechModelChoice) {
    setBusy(true);
    const cleared = await deleteCachedSpeechModel(model.id);
    const key = model.id === 'tiny' ? 'whisperReady' : `whisperReady:${model.id}`;
    await db.setSetting(key, '0');
    setMessage(cleared
      ? `${model.label} was removed from this browser’s cache.`
      : `${model.label} is marked unused. If the browser kept the weights, clear this site’s data to remove them.`);
    setBusy(false);
    await refresh();
  }

  return (
    <section className="settings-group" id="speech-model">
      <h2>Speech model</h2>
      <p className="meta">Both models run on this phone with WebAssembly, one thread, and stay in the browser cache. A small English model is not offered: its weights are about 251 MB and the runtime memory is not realistic on iPhone Safari.</p>
      {SPEECH_MODELS.map((model) => (
        <div key={model.id} className="model-choice">
          <label className="switch">
            <span>
              <b>{model.label}</b>
              <span className="meta"> {model.sizeLabel}. {model.note}</span>
            </span>
            <input
              type="radio"
              name="speech-model"
              checked={choice.id === model.id}
              onChange={() => void choose(model)}
            />
          </label>
          <div className="row">
            <button type="button" className="btn primary" disabled={busy} onClick={() => void download(model)}>
              {busy && choice.id === model.id ? 'Downloading…' : ready[model.id] ? 'Download again' : 'Download'}
            </button>
            <button type="button" className="btn quiet" disabled={busy || !ready[model.id]} onClick={() => void remove(model)}>Delete</button>
          </div>
        </div>
      ))}
      <p id="model-progress" className="meta">{message}</p>
    </section>
  );
}
