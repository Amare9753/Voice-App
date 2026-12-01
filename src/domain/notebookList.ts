import { calendarDate } from './eln';
import type { SessionRecord } from './types';

export interface NotebookRow {
  sessionId: string;
  entryId: string;
  title: string;
  project: string;
  date: string;
  iso: string;
  template: string;
  status: 'draft' | 'signed';
}

export function entryProject(project: string | null | undefined): string {
  const trimmed = project?.trim();
  return trimmed ? trimmed : 'Unfiled';
}

export function notebookRow(record: SessionRecord): NotebookRow {
  const recorded = record.eln?.recordedOn;
  const iso = recorded && /^\d{4}-\d{2}-\d{2}$/.test(recorded) ? recorded : record.createdAt.slice(0, 10);
  return {
    sessionId: record.id,
    entryId: record.eln?.entryId?.trim() || 'Note',
    title: record.title,
    project: entryProject(record.eln?.project),
    date: calendarDate(`${iso}T12:00:00.000Z`),
    iso,
    template: record.eln?.templateName?.trim() || 'Note',
    status: record.status,
  };
}
