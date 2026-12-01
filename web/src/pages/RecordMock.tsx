import { useEffect, useRef, useState } from 'react';
import { createId } from '@core/domain/ids';
import { setSectionLock } from '@core/domain/session';
import { buildAsrPrompt } from '@core/domain/vocabulary';
import { encodeWav, floatToPcm16, resampleFloat32 } from '@core/domain/wav';
import { transcribeClip } from '@core/services/capture/transcribeClip';
import type { ElnSectionId, SectionId, SessionRecord, VocabularyEntry } from '@core/domain/types';
import { BenchRecorder } from '../audio/recorder';
import { useNotebook } from '../notebook';
import { go } from '../route';
import { transcribeSamples } from '../speech/whisperWeb';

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
  const [section, setSection] = useState<ElnSectionId>('observations');
  const [listening, setListening] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [status, setStatus] = useState('Ready');
  const [lines, setLines] = useState<Array<{ id: string; section: string; text: string }>>([]);
  const [title, setTitle] = useState('');
  const [templateName, setTemplateName] = useState('');
  const [hasContent, setHasContent] = useState(false);
  const recordRef = useRef<SessionRecord | null>(null);
  const vocabRef = useRef<VocabularyEntry[]>([]);
  const recorderRef = useRef(new BenchRecorder());
  const listeningRef = useRef(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      vocabRef.current = await db.listVocabulary();
      if (!sessionId) {
        go({ name: 'home' });
        return;
      }
      const loaded = await db.getSession(sessionId);
      if (!active) return;
      if (!loaded) {
        go({ name: 'home' });
        return;
      }
      if (loaded.status === 'signed') {
        go({ name: 'entry', id: loaded.id, phase: 'review' });
        return;
      }
      recordRef.current = loaded;
      setTitle(loaded.title);
      setTemplateName(loaded.eln?.templateName || 'Note');
      setLines(feedLines(loaded));
      setHasContent(entryHasContent(loaded));
      if (loaded.eln?.openSection) setSection(loaded.eln.openSection);
    })();
    return () => {
      active = false;
    };
  }, [db, sessionId]);

  useEffect(() => {
    if (!listening) return;
    const started = Date.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 250);
    return () => window.clearInterval(timer);
  }, [listening]);

  useEffect(() => {
    document.querySelector('#record-screen .chip.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [section]);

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
    if (listeningRef.current || !recordRef.current || recordRef.current.status === 'signed') return;
    try {
      listeningRef.current = true;
      setListening(true);
      setStatus('Recording');
      await recorderRef.current.start(() => undefined);
    } catch (error) {
      listeningRef.current = false;
      setListening(false);
      setStatus(error instanceof Error ? error.message : 'Microphone unavailable.');
    }
  }

  async function finish() {
    if (!listeningRef.current) return;
    listeningRef.current = false;
    setListening(false);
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
    setHasContent(entryHasContent(result.record));
    setStatus(result.notice ?? 'Saved on this phone');
  }

  function toggle() {
    if (listeningRef.current) void finish();
    else void begin();
  }

  useEffect(() => {
    return () => {
      if (listeningRef.current) {
        listeningRef.current = false;
        setListening(false);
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
        <button type="button" className="text-btn" onClick={() => { if (listeningRef.current) void finish(); go({ name: 'home' }); }}>Notebook</button>
        <p className={listening ? 'eyebrow live-label' : 'eyebrow'}><i /> {listening ? 'Recording' : 'Ready'}</p>
        <h1>{title || 'Entry'}</h1>
        <p className="subhead">{templateName}</p>
      </header>
      <p className="timer">{listening ? clock : '00:00'}</p>
      <div className={listening ? 'wave live' : 'wave'} aria-hidden="true">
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
      <div className="record-dock">
        <button type="button" id="record-toggle" className={listening ? 'record-go stop' : 'record-go'} aria-label={listening ? 'Stop' : 'Record'} onClick={toggle}>
          {listening ? <span className="tab-record-square" /> : <span className="tab-record-dot" />}
        </button>
        <button type="button" id="record-sign" className="btn primary" disabled={listening || !hasContent} onClick={() => { if (sessionId) go({ name: 'review', id: sessionId }); }}>Sign</button>
      </div>
    </main>
  );
}

function entryHasContent(record: SessionRecord): boolean {
  if (record.photos.length > 0) return true;
  if (record.utterances.some((item) => (item.authoredText || item.rawText).trim())) return true;
  if (record.eln && (record.eln.blocks.length > 0 || record.eln.deviations.length > 0)) return true;
  return false;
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
