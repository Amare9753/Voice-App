import { describe, expect, it } from 'vitest';
import { createEmptySession, startElnEntry } from './session';
import { builtinPcrTemplate } from './pcrTemplate';
import { entryProject, notebookRow } from './notebookList';

describe('notebook rows from saved sessions', () => {
  it('shows an older note with no project as Unfiled', () => {
    const record = createEmptySession({ id: 'old-1', title: 'Bench note', now: '2026-11-02T15:00:00.000Z' });
    expect(entryProject(undefined)).toBe('Unfiled');
    expect(entryProject('  ')).toBe('Unfiled');
    expect(notebookRow(record)).toMatchObject({
      sessionId: 'old-1',
      entryId: 'Note',
      title: 'Bench note',
      project: 'Unfiled',
      template: 'Note',
      status: 'draft',
      iso: '2026-11-02',
    });
  });

  it('keeps a named project and the entry id from a 0.5 entry', () => {
    const started = startElnEntry(
      createEmptySession({ id: 'pcr-1', title: 'GAPDH amplification', now: '2026-11-30T12:00:00.000Z' }),
      builtinPcrTemplate(),
      { entryId: 'ELN-2026-0007', project: 'HeLa cDNA', now: '2026-11-30T12:00:00.000Z' },
    );
    expect(notebookRow({ ...started, status: 'signed' })).toMatchObject({
      entryId: 'ELN-2026-0007',
      project: 'HeLa cDNA',
      template: 'Polymerase Chain Reaction (PCR) Protocol',
      status: 'signed',
      iso: '2026-11-30',
    });
  });
});
