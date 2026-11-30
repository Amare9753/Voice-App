import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { SessionRecord } from '../domain/types';
import { toPdfSafeText } from './pdfSafe';
import { auditLines, protocolLines, recordLines, type DocumentLine, type ExportOptions } from './documents';

export async function renderPdf(record: SessionRecord, _options: ExportOptions): Promise<Uint8Array> {
  return renderLines(recordLines(record), 'Record');
}

export async function renderAuditPdf(record: SessionRecord, options: ExportOptions): Promise<Uint8Array> {
  return renderLines(auditLines(record, options), 'Audit');
}

export async function renderProtocolPdf(record: SessionRecord): Promise<Uint8Array> {
  return renderLines(protocolLines(record), 'Protocol');
}

async function renderLines(lines: DocumentLine[], footerLabel: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);
  const pageWidth = 612;
  const pageHeight = 792;
  const margin = 54;
  let page = doc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;
  let pageNumber = 1;
  const accent = rgb(0.055, 0.42, 0.34);

  const draw = (text: string, size: number, face: PDFFont, color = rgb(0.1, 0.1, 0.1), gap = 4) => {
    const safe = toPdfSafeText(text);
    const words = safe.split(/\s+/).filter(Boolean);
    const wrapped = wrap(words.length ? words : [''], face, size, pageWidth - margin * 2);
    for (const line of wrapped) {
      if (y < margin + 16) {
        stampFooter(page, font, footerLabel, pageNumber, pageWidth, margin);
        pageNumber += 1;
        page = doc.addPage([pageWidth, pageHeight]);
        y = pageHeight - margin;
      }
      page.drawText(line, { x: margin, y, size, font: face, color });
      y -= size + 4;
    }
    y -= gap;
  };

  for (const line of lines) {
    if (line.kind === 'blank') {
      y -= 8;
      continue;
    }
    if (line.kind === 'title') draw(line.text, 18, bold, rgb(0.07, 0.08, 0.09), 8);
    else if (line.kind === 'heading') draw(line.text, 13, bold, rgb(0.07, 0.08, 0.09), 4);
    else if (line.kind === 'modification') draw(line.text, 12, italic, accent, 6);
    else if (line.kind === 'meta') draw(line.text, 10, italic, rgb(0.28, 0.3, 0.33), 2);
    else draw(line.text, 11, font, rgb(0.1, 0.1, 0.1), 3);
  }

  stampFooter(page, font, footerLabel, pageNumber, pageWidth, margin);
  return doc.save();
}

function wrap(words: string[], font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width) {
      current = next;
      continue;
    }
    if (current) lines.push(current);
    current = word;
  }
  if (current) lines.push(current);
  return lines.length ? lines : [''];
}

function stampFooter(page: PDFPage, font: PDFFont, label: string, pageNumber: number, pageWidth: number, margin: number): void {
  const text = `${label}  ${pageNumber}`;
  page.drawText(text, {
    x: pageWidth - margin - font.widthOfTextAtSize(text, 9),
    y: 28,
    size: 9,
    font,
    color: rgb(0.45, 0.48, 0.52),
  });
}
