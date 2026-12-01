import { parseBenchCommand, type BenchCommand } from './benchCommands';
import type { IdSource } from './ids';
import { applyTranscript, buildUtterance, type TranscriptInput } from './interpret';
import { addAddendum, addCommand, addDataTable, addTimer, addUtterance } from './session';
import { parseSpokenTable } from './spokenTable';
import type { CommandKind, ElnSectionId, SessionRecord, SpokenTable } from './types';
import { applyVocabularyCorrections } from './vocabulary';

export interface HeardResult {
  record: SessionRecord;
  command: BenchCommand | null;
  chip: string | null;
  correctedText: string;
}

export function interpretHeard(
  record: SessionRecord,
  input: TranscriptInput,
  ids: IdSource,
  options: { commandsEnabled: boolean; benchStep: string | null; paused?: boolean; captionOnly?: boolean },
): HeardResult {
  const command = options.commandsEnabled ? parseBenchCommand(input.rawText) : null;
  if (command) {
    return { record: logCommand(record, input, command, ids), command, chip: chipFor(command), correctedText: '' };
  }
  const corrected = applyVocabularyCorrections(input.rawText, input.vocabulary);
  if (options.paused || options.captionOnly) {
    return { record, command: null, chip: null, correctedText: corrected.text };
  }
  const table = record.eln
    ? parseSpokenTable(corrected.text, {
      presets: record.eln.columnPresets ?? [],
      section: record.eln.openSection ?? 'results',
      vocabulary: input.vocabulary,
      nextId: () => ids.next(),
    })
    : null;
  if (table && !options.benchStep) {
    let next = storeTable(record, table.table, input, ids);
    if (table.leftover) {
      next = applyTranscript(next, { ...input, rawText: table.leftover }, ids).record;
    }
    return { record: next, command: null, chip: 'Table', correctedText: corrected.text };
  }
  const mentionsStep = /\bsteps?\b/i.test(corrected.text);
  const rawText = options.benchStep && !mentionsStep
    ? `In step ${options.benchStep}, ${corrected.text}`
    : corrected.text;
  const applied = applyTranscript(record, { ...input, rawText }, ids);
  let next = applied.record;
  const utterance = next.utterances[next.utterances.length - 1];
  if (utterance) {
    next = {
      ...next,
      utterances: next.utterances.map((item) => (item.id === utterance.id ? { ...item, rawText: input.rawText } : item)),
    };
    if (corrected.applied.length && next.eln) {
      next = {
        ...next,
        eln: {
          ...next.eln,
          blocks: next.eln.blocks.map((block) => (block.utteranceId === utterance.id ? { ...block, corrections: corrected.applied } : block)),
          deviations: next.eln.deviations.map((item) => (
            item.utteranceId === utterance.id ? { ...item, rawText: input.rawText, corrections: corrected.applied } : item
          )),
        },
      };
    }
  }
  return { record: next, command: null, chip: null, correctedText: corrected.text };
}

function storeTable(record: SessionRecord, table: SpokenTable, input: TranscriptInput, ids: IdSource): SessionRecord {
  if (record.status === 'signed') {
    const added = addDataTable(record, { ...table, addendum: true }, input.endedAt);
    return addAddendum(added, {
      id: ids.next(),
      text: `Table added to ${table.section}: ${table.title}.`,
      author: record.signedBy || 'Author',
      now: input.endedAt,
      timeZone: record.signedTimeZone || 'UTC',
    });
  }
  const utterance = buildUtterance(record, input, null, ids.next());
  return addDataTable(addUtterance(record, { ...utterance, rawText: input.rawText }, input.endedAt), table, input.endedAt);
}

function logCommand(record: SessionRecord, input: TranscriptInput, command: BenchCommand, ids: IdSource): SessionRecord {
  const occurredAt = input.endedAt;
  const kind = commandKind(command);
  const commandId = ids.next();
  const withCommand = addCommand(record, {
    id: commandId,
    sessionId: record.id,
    rawText: input.rawText,
    kind,
    payload: command.type === 'start-timer'
      ? { minutes: command.minutes, label: command.label }
      : command.type === 'go-section'
        ? { section: command.section }
        : {},
    occurredAt,
  }, occurredAt);
  if (command.type !== 'start-timer') return withCommand;
  return addTimer(withCommand, {
    id: ids.next(),
    sessionId: record.id,
    label: command.label,
    durationMs: command.minutes * 60_000,
    startedAt: occurredAt,
    endedAt: null,
    status: 'running',
    source: 'voice',
    commandId,
    notificationId: null,
  }, occurredAt);
}

function commandKind(command: BenchCommand): CommandKind {
  if (command.type === 'go-section') return 'go-section';
  if (command.type === 'start-timer') return 'start-timer';
  return command.type;
}

function chipFor(command: BenchCommand): string {
  if (command.type === 'next-step') return 'Next step';
  if (command.type === 'previous-step') return 'Previous step';
  if (command.type === 'go-section') return `Go to ${label(command.section)}`;
  if (command.type === 'pause') return 'Paused';
  if (command.type === 'resume') return 'Resumed';
  if (command.type === 'stop-recording') return 'Stopped';
  return `Timer ${command.label}`;
}

function label(section: ElnSectionId): string {
  if (section === 'objective') return 'Objective';
  if (section === 'materials') return 'Materials';
  if (section === 'procedure') return 'Procedure';
  if (section === 'observations') return 'Observations';
  if (section === 'results') return 'Results';
  return 'Conclusion';
}
