export const FILE_WARN_BYTES = 8 * 1024 * 1024;
export const FILE_MAX_BYTES = 25 * 1024 * 1024;

export function formatBytes(size: number): string {
  if (!Number.isFinite(size) || size < 0) return '0 B';
  if (size < 1024) return `${Math.round(size)} B`;
  if (size < 1024 * 1024) return `${trimNumber(size / 1024)} KB`;
  return `${trimNumber(size / (1024 * 1024))} MB`;
}

export function fileSizeWarning(size: number): string | null {
  if (size > FILE_MAX_BYTES) return `That file is ${formatBytes(size)}. Attachments over 25 MB are not stored.`;
  if (size > FILE_WARN_BYTES) return `This file is ${formatBytes(size)}. It stays on this phone, and exporting it can be slow.`;
  return null;
}

export function safeFileName(name: string): string {
  const cleaned = name.replace(/[/\\?%*:|"<>]/g, '-').replace(/^\.+/, '').trim();
  return cleaned.slice(0, 180) || 'attachment';
}

function trimNumber(value: number): string {
  const digits = value >= 10 ? 0 : 1;
  return value.toFixed(digits).replace(/\.0$/, '');
}
