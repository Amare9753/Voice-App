import { describe, expect, it } from 'vitest';
import { renderElnEntryMarkdown, renderElnEntryPdf } from '../export/elnEntry';
import { FILE_MAX_BYTES, fileSizeWarning, formatBytes } from './attachments';
import { sequentialIds } from './ids';
import { canonicalEntryJson, sealSignedEntry, sha256Hex } from './integrity';
import { interpretHeard } from './heard';
import { builtinPcrTemplate } from './pcrTemplate';
import { SPEECH_MODELS, speechModelById } from './speechModels';
import { addAddendum, addAttachment, createEmptySession, signOff, startElnEntry } from './session';
import { ENTRY_MEANING_STATEMENT, type VocabularyEntry } from './types';
import { parseSpokenTable, PCR_GEL_PRESET } from './spokenTable';

const vocab: VocabularyEntry[] = [{ id: '1', spoken: 'taq', canonical: 'Taq', kind: 'term' }];

function entry() {
  return startElnEntry(
    createEmptySession({ id: 'pcr', title: 'GAPDH amplification', now: '2026-11-30T12:00:00.000Z' }),
    builtinPcrTemplate(),
    { entryId: 'ELN-2026-0010', project: 'HeLa', now: '2026-11-30T12:00:00.000Z' },
  );
}

describe('spoken tables', () => {
  it('builds a gel table from a consistent row pattern and flags a short row', () => {
    const parsed = parseSpokenTable(
      'Table: lane 1, ladder, 500 base pairs. Lane 2, sample A, no band. Lane 3, sample B.',
      { presets: [PCR_GEL_PRESET], section: 'results', vocabulary: vocab, nextId: sequentialIds('cell').next },
    );
    expect(parsed?.table.headers).toEqual(['Lane', 'Sample', 'Band size', 'Notes']);
    expect(parsed?.table.rows.map((row) => row.cells.map((cell) => [cell.text, cell.uncertain]))).toEqual([
      [['1', false], ['Ladder', false], ['500 bp', false], ['', false]],
      [['2', false], ['Sample A', false], ['No band', false], ['', false]],
      [['3', false], ['Sample B', false], ['', true], ['', false]],
    ]);
  });

  it('uses declared columns and keeps a sentence it cannot place as a leftover note', () => {
    const parsed = parseSpokenTable(
      'New table with columns Lane, Sample, Band size. Lane 1, ladder, 500 bp. The gel looked faint.',
      { presets: [], section: 'results', vocabulary: [], nextId: sequentialIds('col').next },
    );
    expect(parsed?.table.headers).toEqual(['Lane', 'Sample', 'Band size']);
    expect(parsed?.table.rows).toHaveLength(1);
    expect(parsed?.leftover).toBe('The gel looked faint');
  });

  it('does not guess a table from ordinary prose', () => {
    expect(parseSpokenTable('the next lane was cloudy', {
      presets: [PCR_GEL_PRESET], section: 'results', vocabulary: [], nextId: sequentialIds('no').next,
    })).toBeNull();
  });

  it('stores the table instead of a note and covers it, plus attachments, in the fingerprint', async () => {
    const heard = interpretHeard(entry(), {
      rawText: 'Table: lane 1, ladder, 500 base pairs. Lane 2, sample A, no band.',
      vocabulary: vocab,
      startedAt: '2026-11-30T12:00:00.000Z',
      endedAt: '2026-11-30T12:00:08.000Z',
      confidence: null,
      audioUri: null,
      audioStartMs: null,
      audioEndMs: null,
      createdBy: 'speech',
    }, sequentialIds('utt'), { commandsEnabled: true, benchStep: null });
    expect(heard.chip).toBe('Table');
    expect(heard.record.eln?.blocks).toHaveLength(0);
    expect(heard.record.eln?.dataTables?.[0]?.rows).toHaveLength(2);
    let record = addAttachment(heard.record, {
      id: 'file-1',
      sessionId: heard.record.id,
      name: 'gel.csv',
      size: 42,
      mediaType: 'text/csv',
      sha256: 'abc123',
      section: 'results',
      addedAt: '2026-11-30T12:10:00.000Z',
    }, '2026-11-30T12:10:00.000Z');
    record = signOff(record, { name: 'N. Baird', now: '2026-11-30T13:00:00.000Z', statement: ENTRY_MEANING_STATEMENT, timeZone: 'UTC' });
    record = await sealSignedEntry(record);
    const canonical = canonicalEntryJson(record);
    expect(canonical).toContain('500 bp');
    expect(canonical).toContain('gel.csv');
    expect(canonical).toContain('abc123');
    const amended = addAddendum(addAttachment(record, {
      id: 'file-2',
      sessionId: record.id,
      name: 'later.csv',
      size: 8,
      mediaType: 'text/csv',
      sha256: 'def456',
      section: 'results',
      addedAt: '2026-12-01T09:00:00.000Z',
      addendum: true,
    }, '2026-12-01T09:00:00.000Z'), {
      id: 'add-1',
      text: 'File attached to results: later.csv.',
      author: 'N. Baird',
      now: '2026-12-01T09:00:00.000Z',
      timeZone: 'UTC',
    });
    expect(amended.contentHash).toBe(record.contentHash);
    expect(await sha256Hex(canonicalEntryJson(amended))).toBe(record.contentHash);
    const markdown = renderElnEntryMarkdown(amended);
    expect(markdown).toContain('| Lane | Sample | Band size | Notes |');
    expect(markdown).toContain('500 bp');
    expect(markdown).toContain('gel.csv');
    expect(markdown).toContain('SHA-256 abc123');
    const pdf = await renderElnEntryPdf(amended);
    expect(pdf[0]).toBe(0x25);
    expect(pdf.length).toBeGreaterThan(1000);
  });
});

describe('speech model choices', () => {
  it('keeps tiny as the default and offers base, not small', () => {
    expect(speechModelById(null).repo).toBe('Xenova/whisper-tiny.en');
    expect(SPEECH_MODELS.map((model) => model.repo)).toEqual([
      'Xenova/whisper-tiny.en',
      'Xenova/whisper-base.en',
    ]);
    expect(SPEECH_MODELS.map((model) => model.sizeLabel)).toEqual(['43 MB', '79 MB']);
  });
});

describe('attachment size warning', () => {
  it('warns over 8 MB and refuses over 25 MB', () => {
    expect(fileSizeWarning(1024)).toBeNull();
    expect(fileSizeWarning(9 * 1024 * 1024)).toMatch(/slow/);
    expect(fileSizeWarning(FILE_MAX_BYTES + 1)).toMatch(/25 MB/);
    expect(formatBytes(43_000_000)).toBe('41 MB');
  });
});
