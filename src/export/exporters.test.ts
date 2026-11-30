import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { sequentialIds } from '../domain/ids';
import { applyTranscript } from '../domain/interpret';
import { acceptNormalization, addPhoto, decideOcrSuggestion, signOff } from '../domain/session';
import { createEmptySession } from '../domain/session';
import { vocabularyFromSeed } from '../domain/vocabulary';
import { buildExportZip } from './bundle';
import { renderAuditDocx, renderDocx, renderProtocolDocx } from './docx';
import { renderAuditJson, renderElnJson, renderProtocolJson, toAuditDocument, toProtocolDocument, toRecordDocument } from './eln';
import { ExportBlockedError } from './gate';
import { renderAuditMarkdown, renderMarkdown, renderProtocolMarkdown } from './markdown';
import { renderAuditPdf, renderPdf, renderProtocolPdf } from './pdf';
import { toPdfSafeText } from './pdfSafe';
import { attachProtocol, assignModification } from '../domain/session';
import { stepsFromDrafts } from '../domain/protocol';
import type { Protocol } from '../domain/types';

const NOW = '2026-04-02T15:04:00.000Z';

async function signedRecord() {
  let record = createEmptySession({ id: 'exp-1', title: 'Gel extraction', now: NOW });
  record = applyTranscript(record, {
    rawText: 'observation: five microliters showed two bands',
    vocabulary: vocabularyFromSeed(),
    startedAt: NOW,
    endedAt: NOW,
    confidence: 0.88,
    audioUri: 'file:///audio/exp.wav',
    audioStartMs: 0,
    audioEndMs: 2200,
    createdBy: 'speech',
  }, sequentialIds('utt')).record;
  const utteranceId = record.utterances[0].id;
  record = acceptNormalization(record, utteranceId, NOW);
  record = addPhoto(record, {
    id: 'photo-1',
    sessionId: record.id,
    uri: 'file:///photos/gel.jpg',
    capturedAt: NOW,
    caption: 'Gel, lane 2',
    ocrText: 'Lot AB-12 Cat Q1',
    ocrEngine: 'test',
    order: 0,
    suggestions: [
      { id: 'sug-1', kind: 'lot', value: 'AB-12', evidence: 'Lot AB-12', decision: 'pending' },
      { id: 'sug-2', kind: 'catalog', value: 'Q1', evidence: 'Cat Q1', decision: 'pending' },
    ],
  }, NOW);
  record = decideOcrSuggestion(record, 'photo-1', 'sug-1', 'accepted', NOW);
  return signOff(record, { name: 'A. Rivera', now: NOW });
}

