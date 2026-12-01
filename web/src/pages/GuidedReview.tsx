import { useEffect, useState } from 'react';
import { sealSignedEntry } from '@core/domain/integrity';
import { signOff, signOffBlockers } from '@core/domain/session';
import { ENTRY_MEANING_STATEMENT } from '@core/domain/types';
import type { SessionRecord } from '@core/domain/types';
import { useNotebook } from '../notebook';
import { go } from '../route';
import { ElnPanel } from './ElnPanel';

export function GuidedReview({ id }: { id: string }) {
  const db = useNotebook();
  const [record, setRecord] = useState<SessionRecord | null>(null);
  const [name, setName] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      const loaded = await db.getSession(id);
      const saved = await db.getSetting('researcherName');
      if (!active || !loaded) return;
      if (loaded.status === 'signed') {
        go({ name: 'export', id: loaded.id });
        return;
      }
      setRecord(loaded);
      setName(loaded.signedBy || saved || '');
    })();
    return () => {
      active = false;
    };
  }, [db, id]);

  async function commit(next: SessionRecord) {
    setRecord(next);
    await db.saveSession(next);
  }

  async function sign() {
    if (!record) return;
    const blockers = signOffBlockers(record);
    if (blockers.length > 0) {
      setMessage(blockers[0] ?? 'Add a note before signing.');
      return;
    }
    try {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      const signed = signOff(record, { name, now: new Date().toISOString(), statement: ENTRY_MEANING_STATEMENT, timeZone });
      const next = await sealSignedEntry(signed);
      await db.setSetting('researcherName', name.trim());
      await db.saveSession(next);
      go({ name: 'export', id: next.id });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not sign.');
    }
  }

  if (!record) return <main className="page"><p>Opening review…</p></main>;
  return (
    <main className="page focus-page" id="guided-review">
      <header className="page-head tight">
        <button type="button" className="text-btn" onClick={() => go({ name: 'record', sessionId: record.id })}>Recording</button>
        <h1>Review</h1>
        <p className="subhead">{record.eln?.entryId ? `${record.eln.entryId} · ` : ''}{record.title}</p>
      </header>
      <ElnPanel record={record} commit={commit} setRecord={setRecord} signed={false} busy={false} onExport={() => undefined} embedded />
      <section className="sign-sheet" id="sign-entry">
        <h2>Sign-off</h2>
        <label>
          Performed by
          <input id="performed-by" type="text" value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <button type="button" id="sign-entry-button" className="btn primary" onClick={() => void sign()}>Sign entry</button>
        {message ? <p className="meta">{message}</p> : null}
      </section>
    </main>
  );
}
