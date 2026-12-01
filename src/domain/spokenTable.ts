import { cleanNotebookSentence } from './eln';
import type { ColumnPreset, ElnSectionId, SpokenCell, SpokenTable, VocabularyEntry } from './types';
import { applyVocabularyCorrections } from './vocabulary';

export type { ColumnPreset, SpokenCell, SpokenTable };

export const PCR_GEL_PRESET: ColumnPreset = {
  name: 'PCR gel',
  columns: ['Lane', 'Sample', 'Band size', 'Notes'],
};

export interface ParsedSpokenTable {
  table: SpokenTable;
  leftover: string | null;
}

export function parseSpokenTable(
  raw: string,
  options: {
    presets: ColumnPreset[];
    section: ElnSectionId;
    vocabulary: VocabularyEntry[];
    nextId: () => string;
  },
): ParsedSpokenTable | null {
  const peeled = peelTable(raw);
  if (!peeled) return null;
  const sentences = splitSentences(peeled.body);
  const rowSentences = sentences.filter((sentence) => splitFields(sentence).length >= 2);
  const leftovers = sentences.filter((sentence) => splitFields(sentence).length < 2);
  if (rowSentences.length === 0 && !peeled.columns) return null;
  if (!peeled.explicit && rowSentences.length < 2) return null;
  const counts = rowSentences.map((sentence) => splitFields(sentence).length);
  const chosen = chooseHeaders(peeled.columns, counts, options.presets);
  if (!chosen) return null;
  const corrections: Array<{ heard: string; written: string }> = [];
  const rows = rowSentences.map((sentence) => {
    const fields = splitFields(sentence);
    if (/^lane$/i.test(chosen.headers[0] ?? '')) {
      fields[0] = fields[0].replace(/^lanes?\s+/i, '');
    }
    const cells = chosen.headers.map((header, index) => {
      const optional = index >= chosen.headers.length - chosen.optionalTail;
      const value = fields[index];
      if (value === undefined) return { text: '', uncertain: !optional };
      return placeCell(value, options.vocabulary, corrections);
    });
    if (fields.length > chosen.headers.length) {
      const overflow = fields.slice(chosen.headers.length).join(', ');
      const last = cells[cells.length - 1];
      const placed = placeCell(`${last?.text ? `${last.text}, ` : ''}${overflow}`, options.vocabulary, corrections);
      cells[cells.length - 1] = { text: placed.text, uncertain: true };
    }
    return { id: options.nextId(), cells };
  });
  if (rows.length === 0 && !peeled.columns) return null;
  return {
    table: {
      id: options.nextId(),
      section: options.section,
      title: chosen.title,
      headers: chosen.headers,
      rows,
      corrections: corrections.length ? corrections : undefined,
    },
    leftover: leftovers.length ? leftovers.join('. ') : null,
  };
}

function peelTable(raw: string): { explicit: boolean; columns: string[] | null; body: string } | null {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const lead = text.match(/^(?:new\s+)?tables?\b\s*[:.]?\s*/i);
  const explicit = Boolean(lead);
  let body = lead ? text.slice(lead[0].length).trim() : text;
  if (!explicit) {
    const laneRows = splitSentences(body).filter((sentence) => /^lanes?\s+\d+\b/i.test(sentence) && splitFields(sentence).length >= 2);
    if (laneRows.length < 2) return null;
  }
  let columns: string[] | null = null;
  const declared = body.match(/^with\s+columns?\s+([^.]{2,180}?)(?:[.:]\s+([\s\S]+))?$/i);
  if (declared) {
    columns = declared[1].split(',').map((item) => cleanHeader(item)).filter(Boolean);
    body = (declared[2] ?? '').trim();
    if (columns.length < 2) return null;
  }
  return { explicit, columns, body };
}

function chooseHeaders(
  declared: string[] | null,
  counts: number[],
  presets: ColumnPreset[],
): { headers: string[]; optionalTail: number; title: string } | null {
  if (declared && declared.length >= 2) return { headers: declared, optionalTail: 0, title: 'Table' };
  const modal = mode(counts);
  if (modal < 2) return null;
  const preset = presets.find((item) => {
    const tail = optionalNotes(item.columns);
    const data = item.columns.length - tail;
    return modal === data || modal === item.columns.length;
  });
  if (preset) return { headers: [...preset.columns], optionalTail: optionalNotes(preset.columns), title: preset.name };
  if (counts.length > 0 && counts.every((count) => count === modal)) {
    return {
      headers: Array.from({ length: modal }, (_, index) => `Column ${index + 1}`),
      optionalTail: 0,
      title: 'Table',
    };
  }
  return null;
}

function optionalNotes(columns: string[]): number {
  return /notes?$/i.test(columns[columns.length - 1] ?? '') ? 1 : 0;
}

function placeCell(
  raw: string,
  vocabulary: VocabularyEntry[],
  corrections: Array<{ heard: string; written: string }>,
): SpokenCell {
  const corrected = applyVocabularyCorrections(raw.trim(), vocabulary);
  for (const item of corrected.applied) {
    if (!corrections.some((existing) => existing.heard === item.heard && existing.written === item.written)) corrections.push(item);
  }
  const cleaned = cleanNotebookSentence(corrected.text).replace(/[.]+$/g, '').trim()
    .replace(/\bBp\b/g, 'bp')
    .replace(/\bKb\b/g, 'kb')
    .replace(/\bRpm\b/g, 'rpm');
  return { text: cleaned, uncertain: false };
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.?!])\s+|[;]+/g)
    .map((part) => part.trim().replace(/[.?!]+$/g, '').trim())
    .filter(Boolean);
}

function splitFields(sentence: string): string[] {
  return sentence.split(',').map((part) => part.trim()).filter(Boolean);
}

function cleanHeader(value: string): string {
  const trimmed = value.replace(/\s+/g, ' ').trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toLocaleUpperCase('en-US') + trimmed.slice(1);
}

function mode(values: number[]): number {
  const counts = new Map<number, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  let best = 0;
  let winner = 0;
  for (const [value, count] of counts) {
    if (count > best || (count === best && value > winner)) {
      best = count;
      winner = value;
    }
  }
  return winner;
}
