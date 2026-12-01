import { useState } from 'react';
import { createId } from '@core/domain/ids';
import { addSpokenRow, deleteSpokenRow, editSpokenCell } from '@core/domain/session';
import { offerUndo } from '../a11y';
import type { ElnSectionId, SessionRecord, SpokenTable } from '@core/domain/types';

export function tablesFor(record: SessionRecord, section: ElnSectionId, addendum = false): SpokenTable[] {
  return (record.eln?.dataTables ?? []).filter((table) => table.section === section && Boolean(table.addendum) === addendum);
}

export function SpokenTableView({
  record,
  table,
  editable,
  commit,
}: {
  record: SessionRecord;
  table: SpokenTable;
  editable: boolean;
  commit?: (next: SessionRecord) => Promise<void>;
}) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="spoken-table" id={`table-${table.id}`}>
      <p className="entry-label">{table.title}</p>
      <table className="data-table">
        <thead>
          <tr>{table.headers.map((header) => <th key={header}>{header}</th>)}</tr>
        </thead>
        <tbody>
          {table.rows.map((row) => (
            <tr key={row.id}>
              {table.headers.map((header, index) => {
                const cell = row.cells[index] ?? { text: '', uncertain: true };
                const key = `${row.id}-${index}`;
                return (
                  <td key={`${row.id}-${header}`} className={cell.uncertain ? 'cell-uncertain' : undefined}>
                    {editable && commit && open === key ? (
                      <input
                        aria-label={`${header} ${row.id}`}
                        value={cell.text}
                        autoFocus
                        placeholder={cell.uncertain ? 'Unplaced' : ''}
                        onChange={(event) => void commit(editSpokenCell(record, table.id, row.id, index, event.target.value, new Date().toISOString()))}
                        onBlur={() => setOpen(null)}
                      />
                    ) : (
                      <button type="button" className="cell-tap" disabled={!editable} aria-label={`${header}: ${cell.text || (cell.uncertain ? 'unplaced' : 'empty')}`} onClick={() => setOpen(key)}>
                        {cell.text || (cell.uncertain ? 'Unplaced' : '—')}
                      </button>
                    )}
                  </td>
                );
              })}
              {editable && commit ? (
                <td className="row-delete">
                  <button type="button" className="text-btn" onClick={() => {
                    const next = deleteSpokenRow(record, table.id, row.id, new Date().toISOString());
                    void commit(next);
                    offerUndo('Row deleted', () => commit(record));
                  }}>Delete row</button>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
      {editable && commit ? (
        <button type="button" className="btn quiet" onClick={() => void commit(addSpokenRow(record, table.id, createId(), new Date().toISOString()))}>Add row</button>
      ) : null}
    </div>
  );
}
