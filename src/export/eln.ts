import { ELN_ROLES, SECTION_LABELS, SECTIONS } from '../domain/types';
import type { SessionRecord } from '../domain/types';
import { formatDuration } from '../domain/duration';
import { modificationsForStep, type ExportOptions } from './documents';
import { assertSigned, ProtocolMissingError } from './gate';

export type { ExportOptions };

export interface RecordDocument {
  schema: 'core-capture.record.v1';
  schemaVersion: '1.0.0';
  generator: 'Core Capture';
  title: string;
  author: string;
  statement: string | null;
  sections: Array<{ id: string; elnRole: string; title: string; text: string[] }>;
  photos: Array<{ caption: string; labels: Array<{ kind: string; value: string }> }>;
  timers: Array<{ label: string; duration: string; status: string }>;
}

export interface AuditDocument {
  schema: 'core-capture.audit.v1';
  schemaVersion: '1.0.0';
  generator: 'Core Capture';
  experiment: {
    id: string;
    title: string;
    startedAt: string;
    updatedAt: string;
    signedBy: string;
    signedAt: string;
    statement: string | null;
  };
  protocol: {
    id: string;
    title: string;
    fileName: string;
    steps: Array<{ number: string; text: string; sourceNumber: string; sourceText: string }>;
  } | null;
  utterances: Array<{
    id: string;
    rawText: string;
    authoredText: string;
    section: string;
    sectionSource: string;
    sectionConfirmed: boolean;
    confidence: number | null;
    startedAt: string;
    endedAt: string;
    normalizationDecision: string;
    suggestedText: string | null;
    audio: { fileName: string; startMs: number | null; endMs: number | null } | null;
  }>;
  modifications: Array<{
    id: string;
    utteranceId: string;
    stepNumber: string | null;
    parsedStepNumber: string | null;
    status: string;
    text: string;
    sourceText: string;
    rawText: string;
    startedAt: string;
    endedAt: string;
  }>;
  photos: Array<{
    id: string;
    capturedAt: string;
    caption: string;
    ocrText: string | null;
    ocrEngine: string | null;
    suggestions: Array<{ kind: string; value: string; evidence: string; decision: string }>;
  }>;
  timers: Array<{
    id: string;
    label: string;
    durationMs: number;
    startedAt: string;
    endedAt: string | null;
    status: string;
    source: string;
    commandId: string | null;
  }>;
  commands: Array<{ id: string; rawText: string; kind: string; occurredAt: string }>;
}

export interface ProtocolDocument {
  schema: 'core-capture.protocol.v1';
  schemaVersion: '1.0.0';
  generator: 'Core Capture';
  title: string;
  intro: string;
  steps: Array<{ number: string; text: string; modifications: string[] }>;
}

export function toRecordDocument(record: SessionRecord): RecordDocument {
  assertSigned(record);
  return {
    schema: 'core-capture.record.v1',
    schemaVersion: '1.0.0',
    generator: 'Core Capture',
    title: record.title,
    author: record.signedBy ?? '',
    statement: record.signOffStatement,
    sections: SECTIONS.flatMap((section) => {
      const text = record.utterances
        .filter((utterance) => utterance.section === section)
        .sort((a, b) => a.order - b.order)
        .map((utterance) => utterance.authoredText)
        .filter((value) => value.trim().length > 0);
      if (text.length === 0) return [];
      return [{ id: section, elnRole: ELN_ROLES[section], title: SECTION_LABELS[section], text }];
    }),
    photos: record.photos.map((photo) => ({
      caption: photo.caption,
      labels: photo.suggestions
        .filter((suggestion) => suggestion.decision === 'accepted')
        .map((suggestion) => ({ kind: suggestion.kind, value: suggestion.value })),
    })),
    timers: record.timers.map((timer) => ({
      label: timer.label,
      duration: formatDuration(timer.durationMs),
      status: timer.status,
    })),
  };
}

