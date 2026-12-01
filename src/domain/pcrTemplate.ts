import { PCR_GEL_PRESET } from './spokenTable';
import type { MaterialGroup, ProtocolStep, ProtocolTable, ProtocolTemplate } from './types';
import { stepsFromDrafts } from './protocol';

export const PCR_TEMPLATE_ID = 'builtin-pcr';

export const PCR_PROTOCOL_REFERENCE =
  'ASM PCR Protocol (Erica Suchman, 2011/2016), American Society for Microbiology';

export const PCR_TEMPLATE_TEXT = `Polymerase Chain Reaction (PCR) Protocol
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

export interface ParsedTemplateDocument {
  title: string;
  preamble: string;
  materials: MaterialGroup[];
  steps: Array<{ number: string; text: string }>;
  table: ProtocolTable | null;
  footnotes: string[];
  plainSections: Array<{ heading: string; text: string }>;
}

export function parseTemplateDocument(text: string): ParsedTemplateDocument {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  const lines = normalized.split('\n');
  const title = lines[0]?.trim() || 'Protocol';
  const materialsAt = findHeading(lines, /^materials$/i);
  const stepsAt = findHeading(lines, /^step-by-step protocol$/i);
  const tableAt = findHeading(lines, /^example thermal cycler program$/i);

  if (materialsAt < 0 && stepsAt < 0 && tableAt < 0) {
    return plainDocument(title, normalized);
  }

  const preambleEnd = [materialsAt, stepsAt, tableAt].filter((index) => index >= 0).sort((a, b) => a - b)[0] ?? lines.length;
  const preamble = lines.slice(1, preambleEnd).join('\n').trim();
  const materials = materialsAt >= 0
    ? parseMaterials(lines.slice(materialsAt + 1, nextBoundary(materialsAt, [stepsAt, tableAt, lines.length])))
    : [];
  const steps = stepsAt >= 0
    ? parseNumberedSteps(lines.slice(stepsAt + 1, nextBoundary(stepsAt, [tableAt, lines.length])).join('\n'))
    : [];
  const tableParsed = tableAt >= 0 ? parseTable(lines[tableAt] ?? '', lines.slice(tableAt + 1)) : null;
  const plainSections = materials.length === 0 && steps.length === 0
    ? [{ heading: title, text: preamble }]
    : [];
  return {
    title,
    preamble,
    materials,
    steps,
    table: tableParsed?.table ?? null,
    footnotes: tableParsed?.footnotes ?? [],
    plainSections,
  };
}

export function builtinPcrTemplate(now = '2026-01-01T00:00:00.000Z'): ProtocolTemplate {
  const parsed = parseTemplateDocument(PCR_TEMPLATE_TEXT);
  let step = 1;
  return {
    id: PCR_TEMPLATE_ID,
    name: parsed.title,
    builtin: true,
    fileName: 'ASM PCR Protocol',
    protocolReference: PCR_PROTOCOL_REFERENCE,
    textSource: 'builtin',
    createdAt: now,
    updatedAt: now,
    body: PCR_TEMPLATE_TEXT,
    preamble: parsed.preamble,
    materials: parsed.materials,
    steps: templateSteps(parsed.steps, () => `pcr-step-${step++}`),
    table: parsed.table,
    footnotes: parsed.footnotes,
    columnPresets: [PCR_GEL_PRESET],
  };
}

export function templateSteps(drafts: Array<{ number: string; text: string }>, nextId: () => string): ProtocolStep[] {
  return stepsFromDrafts(drafts, nextId);
}

function findHeading(lines: string[], pattern: RegExp): number {
  return lines.findIndex((line) => pattern.test(line.trim()));
}

function nextBoundary(start: number, candidates: number[]): number {
  const later = candidates.filter((index) => index > start);
  return later.length ? Math.min(...later) : start;
}

function parseMaterials(lines: string[]): MaterialGroup[] {
  const groups: MaterialGroup[] = [];
  let current: MaterialGroup | null = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (/:$/.test(line) && !line.startsWith('•') && !line.startsWith('-')) {
      current = { heading: line.replace(/:$/, ''), items: [] };
      groups.push(current);
      continue;
    }
    const item = line.replace(/^[•\-]\s*/, '');
    if (!current) {
      current = { heading: 'Materials', items: [] };
      groups.push(current);
    }
    current.items.push(item);
  }
  return groups.filter((group) => group.items.length > 0);
}

function parseNumberedSteps(text: string): Array<{ number: string; text: string }> {
  const steps: Array<{ number: string; text: string }> = [];
  let current: { number: string; text: string } | null = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const match = line.match(/^(\d+(?:\.\d+)*)[.)]\s+(.*)$/);
    if (match) {
      if (current) steps.push(current);
      current = { number: match[1], text: match[2] };
      continue;
    }
    if (current) current = { ...current, text: `${current.text} ${line}`.trim() };
  }
  if (current) steps.push(current);
  return steps;
}

function parseTable(title: string, lines: string[]): { table: ProtocolTable; footnotes: string[] } {
  const footnotes: string[] = [];
  const grid: string[][] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('*')) {
      footnotes.push(line);
      continue;
    }
    if (line.includes('|')) grid.push(line.split('|').map((cell) => cell.trim()));
  }
  const [headers, ...rows] = grid;
  return {
    table: {
      title: title.trim() || 'Table',
      headers: headers ?? [],
      rows,
    },
    footnotes,
  };
}

function plainDocument(title: string, text: string): ParsedTemplateDocument {
  const steps = parseNumberedSteps(text);
  return {
    title,
    preamble: '',
    materials: [],
    steps,
    table: null,
    footnotes: [],
    plainSections: steps.length ? [] : [{ heading: 'Protocol', text }],
  };
}
