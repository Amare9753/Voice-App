import type { SessionRecord } from './types';

export interface VerificationResult {
  match: boolean;
  entryId: string;
  title: string;
  stored: string;
  computed: string;
}

export function canonicalEntryJson(record: SessionRecord): string {
  return stableStringify(canonicalEntry(record));
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function sealSignedEntry(record: SessionRecord): Promise<SessionRecord> {
  const contentHash = await sha256Hex(canonicalEntryJson(record));
  const next: SessionRecord = { ...record, contentHash };
  if (!next.eln) return next;
  return {
    ...next,
    eln: {
      ...next.eln,
      contentHash,
      signedTimeZone: next.signedTimeZone,
      addenda: next.addenda ?? [],
    },
  };
}

export function shortFingerprint(hash: string | null | undefined): string {
  const cleaned = (hash ?? '').replace(/[^0-9a-f]/gi, '').toLowerCase();
  return cleaned.slice(0, 12);
}

export function formatStamp(iso: string | null | undefined, timeZone: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const zone = timeZone?.trim() || 'UTC';
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZoneName: 'longOffset',
    }).formatToParts(date);
  } catch {
    return formatStamp(iso, 'UTC');
  }
  const read = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '';
  const offset = read('timeZoneName').replace(/^GMT/, 'UTC') || 'UTC';
  return `${read('day')} ${read('month')} ${read('year')} ${read('hour')}:${read('minute')} ${offset} (${zone})`;
}

export async function verifyEntryFile(text: string): Promise<VerificationResult> {
  const parsed = JSON.parse(text) as Record<string, unknown>;
  const stored = readHash(parsed);
  const canonical = readCanonical(parsed);
  const computed = await sha256Hex(stableStringify(canonical));
  const entry = canonical as { entryId?: string; title?: string };
  return {
    match: stored.length > 0 && stored === computed,
    entryId: String(entry.entryId ?? ''),
    title: String(entry.title ?? ''),
    stored,
    computed,
  };
}

function canonicalEntry(record: SessionRecord) {
  const entry = record.eln;
  return {
    author: record.signedBy ?? '',
    blocks: (entry?.blocks ?? []).map((block) => ({ section: block.section, text: block.text })),
    createdAt: record.createdAt,
    deviations: (entry?.deviations ?? []).map((item) => ({ stepNumber: item.stepNumber, text: item.text })),
    entryId: entry?.entryId ?? '',
    materials: entry?.materials ?? [],
    project: entry?.project ?? '',
    protocolReference: entry?.protocolReference ?? '',
    recordedOn: entry?.recordedOn ?? '',
    signOffStatement: record.signOffStatement ?? '',
    signedAt: record.signedAt ?? '',
    steps: (entry?.steps ?? []).map((step) => ({ number: step.number, text: step.text })),
    table: entry?.table ?? null,
    title: record.title,
  };
}

function readHash(parsed: Record<string, unknown>): string {
  const direct = parsed.contentHash ?? parsed.fingerprint;
  if (typeof direct === 'string') return direct.trim().toLowerCase();
  const entry = parsed.entry;
  if (entry && typeof entry === 'object' && typeof (entry as { contentHash?: unknown }).contentHash === 'string') {
    return String((entry as { contentHash: string }).contentHash).trim().toLowerCase();
  }
  return '';
}

function readCanonical(parsed: Record<string, unknown>): unknown {
  if (parsed.canonical && typeof parsed.canonical === 'object') return parsed.canonical;
  if (parsed.entryId || parsed.blocks || parsed.eln) return canonicalEntry(parsed as unknown as SessionRecord);
  const entry = parsed.entry;
  if (entry && typeof entry === 'object') return entry;
  return parsed;
}

function stableStringify(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (!value || typeof value !== 'object') return value;
  const source = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(source).sort()) sorted[key] = sortValue(source[key]);
  return sorted;
}