export function toAuditDocument(record: SessionRecord, options: ExportOptions): AuditDocument {
  assertSigned(record);
  return {
    schema: 'core-capture.audit.v1',
    schemaVersion: '1.0.0',
    generator: 'Core Capture',
    experiment: {
      id: record.id,
      title: record.title,
      startedAt: record.createdAt,
      updatedAt: record.updatedAt,
      signedBy: record.signedBy ?? '',
      signedAt: record.signedAt ?? '',
      statement: record.signOffStatement,
    },
    protocol: record.protocol
      ? {
          id: record.protocol.protocolId,
          title: record.protocol.title,
          fileName: record.protocol.fileName,
          steps: record.protocol.steps.map((step) => ({
            number: step.number,
            text: step.text,
            sourceNumber: step.sourceNumber,
            sourceText: step.sourceText,
          })),
        }
      : null,
    utterances: [...record.utterances].sort((a, b) => a.order - b.order).map((utterance) => ({
      id: utterance.id,
      rawText: utterance.rawText,
      authoredText: utterance.authoredText,
      section: utterance.section,
      sectionSource: utterance.sectionSource,
      sectionConfirmed: utterance.sectionConfirmed,
      confidence: utterance.confidence,
      startedAt: utterance.startedAt,
      endedAt: utterance.endedAt,
      normalizationDecision: utterance.normalizationDecision,
      suggestedText: utterance.normalization?.text ?? null,
      audio: options.includeAudio && utterance.audioUri
        ? { fileName: `audio/${utterance.id}.wav`, startMs: utterance.audioStartMs, endMs: utterance.audioEndMs }
        : null,
    })),
    modifications: record.modifications.map((item) => ({
      id: item.id,
      utteranceId: item.utteranceId,
      stepNumber: item.stepNumber,
      parsedStepNumber: item.parsedStepNumber,
      status: item.status,
      text: item.text,
      sourceText: item.sourceText,
      rawText: item.rawText,
      startedAt: item.startedAt,
      endedAt: item.endedAt,
    })),
    photos: record.photos.map((photo) => ({
      id: photo.id,
      capturedAt: photo.capturedAt,
      caption: photo.caption,
      ocrText: photo.ocrText,
      ocrEngine: photo.ocrEngine,
      suggestions: photo.suggestions.map((suggestion) => ({
        kind: suggestion.kind,
        value: suggestion.value,
        evidence: suggestion.evidence,
        decision: suggestion.decision,
      })),
    })),
    timers: record.timers.map((timer) => ({
      id: timer.id,
      label: timer.label,
      durationMs: timer.durationMs,
      startedAt: timer.startedAt,
      endedAt: timer.endedAt,
      status: timer.status,
      source: timer.source,
      commandId: timer.commandId,
    })),
    commands: record.commands.map((command) => ({
      id: command.id,
      rawText: command.rawText,
      kind: command.kind,
      occurredAt: command.occurredAt,
    })),
  };
}

export function toProtocolDocument(record: SessionRecord): ProtocolDocument {
  assertSigned(record);
  if (!record.protocol) throw new ProtocolMissingError();
  return {
    schema: 'core-capture.protocol.v1',
    schemaVersion: '1.0.0',
    generator: 'Core Capture',
    title: record.protocol.title,
    intro: record.protocol.intro,
    steps: [...record.protocol.steps]
      .sort((a, b) => a.order - b.order)
      .map((step) => ({
        number: step.number,
        text: step.text,
        modifications: modificationsForStep(record, step.number).map((item) => item.text),
      })),
  };
}

export function renderElnJson(record: SessionRecord, _options: ExportOptions): string {
  return `${JSON.stringify(toRecordDocument(record), null, 2)}\n`;
}

export function renderAuditJson(record: SessionRecord, options: ExportOptions): string {
  return `${JSON.stringify(toAuditDocument(record, options), null, 2)}\n`;
}

export function renderProtocolJson(record: SessionRecord): string {
  return `${JSON.stringify(toProtocolDocument(record), null, 2)}\n`;
}
