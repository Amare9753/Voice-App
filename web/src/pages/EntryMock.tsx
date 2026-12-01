import { useEffect, useState } from 'react';
import { entryProject } from '@core/domain/notebookList';
import type { SessionRecord } from '@core/domain/types';
import { useNotebook } from '../notebook';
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
    })();
    return () => {
      active = false;
    };
  }, [db, id]);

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

  return (
    <main className="page entry-page" id="entry-view">
      <header className="page-head tight">
        <button type="button" className="text-btn" onClick={() => go({ name: 'home' })}>Notebook</button>
        <div className="title-row">
          <h1>{record.title}</h1>
          <span className={`badge ${record.status}`}>{signed ? 'Signed' : 'Draft'}</span>
        </div>
      </header>
      <section className="meta-block" aria-label="Entry header">
        <Meta label="Entry ID" value={entry?.entryId || 'Note'} />
        <Meta label="Project" value={project} />
        <Meta label="Title" value={record.title} />
        <Meta label="Date" value={entry?.recordedOn || record.createdAt.slice(0, 10)} />
        <Meta label="Author" value={record.signedBy || '—'} />
        <Meta label="Protocol" value={entry?.protocolReference || '—'} />
      </section>
      {entry ? (
        <nav className="section-index" aria-label="Sections">
          {INDEX.filter(([target]) => target !== 'cycler' || entry.table).map(([target, label]) => (
            <button key={target} type="button" onClick={() => document.getElementById(target)?.scrollIntoView({ block: 'start' })}>{label}</button>
          ))}
        </nav>
      ) : null}

      <section className="block" id="objective">
        <h2><span>1</span> Objective</h2>
        {sections.objective.map((text) => <p key={text}>{text}</p>)}
      </section>
      <section className="block" id="materials">
        <h2><span>2</span> Materials</h2>
        {(entry?.materials ?? []).map((group) => (
          <div key={group.heading}>
            <h3>{group.heading}</h3>
            <ul>{group.items.map((item) => <li key={item}>{item}</li>)}</ul>
          </div>
        ))}
      </section>
      <section className="block" id="procedure">
        <h2><span>3</span> Procedure</h2>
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
        {sections.observations.map((text) => <p key={text}>{text}</p>)}
      </section>
      <section className="block" id="results">
        <h2><span>6</span> Results</h2>
        {sections.results.map((text) => <p key={text}>{text}</p>)}
      </section>
      <section className="block" id="conclusion">
        <h2><span>7</span> Conclusion</h2>
        {sections.conclusion.map((text) => <p key={text}>{text}</p>)}
      </section>
      {!entry && record.utterances.length > 0 ? (
        <section className="block">
          <h2>Notes</h2>
          {record.utterances.map((utterance) => <p key={utterance.id}>{utterance.authoredText || utterance.rawText}</p>)}
        </section>
      ) : null}

      {signed ? (
        <div className="signed-export" id="entry-actions">
          <p className="meta">Signed by {record.signedBy}.</p>
          <button type="button" className="btn primary" onClick={() => go({ name: 'export', id: record.id })}>Export</button>
        </div>
      ) : null}
    </main>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return <p className="meta-row"><span>{label}</span><b>{value}</b></p>;
}

function texts(record: SessionRecord, section: 'objective' | 'observations' | 'results' | 'conclusion'): string[] {
  return (record.eln?.blocks ?? []).filter((block) => block.section === section).map((block) => block.text);
}
