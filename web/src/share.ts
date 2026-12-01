import { audioIdFromUri, photoIdFromUri, type NotebookDb } from '@core/storage/idb';
import type { SessionRecord } from '@core/domain/types';
import { buildExportZip, exportFileName, exportMimeType, fileSlug, type ExportDocument, type ExportFormat } from '@core/export/bundle';
import { renderAuditDocx, renderDocx, renderProtocolDocx } from '@core/export/docx';
import { renderAuditJson, renderElnJson, renderProtocolJson } from '@core/export/eln';
import { renderElnEntryDocx, renderElnEntryJson, renderElnEntryMarkdown, renderElnEntryPdf } from '@core/export/elnEntry';
import { renderAuditMarkdown, renderMarkdown, renderProtocolMarkdown } from '@core/export/markdown';
import { renderAuditPdf, renderPdf, renderProtocolPdf } from '@core/export/pdf';

export async function shareSession(
  db: NotebookDb,
  record: SessionRecord,
  format: ExportFormat,
  document: ExportDocument,
  includeAudio: boolean,
): Promise<void> {
  const bytes = await renderFormat(db, record, format, document, includeAudio);
  const filename = exportFileName(record.title, format, document);
  if (document !== 'audit' || !includeAudio) {
    await shareOrDownload(filename, bytes, exportMimeType(format));
    return;
  }
  const files: { name: string; data: Uint8Array | string }[] = [{ name: filename, data: bytes }];
  const seenAudio = new Set<string>();
  for (const utterance of record.utterances) {
    const audioId = audioIdFromUri(utterance.audioUri);
    if (!audioId || seenAudio.has(audioId)) continue;
    const audio = await db.getBlob('audio', audioId);
    if (!audio) continue;
    seenAudio.add(audioId);
    files.push({ name: `audio/${audioId}.wav`, data: audio });
  }
  for (const photo of record.photos) {
    const photoId = photoIdFromUri(photo.uri) ?? photo.id;
    const image = await db.getBlob('photo', photoId);
    if (!image) continue;
    files.push({ name: `photos/${photo.id}.jpg`, data: image });
  }
  const zip = await buildExportZip(files);
  await shareOrDownload(`${fileSlug(record.title)}-with-audio.zip`, zip, 'application/zip');
}

async function renderFormat(db: NotebookDb, record: SessionRecord, format: ExportFormat, document: ExportDocument, includeAudio: boolean): Promise<Uint8Array> {
  const options = { includeAudio };
  if (document === 'audit') {
    if (format === 'pdf') return renderAuditPdf(record, options);
    if (format === 'docx') return renderAuditDocx(record, options);
    const text = format === 'markdown' ? renderAuditMarkdown(record, options) : renderAuditJson(record, options);
    return new TextEncoder().encode(text);
  }
  if (document === 'entry') {
    const images = await entryImages(db, record);
    if (format === 'pdf') return renderElnEntryPdf(record, images);
    if (format === 'docx') return renderElnEntryDocx(record, images);
    const text = format === 'markdown' ? renderElnEntryMarkdown(record, images) : renderElnEntryJson(record, images);
    return new TextEncoder().encode(text);
  }
  if (document === 'protocol') {
    if (format === 'pdf') return renderProtocolPdf(record);
    if (format === 'docx') return renderProtocolDocx(record);
    const text = format === 'markdown' ? renderProtocolMarkdown(record) : renderProtocolJson(record);
    return new TextEncoder().encode(text);
  }
  if (format === 'pdf') return renderPdf(record, options);
  if (format === 'docx') return renderDocx(record, options);
  const text = format === 'markdown' ? renderMarkdown(record, options) : renderElnJson(record, options);
  return new TextEncoder().encode(text);
}

async function entryImages(db: NotebookDb, record: SessionRecord): Promise<Map<string, Uint8Array>> {
  const images = new Map<string, Uint8Array>();
  for (const photo of record.photos) {
    const id = photoIdFromUri(photo.uri) ?? photo.id;
    const bytes = await db.getBlob('photo', id);
    if (bytes) images.set(photo.id, bytes);
  }
  return images;
}

async function shareOrDownload(name: string, bytes: Uint8Array, mime: string): Promise<void> {
  const file = new File([bytes.slice()], name, { type: mime });
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: name });
    return;
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
