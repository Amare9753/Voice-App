import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { renderElnEntryDocx, renderElnEntryJson, renderElnEntryMarkdown, renderElnEntryPdf } from '../export/elnEntry';
import { parseBenchCommand } from './benchCommands';
import { interpretHeard } from './heard';
import { sequentialIds } from './ids';
import type { TranscriptInput } from './interpret';
import { canonicalEntryJson, sealSignedEntry, sha256Hex } from './integrity';
import { builtinPcrTemplate } from './pcrTemplate';
import { addAddendum, addPhoto, createEmptySession, reconcileTimers, signOff, startElnEntry } from './session';
import { ENTRY_MEANING_STATEMENT, type VocabularyEntry } from './types';
import { applyVocabularyCorrections } from './vocabulary';

const vocab: VocabularyEntry[] = [
  { id: '1', spoken: 'taq', canonical: 'Taq', kind: 'term' },
  { id: '2', spoken: 'mgcl2', canonical: 'MgCl2', kind: 'chemical' },
  { id: '3', spoken: 'dntp', canonical: 'dNTP', kind: 'term' },
];

const PNG = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
));

function heardInput(rawText: string): TranscriptInput {
  return {
    rawText,
    vocabulary: vocab,
    startedAt: '2026-11-30T12:00:00.000Z',
    endedAt: '2026-11-30T12:00:05.000Z',
    confidence: null,
    audioUri: null,
    audioStartMs: null,
    audioEndMs: null,
    createdBy: 'speech',
  };
}

function entry() {
  return startElnEntry(
    createEmptySession({ id: 'pcr', title: 'GAPDH amplification', now: '2026-11-30T12:00:00.000Z' }),
    builtinPcrTemplate(),
    { entryId: 'ELN-2026-0009', project: 'HeLa cDNA', now: '2026-11-30T12:00:00.000Z' },
  );
}

