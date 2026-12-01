import { useEffect, useRef, useState } from 'react';
import { createId } from '@core/domain/ids';
import { createEmptySession, setSectionLock } from '@core/domain/session';
import { buildAsrPrompt } from '@core/domain/vocabulary';
import { encodeWav, floatToPcm16, resampleFloat32 } from '@core/domain/wav';
import { transcribeClip } from '@core/services/capture/transcribeClip';
import type { ElnSectionId, SectionId, SessionRecord, VocabularyEntry } from '@core/domain/types';
import { BenchRecorder } from '../audio/recorder';
import { useNotebook } from '../notebook';
import { transcribeSamples } from '../speech/whisperWeb';
import { useRecording } from '../shell/recording';

const SECTIONS: ElnSectionId[] = ['objective', 'materials', 'procedure', 'observations', 'results', 'conclusion'];
const LABELS: Record<ElnSectionId, string> = {
  objective: 'Objective',
  materials: 'Materials',
  procedure: 'Procedure',
  observations: 'Observations',
  results: 'Results',
  conclusion: 'Conclusion',
};
const LEGACY: Record<ElnSectionId, SectionId> = {
  objective: 'note',
  materials: 'material',
  procedure: 'procedure',
  observations: 'observation',
  results: 'result',
  conclusion: 'note',
};
const BARS = [8, 14, 22, 18, 30, 36, 24, 40, 28, 16, 34, 42, 26, 18, 32, 38, 20, 12, 28, 36, 22, 14, 30, 18];

