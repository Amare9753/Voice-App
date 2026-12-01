import { routeElnTranscript } from './eln';
import { PCR_GEL_PRESET } from './spokenTable';
import { PCR_TEMPLATE_ID } from './pcrTemplate';
import { canonicalStep, findStep, snapshotFromProtocol } from './protocol';
import type {
  Attachment,
  CommandLog,
  ElnBlock,
  ElnDeviation,
  ElnEntry,
  OcrSuggestion,
  Photo,
  Protocol,
  ProtocolStep,
  ProtocolTemplate,
  SectionId,
  SectionLockSource,
  SessionRecord,
  SpokenTable,
  StepModification,
  TimerEvent,
  Utterance,
} from './types';
import { ENTRY_MEANING_STATEMENT, SIGN_OFF_STATEMENT, type EntryAddendum } from './types';

export class SignedRecordError extends Error {
  constructor() {
    super('This record is signed. Reopen it before changing it.');
  }
}

export class SignOffError extends Error {
  constructor(message: string) {
    super(message);
  }
}

export function createEmptySession(input: { id: string; title: string; now: string }): SessionRecord {
  const title = input.title.trim() || 'Untitled experiment';
  return {
    id: input.id,
    title,
    createdAt: input.now,
    updatedAt: input.now,
    status: 'draft',
    signedAt: null,
    signedBy: null,
    signedTimeZone: null,
    signOffStatement: null,
    contentHash: null,
    addenda: [],
    activeSection: null,
    sectionLockSource: null,
    recordingMode: 'push-to-talk',
    utterances: [],
    photos: [],
    attachments: [],
    timers: [],
    commands: [],
    protocol: null,
    modifications: [],
    eln: null,
  };
}

export function touch(record: SessionRecord, now: string): SessionRecord {
  return { ...record, updatedAt: now };
}

function ensureDraft(record: SessionRecord): void {
  if (record.status === 'signed') throw new SignedRecordError();
}

export function renameSession(record: SessionRecord, title: string, now: string): SessionRecord {
  ensureDraft(record);
  return touch({ ...record, title: title.trim() || record.title }, now);
}

export function setRecordingMode(record: SessionRecord, mode: SessionRecord['recordingMode'], now: string): SessionRecord {
  ensureDraft(record);
  return touch({ ...record, recordingMode: mode }, now);
}

export function setSectionLock(
  record: SessionRecord,
  section: SectionId | null,
  source: SectionLockSource | null,
  now: string,
): SessionRecord {
  ensureDraft(record);
  return touch(
    {
      ...record,
      activeSection: section,
      sectionLockSource: section === null ? null : source,
    },
    now,
  );
}

export function startElnEntry(record: SessionRecord, template: ProtocolTemplate, input: { entryId: string; project?: string; now: string }): SessionRecord {
  ensureDraft(record);
  const entry: ElnEntry = {
    entryId: input.entryId,
    project: input.project?.trim() ?? '',
    recordedOn: input.now.slice(0, 10),
    protocolReference: template.protocolReference,
    templateId: template.id,
    templateName: template.name,
    builtin: template.builtin,
    openSection: null,
    preamble: template.preamble,
    materials: template.materials.map((group) => ({ heading: group.heading, items: [...group.items] })),
    steps: template.steps.map((step) => ({ ...step })),
    table: template.table ? { title: template.table.title, headers: [...template.table.headers], rows: template.table.rows.map((row) => [...row]) } : null,
    footnotes: [...template.footnotes],
    blocks: [],
    deviations: [],
    dataTables: [],
    columnPresets: template.columnPresets ?? (template.id === PCR_TEMPLATE_ID ? [PCR_GEL_PRESET] : []),
    attachments: [],
  };
  return touch({ ...record, title: record.title === 'Bench note' || record.title === 'Untitled experiment' ? template.name : record.title, eln: entry }, input.now);
}

export function updateElnHeader(record: SessionRecord, patch: Partial<Pick<ElnEntry, 'entryId' | 'project' | 'recordedOn' | 'protocolReference'>>, now: string): SessionRecord {
  ensureDraft(record);
  if (!record.eln) return record;
  return touch({ ...record, eln: { ...record.eln, ...patch } }, now);
}

