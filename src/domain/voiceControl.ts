import { parseBenchCommand, type BenchCommand } from './benchCommands';
import { applyVocabularyCorrections } from './vocabulary';
import { deleteUtterance } from './session';
import type { ElnBlock, ElnDeviation, ElnSectionId, SectionId, SessionRecord } from './types';

export interface DictationGate {
  /** When true, speech is kept only between start recording and stop recording. */
  requireStart: boolean;
  writing: boolean;
  chunks: string[];
}

export interface UtteranceDecision {
  gate: DictationGate;
  command: BenchCommand | null;
  /** Joined paragraph when a segment closes, or the utterance itself when the gate is off. */
  paragraph: string | null;
  /** The raw utterance must not be stored or logged. */
  discard: boolean;
}

export function openGate(requireStart: boolean): DictationGate {
  return { requireStart, writing: false, chunks: [] };
}

export function joinDictation(chunks: string[]): string {
  return chunks.map((chunk) => chunk.trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

export function receiveUtterance(gate: DictationGate, raw: string, commandsEnabled: boolean): UtteranceDecision {
  const command = commandsEnabled ? parseBenchCommand(raw) : null;
  if (!gate.requireStart) {
    if (command) return { gate, command, paragraph: null, discard: false };
    const text = raw.trim();
    return { gate, command: null, paragraph: text || null, discard: false };
  }
  if (command?.type === 'start-recording') {
    return { gate: { ...gate, writing: true, chunks: [] }, command, paragraph: null, discard: true };
  }
  if (command?.type === 'stop-recording') {
    const paragraph = joinDictation(gate.chunks);
    return {
      gate: { ...gate, writing: false, chunks: [] },
      command,
      paragraph: paragraph || null,
      discard: true,
    };
  }
  if (command || !gate.writing) {
    return { gate, command, paragraph: null, discard: true };
  }
  return { gate: { ...gate, chunks: [...gate.chunks, raw.trim()] }, command: null, paragraph: null, discard: true };
}

const LEADING_SECTION = /^(objectives?|aims?|goals?|materials?|protocols?|procedures?|methods?|observations?|results?|conclusions?|notes?)\b\s*[:.]?\s*/i;

export function commitSegment(
  record: SessionRecord,
  text: string,
  input: { benchStep: string | null; now: string; nextId: () => string; openSection?: ElnSectionId | null },
): SessionRecord {
  const corrected = applyVocabularyCorrections(text, []);
  const cleaned = corrected.text.replace(/\s+/g, ' ').trim();
  if (!cleaned || !record.eln || record.status === 'signed') return record;
  const lead = cleaned.match(LEADING_SECTION);
  const section = lead ? sectionFromKeyword(lead[1] ?? '') : input.openSection ?? record.eln.openSection ?? 'objective';
  const body = (lead ? cleaned.slice(lead[0].length) : cleaned).trim() || cleaned;
  const utteranceId = input.nextId();
  const now = input.now;
  const utterance = {
    id: utteranceId,
    sessionId: record.id,
    rawText: cleaned,
    authoredText: body,
    normalization: null,
    normalizationDecision: 'none' as const,
    section: legacySection(section),
    sectionSource: 'voice' as const,
    sectionConfirmed: true,
    autoSection: null,
    autoKeywords: [],
    startedAt: now,
    endedAt: now,
    confidence: null,
    audioUri: null,
    audioStartMs: null,
    audioEndMs: null,
    sourcePhotoId: null,
    transcriptionStatus: 'done' as const,
    createdBy: 'speech' as const,
    order: record.utterances.length,
  };
  const withUtterance = { ...record, utterances: [...record.utterances, utterance], updatedAt: now };
  if (!lead && input.benchStep) {
    const deviation: ElnDeviation = {
      id: input.nextId(),
      utteranceId,
      stepNumber: input.benchStep,
      parsedStepNumber: input.benchStep,
      text: body,
      rawText: cleaned,
      startedAt: now,
      endedAt: now,
      status: 'matched',
      materialItem: null,
    };
    return {
      ...withUtterance,
      eln: { ...record.eln, deviations: [...record.eln.deviations, deviation] },
    };
  }
  const block: ElnBlock = {
    id: input.nextId(),
    section,
    text: body,
    rawText: cleaned,
    utteranceId,
    startedAt: now,
    endedAt: now,
  };
  return {
    ...withUtterance,
    eln: {
      ...record.eln,
      openSection: section,
      blocks: [...record.eln.blocks, block],
    },
  };
}

export function scratchLastParagraph(record: SessionRecord, now: string): SessionRecord {
  const last = [...record.utterances].sort((a, b) => a.order - b.order).at(-1);
  if (!last) return record;
  return deleteUtterance(record, last.id, now);
}

export function undoSnapshot(stack: SessionRecord[]): { stack: SessionRecord[]; record: SessionRecord | null } {
  if (stack.length === 0) return { stack, record: null };
  const record = stack[stack.length - 1] ?? null;
  return { stack: stack.slice(0, -1), record };
}

function sectionFromKeyword(token: string): ElnSectionId {
  const folded = token.toLowerCase();
  if (folded.startsWith('material')) return 'materials';
  if (folded.startsWith('protocol') || folded.startsWith('procedure') || folded.startsWith('method')) return 'procedure';
  if (folded.startsWith('observation') || folded.startsWith('note')) return 'observations';
  if (folded.startsWith('result')) return 'results';
  if (folded.startsWith('conclusion')) return 'conclusion';
  return 'objective';
}

function legacySection(section: ElnSectionId): SectionId {
  if (section === 'materials') return 'material';
  if (section === 'observations') return 'observation';
  if (section === 'results') return 'result';
  if (section === 'procedure') return 'procedure';
  return 'note';
}