describe('bench voice commands', () => {
  it('accepts a command only when it is the whole utterance', () => {
    expect(parseBenchCommand('next step')).toEqual({ type: 'next-step' });
    expect(parseBenchCommand('Voice app, go to results.')).toEqual({ type: 'go-section', section: 'results' });
    expect(parseBenchCommand('start a 5 minute timer')).toEqual({ type: 'start-timer', minutes: 5, label: '5 min' });
    expect(parseBenchCommand('start a five minute timer')).toEqual({ type: 'start-timer', minutes: 5, label: '5 min' });
    expect(parseBenchCommand('the next step was cloudy')).toBeNull();
    expect(parseBenchCommand('I will pause the cycler now')).toBeNull();
    expect(parseBenchCommand('stop')).toBeNull();
  });

  it('keeps a command out of the notebook and logs a timer start and end', () => {
    const heard = interpretHeard(entry(), heardInput('start a 5 minute timer'), sequentialIds('cmd'), {
      commandsEnabled: true,
      benchStep: null,
    });
    expect(heard.command).toEqual({ type: 'start-timer', minutes: 5, label: '5 min' });
    expect(heard.record.utterances).toHaveLength(0);
    expect(heard.record.eln?.blocks).toHaveLength(0);
    expect(heard.record.commands[0]).toMatchObject({ kind: 'start-timer', rawText: 'start a 5 minute timer' });
    expect(heard.record.timers[0]).toMatchObject({
      startedAt: '2026-11-30T12:00:05.000Z',
      endedAt: null,
      status: 'running',
      source: 'voice',
    });
    const finished = reconcileTimers(heard.record, '2026-11-30T12:06:00.000Z');
    expect(finished.timers[0]).toMatchObject({ status: 'completed', endedAt: '2026-11-30T12:05:05.000Z' });
  });

  it('does not treat a command as a note when commands are on, and stores it when they are off', () => {
    const on = interpretHeard(entry(), heardInput('next step'), sequentialIds('on'), { commandsEnabled: true, benchStep: null });
    expect(on.record.eln?.blocks).toHaveLength(0);
    expect(on.record.commands.map((command) => command.kind)).toEqual(['next-step']);
    const off = interpretHeard(entry(), heardInput('next step'), sequentialIds('off'), { commandsEnabled: false, benchStep: null });
    expect(off.command).toBeNull();
    expect(off.record.utterances).toHaveLength(1);
  });

  it('drops ordinary speech while paused and still hears resume', () => {
    const paused = interpretHeard(entry(), heardInput('the gel is smeared'), sequentialIds('pause'), {
      commandsEnabled: true,
      benchStep: null,
      paused: true,
    });
    expect(paused.record.utterances).toHaveLength(0);
    const resumed = interpretHeard(paused.record, heardInput('resume'), sequentialIds('resume'), {
      commandsEnabled: true,
      benchStep: null,
      paused: true,
    });
    expect(resumed.command?.type).toBe('resume');
    expect(resumed.record.utterances).toHaveLength(0);
  });

  it('routes bench-mode dictation to the current step and keeps the correction in the fingerprint', async () => {
    const heard = interpretHeard(entry(), heardInput('added taq and the tube was cloudy'), sequentialIds('bench'), {
      commandsEnabled: true,
      benchStep: '2',
    });
    expect(heard.record.eln?.deviations[0]).toMatchObject({ stepNumber: '2' });
    expect(heard.record.eln?.deviations[0]?.text).toContain('Taq');
    expect(heard.record.eln?.deviations[0]?.corrections).toEqual([{ heard: 'taq', written: 'Taq' }]);
    let record = signOff(heard.record, { name: 'N. Baird', now: '2026-11-30T13:00:00.000Z', statement: ENTRY_MEANING_STATEMENT, timeZone: 'UTC' });
    record = await sealSignedEntry(record);
    const canonical = canonicalEntryJson(record);
    expect(canonical).toContain('Taq');
    expect(canonical).toContain('"heard":"taq"');
    const plain = {
      ...heard.record,
      eln: heard.record.eln && {
        ...heard.record.eln,
        deviations: heard.record.eln.deviations.map((item) => ({ ...item, corrections: undefined })),
      },
    };
    const unsigned = signOff(plain, { name: 'N. Baird', now: '2026-11-30T13:00:00.000Z', statement: ENTRY_MEANING_STATEMENT, timeZone: 'UTC' });
    const resealed = await sealSignedEntry(unsigned);
    expect(resealed.contentHash).not.toBe(record.contentHash);
  });

  it('covers a photo in the fingerprint and leaves an addendum photo outside it', async () => {
    let record = addPhoto(entry(), {
      id: 'photo-1',
      sessionId: 'pcr',
      uri: 'idb:photo:photo-1',
      capturedAt: '2026-11-30T12:10:00.000Z',
      caption: 'Gel lane 1',
      ocrText: null,
      ocrEngine: null,
      suggestions: [],
      order: 0,
      section: 'results',
      contentHash: 'abc123',
      addendum: false,
    }, '2026-11-30T12:10:00.000Z');
    record = interpretHeard(record, heardInput('results a single band'), sequentialIds('note'), { commandsEnabled: true, benchStep: null }).record;
    record = signOff(record, { name: 'N. Baird', now: '2026-11-30T13:00:00.000Z', statement: ENTRY_MEANING_STATEMENT, timeZone: 'UTC' });
    record = await sealSignedEntry(record);
    expect(canonicalEntryJson(record)).toContain('abc123');
    expect(canonicalEntryJson(record)).toContain('Gel lane 1');
    const amended = addAddendum({
      ...record,
      photos: [...record.photos, { ...record.photos[0], id: 'photo-2', contentHash: 'def456', addendum: true, caption: 'Later gel' }],
    }, { id: 'add-1', text: 'Photo added to Results: Later gel.', author: 'N. Baird', now: '2026-12-01T09:00:00.000Z', timeZone: 'UTC' });
    expect(amended.contentHash).toBe(record.contentHash);
    expect(await sha256Hex(canonicalEntryJson(amended))).toBe(record.contentHash);
    expect(canonicalEntryJson(amended)).not.toContain('def456');

    const images = new Map<string, Uint8Array>([['photo-1', PNG], ['photo-2', PNG]]);
    const markdown = renderElnEntryMarkdown(amended, images);
    expect(markdown).toContain('Figure 1. Gel lane 1');
    expect(markdown).toContain('Figure 2. Later gel');
    expect(markdown).toContain('data:image/png;base64,');
    const json = JSON.parse(renderElnEntryJson(amended, images)) as { photos: Array<{ caption: string; base64: string | null }> };
    expect(json.photos.map((photo) => photo.caption)).toEqual(['Gel lane 1', 'Later gel']);
    expect(json.photos[0]?.base64).toBeTruthy();
    const docx = await JSZip.loadAsync(await renderElnEntryDocx(amended, images));
    const xml = await docx.file('word/document.xml')?.async('string');
    expect(xml).toContain('Figure 1. Gel lane 1');
    expect(Object.keys(docx.files).some((name) => name.startsWith('word/media/'))).toBe(true);
    const pdf = await renderElnEntryPdf(amended, images);
    expect(pdf[0]).toBe(0x25);
    expect(pdfPlainText(pdf)).toContain('Figure 1. Gel lane 1');
    expect(pdfPlainText(pdf)).toContain('Figure 2. Later gel');
  });
});