export function editElnBlock(record: SessionRecord, blockId: string, patch: Partial<Pick<ElnBlock, 'section' | 'text'>>, now: string): SessionRecord {
  ensureDraft(record);
  if (!record.eln) return record;
  return touch({
    ...record,
    eln: {
      ...record.eln,
      blocks: record.eln.blocks.map((block) => (block.id === blockId ? { ...block, ...patch } : block)),
    },
  }, now);
}

export function moveElnSentence(
  record: SessionRecord,
  id: string,
  target: { section: ElnBlock['section'] } | { stepNumber: string | null },
  now: string,
): SessionRecord {
  ensureDraft(record);
  if (!record.eln) return record;
  const block = record.eln.blocks.find((item) => item.id === id);
  const deviation = record.eln.deviations.find((item) => item.id === id);
  const source = block ?? deviation;
  if (!source) return record;
  const blocks = record.eln.blocks.filter((item) => item.id !== id);
  const deviations = record.eln.deviations.filter((item) => item.id !== id);
  if ('stepNumber' in target) {
    const match = target.stepNumber ? findStep(record.eln.steps, target.stepNumber) : undefined;
    deviations.push({
      id,
      utteranceId: source.utteranceId,
      stepNumber: match ? match.number : null,
      parsedStepNumber: deviation?.parsedStepNumber ?? target.stepNumber,
      text: source.text,
      rawText: source.rawText,
      startedAt: source.startedAt,
      endedAt: source.endedAt,
      status: match ? 'reassigned' : 'unmatched',
      materialItem: null,
    });
  } else {
    blocks.push({
      id,
      section: target.section,
      text: source.text,
      rawText: source.rawText,
      utteranceId: source.utteranceId,
      startedAt: source.startedAt,
      endedAt: source.endedAt,
    });
  }
  return touch({ ...record, eln: { ...record.eln, blocks, deviations } }, now);
}

export function editElnDeviation(record: SessionRecord, deviationId: string, text: string, now: string): SessionRecord {
  ensureDraft(record);
  if (!record.eln) return record;
  return touch({
    ...record,
    eln: {
      ...record.eln,
      deviations: record.eln.deviations.map((item) => (item.id === deviationId ? { ...item, text } : item)),
    },
  }, now);
}

export function assignElnDeviation(record: SessionRecord, deviationId: string, stepNumber: string | null, now: string): SessionRecord {
  ensureDraft(record);
  if (!record.eln) return record;
  return touch({
    ...record,
    eln: {
      ...record.eln,
      deviations: record.eln.deviations.map((item) => (item.id === deviationId ? reassignDeviation(item, stepNumber, record.eln?.steps ?? []) : item)),
    },
  }, now);
}

function reassignDeviation(item: ElnDeviation, stepNumber: string | null, steps: ProtocolStep[]): ElnDeviation {
  if (!stepNumber) return { ...item, stepNumber: null, status: 'unmatched' };
  const match = findStep(steps, stepNumber);
  if (!match) return { ...item, stepNumber: null, status: 'unmatched' };
  const parsed = item.parsedStepNumber ? canonicalStep(item.parsedStepNumber) : null;
  return {
    ...item,
    stepNumber: match.number,
    status: parsed === canonicalStep(match.number) ? 'matched' : 'reassigned',
  };
}

export function applyElnTranscript(record: SessionRecord, input: {
  rawText: string;
  utteranceId: string;
  startedAt: string;
  endedAt: string;
  nextId: () => string;
}, now: string): SessionRecord {
  if (!record.eln) return record;
  const routed = routeElnTranscript({
    transcript: input.rawText,
    openSection: record.eln.openSection,
    steps: record.eln.steps,
    utteranceId: input.utteranceId,
    startedAt: input.startedAt,
    endedAt: input.endedAt,
    nextId: input.nextId,
  });
  return touch({
    ...record,
    eln: {
      ...record.eln,
      openSection: routed.openSection,
      blocks: [...record.eln.blocks, ...routed.blocks],
      deviations: [...record.eln.deviations, ...routed.deviations],
    },
  }, now);
}

