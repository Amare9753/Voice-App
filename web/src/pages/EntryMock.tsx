import { useState } from 'react';
import { parseTemplateDocument, PCR_PROTOCOL_REFERENCE, PCR_TEMPLATE_TEXT } from '@core/domain/pcrTemplate';
import { NOTEBOOK_ENTRIES, STATUS_LABEL } from '../design/demo';
import { go } from '../route';

const parsed = parseTemplateDocument(PCR_TEMPLATE_TEXT);

const ADJUSTMENTS: Record<string, string> = {
  '2': 'Added an extra 10 µL to ensure accuracy.',
  '4': 'It was not placed on ice.',
};

const INDEX = [
  ['objective', 'Objective'],
  ['materials', 'Materials'],
  ['procedure', 'Procedure'],
  ['cycler', 'Cycler program'],
  ['observations', 'Observations'],
  ['results', 'Results'],
  ['conclusion', 'Conclusion'],
] as const;

export function EntryMock({ id, phase }: { id: string; phase: 'review' | 'sign' }) {
  const entry = NOTEBOOK_ENTRIES.find((item) => item.id === id) ?? NOTEBOOK_ENTRIES[0];
  const [step, setStep] = useState<'review' | 'sign' | 'export'>(phase === 'sign' ? 'sign' : 'review');
  const [author, setAuthor] = useState(entry.author);
  const signed = step === 'export';

  function jump(target: string) {
    document.getElementById(target)?.scrollIntoView({ block: 'start' });
  }

  return (
    <main className="page entry-page" id="entry-view">
      <header className="page-head tight">
        <button type="button" className="text-btn" onClick={() => go({ name: 'home' })}>Notebook</button>
        <div className="title-row">
          <h1>{entry.title}</h1>
          <span className={`badge ${signed ? 'signed' : entry.status}`}>{signed ? 'Signed' : STATUS_LABEL[entry.status]}</span>
        </div>
      </header>
      <section className="meta-block" aria-label="Entry header">
        <Meta label="Entry ID" value={entry.id} />
        <Meta label="Project" value={entry.project} />
        <Meta label="Title" value={entry.title} />
        <Meta label="Date" value={entry.date} />
        <Meta label="Author" value={author} />
        <Meta label="Protocol" value={entry.template === 'PCR Protocol' ? PCR_PROTOCOL_REFERENCE : 'Lab plasmid prep'} />
      </section>
      <nav className="section-index" aria-label="Sections">
        {INDEX.map(([target, label]) => (
          <button key={target} type="button" onClick={() => jump(target)}>{label}</button>
        ))}
      </nav>

      <section className="block" id="objective">
        <h2><span>1</span> Objective</h2>
        <p>Amplify GAPDH from HeLa cDNA.</p>
      </section>
      <section className="block" id="materials">
        <h2><span>2</span> Materials</h2>
        {parsed.materials.map((group) => (
          <div key={group.heading}>
            <h3>{group.heading}</h3>
            <ul>
              {group.items.map((item) => <li key={item}>{item}</li>)}
            </ul>
          </div>
        ))}
      </section>
      <section className="block" id="procedure">
        <h2><span>3</span> Procedure</h2>
        <ol className="protocol">
          {parsed.steps.map((stepItem) => (
            <li key={stepItem.number}>
              <b>{stepItem.number}.</b> {stepItem.text}
              {ADJUSTMENTS[stepItem.number] ? (
                <p className="adjust"><span>Adjustment · step {stepItem.number}</span>{ADJUSTMENTS[stepItem.number]}</p>
              ) : null}
            </li>
          ))}
        </ol>
      </section>
      {parsed.table ? (
        <section className="block" id="cycler">
          <h2><span>4</span> {parsed.table.title.replace(/^Example /, '')}</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>{parsed.table.headers.map((header) => <th key={header}>{header}</th>)}</tr>
              </thead>
              <tbody>
                {parsed.table.rows.map((row) => (
                  <tr key={row.join('|')}>{row.map((cell) => <td key={cell}>{cell}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
          {parsed.footnotes.map((note) => <p key={note} className="footnote">{note}</p>)}
        </section>
      ) : null}
      <section className="block" id="observations">
        <h2><span>5</span> Observations</h2>
        <p>I am seeing a faint band around 1 kb in lane 1.</p>
      </section>
      <section className="block" id="results">
        <h2><span>6</span> Results</h2>
        <p>A single band at about 500 bp.</p>
      </section>
      <section className="block" id="conclusion">
        <h2><span>7</span> Conclusion</h2>
        <p>Amplification successful.</p>
      </section>

      {step === 'sign' ? (
        <section className="sign-sheet" id="sign-off">
          <h2>Sign-off</h2>
          <label>
            Performed by
            <input type="text" value={author} onChange={(event) => setAuthor(event.target.value)} />
          </label>
          <p>I reviewed this entry. Export stays off until it is signed.</p>
        </section>
      ) : null}

      <footer className="stepper" aria-label="Entry actions">
        <button type="button" className={step === 'review' ? 'step on' : 'step'} onClick={() => setStep('review')}>Review</button>
        <span className="step-arrow" aria-hidden="true" />
        <button type="button" className={step === 'sign' ? 'step on' : 'step'} onClick={() => setStep(step === 'sign' ? 'export' : 'sign')}>Sign</button>
        <span className="step-arrow" aria-hidden="true" />
        <button type="button" className={signed ? 'step on' : 'step'} disabled={!signed}>Export</button>
      </footer>
    </main>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <p className="meta-row"><span>{label}</span><b>{value}</b></p>
  );
}
