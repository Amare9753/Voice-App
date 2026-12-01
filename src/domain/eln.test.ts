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

  const base = {
    openSection: null as null,
    steps,
    utteranceId: 'utt-1',
    startedAt: '2026-11-30T12:00:00.000Z',
    endedAt: '2026-11-30T12:00:20.000Z',
  };

  it('routes the two example sentences and cleans units', () => {
    const observation = routeElnTranscript({
      ...base,
      transcript: 'Observation: I am seeing a faint band around 1kb in lane 1',
      nextId: sequentialIds('eln').next,
    });
    expect(observation.blocks.map((block) => [block.section, block.text])).toEqual([
      ['observations', 'I am seeing a faint band around 1 kb in lane 1.'],
    ]);
    expect(observation.deviations).toEqual([]);

    const protocol = routeElnTranscript({
      ...base,
      transcript: 'Protocol: In step 2, I added an extra 10 microliters to ensure accuracy',
      nextId: sequentialIds('eln').next,
    });
    expect(protocol.blocks).toEqual([]);
    expect(protocol.deviations.map((item) => [item.stepNumber, item.text])).toEqual([
      ['2', 'Added an extra 10 µL to ensure accuracy.'],
    ]);
    expect(protocol.openSection).toBe('procedure');
  });

  it('keeps the section across recordings and ignores a mid-sentence result', () => {
    const first = routeElnTranscript({
      ...base,
      transcript: 'um objective amplify GAPDH from HeLa cDNA. protocol in step two I added an extra ten microliters to ensure accuracy',
      nextId: sequentialIds('eln').next,
    });
    expect(first.blocks.map((block) => [block.section, block.text])).toEqual([
      ['objective', 'Amplify GAPDH from HeLa cDNA.'],
    ]);
    expect(first.deviations[0]).toMatchObject({ stepNumber: '2', text: 'Added an extra 10 µL to ensure accuracy.' });

    const second = routeElnTranscript({
      ...base,
      transcript: 'observation I am seeing a faint band around 1kb in lane 1. step four it was not placed on ice. results a single band at about five hundred base pairs. conclusion amplification successful',
      openSection: first.openSection,
      nextId: sequentialIds('eln').next,
    });
    expect(second.blocks.map((block) => [block.section, block.text])).toEqual([
      ['observations', 'I am seeing a faint band around 1 kb in lane 1.'],
      ['results', 'A single band at about 500 bp.'],
      ['conclusion', 'Amplification successful.'],
    ]);
    expect(second.deviations.map((item) => [item.stepNumber, item.text])).toEqual([
      ['4', 'It was not placed on ice.'],
    ]);

    const stuck = routeElnTranscript({
      ...base,
      transcript: 'the result was a smear on the gel.',
      openSection: 'objective',
      nextId: sequentialIds('eln').next,
    });
    expect(stuck.blocks.map((block) => block.section)).toEqual(['objective']);
    expect(stuck.openSection).toBe('objective');
    expect(stuck.deviations).toEqual([]);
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
    expect(markdown).toContain('Adjustment (step 4):');
    expect(markdown).toContain('Adjustment (step 2):');
    expect(markdown).not.toContain('Protocol deviations');
    expect(markdown).not.toContain('Deviation');
    expect(markdown).toContain('0.1–1 µg');
    expect(markdown).toContain('10×');
    expect(markdown).toContain('→');
    expect(markdown).toContain('92–98 °C');
    expect(markdown).toContain('30 s – 1 min');
    expect(markdown).toContain('—');
    expect(markdown).toContain('• Template DNA');
    expect(markdown).toContain('Place on ice.');
    expect(markdown).toContain('Annealing');
    expect(markdown).toContain('Witnessed by:');
    expect(markdown).toContain('I confirm this entry is accurate and complete.');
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
    expect(docx).toContain('Adjustment (step 2):');
    expect(docx).not.toContain('Protocol deviations');
    expect(docx).not.toContain('Deviation');
    expect(docx).toContain('Amplify the GAPDH');

    const pdf = await pdfText(await renderElnEntryPdf(record));
    expect(pdf).toContain('ELN-2026-0001');
    expect(pdf).toContain('Adjustment (step 4):');
    expect(pdf).toContain('Adjustment (step 2):');
    expect(pdf).not.toContain('Protocol deviations');
    expect(pdf).not.toContain('Deviation');
    expect(pdf).toContain('Page 1 of');
    expect(pdf).toContain('I confirm this entry is accurate and complete.');
    expect(pdf).toContain('SHA-256');
    expect(pdf).toContain('Appendix. Audit');
    expect(pdf).toContain('Witnessed by:');
    expect(pdf).toContain('Annealing');
    expect(pdf).toContain('0.1–1 µg');
    expect(pdf).toContain('10×');
    expect(pdf).toContain('→');
    expect(pdf).toContain('92–98 °C');
    expect(pdf).toContain('30 s – 1 min');
    expect(pdf).toContain('—');
    expect(pdf).toContain('•');
    expect(pdf).toContain('Source utterance');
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