export function attachProtocol(record: SessionRecord, protocol: Protocol, now: string): SessionRecord {
  ensureDraft(record);
  return touch({ ...record, protocol: snapshotFromProtocol(protocol), modifications: [] }, now);
}

export function updateProtocolSteps(record: SessionRecord, steps: ProtocolStep[], now: string): SessionRecord {
  ensureDraft(record);
  if (!record.protocol) return record;
  return touch({ ...record, protocol: { ...record.protocol, steps } }, now);
}

export function editModification(record: SessionRecord, modificationId: string, text: string, now: string): SessionRecord {
  ensureDraft(record);
  return touch({
    ...record,
    modifications: record.modifications.map((item) => (item.id === modificationId ? { ...item, text } : item)),
  }, now);
}

export function assignModification(record: SessionRecord, modificationId: string, stepNumber: string | null, now: string): SessionRecord {
  ensureDraft(record);
  return touch({
    ...record,
    modifications: record.modifications.map((item) => (item.id === modificationId ? reassign(item, stepNumber, record.protocol?.steps ?? []) : item)),
  }, now);
}

function reassign(item: StepModification, stepNumber: string | null, steps: ProtocolStep[]): StepModification {
  if (!stepNumber) return { ...item, stepNumber: null, status: 'unmatched' };
  const match = findStep(steps, stepNumber);
  if (!match) return { ...item, stepNumber: null, status: 'unmatched' };
  const parsed = item.parsedStepNumber ? canonicalStep(item.parsedStepNumber) : null;
  return {
    ...item,
    stepNumber: match.number,
    status: parsed === canonicalStep(match.number) ? 'matched' : 'reassigned',
  };
}

export function addUtterance(record: SessionRecord, utterance: Utterance, now: string): SessionRecord {
  ensureDraft(record);
  return touch({ ...record, utterances: [...record.utterances, utterance] }, now);
}

export function addCommand(record: SessionRecord, command: CommandLog, now: string): SessionRecord {
  ensureDraft(record);
  return touch({ ...record, commands: [...record.commands, command] }, now);
}

export function acceptNormalization(record: SessionRecord, utteranceId: string, now: string): SessionRecord {
  ensureDraft(record);
  return mapUtterance(record, utteranceId, now, (utterance) => {
    if (!utterance.normalization) return utterance;
    return {
      ...utterance,
      authoredText: utterance.normalization.text,
      normalizationDecision: 'accepted',
    };
  });
}

export function rejectNormalization(record: SessionRecord, utteranceId: string, now: string): SessionRecord {
  ensureDraft(record);
  return mapUtterance(record, utteranceId, now, (utterance) => ({
    ...utterance,
    authoredText: utterance.rawText,
    normalizationDecision: utterance.normalization ? 'rejected' : 'none',
  }));
}

export function editUtteranceText(record: SessionRecord, utteranceId: string, text: string, now: string): SessionRecord {
  ensureDraft(record);
  return mapUtterance(record, utteranceId, now, (utterance) => ({
    ...utterance,
    authoredText: text,
    normalizationDecision:
      utterance.normalization && text === utterance.normalization.text
        ? 'accepted'
        : utterance.normalization && text !== utterance.rawText
          ? 'edited'
          : utterance.normalization
            ? utterance.normalizationDecision === 'accepted'
              ? 'edited'
              : 'rejected'
            : 'none',
    transcriptionStatus: text.trim() ? utterance.transcriptionStatus : utterance.transcriptionStatus,
  }));
}

export function retagUtterance(
  record: SessionRecord,
  utteranceId: string,
  section: SectionId,
  now: string,
): SessionRecord {
  ensureDraft(record);
  return mapUtterance(record, utteranceId, now, (utterance) => ({
    ...utterance,
    section,
    sectionSource: 'user',
    sectionConfirmed: true,
  }));
}

export function confirmSection(record: SessionRecord, utteranceId: string, now: string): SessionRecord {
  ensureDraft(record);
  return mapUtterance(record, utteranceId, now, (utterance) => ({
    ...utterance,
    sectionConfirmed: true,
    sectionSource: utterance.sectionSource === 'auto' ? 'user' : utterance.sectionSource,
  }));
}