function pdfPlainText(bytes: Uint8Array): string {
  const buf = Buffer.from(bytes);
  const streams = inflateStreams(buf);
  const maps = streams.filter((stream) => stream.includes('beginbfchar')).map(parseBfchar);
  const pages = streams.filter((stream) => stream.includes('Tj')).map((stream) => decodeShows(stream, maps));
  return pages.join('\n');
}

function inflateStreams(buf: Buffer): string[] {
  const streams: string[] = [];
  let cursor = 0;
  while (cursor < buf.length) {
    const start = buf.indexOf('stream', cursor);
    if (start < 0) break;
    let dataStart = start + 'stream'.length;
    if (buf[dataStart] === 0x0d) dataStart += 1;
    if (buf[dataStart] === 0x0a) dataStart += 1;
    const end = buf.indexOf('endstream', dataStart);
    if (end < 0) break;
    let dataEnd = end;
    if (buf[dataEnd - 1] === 0x0a) dataEnd -= 1;
    if (buf[dataEnd - 1] === 0x0d) dataEnd -= 1;
    let data: Buffer = buf.subarray(dataStart, dataEnd);
    try {
      data = Buffer.from(inflateSync(data));
    } catch {
      // already plain
    }
    streams.push(data.toString('latin1'));
    cursor = end + 'endstream'.length;
  }
  return streams;
}

function parseBfchar(stream: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const match of stream.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
    map.set(match[1].toUpperCase().padStart(4, '0'), decodeUtf16(match[2]));
  }
  return map;
}

function decodeShows(stream: string, maps: Array<Map<string, string>>): string {
  return [...stream.matchAll(/<([0-9A-Fa-f]+)>/g)].map((match) => {
    let best = '';
    let bestScore = -1;
    for (const map of maps) {
      let out = '';
      const hex = match[1];
      for (let index = 0; index < hex.length; index += 4) {
        out += map.get(hex.slice(index, index + 4).toUpperCase().padStart(4, '0')) ?? '';
      }
      const score = (out.match(/[A-Za-z0-9µ×–—•°→]/g) ?? []).length;
      if (score > bestScore) {
        best = out;
        bestScore = score;
      }
    }
    return best;
  }).join(' ');
}

function decodeUtf16(hex: string): string {
  const padded = hex.length % 4 === 0 ? hex : hex.padStart(4, '0');
  let out = '';
  for (let index = 0; index < padded.length; index += 4) {
    out += String.fromCodePoint(Number.parseInt(padded.slice(index, index + 4), 16));
  }
  return out;
}

describe('vocabulary corrections', () => {
  it('rewrites whole words and leaves surrounding words alone', () => {
    const corrected = applyVocabularyCorrections('Added taq and mgcl2 to the taq mix.', vocab);
    expect(corrected.text).toBe('Added Taq and MgCl2 to the Taq mix.');
    expect(corrected.applied.map((item) => item.written).sort()).toEqual(['MgCl2', 'Taq']);
    expect(applyVocabularyCorrections('stage', vocab).text).toBe('stage');
  });
});
