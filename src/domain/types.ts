export const SECTIONS = [
  'observation',
  'deviation',
  'material',
  'result',
  'procedure',
  'note',
] as const;

export type SectionId = (typeof SECTIONS)[number];

export type SectionSource = 'voice' | 'button' | 'auto' | 'user';

export type SectionLockSource = 'voice' | 'button';

export type SuggestionDecision = 'none' | 'pending' | 'accepted' | 'rejected' | 'edited';

export type RecordingMode = 'push-to-talk' | 'continuous';

export type CreatedBy = 'speech' | 'typed';

export type TranscriptionStatus = 'done' | 'failed' | 'typed';

export interface NormalizationEdit {
  start: number;
  end: number;
  original: string;
  replacement: string;
  reason: string;
}

export interface NormalizationSuggestion {
  text: string;
  edits: NormalizationEdit[];
}

export interface Utterance {
  id: string;
  sessionId: string;
  rawText: string;
  authoredText: string;
  normalization: NormalizationSuggestion | null;
  normalizationDecision: SuggestionDecision;
  section: SectionId;
  sectionSource: SectionSource;
  sectionConfirmed: boolean;
  autoSection: SectionId | null;
  autoKeywords: string[];
  startedAt: string;
  endedAt: string;
  confidence: number | null;
  audioUri: string | null;
  audioStartMs: number | null;
  audioEndMs: number | null;
  sourcePhotoId: string | null;
  transcriptionStatus: TranscriptionStatus;
  createdBy: CreatedBy;
  order: number;
}

export type OcrSuggestionKind = 'lot' | 'catalog';

export interface OcrSuggestion {
  id: string;
  kind: OcrSuggestionKind;
  value: string;
  evidence: string;
  decision: SuggestionDecision;
}

export interface Photo {
  id: string;
  sessionId: string;
  uri: string;
  capturedAt: string;
  caption: string;
  ocrText: string | null;
  ocrEngine: string | null;
  suggestions: OcrSuggestion[];
  order: number;
  section?: ElnSectionId | null;
  contentHash?: string | null;
  addendum?: boolean;
}

export type TimerStatus = 'running' | 'completed' | 'cancelled';

export type TimerSource = 'button' | 'voice';

export interface TimerEvent {
  id: string;
  sessionId: string;
  label: string;
  durationMs: number;
  startedAt: string;
  endedAt: string | null;
  status: TimerStatus;
  source: TimerSource;
  commandId: string | null;
  notificationId: string | null;
}

export type CommandKind = 'set-section' | 'start-timer' | 'stop-timer' | 'cancel-timer' | 'take-photo' | 'next-step' | 'previous-step' | 'pause' | 'resume' | 'stop-recording' | 'start-recording' | 'go-section' | 'go-step' | 'go-cycler' | 'enter-bench' | 'exit-bench' | 'new-table' | 'review' | 'export' | 'sign-entry' | 'scratch-that' | 'undo' | 'what-can-i-say' | 'where-am-i' | 'stop-listening';

export interface CommandLog {
  id: string;
  sessionId: string;
  rawText: string;
  kind: CommandKind;
  payload: Record<string, string | number | boolean | null>;
  occurredAt: string;
}

export type VocabularyKind = 'term' | 'chemical' | 'unit' | 'alias';

export interface VocabularyEntry {
  id: string;
  spoken: string;
  canonical: string;
  kind: VocabularyKind;
}

export interface Session {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  status: 'draft' | 'signed';
  signedAt: string | null;
  signedBy: string | null;
  signedTimeZone: string | null;
  signOffStatement: string | null;
  contentHash: string | null;
  addenda: EntryAddendum[];
  activeSection: SectionId | null;
  sectionLockSource: SectionLockSource | null;
  recordingMode: RecordingMode;
}

export interface ProtocolStep {
  id: string;
  number: string;
  text: string;
  order: number;
  sourceNumber: string;
  sourceText: string;
}

export interface Protocol {
  id: string;
  title: string;
  fileName: string;
  createdAt: string;
  updatedAt: string;
  textSource: 'pdf-text' | 'ocr';
  numbering: 'detected' | 'inferred';
  intro: string;
  steps: ProtocolStep[];
}

export interface ProtocolSnapshot {
  protocolId: string;
  title: string;
  fileName: string;
  intro: string;
  steps: ProtocolStep[];
}

export type ModificationStatus = 'matched' | 'unmatched' | 'reassigned';