export function moveUtterance(
  record: SessionRecord,
  utteranceId: string,
  direction: -1 | 1,
  scope: 'section' | 'all',
  now: string,
): SessionRecord {
  ensureDraft(record);
  const ordered = [...record.utterances].sort((a, b) => a.order - b.order);
  const index = ordered.findIndex((utterance) => utterance.id === utteranceId);
  if (index < 0) return record;
  const current = ordered[index];
  const candidates = ordered
    .map((utterance, utteranceIndex) => ({ utterance, utteranceIndex }))
    .filter((item) => scope === 'all' || item.utterance.section === current.section);
  const localIndex = candidates.findIndex((item) => item.utterance.id === utteranceId);
  const neighbor = candidates[localIndex + direction];
  if (!neighbor) return record;
  const swapped = ordered.map((utterance) => {
    if (utterance.id === current.id) return { ...utterance, order: neighbor.utterance.order };
    if (utterance.id === neighbor.utterance.id) return { ...utterance, order: current.order };
    return utterance;
  });
  return touch({ ...record, utterances: swapped.sort((a, b) => a.order - b.order) }, now);
}

export function deleteUtterance(record: SessionRecord, utteranceId: string, now: string): SessionRecord {
  ensureDraft(record);
  const utterances = record.utterances
    .filter((utterance) => utterance.id !== utteranceId)
    .sort((a, b) => a.order - b.order)
    .map((utterance, index) => ({ ...utterance, order: index }));
  const modifications = record.modifications.filter((item) => item.utteranceId !== utteranceId);
  const eln = record.eln
    ? {
        ...record.eln,
        blocks: record.eln.blocks.filter((item) => item.utteranceId !== utteranceId),
        deviations: record.eln.deviations.filter((item) => item.utteranceId !== utteranceId),
      }
    : null;
  return touch({ ...record, utterances, modifications, eln }, now);
}

export function addPhoto(record: SessionRecord, photo: Photo, now: string): SessionRecord {
  ensureDraft(record);
  return touch({ ...record, photos: [...record.photos, photo] }, now);
}

export function addDataTable(record: SessionRecord, table: SpokenTable, now: string): SessionRecord {
  if (!record.eln) return record;
  const tables = [...(record.eln.dataTables ?? []), table];
  if (record.status === 'signed' || table.addendum) {
    const next = {
      ...record,
      eln: { ...record.eln, dataTables: tables },
      updatedAt: now,
    };
    return next;
  }
  ensureDraft(record);
  return touch({ ...record, eln: { ...record.eln, dataTables: tables } }, now);
}

export function editSpokenCell(
  record: SessionRecord,
  tableId: string,
  rowId: string,
  index: number,
  text: string,
  now: string,
): SessionRecord {
  ensureDraft(record);
  return mapTable(record, tableId, now, (table) => ({
    ...table,
    rows: table.rows.map((row) => {
      if (row.id !== rowId) return row;
      const cells = row.cells.map((cell, cellIndex) => (cellIndex === index ? { text, uncertain: false } : cell));
      return { ...row, cells };
    }),
  }));
}

export function addSpokenRow(record: SessionRecord, tableId: string, rowId: string, now: string): SessionRecord {
  ensureDraft(record);
  return mapTable(record, tableId, now, (table) => ({
    ...table,
    rows: [...table.rows, { id: rowId, cells: table.headers.map(() => ({ text: '', uncertain: false })) }],
  }));
}

export function deleteSpokenRow(record: SessionRecord, tableId: string, rowId: string, now: string): SessionRecord {
  ensureDraft(record);
  return mapTable(record, tableId, now, (table) => ({
    ...table,
    rows: table.rows.filter((row) => row.id !== rowId),
  }));
}

export function addAttachment(record: SessionRecord, attachment: Attachment, now: string): SessionRecord {
  const attachments = [...(record.attachments ?? []), attachment];
  const eln = record.eln ? { ...record.eln, attachments } : record.eln;
  if (record.status === 'signed' || attachment.addendum) {
    return { ...record, attachments, eln, updatedAt: now };
  }
  ensureDraft(record);
  return touch({ ...record, attachments, eln }, now);
}

