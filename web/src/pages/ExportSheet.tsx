import { useEffect, useState } from 'react';
import type { ExportDocument, ExportFormat } from '@core/export/bundle';
import type { SessionRecord } from '@core/domain/types';
import { useNotebook } from '../notebook';
import { go } from '../route';
import { shareSession } from '../share';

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

  async function download(format: ExportFormat, document: ExportDocument) {
    if (!record) return;
    setBusy(true);
    try {
      await shareSession(db, record, format, document, false);
      setMessage(document === 'audit' ? 'Audit document ready.' : 'Entry file ready.');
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
      <button type="button" id="export-pdf" className="btn primary" disabled={busy} onClick={() => void download('pdf', 'entry')}>Entry PDF</button>
      <button type="button" className="btn quiet" disabled={busy} onClick={() => void download('docx', 'entry')}>DOCX</button>
      <button type="button" className="btn quiet" disabled={busy} onClick={() => void download('markdown', 'entry')}>Markdown</button>
      <button type="button" className="btn quiet" disabled={busy} onClick={() => void download('json', 'entry')}>JSON</button>
      <h2 className="export-label">Audit document</h2>
      <button type="button" id="export-audit" className="btn quiet" disabled={busy} onClick={() => void download('pdf', 'audit')}>Audit PDF</button>
      {message ? <p className="meta">{message}</p> : null}
      <button type="button" id="export-done" className="btn quiet" onClick={() => go({ name: 'home' })}>Done</button>
    </main>
  );
}
