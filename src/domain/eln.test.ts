import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { renderElnEntryDocx, renderElnEntryMarkdown, renderElnEntryPdf } from '../export/elnEntry';
import { routeElnTranscript } from './eln';
import { applyTranscript } from './interpret';
import { PCR_PROTOCOL_REFERENCE, PCR_TEMPLATE_TEXT, parseTemplateDocument, templateSteps } from './pcrTemplate';
import { sequentialIds } from './ids';
import { createEmptySession, signOff, startElnEntry } from './session';
import type { ProtocolTemplate } from './types';
import { vocabularyFromSeed } from './vocabulary';

const EXPECTED = `Polymerase Chain Reaction (PCR) Protocol
Standard Academic Research Protocol — Materials & Step-by-Step
Based on the American Society for Microbiology (ASM) PCR Protocol (Erica Suchman, 2011/2016) and standard molecular biology practices.

Materials
Reagents:
• Template DNA (genomic DNA or cDNA: 0.1–1 µg; plasmid DNA: ~0.1 µg)
• 10× PCR buffer
• dNTP mix (4 mM each of dATP, dCTP, dGTP, dTTP)
• Forward primer (10 µM stock)
• Reverse primer (10 µM stock)
• Taq DNA polymerase (1 unit/µL)
• Nuclease-free water (DNA- and DNase-free)
Consumables & Equipment:
• Thin-walled 0.2 mL PCR tubes (or 0.5 mL tubes)
• Ice bucket
• Microcentrifuge
• Thermal cycler
• Optional: mineral oil (if the cycler lacks a heated lid)
• Stop-loading buffer (for gel analysis: EDTA, glycerol, and bromphenol blue)
• Agarose gel, electrophoresis equipment, DNA size markers, and DNA stain (e.g., ethidium bromide or SYBR)

Step-by-Step Protocol
1. Thaw all reagents on ice. Keep everything cold until the reaction is loaded into the cycler.
2. Label thin-walled PCR tubes. Prepare a master mix (without template) if running multiple reactions; add enough for one extra reaction to account for pipetting loss.
3. Add reagents to each tube (or to the master mix) in this order: nuclease-free water → 10× buffer → dNTP mix → primers → Taq polymerase. Add template DNA last (or after aliquoting master mix).
4. Gently tap the tube to mix, then briefly centrifuge to collect all liquid at the bottom. Place on ice.
5. If the thermal cycler does not have a heated lid, overlay the reaction with a thin layer of mineral oil to prevent evaporation.
6. Load the tubes into the thermal cycler and run the program (see example program below).
7. After cycling finishes, hold samples at 4 °C until analysis.
8. For gel analysis: add 1/10 volume stop-loading buffer to each sample. Run on an agarose gel with DNA size markers in at least one lane. Visualize bands.

Example Thermal Cycler Program
Step | Temperature | Time | Cycles
Initial Denaturation (optional) | 92–98 °C | 30 s – 1 min | 1
Denaturation | 92–98 °C | 30 s – 1 min | 20–30
Annealing | 37–65 °C* | 30 s – 1 min | 20–30
Extension | 72 °C | 30 s – 1 min** | 20–30
Final Hold | 4 °C | Indefinite | —

* Annealing temperature is primer-specific (typically ~5 °C below the lower primer Tm).
** Extension time depends on amplicon length (rule of thumb: 1 min per 1 kb with Taq).`;