function mapTable(record: SessionRecord, tableId: string, now: string, update: (table: SpokenTable) => SpokenTable): SessionRecord {
  if (!record.eln) return record;
  return touch({
    ...record,
    eln: {
      ...record.eln,
      dataTables: (record.eln.dataTables ?? []).map((table) => (table.id === tableId && !table.addendum ? update(table) : table)),
    },
  }, now);
}

export function attachOcr(
  record: SessionRecord,
  photoId: string,
  input: { text: string; engine: string; suggestions: OcrSuggestion[] },
  now: string,
): SessionRecord {
  ensureDraft(record);
  return touch(
    {
      ...record,
      photos: record.photos.map((photo) =>
        photo.id === photoId
          ? { ...photo, ocrText: input.text, ocrEngine: input.engine, suggestions: input.suggestions }
          : photo,
      ),
    },
    now,
  );
}

export function decideOcrSuggestion(
  record: SessionRecord,
  photoId: string,
  suggestionId: string,
  decision: 'accepted' | 'rejected',
  now: string,
): SessionRecord {
  ensureDraft(record);
  return touch(
    {
      ...record,
      photos: record.photos.map((photo) =>
        photo.id === photoId
          ? {
              ...photo,
              suggestions: photo.suggestions.map((suggestion) =>
                suggestion.id === suggestionId ? { ...suggestion, decision } : suggestion,
              ),
            }
          : photo,
      ),
    },
    now,
  );
}

export function editPhotoCaption(record: SessionRecord, photoId: string, caption: string, now: string): SessionRecord {
  ensureDraft(record);
  return touch(
    {
      ...record,
      photos: record.photos.map((photo) => (photo.id === photoId ? { ...photo, caption } : photo)),
    },
    now,
  );
}

export function addTimer(record: SessionRecord, timer: TimerEvent, now: string): SessionRecord {
  ensureDraft(record);
  return touch({ ...record, timers: [...record.timers, timer] }, now);
}

export function settleLatestTimer(
  record: SessionRecord,
  status: 'completed' | 'cancelled',
  now: string,
): SessionRecord {
  ensureDraft(record);
  const running = [...record.timers].reverse().find((timer) => timer.status === 'running');
  if (!running) return record;
  return touch(
    {
      ...record,
      timers: record.timers.map((timer) =>
        timer.id === running.id ? { ...timer, status, endedAt: now } : timer,
      ),
    },
    now,
  );
}

export function reconcileTimers(record: SessionRecord, now: string): SessionRecord {
  const nowMs = Date.parse(now);
  let changed = false;
  const timers = record.timers.map((timer) => {
    if (timer.status !== 'running') return timer;
    const started = Date.parse(timer.startedAt);
    if (!Number.isFinite(started) || !Number.isFinite(nowMs)) return timer;
    if (started + timer.durationMs > nowMs) return timer;
    changed = true;
    return {
      ...timer,
      status: 'completed' as const,
      endedAt: new Date(started + timer.durationMs).toISOString(),
    };
  });
  if (!changed) return record;
  return { ...record, timers, updatedAt: record.status === 'signed' ? record.updatedAt : now };
}

export function signOff(
  record: SessionRecord,
  input: { name: string; now: string; statement?: string; timeZone?: string },
): SessionRecord {
  if (record.status === 'signed') return record;
  const name = input.name.trim();
  if (!name) throw new SignOffError('Enter your name to sign the record.');
  const blockers = signOffBlockers(record);
  if (blockers.length > 0) throw new SignOffError(blockers[0]);
  const signedTimeZone = input.timeZone?.trim() || 'UTC';
  const next: SessionRecord = {
    ...record,
    status: 'signed',
    signedAt: input.now,
    signedBy: name,
    signedTimeZone,
    signOffStatement: input.statement?.trim() || SIGN_OFF_STATEMENT,
    contentHash: null,
    addenda: [],
    updatedAt: input.now,
  };
  return syncIntegrity(next);
}

