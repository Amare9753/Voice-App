import { useEffect, useRef, useState } from 'react';
import { createId } from '@core/domain/ids';
import { entryProject } from '@core/domain/notebookList';
import { addAddendum } from '@core/domain/session';
import { formatStamp } from '@core/domain/integrity';
import { EMPTY_ADDENDA, EMPTY_FILES, currentSectionId, emptySection, entryByline, entryDetailFields, fadeEdges } from '@core/domain/presentation';
import type { ElnSectionId, SessionRecord } from '@core/domain/types';
import { useNotebook } from '../notebook';
import { formatBytes } from '@core/domain/attachments';
import { trackedSave } from '../a11y';
import { AutosaveNote } from '../Autosave';
import { StatusBadge } from '../chrome';
import { storeAttachment } from '../files';
import { attachPhoto, PhotoFigures, useEntryPhotos, type ShownPhoto } from '../photos';
import { SpokenTableView, tablesFor } from './SpokenTables';
import { go } from '../route';

const INDEX = [
  ['objective', 'Objective'],
  ['materials', 'Materials'],
  ['procedure', 'Procedure'],
  ['cycler', 'Cycler program'],
  ['observations', 'Observations'],
  ['results', 'Results'],
  ['conclusion', 'Conclusion'],
] as const;

