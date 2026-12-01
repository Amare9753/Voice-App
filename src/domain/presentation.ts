export const APP_VERSION = '0.12.0';

export type BadgeStatus = 'draft' | 'signed' | 'addendum';

export interface StatusBadgeModel {
  label: 'Draft' | 'Signed' | 'Addendum';
  locked: boolean;
}

/** One badge per entry. Signed and addendum include the lock; draft does not. */
export function statusBadge(status: BadgeStatus): StatusBadgeModel {
  if (status === 'draft') return { label: 'Draft', locked: false };
  if (status === 'addendum') return { label: 'Addendum', locked: true };
  return { label: 'Signed', locked: true };
}

export function entryByline(date: string, author: string): string {
  const when = date.trim() || 'No date';
  const who = author.trim() || 'No author';
  return `${when} · ${who}`;
}

export function entryDetailFields(input: {
  entryId: string;
  project: string;
  title: string;
  date: string;
  author: string;
  protocol: string;
}): Array<{ label: string; value: string }> {
  const dash = '—';
  return [
    { label: 'Entry ID', value: input.entryId.trim() || 'Note' },
    { label: 'Project', value: input.project.trim() || dash },
    { label: 'Title', value: input.title.trim() || 'Untitled entry' },
    { label: 'Date', value: input.date.trim() || dash },
    { label: 'Author', value: input.author.trim() || dash },
    { label: 'Protocol', value: input.protocol.trim() || dash },
  ];
}

export const SETTINGS_GROUPS = [
  { id: 'display', title: 'Display', controls: ['Theme', 'High contrast', 'Text size'] },
  { id: 'sound', title: 'Sound & alerts', controls: ['Audio cues'] },
  { id: 'speech', title: 'Speech', controls: ['Speech model', 'Vocabulary', 'Voice commands'] },
  { id: 'notebook', title: 'Notebook', controls: ['Templates', 'Start a blank entry'] },
  { id: 'data', title: 'Data & verification', controls: ['Verify a file', 'Export and backup'] },
] as const;

export const SPEECH_MODEL_DETAILS =
  'Both models run on this phone with WebAssembly, one thread, and stay in the browser after you download them. A smaller English model is not offered: that file is about 251 MB, and the memory it needs is not realistic on iPhone Safari. The faster model is the default. The more accurate model is slower and can run out of memory and reload the tab.';

export const AUDIO_CUE_DETAILS =
  'Short tones mark record start, record stop, a recognized command, and a finished timer. Commands and finished timers also show a banner. Animation follows the system reduce-motion setting.';

export const COMMAND_DETAILS =
  'A command counts only when the whole phrase is the command. You can start it with “Voice app.” Words inside a sentence stay in the note.';

export const EMPTY_NOTEBOOK = { message: 'No entries yet. Pick a template to start.', action: 'New entry' };
export const EMPTY_FILTER = { message: 'No entries match.', action: 'Clear filters' };
export const EMPTY_UPLOADS = { message: 'No protocols uploaded yet. Upload a PDF to add your own.', action: 'Upload protocol PDF' };
export const EMPTY_TEMPLATES = { message: 'No templates yet. Upload a protocol to start.', action: 'Upload protocol PDF' };
export const EMPTY_FILES = { message: 'No files attached.', action: 'Attach a file' };
export const EMPTY_ADDENDA = { message: 'No addenda yet. The signed entry stays as it was.', action: 'Write an addendum' };

export function emptySection(name: string, signed: boolean): { message: string; action: string } {
  return {
    message: `Nothing in ${name} yet.`,
    action: signed ? 'Add an addendum' : 'Back to recording',
  };
}

export interface RecordingChrome {
  showTools: boolean;
  showTranscript: boolean;
  showSign: boolean;
  showStep: boolean;
  showTimers: boolean;
  showAutosave: boolean;
  showRecord: boolean;
  showSectionPicker: boolean;
}

/** While recording, keep the stop control, timers, autosave, and the bench step. */
export function recordingChrome(input: { listening: boolean; bench: boolean }): RecordingChrome {
  const quiet = input.listening;
  return {
    showTools: !quiet,
    showTranscript: !quiet,
    showSign: !quiet,
    showStep: quiet && input.bench,
    showTimers: true,
    showAutosave: true,
    showRecord: true,
    showSectionPicker: !quiet,
  };
}

export function fadeEdges(scrollLeft: number, scrollWidth: number, clientWidth: number): { start: boolean; end: boolean } {
  if (scrollWidth <= clientWidth + 1) return { start: false, end: false };
  return {
    start: scrollLeft > 4,
    end: scrollLeft + clientWidth < scrollWidth - 4,
  };
}

/** The last section whose top has reached the sticky bar. */
export function currentSectionId(ids: readonly string[], tops: readonly number[], marker: number): string {
  let current = ids[0] ?? '';
  for (let index = 0; index < ids.length; index += 1) {
    if ((tops[index] ?? Number.POSITIVE_INFINITY) <= marker) current = ids[index] ?? current;
  }
  return current;
}