describe('PCR template', () => {
  it('keeps the shipped protocol text verbatim and parses its sections', () => {
    expect(PCR_TEMPLATE_TEXT).toBe(EXPECTED);
    const parsed = parseTemplateDocument(PCR_TEMPLATE_TEXT);
    expect(parsed.title).toBe('Polymerase Chain Reaction (PCR) Protocol');
    expect(parsed.materials.map((group) => [group.heading, group.items.length])).toEqual([
      ['Reagents', 7],
      ['Consumables & Equipment', 7],
    ]);
    expect(parsed.materials[1]?.items[0]).toContain('0.2 mL PCR tubes');
    expect(parsed.steps.map((step) => step.number)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
    expect(parsed.steps[3]?.text).toContain('Place on ice.');
    expect(parsed.table?.headers).toEqual(['Step', 'Temperature', 'Time', 'Cycles']);
    expect(parsed.table?.rows).toHaveLength(5);
    expect(parsed.table?.rows[2]?.[0]).toBe('Annealing');
    expect(parsed.footnotes).toEqual([
      '* Annealing temperature is primer-specific (typically ~5 °C below the lower primer Tm).',
      '** Extension time depends on amplicon length (rule of thumb: 1 min per 1 kb with Taq).',
    ]);
    expect(PCR_PROTOCOL_REFERENCE).toBe('ASM PCR Protocol (Erica Suchman, 2011/2016), American Society for Microbiology');
  });
});

describe('ELN keyword routing and deviations', () => {
  const steps = templateSteps(parseTemplateDocument(PCR_TEMPLATE_TEXT).steps, sequentialIds('step').next);
  const materials = parseTemplateDocument(PCR_TEMPLATE_TEXT).materials;

  it('routes a spoken entry and keeps step deviations, including spoken numbers', () => {
    const routed = routeElnTranscript({
      transcript: 'Objective: amplify the GAPDH fragment from HeLa cDNA. In step 4 it was not placed on ice. Step 2, the tubes were 1 mL tubes. Observations: a faint smear in lane 3. Results: a single band at about 500 bp. Conclusion: amplification successful.',
      openSection: null,
      steps,
      materials,
      utteranceId: 'utt-1',
      startedAt: '2026-11-30T12:00:00.000Z',
      endedAt: '2026-11-30T12:00:20.000Z',
      nextId: sequentialIds('eln').next,
    });
    expect(routed.blocks.map((block) => [block.section, block.text])).toEqual([
      ['objective', 'amplify the GAPDH fragment from HeLa cDNA.'],
      ['observations', 'a faint smear in lane 3.'],
      ['results', 'a single band at about 500 bp.'],
      ['conclusion', 'amplification successful.'],
    ]);
    expect(routed.deviations.map((item) => [item.stepNumber, item.text, item.materialItem])).toEqual([
      ['4', 'it was not placed on ice.', null],
      ['2', 'the tubes were 1 mL tubes.', 'Thin-walled 0.2 mL PCR tubes (or 0.5 mL tubes)'],
    ]);
    expect(routed.blocks.some((block) => block.section === 'unmatched')).toBe(false);
  });

  it('accepts spoken step numbers and flags text with no section', () => {
    const first = routeElnTranscript({
      transcript: 'the gel photo is on the bench. step four, the tube was left at room temperature.',
      openSection: null,
      steps,
      materials,
      utteranceId: 'utt-2',
      startedAt: '2026-11-30T12:01:00.000Z',
      endedAt: '2026-11-30T12:01:08.000Z',
      nextId: sequentialIds('eln').next,
    });
    expect(first.blocks.map((block) => block.section)).toEqual(['unmatched']);
    expect(first.deviations[0]).toMatchObject({ stepNumber: '4', text: 'the tube was left at room temperature.', status: 'matched' });
    const second = routeElnTranscript({
      transcript: 'the band was sharper after a longer run.',
      openSection: 'observations',
      steps,
      materials,
      utteranceId: 'utt-3',
      startedAt: '2026-11-30T12:02:00.000Z',
      endedAt: '2026-11-30T12:02:06.000Z',
      nextId: sequentialIds('eln').next,
    });
    expect(second.blocks[0]).toMatchObject({ section: 'observations', text: 'the band was sharper after a longer run.' });
  });

  it('writes an entry document with deviations and no provenance timestamps', async () => {
    const parsed = parseTemplateDocument(PCR_TEMPLATE_TEXT);
    const template: ProtocolTemplate = {
      id: 'builtin-pcr',
      name: parsed.title,
      builtin: true,
      fileName: 'ASM PCR Protocol',
      protocolReference: PCR_PROTOCOL_REFERENCE,
      textSource: 'builtin',
      createdAt: '2026-11-30T12:00:00.000Z',
      updatedAt: '2026-11-30T12:00:00.000Z',
      body: PCR_TEMPLATE_TEXT,
      preamble: parsed.preamble,
      materials: parsed.materials,
      steps: templateSteps(parsed.steps, sequentialIds('pcr').next),
      table: parsed.table,
      footnotes: parsed.footnotes,
    };
    let record = createEmptySession({ id: 'eln-1', title: 'GAPDH amplification', now: '2026-11-30T12:00:00.000Z' });
    record = startElnEntry(record, template, { entryId: 'ELN-2026-0001', project: 'HeLa cDNA', now: '2026-11-30T12:00:00.000Z' });
    record = applyTranscript(record, {
      rawText: 'Objective: amplify the GAPDH fragment from HeLa cDNA. In step 4 it was not placed on ice. Step 2, the tubes were 1 mL tubes. Observations: a faint smear in lane 3. Results: a single band at about 500 bp. Conclusion: amplification successful.',
      vocabulary: vocabularyFromSeed(),
      startedAt: '2026-11-30T12:04:00.000Z',
      endedAt: '2026-11-30T12:04:30.000Z',
      confidence: null,
      audioUri: null,
      audioStartMs: null,
      audioEndMs: null,
      createdBy: 'typed',
    }, sequentialIds('utt')).record;
    record = signOff(record, { name: 'N. Baird', now: '2026-11-30T13:00:00.000Z' });
    const markdown = renderElnEntryMarkdown(record);
    expect(markdown).toContain('ELN-2026-0001');
    expect(markdown).toContain('ASM PCR Protocol (Erica Suchman, 2011/2016), American Society for Microbiology');
    expect(markdown).toContain('Amplify the GAPDH fragment from HeLa cDNA.');
    expect(markdown).toContain('A faint smear in lane 3.');
    expect(markdown).toContain('Deviation from step 4: it was not placed on ice.');
    expect(markdown).toContain('Deviation (step 2): the tubes were 1 mL tubes.');
    expect(markdown.indexOf('Step 2:')).toBeLessThan(markdown.indexOf('Step 4:'));
    expect(markdown).toContain('General observations');
    expect(markdown).toContain('0.1–1 µg');
    expect(markdown).toContain('10×');
    expect(markdown).toContain('→');
    expect(markdown).toContain('92–98 °C');
    expect(markdown).toContain('30 s – 1 min');
    expect(markdown).toContain('—');
    expect(markdown).toContain('• Template DNA');
    expect(markdown).toContain('Place on ice.');
    expect(markdown).toContain('Annealing');
    expect(markdown).toContain('Protocol deviations');
    expect(markdown).toContain('Witnessed/Reviewed by');
    expect(markdown).toContain('Recorded in Voice-App');
    expect(markdown).not.toContain('Source utterance');
    expect(markdown).not.toContain('2026-11-30T');
    const docx = await (await JSZip.loadAsync(await renderElnEntryDocx(record))).file('word/document.xml')?.async('string');
    expect(docx).toContain('0.1–1 µg');
    expect(docx).toContain('10×');
    expect(docx).toContain('→');
    expect(docx).toContain('92–98 °C');
    expect(docx).toContain('30 s – 1 min');
    expect(docx).toContain('—');
    expect(docx).toContain('• Template DNA');
    expect(docx).toContain('Deviation (step 2):');
    expect(docx).toContain('General observations');
    expect(docx).toContain('Amplify the GAPDH');

    const pdf = await pdfText(await renderElnEntryPdf(record));
    expect(pdf).toContain('ELN-2026-0001');
    expect(pdf).toContain('Deviation from step 4: it was not placed on ice.');
    expect(pdf).toContain('Deviation (step 2): the tubes were 1 mL tubes.');
    expect(pdf).toContain('Page 1 of');
    expect(pdf).toContain('Recorded in Voice-App');
    expect(pdf).toContain('Annealing');
    expect(pdf).toContain('General observations');
    expect(pdf).toContain('0.1–1 µg');
    expect(pdf).toContain('10×');
    expect(pdf).toContain('→');
    expect(pdf).toContain('92–98 °C');
    expect(pdf).toContain('30 s – 1 min');
    expect(pdf).toContain('—');
    expect(pdf).toContain('•');
    expect(pdf).not.toContain('2026-11-30T');
    expect(pdf).not.toContain('Source utterance');
    expect(pdf).not.toContain('->');
  });
});

async function pdfText(bytes: Uint8Array): Promise<string> {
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
