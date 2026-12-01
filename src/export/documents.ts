import { SECTION_LABELS, SECTIONS } from '../domain/types';
import type { SessionRecord, StepModification } from '../domain/types';
import { formatDuration } from '../domain/duration';
import { canonicalStep } from '../domain/protocol';
import { assertSigned, ProtocolMissingError } from './gate';

export interface ExportOptions {
  includeAudio: boolean;
}

export type DocumentLineKind = 'title' | 'heading' | 'body' | 'modification' | 'meta' | 'blank';

export interface DocumentLine {
  kind: DocumentLineKind;
  text: string;
}

export function recordLines(record: SessionRecord): DocumentLine[] {
  assertSigned(record);
  const lines: DocumentLine[] = [{ kind: 'title', text: record.title }];
  if (record.signedBy) lines.push({ kind: 'meta', text: record.signedBy });
  if (record.signOffStatement) lines.push({ kind: 'meta', text: record.signOffStatement });
  lines.push({ kind: 'blank', text: '' });

  for (const section of SECTIONS) {
    const entries = record.utterances.filter((utterance) => utterance.section === section).sort((a, b) => a.order - b.order);
    if (entries.length === 0) continue;
    lines.push({ kind: 'heading', text: SECTION_LABELS[section] });
    for (const entry of entries) {
      if (entry.authoredText.trim()) lines.push({ kind: 'body', text: entry.authoredText });
    }
    lines.push({ kind: 'blank', text: '' });
  }

  if (record.timers.length > 0) {
    lines.push({ kind: 'heading', text: 'Timers' });
    for (const timer of record.timers) {
      lines.push({ kind: 'body', text: `${timer.label} (${formatDuration(timer.durationMs)}), ${timer.status}` });
    }
    lines.push({ kind: 'blank', text: '' });
  }

  if (record.photos.length > 0) {
    lines.push({ kind: 'heading', text: 'Photos' });
    for (const photo of record.photos) {
      if (photo.caption.trim()) lines.push({ kind: 'body', text: photo.caption });
      for (const suggestion of photo.suggestions.filter((item) => item.decision === 'accepted')) {
        lines.push({ kind: 'body', text: `${suggestion.kind === 'lot' ? 'Lot' : 'Catalog'} ${suggestion.value}` });
      }
    }
  }
  return lines;
}