export function addAddendum(
  record: SessionRecord,
  input: { id: string; text: string; author: string; now: string; timeZone?: string },
): SessionRecord {
  if (record.status !== 'signed') throw new SignOffError('Sign the entry before adding an addendum.');
  const text = input.text.trim();
  if (!text) throw new SignOffError('Write the addendum before signing it.');
  const author = input.author.trim();
  if (!author) throw new SignOffError('Enter your name to sign the addendum.');
  const addendum: EntryAddendum = {
    id: input.id,
    text,
    author,
    signedAt: input.now,
    timeZone: input.timeZone?.trim() || record.signedTimeZone || 'UTC',
    statement: ENTRY_MEANING_STATEMENT,
  };
  return syncIntegrity({
    ...record,
    addenda: [...(record.addenda ?? []), addendum],
    updatedAt: input.now,
  });
}

function syncIntegrity(record: SessionRecord): SessionRecord {
  if (!record.eln) return record;
  return {
    ...record,
    eln: {
      ...record.eln,
      contentHash: record.contentHash,
      signedTimeZone: record.signedTimeZone,
      addenda: record.addenda ?? [],
    },
  };
}

export function reopenSession(record: SessionRecord, now: string): SessionRecord {
  if (record.status === 'draft') return record;
  return syncIntegrity({
    ...record,
    status: 'draft',
    signedAt: null,
    signedBy: null,
    signedTimeZone: null,
    signOffStatement: null,
    contentHash: null,
    addenda: [],
    updatedAt: now,
  });
}

export function signOffBlockers(record: SessionRecord): string[] {
  const blockers: string[] = [];
  if (record.utterances.length === 0 && record.photos.length === 0) {
    blockers.push('Add a note or a photo before signing.');
  }
  record.utterances.forEach((utterance, index) => {
    if (!utterance.authoredText.trim()) {
      blockers.push(`Note ${index + 1} is empty. Type what you said, or delete it.`);
    }
  });
  return blockers;
}

export function signOffWarnings(record: SessionRecord): string[] {
  const warnings: string[] = [];
  const unconfirmed = record.utterances.filter((utterance) => !utterance.sectionConfirmed).length;
  if (unconfirmed > 0) {
    warnings.push(`${unconfirmed} section tag${unconfirmed === 1 ? ' is' : 's are'} still a suggestion.`);
  }
  const pending = record.utterances.filter((utterance) => utterance.normalizationDecision === 'pending').length;
  if (pending > 0) {
    warnings.push(`${pending} wording suggestion${pending === 1 ? ' is' : 's are'} still pending and will not be applied.`);
  }
  const labels = record.photos.flatMap((photo) => photo.suggestions).filter((item) => item.decision === 'pending').length;
  if (labels > 0) {
    warnings.push(`${labels} label suggestion${labels === 1 ? ' is' : 's are'} still pending.`);
  }
  const unmatchedEln = record.eln
    ? record.eln.blocks.filter((block) => block.section === 'unmatched').length
      + record.eln.deviations.filter((item) => !item.stepNumber).length
    : 0;
  if (unmatchedEln > 0) {
    warnings.push(`${unmatchedEln} dictated line${unmatchedEln === 1 ? ' is' : 's are'} not in a notebook section or step. Assign ${unmatchedEln === 1 ? 'it' : 'them'} before you treat the entry as complete.`);
  }
  const unmatched = record.modifications.filter((item) => item.status === 'unmatched' || !item.stepNumber).length;
  if (unmatched > 0) {
    warnings.push(`${unmatched} dictated note${unmatched === 1 ? ' is' : 's are'} not attached to a protocol step. Assign ${unmatched === 1 ? 'it' : 'them'} or ${unmatched === 1 ? 'it stays' : 'they stay'} in the audit only.`);
  }
  return warnings;
}

function mapUtterance(
  record: SessionRecord,
  utteranceId: string,
  now: string,
  update: (utterance: Utterance) => Utterance,
): SessionRecord {
  return touch(
    {
      ...record,
      utterances: record.utterances.map((utterance) => (utterance.id === utteranceId ? update(utterance) : utterance)),
    },
    now,
  );
}