export function RecordScreen({ sessionId }: { sessionId: string | null }) {
  const db = useNotebook();
  const recording = useRecording();
  const [section, setSection] = useState<ElnSectionId>('observations');
  const [seconds, setSeconds] = useState(0);
  const [status, setStatus] = useState('Ready');
  const [lines, setLines] = useState<Array<{ id: string; section: string; text: string }>>([]);
  const [title, setTitle] = useState('A new entry');
  const recordRef = useRef<SessionRecord | null>(null);
  const vocabRef = useRef<VocabularyEntry[]>([]);
  const recorderRef = useRef(new BenchRecorder());
  const listeningRef = useRef(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      vocabRef.current = await db.listVocabulary();
      if (!sessionId) return;
      const loaded = await db.getSession(sessionId);
      if (!active || !loaded) return;
      recordRef.current = loaded;
      setTitle(labelFor(loaded));
      setLines(feedLines(loaded));
      if (loaded.eln?.openSection) setSection(loaded.eln.openSection);
    })();
    return () => {
      active = false;
    };
  }, [db, sessionId]);

  useEffect(() => {
    if (!recording.listening) return;
    const started = Date.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 250);
    return () => window.clearInterval(timer);
  }, [recording.listening]);

  useEffect(() => {
    document.querySelector('#record-screen .chip.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [section]);

  async function ensureSession(): Promise<SessionRecord> {
    if (recordRef.current) return recordRef.current;
    const now = new Date().toISOString();
    const created = createEmptySession({ id: createId(), title: 'Bench note', now });
    await db.saveSession(created);
    recordRef.current = created;
    setTitle(labelFor(created));
    return created;
  }

  async function choose(next: ElnSectionId) {
    setSection(next);
    const current = recordRef.current;
    if (!current || current.status === 'signed') return;
    const now = new Date().toISOString();
    let updated = setSectionLock(current, LEGACY[next], 'button', now);
    if (updated.eln) updated = { ...updated, eln: { ...updated.eln, openSection: next } };
    recordRef.current = updated;
    await db.saveSession(updated);
  }

  async function begin() {
    if (listeningRef.current) return;
    try {
      await ensureSession();
      listeningRef.current = true;
      recording.setListening(true);
      setStatus('Recording');
      await recorderRef.current.start(() => undefined);
    } catch (error) {
      listeningRef.current = false;
      recording.setListening(false);
      setStatus(error instanceof Error ? error.message : 'Microphone unavailable.');
    }
  }

  async function finish() {
    if (!listeningRef.current) return;
    listeningRef.current = false;
    recording.setListening(false);
    const taken = recorderRef.current.takeSamples();
    await recorderRef.current.stop();
    const current = recordRef.current;
    if (!current || taken.samples.length < taken.sampleRate * 0.25) {
      setStatus('Ready');
      return;
    }
    const audio = resampleFloat32(taken.samples, taken.sampleRate, 16_000);
    const clipId = createId();
    await db.putBlob('audio', clipId, encodeWav(floatToPcm16(audio), 16_000));
    const prompt = buildAsrPrompt(vocabRef.current);
    const ready = (await db.getSetting('whisperReady')) === '1';
    setStatus(ready ? 'Transcribing on this phone' : 'Audio saved. Download the speech model to transcribe it.');
    const endedAt = new Date().toISOString();
    const startedAt = new Date(Date.now() - Math.round((audio.length / 16_000) * 1000)).toISOString();
    const result = await transcribeClip({
      record: current,
      wavBytes: new Uint8Array(),
      vocabulary: vocabRef.current,
      startedAt,
      endedAt,
      audioUri: `idb:audio:${clipId}`,
      prompt,
      ids: { next: createId },
      engine: {
        transcribeWav: () => {
          if (!ready) throw new Error('Download the speech model first. The audio is saved on this phone.');
          return transcribeSamples(audio, prompt);
        },
      },
    });
    recordRef.current = result.record;
    await db.saveSession(result.record);
    setLines(feedLines(result.record));
    setStatus(result.notice ?? 'Saved on this phone');
  }

  function toggle() {
    if (listeningRef.current) void finish();
    else void begin();
  }

  const toggleRef = useRef(toggle);
  toggleRef.current = toggle;

  useEffect(() => {
    const unbind = recording.bind(() => toggleRef.current());
    if (recording.takePending()) void begin();
    return () => {
      unbind();
      if (listeningRef.current) {
        listeningRef.current = false;
        recording.setListening(false);
        void recorderRef.current.stop();
      }
    };
    // Bind once. Later taps use toggleRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clock = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

  return (
    <main className="page record-page" id="record-screen">
      <header className="page-head tight">
        <p className={recording.listening ? 'eyebrow live-label' : 'eyebrow'}><i /> {recording.listening ? 'Recording' : 'Ready'}</p>
        <h1>{recording.listening ? clock : '00:00'}</h1>
        <p className="subhead">{title}</p>
      </header>
      <div className={recording.listening ? 'wave live' : 'wave'} aria-hidden="true">
        {BARS.map((height, index) => <span key={index} style={{ height }} />)}
      </div>
      <p className="chip-label">Routing to</p>
      <div className="chips scroll" role="toolbar" aria-label="Section">
        {SECTIONS.map((name) => (
          <button key={name} type="button" className={section === name ? 'chip on' : 'chip'} onClick={() => void choose(name)}>
            {LABELS[name]}
          </button>
        ))}
      </div>
      <p className="meta">{status}</p>
      <section className="feed" aria-label="Live transcript">
        <h2>Live transcript</h2>
        {lines.length === 0 ? <p className="feed-target">Your words will land here.</p> : null}
        {lines.map((line) => (
          <p key={line.id} className={`feed-line ${line.section}`}>
            <span>{line.section}</span>
            {line.text}
          </p>
        ))}
      </section>
    </main>
  );
}

function labelFor(record: SessionRecord): string {
  return record.eln?.entryId ? `${record.eln.entryId} · ${record.title}` : record.title;
}

function feedLines(record: SessionRecord): Array<{ id: string; section: string; text: string }> {
  if (record.eln) {
    const blocks = record.eln.blocks.map((block) => ({ id: block.id, section: block.section, text: block.text }));
    const adjustments = record.eln.deviations.map((item) => ({
      id: item.id,
      section: 'procedure',
      text: item.text,
    }));
    return [...blocks, ...adjustments];
  }
  return record.utterances.map((utterance) => ({
    id: utterance.id,
    section: utterance.section,
    text: utterance.authoredText || utterance.rawText,
  }));
}
