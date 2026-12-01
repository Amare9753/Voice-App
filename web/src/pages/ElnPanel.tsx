import { useState } from 'react';
import { adjustmentLabel } from '@core/domain/eln';
import { editElnBlock, editElnDeviation, moveElnSentence, updateElnHeader } from '@core/domain/session';
import type { ElnBlock, ElnSectionId, ProtocolStep, SessionRecord } from '@core/domain/types';
import { emptySection } from '@core/domain/presentation';
import { offerUndo } from '../a11y';
import { go } from '../route';
import { SpokenTableView, tablesFor } from './SpokenTables';
import type { ExportFormat } from '@core/export/bundle';

const SECTIONS: ElnSectionId[] = ['objective', 'materials', 'procedure', 'observations', 'results', 'conclusion'];
const LABELS: Record<ElnSectionId, string> = {
  objective: 'Objective',
  materials: 'Materials',
  procedure: 'Procedure',
  observations: 'Observations',
  results: 'Results',
  conclusion: 'Conclusion',
};

export function ElnPanel({
  record,
  commit,
  setRecord,
  signed,
  busy,
  onExport,
  embedded = false,
}: {
  record: SessionRecord;
  commit: (next: SessionRecord) => Promise<void>;
  setRecord: (next: SessionRecord) => void;
  signed: boolean;
  busy: boolean;
  onExport: (format: ExportFormat) => void;
  embedded?: boolean;
}) {
  const entry = record.eln;
  const [openId, setOpenId] = useState<string | null>(null);
  if (!entry) return null;
  const unmatched = entry.blocks.filter((block) => block.section === 'unmatched').length
    + entry.deviations.filter((item) => !item.stepNumber).length;

  function place(id: string, value: string) {
    const before = record;
    const next = value.startsWith('step:')
      ? moveElnSentence(record, id, { stepNumber: value.slice(5) || null }, new Date().toISOString())
      : moveElnSentence(record, id, { section: value as ElnBlock['section'] }, new Date().toISOString());
    void commit(next);
    offerUndo('Note moved', () => commit(before));
  }

  return (
    <section id="entry-review" className="entry">
      {embedded ? null : <h2>Notebook entry</h2>}
      {embedded ? null : (
        <>
          <label className="field"><span>Entry ID</span>
            <input type="text" disabled={signed} value={entry.entryId} onChange={(event) => setRecord({ ...record, eln: { ...entry, entryId: event.target.value } })} onBlur={() => { if (!signed) void commit(updateElnHeader(record, { entryId: entry.entryId }, new Date().toISOString())); }} />
          </label>
          <label className="field"><span>Project</span>
            <input type="text" disabled={signed} value={entry.project} placeholder="Project" onChange={(event) => setRecord({ ...record, eln: { ...entry, project: event.target.value } })} onBlur={() => { if (!signed) void commit(updateElnHeader(record, { project: entry.project }, new Date().toISOString())); }} />
          </label>
          <label className="field"><span>Date</span>
            <input type="text" disabled={signed} value={entry.recordedOn} onChange={(event) => setRecord({ ...record, eln: { ...entry, recordedOn: event.target.value } })} onBlur={() => { if (!signed) void commit(updateElnHeader(record, { recordedOn: entry.recordedOn }, new Date().toISOString())); }} />
          </label>
          <p className="meta">{entry.protocolReference}</p>
        </>
      )}
      {unmatched > 0 ? <p className="banner warn">Some dictated text is not in a section or step. Tap it to move it. It is kept, not dropped.</p> : null}

      {SECTIONS.map((section) => {
        const sentences = entry.blocks.filter((block) => block.section === section);
        const tables = tablesFor(record, section);
        const showSteps = section === 'procedure';
        const materialCount = section === 'materials' ? entry.materials.reduce((sum, group) => sum + group.items.length, 0) : 0;
        const stepCount = showSteps ? entry.steps.length : 0;
        const isEmpty = sentences.length === 0 && tables.length === 0 && materialCount === 0 && stepCount === 0;
        return (
          <div key={section} className="entry-section card">
            <h2>{LABELS[section]}</h2>
            {isEmpty ? (
              <div className="empty-state">
                <p>{emptySection(LABELS[section], signed).message}</p>
                <button type="button" className="btn primary" onClick={() => {
                  if (signed) document.getElementById('addendum-text')?.focus();
                  else go({ name: 'record', sessionId: record.id });
                }}>{emptySection(LABELS[section], signed).action}</button>
              </div>
            ) : null}
            {section === 'materials' ? entry.materials.map((group) => (
              <div key={group.heading}>
                <p className="entry-label">{group.heading}</p>
                {group.items.map((item) => <p key={item} className="entry-line">{item}</p>)}
              </div>
            )) : null}
            {showSteps ? entry.steps.map((step) => (
              <div key={step.id}>
                <p className="entry-line"><b>{step.number}.</b> {step.text}</p>
                {entry.deviations.filter((item) => item.stepNumber === step.number).map((item) => (
                  <Sentence
                    key={item.id}
                    text={adjustmentLabel(item)}
                    open={openId === item.id}
                    signed={signed}
                    value={item.text}
                    placeValue={item.stepNumber ? `step:${item.stepNumber}` : 'step:'}
                    steps={entry.steps}
                    onOpen={() => setOpenId(openId === item.id ? null : item.id)}
                    onEdit={(text) => { if (!signed) void commit(editElnDeviation(record, item.id, text, new Date().toISOString())); }}
                    onPlace={(value) => place(item.id, value)}
                  />
                ))}
              </div>
            )) : null}
            {tables.map((table) => (
              <SpokenTableView key={table.id} record={record} table={table} editable={!signed} commit={commit} />
            ))}
            {sentences.map((block) => (
              <Sentence
                key={block.id}
                text={block.text}
                open={openId === block.id}
                signed={signed}
                value={block.text}
                placeValue={block.section}
                steps={entry.steps}
                muted={block.section === 'unmatched'}
                onOpen={() => setOpenId(openId === block.id ? null : block.id)}
                onEdit={(text) => { if (!signed) void commit(editElnBlock(record, block.id, { text }, new Date().toISOString())); }}
                onPlace={(value) => place(block.id, value)}
              />
            ))}
          </div>
        );
      })}
      {entry.blocks.filter((block) => block.section === 'unmatched').length > 0 || entry.deviations.some((item) => !item.stepNumber) ? (
        <div className="entry-section">
          <h3>Unassigned</h3>
          {entry.blocks.filter((block) => block.section === 'unmatched').map((block) => (
            <Sentence
              key={block.id}
              text={block.text}
              open={openId === block.id}
              signed={signed}
              value={block.text}
              placeValue="unmatched"
              steps={entry.steps}
              muted
              onOpen={() => setOpenId(openId === block.id ? null : block.id)}
              onEdit={(text) => { if (!signed) void commit(editElnBlock(record, block.id, { text }, new Date().toISOString())); }}
              onPlace={(value) => place(block.id, value)}
            />
          ))}
          {entry.deviations.filter((item) => !item.stepNumber).map((item) => (
            <Sentence
              key={item.id}
              text={adjustmentLabel(item)}
              open={openId === item.id}
              signed={signed}
              value={item.text}
              placeValue="step:"
              steps={entry.steps}
              muted
              onOpen={() => setOpenId(openId === item.id ? null : item.id)}
              onEdit={(text) => { if (!signed) void commit(editElnDeviation(record, item.id, text, new Date().toISOString())); }}
              onPlace={(value) => place(item.id, value)}
            />
          ))}
        </div>
      ) : null}

      {signed && !embedded ? (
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

function Sentence({
  text,
  open,
  signed,
  value,
  placeValue,
  steps,
  muted,
  onOpen,
  onEdit,
  onPlace,
}: {
  text: string;
  open: boolean;
  signed: boolean;
  value: string;
  placeValue: string;
  steps: ProtocolStep[];
  muted?: boolean;
  onOpen: () => void;
  onEdit: (text: string) => void;
  onPlace: (value: string) => void;
}) {
  return (
    <div className={muted ? 'entry-sentence low' : 'entry-sentence'}>
      <button type="button" className="entry-line" onClick={onOpen}>{text}</button>
      {open && !signed ? (
        <div className="entry-edit">
          <textarea defaultValue={value} onBlur={(event) => onEdit(event.target.value)} />
          <label className="field"><span>Move to</span>
            <select value={placeValue} onChange={(event) => onPlace(event.target.value)}>
              {SECTIONS.map((section) => <option key={section} value={section}>{LABELS[section]}</option>)}
              <option value="unmatched">Unassigned</option>
              {steps.map((step) => <option key={step.id} value={`step:${step.number}`}>Step {step.number}</option>)}
            </select>
          </label>
        </div>
      ) : null}
    </div>
  );
}
