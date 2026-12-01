import { useEffect, useState } from 'react';
import { SPEECH_MODEL_DETAILS } from '@core/domain/presentation';
import { SPEECH_MODELS, speechModelById, speechModelOption, type SpeechModelChoice } from '@core/domain/speechModels';
import { LearnMore } from '../chrome';
import { useNotebook } from '../notebook';
import { deleteCachedSpeechModel, downloadWhisperModel } from '../speech/whisperWeb';

export function SpeechModelPanel() {
  const db = useNotebook();
  const [choice, setChoice] = useState<SpeechModelChoice>(SPEECH_MODELS[0]);
  const [ready, setReady] = useState<Record<string, boolean>>({});
  const [message, setMessage] = useState('Nothing downloads until you tap Download. Faster is the default.');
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
      setMessage(`${speechModelOption(model)} is saved on this phone. Later transcription stays offline.`);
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
      ? `${speechModelOption(model)} was removed from this phone.`
      : `${speechModelOption(model)} is marked unused. If the browser kept the file, clear this site’s data to remove it.`);
    setBusy(false);
    await refresh();
  }

  return (
    <section className="model-block" id="speech-model">
      <p className="settings-label">Speech model</p>
      <p className="meta">Nothing downloads until you tap Download.</p>
      {SPEECH_MODELS.map((model) => (
        <div key={model.id} className="model-choice">
          <label className="switch">
            <span>
              <b>{speechModelOption(model)}</b>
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
      <LearnMore about="speech models">
        <p className="meta">{SPEECH_MODEL_DETAILS}</p>
      </LearnMore>
    </section>
  );
}
