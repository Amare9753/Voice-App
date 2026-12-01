import { createId } from '@core/domain/ids';
import { FILE_MAX_BYTES, FILE_WARN_BYTES, fileSizeWarning } from '@core/domain/attachments';
import { sha256Bytes } from '@core/domain/integrity';
import { addAddendum, addAttachment } from '@core/domain/session';
import type { Attachment, ElnSectionId, SessionRecord } from '@core/domain/types';
import type { NotebookDb } from '@core/storage/idb';

export async function storeAttachment(
  db: NotebookDb,
  record: SessionRecord,
  file: File,
  section: ElnSectionId,
): Promise<{ record: SessionRecord; warning: string | null }> {
  if (file.size > FILE_MAX_BYTES) throw new Error(fileSizeWarning(file.size) ?? 'That file is too large to store on this phone.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const id = createId();
  await db.putBlob('file', id, bytes);
  const now = new Date().toISOString();
  const attachment: Attachment = {
    id,
    sessionId: record.id,
    name: file.name || 'attachment',
    size: file.size,
    mediaType: file.type || 'application/octet-stream',
    sha256: await sha256Bytes(Uint8Array.from(bytes).buffer),
    section,
    addedAt: now,
    addendum: record.status === 'signed',
  };
  let next = addAttachment(record, attachment, now);
  if (record.status === 'signed') {
    const zone = record.signedTimeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    next = addAddendum(next, {
      id: createId(),
      text: `File attached to ${section}: ${attachment.name}.`,
      author: record.signedBy || 'Author',
      now,
      timeZone: zone,
    });
  }
  return { record: next, warning: file.size > FILE_WARN_BYTES ? fileSizeWarning(file.size) : null };
}