describe('exporters', () => {
  it('refuses to export an unsigned record', async () => {
    const record = createEmptySession({ id: 'exp-1', title: 'Draft', now: NOW });
    expect(() => renderMarkdown(record, { includeAudio: false })).toThrow(ExportBlockedError);
    expect(() => renderElnJson(record, { includeAudio: false })).toThrow(ExportBlockedError);
    await expect(renderPdf(record, { includeAudio: false })).rejects.toBeInstanceOf(ExportBlockedError);
    await expect(renderDocx(record, { includeAudio: false })).rejects.toBeInstanceOf(ExportBlockedError);
  });

  it('keeps the signed record free of source lines and timestamps, and puts those in the audit', async () => {
    const record = await signedRecord();
    const json = toRecordDocument(record);
    expect(json.schema).toBe('core-capture.record.v1');
    expect(json.author).toBe('A. Rivera');
    const observation = json.sections.find((section) => section.id === 'observation');
    expect(observation?.elnRole).toBe('observations');
    expect(observation?.text.join('\n')).toContain('5 µL');
    expect(JSON.stringify(json)).not.toContain('five microliters');
    expect(JSON.stringify(json)).not.toContain(record.utterances[0].id);
    expect(JSON.stringify(json)).not.toContain(NOW);
    expect(json.photos[0].labels).toEqual([{ kind: 'lot', value: 'AB-12' }]);
    expect(JSON.stringify(json.photos)).not.toContain('Cat Q1');

    const markdown = renderMarkdown(record, { includeAudio: true });
    expect(markdown).toContain('# Gel extraction');
    expect(markdown).toContain('5 µL');
    expect(markdown).not.toContain('Source utterance');
    expect(markdown).not.toContain('Heard:');
    expect(markdown).not.toContain(NOW);
    expect(markdown).not.toContain('Cat Q1');

    const pdf = await renderPdf(record, { includeAudio: false });
    expect(pdf[0]).toBe(0x25);
    expect(pdf[1]).toBe(0x50);
    const pdfText = pdfPlainText(pdf);
    expect(pdfText).toContain('Gel extraction');
    expect(pdfText).toContain('A. Rivera');
    expect(pdfText).toContain('5 µL');
    expect(pdfText).not.toContain('Source utterance');
    expect(pdfText).not.toContain(NOW);

    const docx = await renderDocx(record, { includeAudio: true });
    expect(docx[0]).toBe(0x50);
    expect(docx[1]).toBe(0x4b);
    const documentXml = await (await JSZip.loadAsync(docx)).file('word/document.xml')?.async('string');
    expect(documentXml).toContain('Gel extraction');
    expect(documentXml).toContain('5 µL');
    expect(documentXml).not.toContain(record.utterances[0].id);

    const audit = toAuditDocument(record, { includeAudio: true });
    expect(audit.schema).toBe('core-capture.audit.v1');
    expect(audit.experiment.signedAt).toBe(NOW);
    expect(audit.utterances[0].rawText).toContain('five microliters');
    expect(audit.utterances[0].id).toBe(record.utterances[0].id);
    expect(audit.utterances[0].audio?.fileName).toBe(`audio/${record.utterances[0].id}.wav`);
    expect(audit.photos[0].suggestions.find((item) => item.value === 'Q1')?.decision).toBe('pending');
    const auditMarkdown = renderAuditMarkdown(record, { includeAudio: true });
    expect(auditMarkdown).toContain(`Source utterance ${record.utterances[0].id}`);
    expect(auditMarkdown).toContain('Heard: observation: five microliters showed two bands');
    expect(auditMarkdown).toContain(NOW);
    const auditPdf = pdfPlainText(await renderAuditPdf(record, { includeAudio: false }));
    expect(auditPdf).toContain(record.utterances[0].id);
    expect(auditPdf).toContain(NOW);
    const auditDocx = await (await JSZip.loadAsync(await renderAuditDocx(record, { includeAudio: true }))).file('word/document.xml')?.async('string');
    expect(auditDocx).toContain(record.utterances[0].id);
    expect(renderAuditJson(record, { includeAudio: false })).toContain(record.createdAt);
  });

  it('writes a protocol document with modifications and no provenance', async () => {
    let record = await signedRecord();
    record = {
      ...record,
      status: 'draft',
      signedAt: null,
      signedBy: null,
      signOffStatement: null,
    };
    const protocol: Protocol = {
      id: 'proto-1',
      title: 'Lysis protocol',
      fileName: 'lysis.pdf',
      createdAt: NOW,
      updatedAt: NOW,
      textSource: 'pdf-text',
      numbering: 'detected',
      intro: 'Keep the lysate cold.',
      steps: stepsFromDrafts([
        { number: '1', text: 'Add 5 mL lysis buffer.' },
        { number: '4', text: 'Record the recovered volume.' },
      ], sequentialIds('pstep').next),
    };
    record = attachProtocol(record, protocol, NOW);
    record = {
      ...record,
      modifications: [{
        id: 'mod-1',
        utteranceId: record.utterances[0].id,
        stepNumber: null,
        parsedStepNumber: '9',
        text: 'used the backup tube',
        sourceText: 'used the backup tube',
        rawText: 'step 9, used the backup tube',
        startedAt: NOW,
        endedAt: NOW,
        status: 'unmatched',
      }, {
        id: 'mod-2',
        utteranceId: record.utterances[0].id,
        stepNumber: '4',
        parsedStepNumber: '4',
        text: 'used 10 mL instead of 5 mL',
        sourceText: 'used 10 mL instead of 5 mL',
        rawText: 'step 4, I used 10 mL instead of 5 mL',
        startedAt: NOW,
        endedAt: NOW,
        status: 'matched',
      }],
    };
    record = assignModification(record, 'mod-1', '1', NOW);
    record = signOff(record, { name: 'A. Rivera', now: NOW });

    const protocolJson = toProtocolDocument(record);
    expect(protocolJson.schema).toBe('core-capture.protocol.v1');
    expect(protocolJson.steps[0].modifications).toEqual(['used the backup tube']);
    expect(protocolJson.steps[1].modifications).toEqual(['used 10 mL instead of 5 mL']);
    expect(JSON.stringify(protocolJson)).not.toContain(NOW);
    expect(JSON.stringify(protocolJson)).not.toContain('lysis.pdf');
    expect(JSON.stringify(protocolJson)).not.toContain(record.utterances[0].id);

    const markdown = renderProtocolMarkdown(record);
    expect(markdown).toContain('# Lysis protocol');
    expect(markdown).toContain('Add 5 mL lysis buffer.');
    expect(markdown).toContain('> Modification: used the backup tube');
    expect(markdown).toContain('> Modification: used 10 mL instead of 5 mL');
    expect(markdown).not.toContain(NOW);
    expect(markdown).not.toContain('lysis.pdf');
    expect(markdown).not.toContain('Source');

    const pdfText = pdfPlainText(await renderProtocolPdf(record));
    expect(pdfText).toContain('Modification: used 10 mL instead of 5 mL');
    expect(pdfText).toContain('Record the recovered volume.');
    expect(pdfText).not.toContain(NOW);
    expect(pdfText).not.toContain('lysis.pdf');

    const docx = await (await JSZip.loadAsync(await renderProtocolDocx(record))).file('word/document.xml')?.async('string');
    expect(docx).toContain('Modification: used 10 mL instead of 5 mL');
    expect(docx).not.toContain(NOW);
    expect(renderProtocolJson(record)).not.toContain('signedAt');
    const audit = renderAuditMarkdown(record, { includeAudio: false });
    expect(audit).toContain('File lysis.pdf');
    expect(audit).toContain('parsed step 9');
    expect(audit).toContain(NOW);
  });

  it('bundles an audio attachment beside the JSON record', async () => {
    const record = await signedRecord();
    const bytes = await buildExportZip([
      { name: 'gel-extraction.json', data: renderElnJson(record, { includeAudio: true }) },
      { name: `audio/${record.utterances[0].id}.wav`, data: new Uint8Array([82, 73, 70, 70]) },
    ]);
    const zip = await JSZip.loadAsync(bytes);
    expect(zip.file('gel-extraction.json')).toBeTruthy();
    expect(zip.file(`audio/${record.utterances[0].id}.wav`)).toBeTruthy();
  });
});

