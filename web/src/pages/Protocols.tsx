import { useEffect, useState } from 'react';
import { createId } from '@core/domain/ids';
import { attachProtocol, createEmptySession } from '@core/domain/session';
import type { Protocol } from '@core/domain/types';
import { useNotebook } from '../notebook';
import { readProtocolPdf } from '../protocol/readPdf';
import { go } from '../route';
import { StepEditor } from './StepEditor';

export function Protocols({ sessionId }: { sessionId: string | null }) {
  const db = useNotebook();
  const [protocols, setProtocols] = useState<Protocol[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void db.listProtocols().then(setProtocols);
  }, [db]);

  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setMessage('Reading the PDF on this phone…');
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const read = await readProtocolPdf(bytes, file.name, createId);
      const now = new Date().toISOString();
      const protocol: Protocol = {
        id: createId(),
        title: read.title,
        fileName: file.name,
        createdAt: now,
        updatedAt: now,
        textSource: read.textSource,
        numbering: read.numbering,
        intro: read.intro,
        steps: read.steps,
      };
      await db.saveProtocol(protocol);
      go({ name: 'protocol', id: protocol.id, sessionId });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not read that PDF.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="screen">
      <header className="mast">
        <span className="mark" aria-hidden="true" />
        <div>
          <p className="kicker">On this phone</p>
          <h1>Protocols</h1>
        </div>
      </header>
      <p className="lead">Upload a protocol PDF. The steps are read here, then reused on later records.</p>
      <label className={`button file ${busy ? 'disabled' : ''}`}>
        Upload PDF
        <input type="file" accept="application/pdf,.pdf" disabled={busy} onChange={(event) => void upload(event.target.files?.[0])} />
      </label>
      {message ? <p className="banner warn">{message}</p> : null}
      <h2>Saved</h2>
      {protocols.length === 0 ? <p className="banner info">No protocols yet.</p> : null}
      {protocols.map((protocol) => (
        <button key={protocol.id} type="button" className="card" onClick={() => go({ name: 'protocol', id: protocol.id, sessionId })}>
          <strong>{protocol.title}</strong>
          <span className="meta">{protocol.steps.length} steps · {protocol.fileName}</span>
        </button>
      ))}
      <button type="button" className="ghost" onClick={() => go(sessionId ? { name: 'capture', id: sessionId } : { name: 'home' })}>Back</button>
    </main>
  );
}

export function ProtocolEditor({ id, sessionId }: { id: string; sessionId: string | null }) {
  const db = useNotebook();
  const [protocol, setProtocol] = useState<Protocol | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void db.getProtocol(id).then(setProtocol);
  }, [db, id]);

  async function save(next: Protocol) {
    setProtocol(next);
    await db.saveProtocol(next);
  }

  async function useProtocol() {
    if (!protocol) return;
    const now = new Date().toISOString();
    if (sessionId) {
      const existing = await db.getSession(sessionId);
      if (!existing) {
        setMessage('That record is no longer on this phone.');
        return;
      }
      await db.saveSession(attachProtocol(existing, protocol, now));
      go({ name: 'capture', id: existing.id });
      return;
    }
    const record = attachProtocol(createEmptySession({ id: createId(), title: protocol.title, now }), protocol, now);
    await db.saveSession(record);
    go({ name: 'capture', id: record.id });
  }

  if (!protocol) return <main className="screen"><p>Opening protocol…</p></main>;
  return (
    <main className="screen">
      <div className="row">
        <button type="button" className="ghost" onClick={() => go({ name: 'protocols', sessionId })}>Protocols</button>
        <button type="button" onClick={() => void useProtocol()}>Use this protocol</button>
      </div>
      <p className="kicker">{protocol.textSource === 'ocr' ? 'Read with OCR' : 'Text layer'}</p>
      <input
        type="text"
        value={protocol.title}
        onChange={(event) => setProtocol({ ...protocol, title: event.target.value })}
        onBlur={() => void save({ ...protocol, updatedAt: new Date().toISOString() })}
      />
      <p className="meta">{protocol.fileName}</p>
      {protocol.intro && protocol.intro !== protocol.title ? <p className="card">{protocol.intro}</p> : null}
      {protocol.numbering === 'inferred' ? <p className="banner low">No step numbers were detected, so these lines were numbered for you. Merge, split, or renumber before you use them.</p> : null}
      {message ? <p className="banner warn">{message}</p> : null}
      <StepEditor
        steps={protocol.steps}
        onChange={(steps) => void save({ ...protocol, steps, updatedAt: new Date().toISOString() })}
      />
    </main>
  );
}