export function auditLines(record: SessionRecord, options: ExportOptions): DocumentLine[] {
  assertSigned(record);
  const lines: DocumentLine[] = [
    { kind: 'title', text: `${record.title} — audit` },
    { kind: 'meta', text: `Record ${record.id}` },
    { kind: 'meta', text: `Started ${record.createdAt}` },
    { kind: 'meta', text: `Updated ${record.updatedAt}` },
    { kind: 'meta', text: `Signed by ${record.signedBy} at ${record.signedAt}` },
    { kind: 'meta', text: record.signOffStatement ?? '' },
  ];
  if (record.eln) {
    lines.push(
      { kind: 'heading', text: 'Lab notebook entry' },
      { kind: 'body', text: `Entry ${record.eln.entryId}` },
      { kind: 'body', text: `Template ${record.eln.templateName}` },
      { kind: 'body', text: `Protocol reference ${record.eln.protocolReference}` },
      { kind: 'body', text: `Recorded on ${record.eln.recordedOn}` },
    );
    for (const block of record.eln.blocks) {
      lines.push({ kind: 'body', text: `${block.startedAt}–${block.endedAt} ${block.section}. Source utterance ${block.utteranceId}. Heard: ${block.rawText}` });
    }
    for (const item of record.eln.deviations) {
      lines.push({ kind: 'body', text: `${item.startedAt}–${item.endedAt} deviation ${item.status}, parsed step ${item.parsedStepNumber ?? 'none'}, assigned step ${item.stepNumber ?? 'none'}. Source utterance ${item.utteranceId}. Heard: ${item.rawText}` });
    }
  }
  if (record.protocol) {
    lines.push(
      { kind: 'heading', text: 'Protocol' },
      { kind: 'body', text: `${record.protocol.title}` },
      { kind: 'body', text: `File ${record.protocol.fileName}` },
      { kind: 'body', text: `Protocol id ${record.protocol.protocolId}` },
    );
    for (const step of record.protocol.steps) {
      const edited = step.text !== step.sourceText || step.number !== step.sourceNumber;
      const added = step.sourceText === '' && step.sourceNumber === '';
      if (added) lines.push({ kind: 'body', text: `Step ${step.number} added during review: ${step.text}` });
      else if (edited) {
        lines.push({ kind: 'body', text: `Step ${step.number} edited. Parsed as ${step.sourceNumber}: ${step.sourceText}` });
      }
    }
  }
  lines.push({ kind: 'heading', text: 'Utterances' });
  for (const utterance of [...record.utterances].sort((a, b) => a.order - b.order)) {
    lines.push({ kind: 'meta', text: `${utterance.startedAt}–${utterance.endedAt}` });
    lines.push({
      kind: 'body',
      text: `Source utterance ${utterance.id}. Section ${utterance.section} via ${utterance.sectionSource}${utterance.sectionConfirmed ? ', confirmed' : ', unconfirmed'}. ${utterance.confidence === null ? 'Confidence not reported.' : `Confidence ${utterance.confidence.toFixed(2)}.`}`,
    });
    lines.push({ kind: 'body', text: `Heard: ${utterance.rawText}` });
    lines.push({ kind: 'body', text: `Authored: ${utterance.authoredText}` });
    if (utterance.normalization) {
      lines.push({
        kind: 'body',
        text: `Wording suggestion (${utterance.normalizationDecision}): ${utterance.normalization.text}`,
      });
    }
    if (options.includeAudio && utterance.audioUri) {
      lines.push({
        kind: 'body',
        text: `Audio audio/${utterance.id}.wav (${utterance.audioStartMs ?? 0}–${utterance.audioEndMs ?? 'end'} ms).`,
      });
    }
  }
  if (record.modifications.length > 0) {
    lines.push({ kind: 'heading', text: 'Step modifications' });
    for (const item of record.modifications) {
      lines.push({
        kind: 'body',
        text: `${item.startedAt}–${item.endedAt} ${modificationAudit(item)} Source utterance ${item.utteranceId}.`,
      });
      lines.push({ kind: 'body', text: `Heard: ${item.rawText}` });
      if (item.text !== (item.sourceText ?? item.text))       lines.push({ kind: 'body', text: `Edited note: ${item.text}` });
    }
  }
  if ((record.eln?.dataTables ?? []).length > 0) {
    lines.push({ kind: 'heading', text: 'Tables' });
    for (const table of record.eln?.dataTables ?? []) {
      lines.push({ kind: 'body', text: `${table.section} ${table.title}, ${table.rows.length} row${table.rows.length === 1 ? '' : 's'}${table.addendum ? ', addendum' : ''}.` });
    }
  }
  if ((record.attachments ?? []).length > 0) {
    lines.push({ kind: 'heading', text: 'Attachments' });
    for (const file of record.attachments ?? []) {
      lines.push({ kind: 'body', text: `${file.addedAt} ${file.name}, ${file.size} bytes, ${file.section ?? 'entry'}, sha256 ${file.sha256}${file.addendum ? ', addendum' : ''}.` });
    }
  }
  if (record.timers.length > 0) {
    lines.push({ kind: 'heading', text: 'Timers' });
    for (const timer of record.timers) {
      lines.push({
        kind: 'body',
        text: `${timer.label}, ${formatDuration(timer.durationMs)}, ${timer.status}, source ${timer.source}, started ${timer.startedAt}${timer.endedAt ? `, ended ${timer.endedAt}` : ''}${timer.commandId ? `, command ${timer.commandId}` : ''}.`,
      });
    }
  }
  if (record.photos.length > 0) {
    lines.push({ kind: 'heading', text: 'Photos' });
    for (const photo of record.photos) {
      lines.push({ kind: 'body', text: `${photo.capturedAt} ${photo.section ?? 'unassigned'} ${photo.caption || 'Untitled photo'}${photo.addendum ? ' addendum' : ''}${photo.contentHash ? ` sha256 ${photo.contentHash}` : ''} (${photo.id}).` });
      if (photo.ocrText) lines.push({ kind: 'body', text: `OCR ${photo.ocrEngine ?? 'unknown'}: ${photo.ocrText}` });
      for (const suggestion of photo.suggestions) {
        lines.push({ kind: 'body', text: `${suggestion.decision} ${suggestion.kind} ${suggestion.value}. Evidence: ${suggestion.evidence}` });
      }
    }
  }
  if (record.commands.length > 0) {
    lines.push({ kind: 'heading', text: 'Voice commands' });
    for (const command of record.commands) {
      lines.push({ kind: 'body', text: `${command.occurredAt} ${command.kind}: ${command.rawText}` });
    }
  }
  return lines;
}

export function protocolLines(record: SessionRecord): DocumentLine[] {
  assertSigned(record);
  if (!record.protocol) throw new ProtocolMissingError();
  const lines: DocumentLine[] = [{ kind: 'title', text: record.protocol.title }];
    if (record.protocol.intro.trim() && record.protocol.intro.trim() !== record.protocol.title.trim()) {
      lines.push({ kind: 'body', text: record.protocol.intro });
    }
  lines.push({ kind: 'blank', text: '' });
  for (const step of [...record.protocol.steps].sort((a, b) => a.order - b.order)) {
    lines.push({ kind: 'heading', text: step.number });
    if (step.text.trim()) lines.push({ kind: 'body', text: step.text });
    for (const item of modificationsForStep(record, step.number)) {
      lines.push({ kind: 'modification', text: `Modification: ${item.text}` });
    }
    lines.push({ kind: 'blank', text: '' });
  }
  return lines;
}

export function modificationsForStep(record: SessionRecord, stepNumber: string): StepModification[] {
  const key = canonicalStep(stepNumber);
  return record.modifications.filter((item) => item.stepNumber && canonicalStep(item.stepNumber) === key && item.status !== 'unmatched');
}

function modificationAudit(item: StepModification): string {
  const parsed = item.parsedStepNumber ? `parsed step ${item.parsedStepNumber}` : 'no step parsed';
  const assigned = item.stepNumber ? `assigned to step ${item.stepNumber}` : 'unmatched';
  return `${item.status}, ${parsed}, ${assigned}. Note: ${item.text}.`;
}

export function linesToMarkdown(lines: DocumentLine[]): string {
  const out: string[] = [];
  for (const line of lines) {
    if (line.kind === 'blank') {
      out.push('');
      continue;
    }
    if (line.kind === 'title') {
      out.push(`# ${line.text}`, '');
      continue;
    }
    if (line.kind === 'heading') {
      out.push(`## ${line.text}`, '');
      continue;
    }
    if (line.kind === 'modification') {
      out.push(`> ${line.text}`, '');
      continue;
    }
    out.push(line.text, '');
  }
  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}