function pdfPlainText(bytes: Uint8Array): string {
  const buf = Buffer.from(bytes);
  const parts: string[] = [];
  let cursor = 0;
  while (cursor < buf.length) {
    const start = buf.indexOf('stream', cursor);
    if (start < 0) break;
    let dataStart = start + 'stream'.length;
    if (buf[dataStart] === 0x0d && buf[dataStart + 1] === 0x0a) dataStart += 2;
    else if (buf[dataStart] === 0x0a || buf[dataStart] === 0x0d) dataStart += 1;
    const end = buf.indexOf('endstream', dataStart);
    if (end < 0) break;
    let dataEnd = end;
    if (buf[dataEnd - 1] === 0x0a) dataEnd -= 1;
    if (buf[dataEnd - 1] === 0x0d) dataEnd -= 1;
    try {
      parts.push(inflateSync(buf.subarray(dataStart, dataEnd)).toString('latin1'));
    } catch {
      parts.push(buf.subarray(dataStart, dataEnd).toString('latin1'));
    }
    cursor = end + 'endstream'.length;
  }
  return parts.join('\n').replace(/<([0-9A-Fa-f\s]+)>/g, (token, hex: string) => {
    const digits = hex.replace(/\s+/g, '');
    if (digits.length < 2 || digits.length % 2 !== 0) return token;
    let decoded = '';
    for (let index = 0; index < digits.length; index += 2) {
      decoded += String.fromCharCode(Number.parseInt(digits.slice(index, index + 2), 16));
    }
    return decoded;
  });
}

describe('pdf text safety', () => {
  it('keeps micro and degree signs in PDF text and spells out greek beta', () => {
    expect(toPdfSafeText('5 µL at 25 °C')).toBe('5 µL at 25 °C');
    expect(toPdfSafeText('β-mercaptoethanol')).toBe('beta-mercaptoethanol');
  });
});
