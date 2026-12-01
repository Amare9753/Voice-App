import { createId } from '@core/domain/ids';
import { nextEntryId } from '@core/domain/eln';
import { createEmptySession, startElnEntry } from '@core/domain/session';
import type { ProtocolTemplate } from '@core/domain/types';
import type { NotebookDb } from '@core/storage/idb';
import { go } from '../route';

export function defaultExperimentTitle(templateName: string): string {
  if (/\bpcr\b|polymerase chain reaction/i.test(templateName)) return 'Untitled PCR entry';
  const cleaned = templateName.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned ? `Untitled ${cleaned} entry` : 'Untitled entry';
}

export async function startEntry(db: NotebookDb, template: ProtocolTemplate): Promise<void> {
  const sessions = await db.listSessions();
  const year = new Date().getUTCFullYear();
  const existing = await Promise.all(sessions.map(async (session) => (await db.getSession(session.id))?.eln?.entryId ?? ''));
  const now = new Date().toISOString();
  const record = startElnEntry(
    createEmptySession({ id: createId(), title: defaultExperimentTitle(template.name), now }),
    template,
    { entryId: nextEntryId(existing, year), now },
  );
  if (record.eln) record.eln.openSection = 'objective';
  await db.saveSession(record);
  go({ name: 'record', sessionId: record.id });
}
