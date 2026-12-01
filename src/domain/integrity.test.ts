import { describe, expect, it } from 'vitest';
import { applyTranscript } from './interpret';
import { vocabularyFromSeed } from './vocabulary';
import { canonicalEntryJson, sealSignedEntry, sha256Hex, verifyEntryFile } from './integrity';
import { addAddendum, createEmptySession, signOff, startElnEntry } from './session';
import { builtinPcrTemplate } from './pcrTemplate';
import { ENTRY_MEANING_STATEMENT } from './types';
import { sequentialIds } from './ids';

describe('signed entry fingerprint', () => {
  it('matches a sealed entry and changes when the original text changes', async () => {
    let record = startElnEntry(
      createEmptySession({ id: 'pcr', title: 'GAPDH amplification', now: '2026-11-30T12:00:00.000Z' }),
      builtinPcrTemplate(),
      { entryId: 'ELN-2026-0001', project: 'HeLa cDNA', now: '2026-11-30T12:00:00.000Z' },
    );
    record = applyTranscript(record, {
      rawText: 'Objective: amplify GAPDH. Conclusion: amplification successful.',
      vocabulary: vocabularyFromSeed(),
      startedAt: '2026-11-30T12:04:00.000Z',
      endedAt: '2026-11-30T12:04:10.000Z',
      confidence: null,
      audioUri: null,
      audioStartMs: null,
      audioEndMs: null,
      createdBy: 'typed',
    }, sequentialIds('utt')).record;
    record = signOff(record, { name: 'N. Baird', now: '2026-11-30T13:00:00.000Z', statement: ENTRY_MEANING_STATEMENT, timeZone: 'UTC' });
    record = await sealSignedEntry(record);
    const original = record.eln?.blocks.map((block) => block.text).join(' ');
    const file = JSON.stringify({ contentHash: record.contentHash, canonical: JSON.parse(canonicalEntryJson(record)) });
    const match = await verifyEntryFile(file);
    expect(match.match).toBe(true);
    expect(match.computed).toHaveLength(64);

    const tampered = JSON.parse(file) as { contentHash: string; canonical: { blocks: Array<{ text: string }> } };
    tampered.canonical.blocks[0].text = 'Changed after signing.';
    const mismatch = await verifyEntryFile(JSON.stringify(tampered));
    expect(mismatch.match).toBe(false);

    const withAddendum = addAddendum(record, { id: 'add-1', text: 'Repeated the gel.', author: 'N. Baird', now: '2026-12-01T09:00:00.000Z', timeZone: 'UTC' });
    expect(withAddendum.contentHash).toBe(record.contentHash);
    expect(withAddendum.eln?.blocks.map((block) => block.text).join(' ')).toBe(original);
    expect(await sha256Hex(canonicalEntryJson(withAddendum))).toBe(record.contentHash);
  });
});
