import { useEffect, useState } from 'react';
import { sealSignedEntry } from '@core/domain/integrity';
import { signOff, signOffBlockers } from '@core/domain/session';
import { ENTRY_MEANING_STATEMENT } from '@core/domain/types';
import type { ElnSectionId, SessionRecord } from '@core/domain/types';
import { useNotebook } from '../notebook';
import { announce, trackedSave } from '../a11y';
import { AutosaveNote } from '../Autosave';
import { storeAttachment } from '../files';
import { attachPhoto, PhotoFigures, useEntryPhotos } from '../photos';
import { go } from '../route';
import { ElnPanel } from './ElnPanel';

export function GuidedReview({ id }: { id: string }) {
  const db = useNotebook();
  const [record, setRecord] = useState<SessionRecord | null>(null);
  const [name, setName] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [section, setSection] = useState<ElnSectionId>('results');
  const photos = useEntryPhotos(db, record);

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
      setSection(loaded.eln?.openSection ?? 'results');
      setName(loaded.signedBy || saved || '');
    })();
    return () => {
      active = false;
    };
  }, [db, id]);

  async function commit(next: SessionRecord) {
    setRecord(next);
    await trackedSave(() => db.saveSession(next));
  }

  async function onFile(file: File | undefined) {
    if (!record || !file) return;
    try {
      const stored = await storeAttachment(db, record, file, section);
      await commit(stored.record);
      setMessage(stored.warning ?? 'File attached.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not attach that file.');
    }
  }

  async function onPhoto(file: File | undefined) {
    if (!record || !file) return;
    const next = await attachPhoto(db, record, file, section, caption);
    await commit(next);
    setCaption('');
    setMessage('Photo attached.');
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
      announce('Entry signed');
      go({ name: 'export', id: next.id });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not sign.');
    }
  }

  if (!record) return <main className="page"><p>Opening review…</p></main>;
  return (
    <main className="page focus-page" id="guided-review">
      <AutosaveNote />
      <header className="page-head tight">
        <button type="button" className="text-btn" onClick={() => go({ name: 'record', sessionId: record.id })}>Recording</button>
        <h1>Review</h1>
        <p className="subhead">{record.eln?.entryId ? `${record.eln.entryId} · ` : ''}{record.title}</p>
      </header>
      <ElnPanel record={record} commit={commit} setRecord={setRecord} signed={false} busy={false} onExport={() => undefined} embedded />
      <PhotoFigures photos={photos} />
      <section className="sign-sheet" id="review-photos">
        <h2>Photo</h2>
        <label className="field"><span>Section</span>
          <select id="review-photo-section" value={section} onChange={(event) => setSection(event.target.value as ElnSectionId)}>
            <option value="results">Results</option>
            <option value="observations">Observations</option>
            <option value="procedure">Procedure</option>
            <option value="materials">Materials</option>
            <option value="objective">Objective</option>
            <option value="conclusion">Conclusion</option>
          </select>
        </label>
        <label className="field"><span>Caption</span>
          <input id="review-caption" type="text" value={caption} placeholder="Optional caption" onChange={(event) => setCaption(event.target.value)} />
        </label>
        <label className="btn quiet file">Camera or library
          <input id="review-photo" type="file" accept="image/*" onChange={(event) => { void onPhoto(event.target.files?.[0]); event.currentTarget.value = ''; }} />
        </label>
        <label className="btn quiet file">Attach file
          <input id="review-file" type="file" onChange={(event) => { void onFile(event.target.files?.[0]); event.currentTarget.value = ''; }} />
        </label>
      </section>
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
