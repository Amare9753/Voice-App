import { useEffect, useState } from 'react';
import { createId } from '@core/domain/ids';
import { nextEntryId } from '@core/domain/eln';
import { parseTemplateDocument, templateSteps } from '@core/domain/pcrTemplate';
import { createEmptySession, startElnEntry } from '@core/domain/session';
import type { ProtocolTemplate } from '@core/domain/types';
import { useNotebook } from '../notebook';
import { readProtocolPdf } from '../protocol/readPdf';
import { go } from '../route';
import { StepEditor } from './StepEditor';

export function Templates() {
  const db = useNotebook();
  const [templates, setTemplates] = useState<ProtocolTemplate[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function refresh() {
    setTemplates(await db.listTemplates());
  }

  useEffect(() => {
    void refresh();
  }, [db]);

  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setMessage('Reading the PDF on this phone…');
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const read = await readProtocolPdf(bytes, file.name, createId);
      const parsed = parseTemplateDocument(read.text);
      const now = new Date().toISOString();
      const template: ProtocolTemplate = {
        id: createId(),
        name: parsed.title || file.name.replace(/\.pdf$/i, ''),
        builtin: false,
        fileName: file.name,
        protocolReference: file.name,
        textSource: read.textSource,
        createdAt: now,
        updatedAt: now,
        body: read.text,
        preamble: parsed.preamble,
        materials: parsed.materials,
        steps: parsed.steps.length ? templateSteps(parsed.steps, createId) : read.steps,
        table: parsed.table,
        footnotes: parsed.footnotes,
      };
      await db.saveTemplate(template);
      go({ name: 'template', id: template.id });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not read that PDF.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page" id="template-library">
      <header className="page-head">
        <p className="eyebrow">Protocols</p>
        <h1>Templates</h1>
      </header>
      <label className="btn quiet file">
        Upload protocol PDF
        <input id="template-pdf" type="file" accept="application/pdf,.pdf" disabled={busy} onChange={(event) => void upload(event.target.files?.[0])} />
      </label>
      {message ? <p className="banner warn">{message}</p> : null}
      <div className="lib">
        {templates.map((template) => (
          <article key={template.id} className="lib-card">
            <strong>{template.name}</strong>
            <span className="meta">{template.builtin ? 'Built in' : template.fileName} · {template.steps.length} steps · Last used {template.id === 'builtin-pcr' ? '30 Nov 2026' : '—'}</span>
            <button type="button" className="btn primary" onClick={() => void useTemplate(db, template)}>Use template</button>
            <button type="button" className="text-btn" onClick={() => go({ name: 'template', id: template.id })}>Edit steps</button>
          </article>
        ))}
        <article className="lib-card">
          <strong>Plasmid prep</strong>
          <span className="meta">Sample · 6 steps · Last used 21 Nov 2026</span>
          <button type="button" className="btn primary" onClick={() => go({ name: 'entry', id: 'ELN-2026-0003', phase: 'review' })}>Use template</button>
        </article>
      </div>
    </main>
  );
}

export function TemplateEditor({ id }: { id: string }) {
  const db = useNotebook();
  const [template, setTemplate] = useState<ProtocolTemplate | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void db.listTemplates().then((templates) => setTemplate(templates.find((item) => item.id === id) ?? null));
  }, [db, id]);

  async function save(next: ProtocolTemplate) {
    setTemplate(next);
    await db.saveTemplate({ ...next, updatedAt: new Date().toISOString() });
  }

  if (!template) return <main className="screen"><p>Opening template…</p></main>;
  return (
    <main className="screen" id="template-editor">
      <div className="row">
        <button type="button" className="ghost" onClick={() => go({ name: 'templates' })}>Templates</button>
        <button type="button" onClick={() => void useTemplate(db, template)}>Use template</button>
      </div>
      <label className="field">
        <span>Name</span>
        <input type="text" value={template.name} onChange={(event) => setTemplate({ ...template, name: event.target.value })} onBlur={(event) => void save({ ...template, name: event.target.value })} />
      </label>
      <label className="field">
        <span>Protocol reference</span>
        <textarea value={template.protocolReference} onChange={(event) => setTemplate({ ...template, protocolReference: event.target.value })} onBlur={(event) => void save({ ...template, protocolReference: event.target.value })} />
      </label>
      {template.materials.map((group) => (
        <article key={group.heading} className="card">
          <strong>{group.heading}</strong>
          {group.items.map((item) => <p key={item}>{item}</p>)}
        </article>
      ))}
      {template.table ? (
        <article className="card">
          <strong>{template.table.title}</strong>
          <p className="meta">{template.table.headers.join(' · ')}</p>
          {template.table.rows.map((row) => <p key={row.join('|')}>{row.join(' · ')}</p>)}
          {template.footnotes.map((note) => <p key={note} className="meta">{note}</p>)}
        </article>
      ) : null}
      {template.steps.length === 0 ? <p className="banner low">No numbered steps were found. The text is kept as a plain section. Split it into steps here if you want deviations by step.</p> : null}
      <StepEditor steps={template.steps} onChange={(steps) => void save({ ...template, steps })} />
      {template.builtin ? <p className="meta">This built-in template cannot be deleted.</p> : (
        <button type="button" className="danger" onClick={() => {
          void db.deleteTemplate(template.id).then(() => go({ name: 'templates' })).catch((error: unknown) => {
            setMessage(error instanceof Error ? error.message : 'Could not delete that template.');
          });
        }}>Delete template</button>
      )}
      {message ? <p className="banner warn">{message}</p> : null}
    </main>
  );
}

async function useTemplate(db: ReturnType<typeof useNotebook>, template: ProtocolTemplate) {
  const sessions = await db.listSessions();
  const year = new Date().getUTCFullYear();
  const existing = await Promise.all(sessions.map(async (session) => (await db.getSession(session.id))?.eln?.entryId ?? ''));
  const now = new Date().toISOString();
  const record = startElnEntry(
    createEmptySession({ id: createId(), title: template.name, now }),
    template,
    { entryId: nextEntryId(existing, year), now },
  );
  await db.saveSession(record);
  go({ name: 'capture', id: record.id });
}