export function EntryView({ id }: { id: string }) {
  const db = useNotebook();
  const [record, setRecord] = useState<SessionRecord | null>(null);
  const [addendum, setAddendum] = useState('');
  const [author, setAuthor] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [photoSection, setPhotoSection] = useState<ElnSectionId>('results');
  const [bench, setBench] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [activeSection, setActiveSection] = useState<string>('objective');
  const [fade, setFade] = useState({ start: false, end: false });
  const navRef = useRef<HTMLElement>(null);
  const photos = useEntryPhotos(db, record);

  useEffect(() => {
    let active = true;
    void (async () => {
      const loaded = await db.getSession(id);
      if (!active || !loaded) return;
      if (loaded.status !== 'signed') {
        go({ name: 'record', sessionId: loaded.id });
        return;
      }
      setRecord(loaded);
      setAuthor(loaded.signedBy || '');
    })();
    return () => {
      active = false;
    };
  }, [db, id]);

  const sectionIds = INDEX.filter(([target]) => target !== 'cycler' || record?.eln?.table).map(([target]) => target);

  useEffect(() => {
    if (!record) return;
    const sync = () => {
      const nodes = sectionIds.map((id) => document.getElementById(id)).filter((node): node is HTMLElement => Boolean(node));
      const bar = document.getElementById('section-bar');
      const marker = (bar?.getBoundingClientRect().bottom ?? 0) + 8;
      const nextSection = currentSectionId(nodes.map((node) => node.id), nodes.map((node) => node.getBoundingClientRect().top), marker);
      setActiveSection((current) => (current === nextSection ? current : nextSection));
      const nav = navRef.current;
      if (nav) {
        const nextFade = fadeEdges(nav.scrollLeft, nav.scrollWidth, nav.clientWidth);
        setFade((current) => (current.start === nextFade.start && current.end === nextFade.end ? current : nextFade));
      }
    };
    sync();
    window.addEventListener('scroll', sync, { passive: true });
    window.addEventListener('resize', sync);
    const nav = navRef.current;
    nav?.addEventListener('scroll', sync, { passive: true });
    return () => {
      window.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
      nav?.removeEventListener('scroll', sync);
    };
  }, [record, sectionIds.join('|')]);

  if (!record) return <main className="page"><p>Opening entry…</p></main>;
  const entry = record.eln;
  const signed = record.status === 'signed';
  const project = entryProject(entry?.project);
  const sections = {
    objective: texts(record, 'objective'),
    observations: texts(record, 'observations'),
    results: texts(record, 'results'),
    conclusion: texts(record, 'conclusion'),
  };
  const recordedOn = entry?.recordedOn || record.createdAt.slice(0, 10);
  const authorName = record.signedBy || '';
  const detailFields = entryDetailFields({
    entryId: entry?.entryId || '',
    project,
    title: record.title,
    date: recordedOn,
    author: authorName,
    protocol: entry?.protocolReference || '',
  });
  const visibleSections = INDEX.filter(([target]) => target !== 'cycler' || entry?.table);

  function jump(target: string) {
    setActiveSection(target);
    document.getElementById(target)?.scrollIntoView({ block: 'start' });
  }

  function onSectionKey(event: { key: string; preventDefault: () => void }, index: number) {
    const key = event.key;
    if (key !== 'ArrowRight' && key !== 'ArrowLeft' && key !== 'Home' && key !== 'End') return;
    event.preventDefault();
    const delta = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : key === 'Home' ? -index : visibleSections.length - 1 - index;
    const next = (index + delta + visibleSections.length) % visibleSections.length;
    const target = visibleSections[next]?.[0];
    if (!target) return;
    jump(target);
    document.getElementById(`section-tab-${target}`)?.focus();
  }

  function openAddendum() {
    document.getElementById('addendum')?.scrollIntoView({ block: 'start' });
    document.getElementById('addendum-text')?.focus();
  }

  return (
    <main className="page entry-page" id="entry-view">
      <AutosaveNote />
      <div className="entry-sticky">
        <header className="page-head tight">
          <button type="button" className="text-btn" onClick={() => go({ name: 'home' })}>Notebook</button>
          <div className="title-row">
            <h1>{record.title}</h1>
            <StatusBadge status={signed ? 'signed' : 'draft'} />
          </div>
          <p className="entry-byline">{entryByline(recordedOn, authorName)}</p>
          <details className="entry-details">
            <summary>Details</summary>
            <section className="meta-block" aria-label="Entry header">
              {detailFields.map((field) => <Meta key={field.label} label={field.label} value={field.value} />)}
            </section>
          </details>
        </header>
        {entry ? (
          <nav
            id="section-bar"
            ref={navRef}
            className={`section-index${fade.start ? ' fade-start' : ''}${fade.end ? ' fade-end' : ''}`}
            aria-label="Sections"
          >
            {visibleSections.map(([target, label], index) => (
              <button
                key={target}
                id={`section-tab-${target}`}
                type="button"
                aria-current={activeSection === target ? 'true' : undefined}
                onClick={() => jump(target)}
                onKeyDown={(event) => onSectionKey(event, index)}
              >{label}</button>
            ))}
          </nav>
        ) : null}
      </div>

      <section className="block" id="objective">
        <h2><span>1</span> Objective</h2>
        {sections.objective.length === 0 && !hasSectionPhoto(photos, 'objective') ? <SectionGap name="Objective" onAction={openAddendum} /> : null}
        {sections.objective.map((text) => <p key={text}>{text}</p>)}
        <PhotoFigures photos={photos} section="objective" />
      </section>
      <section className="block" id="materials">
        <h2><span>2</span> Materials</h2>
        {(entry?.materials ?? []).length === 0 && !hasSectionPhoto(photos, 'materials') ? <SectionGap name="Materials" onAction={openAddendum} /> : null}
        {(entry?.materials ?? []).map((group) => (
          <div key={group.heading}>
            <h3>{group.heading}</h3>
            <ul>{group.items.map((item) => <li key={item}>{item}</li>)}</ul>
          </div>
        ))}
        <PhotoFigures photos={photos} section="materials" />
      </section>
      <section className="block" id="procedure">
        <h2><span>3</span> Procedure</h2>
        {(entry?.steps ?? []).length === 0 && !hasSectionPhoto(photos, 'procedure') ? <SectionGap name="Procedure" onAction={openAddendum} /> : null}
        <ol className="protocol">
          {(entry?.steps ?? []).map((step) => (
            <li key={step.id}>
              <b>{step.number}.</b> {step.text}
              {(entry?.deviations ?? []).filter((item) => item.stepNumber === step.number).map((item) => (
                <p key={item.id} className="adjust"><span>Adjustment · step {step.number}</span>{item.text}</p>
              ))}
            </li>
          ))}
        </ol>
        <PhotoFigures photos={photos} section="procedure" />
      </section>
      {entry?.table ? (
        <section className="block" id="cycler">
          <h2><span>4</span> {entry.table.title.replace(/^Example /, '')}</h2>
          <div className="table-wrap">
            <table>
              <thead><tr>{entry.table.headers.map((header) => <th key={header}>{header}</th>)}</tr></thead>
              <tbody>
                {entry.table.rows.map((row) => <tr key={row.join('|')}>{row.map((cell) => <td key={cell}>{cell}</td>)}</tr>)}
              </tbody>
            </table>
          </div>
          {entry.footnotes.map((note) => <p key={note} className="footnote">{note}</p>)}
        </section>
      ) : null}
      <section className="block" id="observations">
        <h2><span>5</span> Observations</h2>
        {sections.observations.length === 0 && !hasSectionPhoto(photos, 'observations') ? <SectionGap name="Observations" onAction={openAddendum} /> : null}
        {sections.observations.map((text) => <p key={text}>{text}</p>)}
        <PhotoFigures photos={photos} section="observations" />
      </section>
      <section className="block" id="results">
        <h2><span>6</span> Results</h2>
        {sections.results.length === 0 && !hasSectionPhoto(photos, 'results') && tablesFor(record, 'results').length === 0 && tablesFor(record, 'results', true).length === 0 ? <SectionGap name="Results" onAction={openAddendum} /> : null}
        {sections.results.map((text) => <p key={text}>{text}</p>)}
        <PhotoFigures photos={photos} section="results" />
        {tablesFor(record, 'results').map((table) => <SpokenTableView key={table.id} record={record} table={table} editable={false} />)}
        {tablesFor(record, 'results', true).map((table) => <SpokenTableView key={table.id} record={record} table={table} editable={false} />)}
      </section>
      <section className="block" id="conclusion">
        <h2><span>7</span> Conclusion</h2>
        {sections.conclusion.length === 0 && !hasSectionPhoto(photos, 'conclusion') ? <SectionGap name="Conclusion" onAction={openAddendum} /> : null}
        {sections.conclusion.map((text) => <p key={text}>{text}</p>)}
        <PhotoFigures photos={photos} section="conclusion" />
      </section>
      {!entry && record.utterances.length > 0 ? (
        <section className="block">
          <h2>Notes</h2>
          {record.utterances.map((utterance) => <p key={utterance.id}>{utterance.authoredText || utterance.rawText}</p>)}
        </section>
      ) : null}

      <section className="block" id="attachments">
        <h2>Attachments</h2>
        {(record.attachments ?? []).length === 0 ? (
          <div className="empty-state">
            <p>{EMPTY_FILES.message}</p>
            <label className="btn primary file">{EMPTY_FILES.action}
              <input id="entry-attachment" type="file" onChange={(event) => { void saveFile(event.target.files?.[0]); event.currentTarget.value = ''; }} />
            </label>
          </div>
        ) : (
          <>
            {(record.attachments ?? []).map((file) => (
              <p key={file.id} className="meta">{file.name} · {formatBytes(file.size)} · {file.section ?? 'entry'} · {file.sha256.slice(0, 12)}{file.addendum ? ' · addendum' : ''}</p>
            ))}
            <label className="btn quiet file">Attach a file
              <input id="entry-attachment" type="file" onChange={(event) => { void saveFile(event.target.files?.[0]); event.currentTarget.value = ''; }} />
            </label>
          </>
        )}
      </section>
      {signed ? (
        <section className="sign-sheet" id="addendum">
          <h2>Addenda</h2>
          {(record.addenda ?? []).length === 0 ? (
            <div className="empty-state">
              <p>{EMPTY_ADDENDA.message}</p>
              <button type="button" className="btn primary" onClick={() => document.getElementById('addendum-text')?.focus()}>{EMPTY_ADDENDA.action}</button>
            </div>
          ) : null}
          {(record.addenda ?? []).map((item, index) => (
            <article key={item.id}>
              <p className="meta">Addendum {index + 1} · {item.author} · {formatStamp(item.signedAt, item.timeZone)}</p>
              <p>{item.text}</p>
            </article>
          ))}
          <PhotoFigures photos={photos} addendum />
          <label className="field"><span>Photo caption</span>
            <input id="addendum-caption" type="text" value={caption} placeholder="Optional caption" onChange={(event) => setCaption(event.target.value)} />
          </label>
          <label className="field"><span>Section</span>
            <select id="addendum-photo-section" value={photoSection} onChange={(event) => setPhotoSection(event.target.value as ElnSectionId)}>
              <option value="results">Results</option>
              <option value="observations">Observations</option>
              <option value="procedure">Procedure</option>
              <option value="materials">Materials</option>
              <option value="objective">Objective</option>
              <option value="conclusion">Conclusion</option>
            </select>
          </label>
          <label className="btn quiet file">Add photo to addendum
            <input id="addendum-photo" type="file" accept="image/*" onChange={(event) => { void savePhoto(event.target.files?.[0]); event.currentTarget.value = ''; }} />
          </label>
          <label>
            Addendum
            <textarea id="addendum-text" value={addendum} onChange={(event) => setAddendum(event.target.value)} placeholder="What changed after signing" />
          </label>
          <label>
            Signed by
            <input id="addendum-author" type="text" value={author} onChange={(event) => setAuthor(event.target.value)} />
          </label>
          <button type="button" id="sign-addendum" className="btn primary" onClick={() => void saveAddendum()}>Sign addendum</button>
          {message ? <p className="meta">{message}</p> : null}
        </section>
      ) : null}
      {signed ? (
        <div className="signed-export" id="entry-actions">
          <p className="meta">Signed by {record.signedBy}.</p>
          <button type="button" id="entry-bench" className="btn quiet" onClick={() => setBench(true)}>Bench mode</button>
          <button type="button" className="btn primary" onClick={() => go({ name: 'export', id: record.id })}>Export</button>
        </div>
      ) : null}
      {bench ? (
        <section className="bench-screen" id="bench-mode">
          <p className="eyebrow">Bench mode · signed entry</p>
          <p className="bench-progress">{(entry?.steps.length ?? 0) ? `${stepIndex + 1} of ${entry?.steps.length}` : 'No steps'}</p>
          <h2>{entry?.steps[stepIndex]?.text || 'This entry has no protocol steps.'}</h2>
          <div className="row bench-actions">
            <button type="button" className="btn quiet" onClick={() => setStepIndex((index) => Math.max(0, index - 1))}>Previous</button>
            <button type="button" className="btn primary" onClick={() => {
              const total = entry?.steps.length ?? 0;
              if (stepIndex >= total - 1) setBench(false);
              else setStepIndex((index) => index + 1);
            }}>Done</button>
          </div>
          <button type="button" className="text-btn" onClick={() => setBench(false)}>Leave bench mode</button>
        </section>
      ) : null}
    </main>
  );

  async function saveFile(file: File | undefined) {
    if (!record || !file) return;
    try {
      const stored = await storeAttachment(db, record, file, photoSection);
      await trackedSave(() => db.saveSession(stored.record));
      setRecord(stored.record);
      setMessage(stored.warning ?? (record.status === 'signed' ? 'File signed into an addendum. The original fingerprint is unchanged.' : 'File attached.'));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not attach that file.');
    }
  }

  async function savePhoto(file: File | undefined) {
    if (!record || !file) return;
    try {
      const next = await attachPhoto(db, record, file, photoSection, caption);
      await trackedSave(() => db.saveSession(next));
      setRecord(next);
      setCaption('');
      setMessage('Photo signed into an addendum. The original fingerprint is unchanged.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not add the photo.');
    }
  }

  async function saveAddendum() {
    if (!record) return;
    try {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      const next = addAddendum(record, { id: createId(), text: addendum, author, now: new Date().toISOString(), timeZone });
      await trackedSave(() => db.saveSession(next));
      setRecord(next);
      setAddendum('');
      setMessage('Addendum signed. The original entry is unchanged.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not sign the addendum.');
    }
  }
}

function Meta({ label, value }: { label: string; value: string }) {
  return <p className="meta-row"><span>{label}</span><b>{value}</b></p>;
}

function SectionGap({ name, onAction }: { name: string; onAction: () => void }) {
  const copy = emptySection(name, true);
  return (
    <div className="empty-state">
      <p>{copy.message}</p>
      <button type="button" className="btn primary" onClick={onAction}>{copy.action}</button>
    </div>
  );
}

function hasSectionPhoto(list: ShownPhoto[], section: ElnSectionId): boolean {
  return list.some((photo) => photo.section === section && !photo.addendum);
}

function texts(record: SessionRecord, section: 'objective' | 'observations' | 'results' | 'conclusion'): string[] {
  return (record.eln?.blocks ?? []).filter((block) => block.section === section).map((block) => block.text);
}
