import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import type { SessionRecord } from '../domain/types';
import { auditLines, protocolLines, recordLines, type DocumentLine, type ExportOptions } from './documents';

export async function renderDocx(record: SessionRecord, _options: ExportOptions): Promise<Uint8Array> {
  return pack(recordLines(record));
}

export async function renderAuditDocx(record: SessionRecord, options: ExportOptions): Promise<Uint8Array> {
  return pack(auditLines(record, options));
}

export async function renderProtocolDocx(record: SessionRecord): Promise<Uint8Array> {
  return pack(protocolLines(record));
}

async function pack(lines: DocumentLine[]): Promise<Uint8Array> {
  const children = lines.filter((line) => line.kind !== 'blank').map((line) => {
    if (line.kind === 'title') return new Paragraph({ text: line.text, heading: HeadingLevel.TITLE });
    if (line.kind === 'heading') return new Paragraph({ text: line.text, heading: HeadingLevel.HEADING_1 });
    if (line.kind === 'modification') {
      return new Paragraph({
        children: [new TextRun({ text: line.text, italics: true, bold: true, color: '0E6B57', size: 24 })],
      });
    }
    if (line.kind === 'meta') {
      return new Paragraph({ children: [new TextRun({ text: line.text, italics: true, size: 20, color: '5C6570' })] });
    }
    return new Paragraph({ text: line.text });
  });
  const document = new Document({ sections: [{ children }] });
  return new Uint8Array(await Packer.toBuffer(document));
}
