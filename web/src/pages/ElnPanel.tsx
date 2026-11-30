import { deviationLabel } from '@core/domain/eln';
import { assignElnDeviation, editElnBlock, editElnDeviation, updateElnHeader } from '@core/domain/session';
import type { ElnSectionId, SessionRecord } from '@core/domain/types';
import type { ExportFormat } from '@core/export/bundle';

const CONTENT: Array<ElnSectionId | 'unmatched'> = ['objective', 'observations', 'results', 'conclusion', 'unmatched'];

export function ElnPanel({
  record,
  commit,
  setRecord,
  signed,
  busy,
  onExport,
}: {
  record: SessionRecord;
  commit: (next: SessionRecord) => Promise<void>;
  setRecord: (next: SessionRecord) => void;
  signed: boolean;
  busy: boolean;
  onExport: (format: ExportFormat) => void;
}) {
  const entry = record.eln;
  if (!entry) return null;
  const unmatched = entry.blocks.filter((block) => block.section === 'unmatched').length
    + entry.deviations.filter((item) => !item.stepNumber).length;
  return (
    <section id="eln-review" className="stack">
      <h2>Notebook entry</h2>
      <label className="field"><span>Entry ID</span>
        <input type="text" disabled={signed} value={entry.entryId} onChange={(event) => setRecord({ ...record, eln: { ...entry, entryId: event.target.value } })} onBlur={() => { if (!signed) void commit(updateElnHeader(record, { entryId: entry.entryId }, new Date().toISOString())); }} />
      </label>
      <label className="field"><span>Project</span>
        <input type="text" disabled={signed} value={entry.project} placeholder="Project" onChange={(event) => setRecord({ ...record, eln: { ...entry, project: event.target.value } })} onBlur={() => { if (!signed) void commit(updateElnHeader(record, { project: entry.project }, new Date().toISOString())); }} />
      </label>
      <label className="field"><span>Date</span>
        <input type="text" disabled={signed} value={entry.recordedOn} onChange={(event) => setRecord({ ...record, eln: { ...entry, recordedOn: event.target.value } })} onBlur={() => { if (!signed) void commit(updateElnHeader(record, { recordedOn: entry.recordedOn }, new Date().toISOString())); }} />
      </label>
      <p className="meta">Protocol reference: {entry.protocolReference}</p>
      {unmatched > 0 ? <p className="banner warn">Some dictated text is not in a section or step. Assign it below. It is kept, not dropped.</p> : null}
      <div id="keyword-review" className="stack">
        {entry.blocks.map((block) => (
          <article key={block.id} className={block.section === 'unmatched' ? 'card low' : 'card'}>
            <label className="field"><span>Section</span>
              <select disabled={signed} value={block.section} onChange={(event) => void commit(editElnBlock(record, block.id, { section: event.target.value as ElnSectionId | 'unmatched' }, new Date().toISOString()))}>
                {CONTENT.map((section) => <option key={section} value={section}>{section}</option>)}
              </select>
            </label>
            <textarea disabled={signed} value={block.text} onChange={(event) => setRecord({ ...record, eln: { ...entry, blocks: entry.blocks.map((item) => item.id === block.id ? { ...item, text: event.target.value } : item) } })} onBlur={(event) => { if (!signed) void commit(editElnBlock(record, block.id, { text: event.target.value }, new Date().toISOString())); }} />
          </article>
        ))}
        {entry.deviations.map((item) => (
          <article key={item.id} className="deviation">
            <p>{deviationLabel(item)}</p>
            <label className="field"><span>Step</span>
              <select disabled={signed} value={item.stepNumber ?? ''} onChange={(event) => void commit(assignElnDeviation(record, item.id, event.target.value || null, new Date().toISOString()))}>
                <option value="">Unassigned</option>
                {entry.steps.map((step) => <option key={step.id} value={step.number}>{step.number}</option>)}
              </select>
            </label>
            <textarea disabled={signed} value={item.text} onChange={(event) => setRecord({ ...record, eln: { ...entry, deviations: entry.deviations.map((deviation) => deviation.id === item.id ? { ...deviation, text: event.target.value } : deviation) } })} onBlur={(event) => { if (!signed) void commit(editElnDeviation(record, item.id, event.target.value, new Date().toISOString())); }} />
            {item.materialItem ? <p className="meta">Also noted on: {item.materialItem}</p> : null}
          </article>
        ))}
      </div>
      {signed ? (
        <>
          <h2>Entry export</h2>
          <div className="row">
            <button type="button" disabled={busy} onClick={() => onExport('pdf')}>Entry PDF</button>
            <button type="button" disabled={busy} onClick={() => onExport('markdown')}>Entry Markdown</button>
          </div>
          <div className="row">
            <button type="button" disabled={busy} onClick={() => onExport('docx')}>Entry DOCX</button>
            <button type="button" disabled={busy} onClick={() => onExport('json')}>Entry JSON</button>
          </div>
        </>
      ) : null}
    </section>
  );
}
