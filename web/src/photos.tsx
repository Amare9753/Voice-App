import { useEffect, useState } from 'react';
import { createId } from '@core/domain/ids';
import { sha256Bytes } from '@core/domain/integrity';
import { addAddendum, addPhoto } from '@core/domain/session';
import type { ElnSectionId, Photo, SessionRecord } from '@core/domain/types';
import { photoIdFromUri, type NotebookDb } from '@core/storage/idb';

const LABELS: Record<ElnSectionId, string> = {
  objective: 'Objective',
  materials: 'Materials',
  procedure: 'Procedure',
  observations: 'Observations',
  results: 'Results',
  conclusion: 'Conclusion',
};

export async function downscaleImage(file: File): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(file);
  const max = 1280;
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve) => canvas.toBlob((item) => resolve(item ?? file), 'image/jpeg', 0.82));
  return new Uint8Array(await blob.arrayBuffer());
}

export async function attachPhoto(
  db: NotebookDb,
  record: SessionRecord,
  file: File,
  section: ElnSectionId,
  caption: string,
): Promise<SessionRecord> {
  const bytes = await downscaleImage(file);
  const photoId = createId();
  await db.putBlob('photo', photoId, bytes);
  const contentHash = await sha256Bytes(Uint8Array.from(bytes).buffer);
  const now = new Date().toISOString();
  const photo: Photo = {
    id: photoId,
    sessionId: record.id,
    uri: `idb:photo:${photoId}`,
    capturedAt: now,
    caption: caption.trim(),
    ocrText: null,
    ocrEngine: null,
    suggestions: [],
    order: record.photos.length,
    section,
    contentHash,
    addendum: record.status === 'signed',
  };
  if (record.status === 'signed') {
    const zone = record.signedTimeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    return addAddendum({ ...record, photos: [...record.photos, photo] }, {
      id: createId(),
      text: `Photo added to ${LABELS[section]}${photo.caption ? `: ${photo.caption}` : '.'}`,
      author: record.signedBy || 'Author',
      now,
      timeZone: zone,
    });
  }
  return addPhoto(record, photo, now);
}

export interface ShownPhoto {
  id: string;
  url: string;
  caption: string;
  section: ElnSectionId | 'results';
  addendum: boolean;
}

export function useEntryPhotos(db: NotebookDb, record: SessionRecord | null): ShownPhoto[] {
  const [photos, setPhotos] = useState<ShownPhoto[]>([]);
  useEffect(() => {
    if (!record) return;
    let cancelled = false;
    const created: string[] = [];
    void (async () => {
      const next: ShownPhoto[] = [];
      for (const photo of record.photos) {
        const id = photoIdFromUri(photo.uri) ?? photo.id;
        const bytes = await db.getBlob('photo', id);
        if (!bytes) continue;
        const url = URL.createObjectURL(new Blob([bytes.slice()], { type: bytes[0] === 0x89 ? 'image/png' : 'image/jpeg' }));
        created.push(url);
        next.push({
          id: photo.id,
          url,
          caption: photo.caption || 'Untitled photo',
          section: photo.section ?? 'results',
          addendum: Boolean(photo.addendum),
        });
      }
      if (!cancelled) setPhotos(next);
      else created.forEach((url) => URL.revokeObjectURL(url));
    })();
    return () => {
      cancelled = true;
      created.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [db, record]);
  return photos;
}

export function PhotoFigures({ photos, section, addendum = false, onRemove }: { photos: ShownPhoto[]; section?: ElnSectionId; addendum?: boolean; onRemove?: (id: string) => void }) {
  const shown = photos.filter((photo) => photo.addendum === addendum && (addendum || !section || photo.section === section));
  if (shown.length === 0) return null;
  const prior = photos.filter((photo) => !photo.addendum).length;
  return (
    <>
      {shown.map((photo) => {
        const number = addendum ? prior + shown.indexOf(photo) + 1 : photos.filter((item) => !item.addendum).indexOf(photo) + 1;
        return (
          <figure key={photo.id} className="photo-figure">
            <img className="photo" alt={photo.caption} src={photo.url} />
            <figcaption className="meta">Figure {number}. {photo.caption}</figcaption>
            {onRemove && !photo.addendum ? <button type="button" className="text-btn" onClick={() => onRemove(photo.id)}>Remove photo</button> : null}
          </figure>
        );
      })}
    </>
  );
}