export interface StepModification {
  id: string;
  utteranceId: string;
  stepNumber: string | null;
  parsedStepNumber: string | null;
  text: string;
  sourceText: string;
  rawText: string;
  startedAt: string;
  endedAt: string;
  status: ModificationStatus;
}

export interface MaterialGroup {
  heading: string;
  items: string[];
}

export interface ProtocolTable {
  title: string;
  headers: string[];
  rows: string[][];
}

export interface ColumnPreset {
  name: string;
  columns: string[];
}

export interface SpokenCell {
  text: string;
  uncertain: boolean;
}

export interface SpokenRow {
  id: string;
  cells: SpokenCell[];
}

export interface SpokenTable {
  id: string;
  section: ElnSectionId;
  title: string;
  headers: string[];
  rows: SpokenRow[];
  corrections?: Array<{ heard: string; written: string }>;
  addendum?: boolean;
}

export interface Attachment {
  id: string;
  sessionId: string;
  name: string;
  size: number;
  mediaType: string;
  sha256: string;
  section: ElnSectionId | null;
  addedAt: string;
  addendum?: boolean;
}

export interface ProtocolTemplate {
  id: string;
  name: string;
  builtin: boolean;
  fileName: string;
  protocolReference: string;
  textSource: 'builtin' | 'pdf-text' | 'ocr';
  createdAt: string;
  updatedAt: string;
  body: string;
  preamble: string;
  materials: MaterialGroup[];
  steps: ProtocolStep[];
  table: ProtocolTable | null;
  footnotes: string[];
  columnPresets?: ColumnPreset[];
}

export type ElnSectionId = 'objective' | 'materials' | 'procedure' | 'observations' | 'results' | 'conclusion';

export interface ElnBlock {
  id: string;
  section: ElnSectionId | 'unmatched';
  text: string;
  rawText: string;
  corrections?: Array<{ heard: string; written: string }>;
  utteranceId: string;
  startedAt: string;
  endedAt: string;
}

export interface ElnDeviation {
  id: string;
  utteranceId: string;
  stepNumber: string | null;
  parsedStepNumber: string | null;
  text: string;
  rawText: string;
  corrections?: Array<{ heard: string; written: string }>;
  startedAt: string;
  endedAt: string;
  status: 'matched' | 'unmatched' | 'reassigned';
  materialItem: string | null;
}

export interface EntryAddendum {
  id: string;
  text: string;
  author: string;
  signedAt: string;
  timeZone: string;
  statement: string;
}

export interface ElnEntry {
  entryId: string;
  project: string;
  recordedOn: string;
  protocolReference: string;
  templateId: string;
  templateName: string;
  builtin: boolean;
  openSection: ElnSectionId | null;
  preamble: string;
  materials: MaterialGroup[];
  steps: ProtocolStep[];
  table: ProtocolTable | null;
  footnotes: string[];
  blocks: ElnBlock[];
  deviations: ElnDeviation[];
  dataTables?: SpokenTable[];
  columnPresets?: ColumnPreset[];
  attachments?: Attachment[];
  contentHash?: string | null;
  signedTimeZone?: string | null;
  addenda?: EntryAddendum[];
}

export interface SessionRecord extends Session {
  utterances: Utterance[];
  photos: Photo[];
  attachments?: Attachment[];
  timers: TimerEvent[];
  commands: CommandLog[];
  protocol: ProtocolSnapshot | null;
  modifications: StepModification[];
  eln: ElnEntry | null;
}

export interface SessionSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  status: 'draft' | 'signed';
  utteranceCount: number;
}

export const LOW_CONFIDENCE_THRESHOLD = 0.75;

export const SIGN_OFF_STATEMENT =
  'I am the author of this record. I reviewed the transcript, section tags, and suggestions. Export uses my text. Suggestions I did not accept are not part of the record.';

export const ENTRY_MEANING_STATEMENT = 'I confirm this entry is accurate and complete.';

export const SECTION_LABELS: Record<SectionId, string> = {
  observation: 'Observation',
  deviation: 'Deviation',
  material: 'Material',
  result: 'Result',
  procedure: 'Procedure',
  note: 'Note',
};

export const ELN_ROLES: Record<SectionId, string> = {
  procedure: 'methods',
  material: 'materials',
  observation: 'observations',
  result: 'results',
  deviation: 'deviations',
  note: 'notes',
};

export function isLowConfidence(confidence: number | null): boolean {
  return confidence !== null && confidence < LOW_CONFIDENCE_THRESHOLD;
}
