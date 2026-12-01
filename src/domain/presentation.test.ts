import { describe, expect, it } from 'vitest';
import { SPEECH_MODELS, speechModelOption } from './speechModels';
import {
  APP_VERSION,
  AUDIO_CUE_DETAILS,
  COMMAND_DETAILS,
  EMPTY_ADDENDA,
  EMPTY_FILES,
  EMPTY_FILTER,
  EMPTY_NOTEBOOK,
  EMPTY_TEMPLATES,
  EMPTY_UPLOADS,
  SETTINGS_GROUPS,
  SPEECH_MODEL_DETAILS,
  currentSectionId,
  emptySection,
  entryByline,
  entryDetailFields,
  fadeEdges,
  recordingChrome,
  statusBadge,
} from './presentation';

describe('status badge', () => {
  it('uses one Signed badge with a lock and keeps Draft and Addendum', () => {
    expect(statusBadge('signed')).toEqual({ label: 'Signed', locked: true });
    expect(statusBadge('draft')).toEqual({ label: 'Draft', locked: false });
    expect(statusBadge('addendum')).toEqual({ label: 'Addendum', locked: true });
    expect(statusBadge('signed').label).not.toMatch(/Locked/);
  });
});

describe('entry header', () => {
  it('keeps the compact line to date and author and the full table behind details', () => {
    expect(entryByline('2026-03-12', 'Ada Lovelace')).toBe('2026-03-12 · Ada Lovelace');
    expect(entryByline('  ', '')).toBe('No date · No author');
    const fields = entryDetailFields({
      entryId: 'PCR-014',
      project: 'Cloning',
      title: 'Colony PCR',
      date: '2026-03-12',
      author: 'Ada Lovelace',
      protocol: 'ASM PCR',
    });
    expect(fields.map((field) => field.label)).toEqual(['Entry ID', 'Project', 'Title', 'Date', 'Author', 'Protocol']);
    expect(entryByline('2026-03-12', 'Ada Lovelace')).not.toContain('PCR-014');
    expect(fields.find((field) => field.label === 'Protocol')?.value).toBe('ASM PCR');
  });
});

describe('settings groups and plain language', () => {
  it('groups controls and keeps technical model notes out of the option labels', () => {
    expect(SETTINGS_GROUPS.map((group) => group.title)).toEqual([
      'Display',
      'Sound & alerts',
      'Speech',
      'Notebook',
      'Data & verification',
    ]);
    expect(SETTINGS_GROUPS.find((group) => group.id === 'notebook')?.controls).toContain('Start a blank entry');
    expect(speechModelOption(SPEECH_MODELS[0])).toBe('Faster (Tiny, 43 MB)');
    expect(speechModelOption(SPEECH_MODELS[1])).toBe('More accurate (Base, 79 MB)');
    expect(speechModelOption(SPEECH_MODELS[0])).not.toMatch(/WebAssembly|251 MB/);
    expect(SPEECH_MODEL_DETAILS).toMatch(/WebAssembly/);
    expect(SPEECH_MODEL_DETAILS).toMatch(/251 MB/);
    expect(AUDIO_CUE_DETAILS).toMatch(/reduce-motion/);
    expect(COMMAND_DETAILS).toMatch(/Voice app/);
  });
});

describe('recording chrome', () => {
  it('hides tools while recording and shows the bench step only in bench mode', () => {
    const recording = recordingChrome({ listening: true, bench: false });
    expect(recording.showRecord).toBe(true);
    expect(recording.showTimers).toBe(true);
    expect(recording.showAutosave).toBe(true);
    expect(recording.showTools).toBe(false);
    expect(recording.showTranscript).toBe(false);
    expect(recording.showSign).toBe(false);
    expect(recording.showSectionPicker).toBe(false);
    expect(recording.showStep).toBe(false);
    expect(recordingChrome({ listening: true, bench: true }).showStep).toBe(true);
    expect(recordingChrome({ listening: false, bench: true }).showTools).toBe(true);
    expect(recordingChrome({ listening: false, bench: false }).showStep).toBe(false);
  });
});

describe('section bar', () => {
  it('picks the section that has reached the bar and fades overflow edges', () => {
    expect(currentSectionId(['objective', 'materials', 'procedure'], [0, 400, 900], 120)).toBe('objective');
    expect(currentSectionId(['objective', 'materials', 'procedure'], [0, 400, 900], 450)).toBe('materials');
    expect(currentSectionId(['objective', 'materials', 'procedure'], [0, 400, 900], 900)).toBe('procedure');
    expect(fadeEdges(0, 200, 200)).toEqual({ start: false, end: false });
    expect(fadeEdges(0, 480, 200)).toEqual({ start: false, end: true });
    expect(fadeEdges(40, 480, 200)).toEqual({ start: true, end: true });
    expect(fadeEdges(280, 480, 200)).toEqual({ start: true, end: false });
  });
});

describe('empty states', () => {
  it('gives each empty surface one message and one action', () => {
    expect(EMPTY_NOTEBOOK).toEqual({ message: 'No entries yet. Pick a template to start.', action: 'New entry' });
    expect(EMPTY_FILTER.action).toBe('Clear filters');
    expect(EMPTY_UPLOADS.action).toBe('Upload protocol PDF');
    expect(EMPTY_TEMPLATES.message).toMatch(/No templates yet/);
    expect(emptySection('Results', true)).toEqual({ message: 'Nothing in Results yet.', action: 'Add an addendum' });
    expect(emptySection('Results', false).action).toBe('Back to recording');
    expect(EMPTY_FILES.action).toBe('Attach a file');
    expect(EMPTY_ADDENDA.message).toMatch(/signed entry/);
  });
});

describe('version', () => {
  it('is 0.12.0', () => {
    expect(APP_VERSION).toBe('0.12.0');
  });
});
