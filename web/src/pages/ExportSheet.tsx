import { useEffect, useState } from 'react';
import type { ExportDocument, ExportFormat } from '@core/export/bundle';
import type { SessionRecord } from '@core/domain/types';
import { useNotebook } from '../notebook';
import { go } from '../route';
import { shareEntryBundle, shareSession, type DeliverMode } from '../share';

export function ExportSheet({ id }: { id: string }) {
  const db = useNotebook();
  const [record, setRecord] = useState<SessionRecord | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void db.getSession(id).then((loaded) => {
      if (!active) return;
      if (!loaded || loaded.status !== 'signed') {
        go(loaded ? { name: 'record', sessionId: loaded.id } : { name: 'home' });
        return;
      }
      setRecord(loaded);
    });
    return () => {
      active = false;
    };
  }, [db, id]);

  async function send(format: ExportFormat, document: ExportDocument, mode: DeliverMode) {
    if (!record) return;
    setBusy(true);
    try {
      const result = await shareSession(db, record, format, document, false, mode);
      setMessage(result === 'shared' ? 'Share sheet opened.' : mode === 'share' ? 'Sharing is not available here. The file downloaded instead.' : 'File downloaded.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Export failed.');
    } finally {
      setBusy(false);
    }
  }

  async function bundle(mode: DeliverMode) {
    if (!record) return;
    setBusy(true);
    try {
      const result = await shareEntryBundle(db, record, mode);
      setMessage(result === 'shared' ? 'Share sheet opened.' : 'Sharing is not available here. The zip downloaded instead.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Export failed.');
    } finally {
      setBusy(false);
    }
  }

  if (!record) return <main className="page"><p>Opening export…</p></main>;
  return (
    <main className="page focus-page" id="export-sheet">
      <header className="page-head">
        <p className="eyebrow">Signed</p>
        <h1>Export</h1>
        <p className="subhead">{record.eln?.entryId ? `${record.eln.entryId} · ` : ''}{record.title}</p>
      </header>
      <div className="row">
        <button type="button" id="export-pdf" className="btn primary" disabled={busy} onClick={() => void send('pdf', 'entry', 'download')}>Entry PDF</button>
        <button type="button" id="share-pdf" className="btn quiet" disabled={busy} onClick={() => void send('pdf', 'entry', 'share')}>Share PDF</button>
      </div>
      <div className="row">
        <button type="button" className="btn quiet" disabled={busy} onClick={() => void send('docx', 'entry', 'download')}>DOCX</button>
        <button type="button" id="share-docx" className="btn quiet" disabled={busy} onClick={() => void send('docx', 'entry', 'share')}>Share DOCX</button>
      </div>
      <button type="button" className="btn quiet" disabled={busy} onClick={() => void send('markdown', 'entry', 'download')}>Markdown</button>
      <button type="button" className="btn quiet" disabled={busy} onClick={() => void send('json', 'entry', 'download')}>JSON</button>
      <h2 className="export-label">Audit document</h2>
      <div className="row">
        <button type="button" id="export-audit" className="btn quiet" disabled={busy} onClick={() => void send('pdf', 'audit', 'download')}>Audit PDF</button>
        <button type="button" id="share-audit" className="btn quiet" disabled={busy} onClick={() => void send('pdf', 'audit', 'share')}>Share audit</button>
      </div>
      <button type="button" id="share-bundle" className="btn primary" disabled={busy} onClick={() => void bundle('share')}>Share bundle</button>
      <p className="meta">The bundle is a zip of the entry PDF, JSON, audit PDF, and attached files. Share opens the phone’s share sheet when the browser allows it.</p>
      {message ? <p className="meta">{message}</p> : null}
      <button type="button" id="export-done" className="btn quiet" onClick={() => go({ name: 'home' })}>Done</button>
    </main>
  );
}
