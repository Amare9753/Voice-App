import type { SessionRecord } from '../domain/types';
import { auditLines, linesToMarkdown, protocolLines, recordLines, type ExportOptions } from './documents';

export function renderMarkdown(record: SessionRecord, _options: ExportOptions): string {
  return linesToMarkdown(recordLines(record));
}

export function renderAuditMarkdown(record: SessionRecord, options: ExportOptions): string {
  return linesToMarkdown(auditLines(record, options));
}

export function renderProtocolMarkdown(record: SessionRecord): string {
  return linesToMarkdown(protocolLines(record));
}
