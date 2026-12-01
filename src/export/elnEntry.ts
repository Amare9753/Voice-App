import fontkit from '@pdf-lib/fontkit';
import { Document, HeadingLevel, ImageRun, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { formatBytes } from '../domain/attachments';
import { adjustmentLabel, calendarDate, capitalizeFirstLetter } from '../domain/eln';
import { canonicalEntryJson, formatStamp, shortFingerprint } from '../domain/integrity';
import { ENTRY_MEANING_STATEMENT, type ElnBlock, type ElnDeviation, type EntryAddendum, type MaterialGroup, type ProtocolTable, type SessionRecord } from '../domain/types';
import { auditLines } from './documents';
import { assertSigned } from './gate';
import { applyPdfA } from './pdfa';
import { toPdfSafeText } from './pdfSafe';

export interface ElnEntryView {
  entryId: string;
  project: string;
  title: string;
  date: string;
  author: string;
  protocolReference: string;
  preamble: string;
  objective: string[];
  materials: MaterialGroup[];
  steps: Array<{ number: string; text: string; adjustments: string[] }>;
  table: ProtocolTable | null;
  footnotes: string[];
  observations: string[];
  results: string[];
  conclusion: string[];
  signOffDate: string;
  createdStamp: string;
  signedStamp: string;
  meaning: string;
  fingerprint: string;
  shortFingerprint: string;
  addenda: EntryAddendum[];
}

export function elnEntryView(record: SessionRecord): ElnEntryView {
  assertSigned(record);
  if (!record.eln) throw new Error('This record has no lab-notebook entry.');
  const entry = record.eln;
  const deviations = orderedDeviations(entry.deviations);
  return {
    entryId: entry.entryId,
    project: entry.project,
    title: record.title,
    date: calendarDate(`${entry.recordedOn}T00:00:00.000Z`),
    author: record.signedBy ?? '',
    protocolReference: entry.protocolReference,
    preamble: entry.preamble,
    objective: texts(entry.blocks, 'objective'),
    materials: entry.materials,
    steps: entry.steps.map((step) => ({
      number: step.number,
      text: step.text,
      adjustments: deviations.filter((item) => item.stepNumber === step.number).map((item) => adjustmentLabel(item)),
    })),
    table: entry.table,
    footnotes: entry.footnotes,
    observations: texts(entry.blocks, 'observations'),
    results: texts(entry.blocks, 'results'),
    conclusion: texts(entry.blocks, 'conclusion'),
    signOffDate: calendarDate(record.signedAt ?? entry.recordedOn),
    createdStamp: formatStamp(record.createdAt, record.signedTimeZone),
    signedStamp: formatStamp(record.signedAt, record.signedTimeZone),
    meaning: record.signOffStatement?.includes('accurate and complete') ? record.signOffStatement : ENTRY_MEANING_STATEMENT,
    fingerprint: record.contentHash ?? '',
    shortFingerprint: shortFingerprint(record.contentHash),
    addenda: record.addenda ?? [],
  };
}

export function renderElnEntryMarkdown(record: SessionRecord, images: ReadonlyMap<string, Uint8Array> = new Map()): string {
  const view = elnEntryView(record);
  const lines = [
    `# ${view.title}`,
    '',
    `- Notebook / Entry ID: ${view.entryId}`,
    `- Project: ${view.project}`,
    `- Date: ${view.date}`,
    `- Author: ${view.author}`,
    `- Protocol reference: ${view.protocolReference}`,
    '',
  ];
  if (view.preamble) lines.push(view.preamble, '');
  const figures = { n: 0 };
  lines.push('## 1. Objective', '', ...paragraphs(view.objective), ...spokenTableLines(record, 'objective'), ...figureLines(record, 'objective', images, figures));
  lines.push('## 2. Materials', '');
  for (const group of view.materials) {
    lines.push(`### ${group.heading}`, '');
    for (const item of group.items) lines.push(`• ${item}`);
    lines.push('');
  }
  lines.push(...spokenTableLines(record, 'materials'), ...figureLines(record, 'materials', images, figures));
  lines.push('## 3. Procedure', '');
  for (const step of view.steps) {
    lines.push(`${step.number}. ${step.text}`, '');
    for (const note of step.adjustments) lines.push(`> ${note}`, '');
  }
  lines.push(...spokenTableLines(record, 'procedure'), ...figureLines(record, 'procedure', images, figures));
  if (view.table) {
    lines.push(`## 4. ${view.table.title}`, '');
    lines.push(`| ${view.table.headers.join(' | ')} |`);
    lines.push(`| ${view.table.headers.map(() => '---').join(' | ')} |`);
    for (const row of view.table.rows) lines.push(`| ${row.join(' | ')} |`);
    lines.push('');
    for (const note of view.footnotes) lines.push(note);
    lines.push('');
  }
  lines.push('## 5. Observations', '', ...paragraphs(view.observations), ...spokenTableLines(record, 'observations'), ...figureLines(record, 'observations', images, figures));
  lines.push('## 6. Results', '', ...paragraphs(view.results), ...spokenTableLines(record, 'results'), ...figureLines(record, 'results', images, figures));
  lines.push('## 7. Conclusion', '', ...paragraphs(view.conclusion), ...spokenTableLines(record, 'conclusion'), ...figureLines(record, 'conclusion', images, figures));
  lines.push(...attachmentLines(record, false));
  lines.push(
    '## Sign-off',
    '',
    `Performed by: ${view.author}`,
    `Created: ${view.createdStamp}`,
    `Signed: ${view.signedStamp}`,
    view.meaning,
    view.fingerprint ? `SHA-256: ${view.fingerprint}` : 'SHA-256: not recorded',
    '',
    'Witnessed by: ____________________  Date: ____________________',
    'Signature: ______________________________',
    'Date: ______________________________',
    '',
    `${view.entryId}`,
    'Recorded in Voice-App',
    '',
  );
  for (const [index, addendum] of view.addenda.entries()) {
    lines.push(`## Addendum ${index + 1}`, '', `${addendum.author} · ${formatStamp(addendum.signedAt, addendum.timeZone)}`, addendum.text, addendum.statement, '');
  }
  lines.push(...figureLines(record, 'addendum', images, figures), ...attachmentLines(record, true));
  return lines.join('\n');
}

export function renderElnEntryJson(record: SessionRecord, images: ReadonlyMap<string, Uint8Array> = new Map()): string {
  const view = elnEntryView(record);
  return `${JSON.stringify({
    schema: 'core-capture.eln-entry.v1',
    schemaVersion: '1.1.0',
    generator: 'Voice-App',
    contentHash: view.fingerprint,
    canonical: JSON.parse(canonicalEntryJson(record)) as unknown,
    dataTables: record.eln?.dataTables ?? [],
    attachments: record.attachments ?? record.eln?.attachments ?? [],
    photos: record.photos.map((photo) => {
      const bytes = images.get(photo.id);
      return {
        id: photo.id,
        section: photo.section ?? null,
        caption: photo.caption,
        contentHash: photo.contentHash ?? null,
        addendum: Boolean(photo.addendum),
        capturedAt: photo.capturedAt,
        mediaType: bytes && bytes[0] === 0x89 ? 'image/png' : 'image/jpeg',
        base64: bytes ? bytesToBase64(bytes) : null,
      };
    }),
    entry: view,
  }, null, 2)}\n`;
}

export async function renderElnEntryDocx(record: SessionRecord, images: ReadonlyMap<string, Uint8Array> = new Map()): Promise<Uint8Array> {
  const view = elnEntryView(record);
  const children: Array<Paragraph | Table> = [
    new Paragraph({ text: view.title, heading: HeadingLevel.TITLE }),
    meta(`Notebook / Entry ID: ${view.entryId}`),
    meta(`Project: ${view.project}`),
    meta(`Date: ${view.date}`),
    meta(`Author: ${view.author}`),
    meta(`Protocol reference: ${view.protocolReference}`),
    new Paragraph({ text: '1. Objective', heading: HeadingLevel.HEADING_1 }),
    ...view.objective.map((text) => new Paragraph({ text })),
    new Paragraph({ text: '2. Materials', heading: HeadingLevel.HEADING_1 }),
  ];
  for (const group of view.materials) {
    children.push(new Paragraph({ text: group.heading, heading: HeadingLevel.HEADING_2 }));
    for (const item of group.items) children.push(new Paragraph({ text: `• ${item}` }));
  }
  children.push(new Paragraph({ text: '3. Procedure', heading: HeadingLevel.HEADING_1 }));
  for (const step of view.steps) {
    children.push(new Paragraph({ text: `${step.number}. ${step.text}` }));
    for (const note of step.adjustments) children.push(italic(note));
  }
  if (view.table) {
    children.push(new Paragraph({ text: `4. ${view.table.title}`, heading: HeadingLevel.HEADING_1 }));
    children.push(new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({ children: view.table.headers.map((header) => new TableCell({ children: [new Paragraph({ text: header })] })) }),
        ...view.table.rows.map((row) => new TableRow({ children: row.map((cell) => new TableCell({ children: [new Paragraph({ text: cell })] })) })),
      ],
    }));
    for (const note of view.footnotes) children.push(italic(note));
  }
  children.push(new Paragraph({ text: '5. Observations', heading: HeadingLevel.HEADING_1 }));
  for (const text of view.observations) children.push(new Paragraph({ text }));
  children.push(new Paragraph({ text: '6. Results', heading: HeadingLevel.HEADING_1 }));
  for (const text of view.results) children.push(new Paragraph({ text }));
  children.push(new Paragraph({ text: '7. Conclusion', heading: HeadingLevel.HEADING_1 }));
  for (const text of view.conclusion) children.push(new Paragraph({ text }));
  children.push(...spokenTableParagraphs(record, false), ...figureParagraphs(record, images, false), ...attachmentParagraphs(record, false));
  children.push(
    new Paragraph({ text: 'Sign-off', heading: HeadingLevel.HEADING_1 }),
    new Paragraph({ text: `Performed by: ${view.author}` }),
    new Paragraph({ text: `Created: ${view.createdStamp}` }),
    new Paragraph({ text: `Signed: ${view.signedStamp}` }),
    new Paragraph({ text: view.meaning }),
    new Paragraph({ text: view.fingerprint ? `SHA-256: ${view.fingerprint}` : 'SHA-256: not recorded' }),
    new Paragraph({ text: 'Witnessed by: ____________________  Date: ____________________' }),
    new Paragraph({ text: 'Recorded in Voice-App' }),
  );
  view.addenda.forEach((addendum, index) => {
    children.push(new Paragraph({ text: `Addendum ${index + 1}`, heading: HeadingLevel.HEADING_1 }));
    children.push(new Paragraph({ text: `${addendum.author} · ${formatStamp(addendum.signedAt, addendum.timeZone)}` }));
    children.push(new Paragraph({ text: addendum.text }));
    children.push(new Paragraph({ text: addendum.statement }));
  });
  children.push(...figureParagraphs(record, images, true), ...spokenTableParagraphs(record, true), ...attachmentParagraphs(record, true));
  const buffer = await Packer.toBuffer(new Document({ sections: [{ children }] }));
  return new Uint8Array(buffer);
}

export async function renderElnEntryPdf(record: SessionRecord, images: ReadonlyMap<string, Uint8Array> = new Map()): Promise<Uint8Array> {
  const view = elnEntryView(record);
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const regularBytes = await loadFont(regularFontUrl);
  const boldBytes = await loadFont(boldFontUrl);
  const italicBytes = await loadFont(italicFontUrl);
  const faces = {
    regular: fontkit.create(regularBytes),
    bold: fontkit.create(boldBytes),
    italic: fontkit.create(italicBytes),
  };
  const font = await doc.embedFont(regularBytes);
  const bold = await doc.embedFont(boldBytes);
  const italic = await doc.embedFont(italicBytes);
  const keep = new Map<PDFFont, ReturnType<typeof fontkit.create>>([
    [font, faces.regular],
    [bold, faces.bold],
    [italic, faces.italic],
  ]);
  const encode = (text: string, face: PDFFont) => glyphsFor(keep.get(face) ?? faces.regular, text);
  const pageWidth = 612;
  const pageHeight = 792;
  const margin = 54;
  const continuationHeader = 22;
  const ink = rgb(0.08, 0.08, 0.08);
  const grey = rgb(0.28, 0.28, 0.28);
  const line = rgb(0.35, 0.35, 0.35);
  const pages: PDFPage[] = [];
  let page = doc.addPage([pageWidth, pageHeight]);
  pages.push(page);
  const contentWidth = () => pageWidth - margin * 2;
  const headerRows: Array<[string, string]> = [
    ['Notebook / Entry ID', view.entryId],
    ['Project', view.project || ''],
    ['Experiment title', view.title],
    ['Date', view.date],
    ['Author', view.author],
    ['Created', view.createdStamp],
    ['Signed', view.signedStamp],
    ['Protocol reference', view.protocolReference],
    ['Page', 'Page 1 of 1'],
  ];
  let page1Header = 14;
  for (const row of headerRows) {
    const valueLines = wrap(encode(row[1] || ' ', font).split(/\s+/).filter(Boolean), font, 9, contentWidth() - 168);
    page1Header += Math.max(valueLines.length, 1) * 12 + 2;
  }
  const contentTop = (index: number) => pageHeight - margin - (index === 0 ? page1Header : continuationHeader) - 12;
  let y = contentTop(0);

  const ensure = (height: number) => {
    if (y - height >= margin + 28) return;
    page = doc.addPage([pageWidth, pageHeight]);
    pages.push(page);
    y = contentTop(pages.length - 1);
  };
  const draw = (text: string, size: number, face: PDFFont, color = ink, gap = 3) => {
    const words = encode(text, face).split(/\s+/).filter(Boolean);
    const wrapped = wrap(words.length ? words : [''], face, size, contentWidth());
    for (const row of wrapped) {
      ensure(size + 4);
      page.drawText(row, { x: margin, y, size, font: face, color });
      y -= size + 3;
    }
    y -= gap;
  };
  const section = (title: string) => {
    ensure(24);
    page.drawLine({ start: { x: margin, y: y + 4 }, end: { x: pageWidth - margin, y: y + 4 }, thickness: 0.6, color: line });
    y -= 8;
    draw(title, 13, bold, ink, 6);
  };
  const noteBox = (text: string) => {
    const face = italic;
    const size = 10;
    const inner = contentWidth() - 16;
    const rows = wrap(encode(text, face).split(/\s+/).filter(Boolean), face, size, inner);
    const height = rows.length * (size + 3) + 10;
    ensure(height + 6);
    page.drawRectangle({
      x: margin,
      y: y - height + 4,
      width: contentWidth(),
      height,
      borderWidth: 0.7,
      borderColor: line,
      color: rgb(0.96, 0.96, 0.96),
    });
    let textY = y - 8;
    for (const row of rows) {
      page.drawText(row, { x: margin + 8, y: textY, size, font: face, color: grey });
      textY -= size + 3;
    }
    y -= height + 8;
  };

  if (view.preamble) draw(view.preamble, 10, italic, grey, 8);
  section('1. Objective');
  for (const text of view.objective) draw(text, 11, font);
  if (view.objective.length === 0) draw(' ', 11, font);
  drawSpokenTables('objective', false);
  section('2. Materials');
  for (const group of view.materials) {
    draw(group.heading, 11, bold, ink, 2);
    group.items.forEach((item) => {
      draw(`• ${item}`, 11, font, ink, 1);
    });
  }
  drawSpokenTables('materials', false);
  section('3. Procedure');
  for (const step of view.steps) {
    draw(`${step.number}. ${step.text}`, 11, font, ink, 2);
    for (const note of step.adjustments) noteBox(note);
  }
  drawSpokenTables('procedure', false);
  if (view.table && view.table.headers.length) {
    section(`4. ${view.table.title}`);
    drawTable(view.table);
    for (const footnote of view.footnotes) draw(footnote, 9, italic, grey, 1);
  }
  section('5. Observations');
  for (const text of view.observations) draw(text, 11, font);
  drawSpokenTables('observations', false);
  section('6. Results');
  for (const text of view.results) draw(text, 11, font);
  drawSpokenTables('results', false);
  section('7. Conclusion');
  for (const text of view.conclusion) draw(text, 11, font);
  drawSpokenTables('conclusion', false);
  drawAttachments(false);
  let figureNumber = 0;
  await drawFigures(false);
  section('Sign-off');
  draw(`Performed by: ${view.author}`, 11, font, ink, 1);
  draw(`Created: ${view.createdStamp}`, 11, font, ink, 1);
  draw(`Signed: ${view.signedStamp}`, 11, font, ink, 1);
  draw(view.meaning, 11, italic, ink, 4);
  draw(view.fingerprint ? `SHA-256: ${view.fingerprint}` : 'SHA-256: not recorded', 9, font, grey, 6);
  draw('Witnessed by: ____________________    Date: ____________________', 11, font, ink, 8);
  for (const [index, addendum] of view.addenda.entries()) {
    section(`Addendum ${index + 1}`);
    draw(`${addendum.author} · ${formatStamp(addendum.signedAt, addendum.timeZone)}`, 10, italic, grey, 2);
    draw(addendum.text, 11, font, ink, 1);
    draw(addendum.statement, 10, italic, grey, 2);
  }
  await drawFigures(true);
  drawSpokenTables('results', true);
  drawAttachments(true);
  page = doc.addPage([pageWidth, pageHeight]);
  pages.push(page);
  y = contentTop(pages.length - 1);
  section('Appendix. Audit');
  for (const item of auditLines(record, { includeAudio: false })) {
    if (item.kind === 'blank') {
      y -= 6;
      continue;
    }
    if (item.kind === 'title') draw(item.text, 16, bold, ink, 6);
    else if (item.kind === 'heading') draw(item.text, 12, bold, ink, 3);
    else if (item.kind === 'meta') draw(item.text, 9, italic, grey, 1);
    else draw(item.text, 10, font, ink, 2);
  }

  const total = pages.length;
  pages.forEach((item, index) => stamp(item, index, total));

  function drawSpokenTables(sectionId: string, addendum: boolean) {
    const tables = (record.eln?.dataTables ?? []).filter((table) => table.section === sectionId && Boolean(table.addendum) === addendum);
    for (const table of tables) {
      if (table.headers.length === 0) continue;
      draw(table.title, 11, bold, ink, 2);
      const width = contentWidth() / table.headers.length;
      const body = [
        table.headers.map((header) => ({ text: header, uncertain: false, header: true })),
        ...table.rows.map((row) => table.headers.map((_, index) => {
          const cell = row.cells[index];
          return { text: cell?.text || (cell?.uncertain ? '[unplaced]' : ''), uncertain: Boolean(cell?.uncertain), header: false };
        })),
      ];
      for (const row of body) {
        const wrapped = row.map((cell) => {
          const face = cell.header ? bold : font;
          const words = encode(cell.text || ' ', face).split(/\s+/).filter(Boolean);
          return wrap(words.length ? words : [' '], face, 8, Math.max(12, width - 6));
        });
        const height = Math.max(...wrapped.map((lines) => lines.length), 1) * 11 + 6;
        ensure(height);
        let x = margin;
        row.forEach((cell, index) => {
          page.drawRectangle({
            x,
            y: y - height + 11,
            width,
            height,
            borderWidth: 0.6,
            borderColor: line,
            color: cell.uncertain ? rgb(1, 0.95, 0.72) : cell.header ? rgb(0.94, 0.94, 0.94) : rgb(1, 1, 1),
          });
          let textY = y;
          for (const lineText of wrapped[index]) {
            page.drawText(lineText, { x: x + 3, y: textY, size: 8, font: cell.header ? bold : font, color: ink });
            textY -= 11;
          }
          x += width;
        });
        y -= height;
      }
      y -= 8;
    }
  }

  function drawAttachments(addendum: boolean) {
    const files = (record.attachments ?? record.eln?.attachments ?? []).filter((file) => Boolean(file.addendum) === addendum);
    if (files.length === 0) return;
    section(addendum ? 'Addendum attachments' : 'Attachments');
    for (const file of files) {
      draw(file.name, 11, bold, ink, 1);
      draw(`${formatBytes(file.size)} · ${file.section ?? 'entry'} · SHA-256 ${file.sha256}`, 8, font, grey, 3);
    }
  }

  async function drawFigures(addendum: boolean) {
    const photos = record.photos.filter((photo) => Boolean(photo.addendum) === addendum);
    if (photos.length === 0) return;
    section(addendum ? 'Addendum figures' : 'Figures');
    for (const photo of photos) {
      figureNumber += 1;
      const bytes = images.get(photo.id);
      const caption = `Figure ${figureNumber}. ${photo.caption || 'Untitled photo'}`;
      if (!bytes) {
        draw(caption, 11, italic, ink, 4);
        continue;
      }
      const embedded = bytes[0] === 0x89 ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
      const maxWidth = contentWidth();
      const scale = Math.min(1, maxWidth / embedded.width);
      const width = embedded.width * scale;
      const height = embedded.height * scale;
      ensure(height + 28);
      page.drawImage(embedded, { x: margin, y: y - height, width, height });
      y -= height + 4;
      draw(caption, 11, italic, ink, 6);
    }
  }

  function drawTable(table: ProtocolTable) {
    const widths = [0.36, 0.22, 0.24, 0.18].map((share) => contentWidth() * share);
    const rows = [table.headers, ...table.rows];
    for (const row of rows) {
      const height = 16;
      ensure(height);
      let x = margin;
      row.forEach((cell, cellIndex) => {
        const width = widths[cellIndex] ?? widths[widths.length - 1];
        page.drawRectangle({ x, y: y - 4, width, height, borderWidth: 0.4, borderColor: line });
        const face = row === rows[0] ? bold : font;
        page.drawText(encode(cell, face), { x: x + 3, y: y, size: 8, font: face, color: ink });
        x += width;
      });
      y -= height;
    }
    y -= 6;
  }

  function stamp(item: PDFPage, index: number, count: number) {
    const top = pageHeight - margin;
    if (index === 0) {
      item.drawRectangle({
        x: margin,
        y: top - page1Header,
        width: contentWidth(),
        height: page1Header,
        borderWidth: 0.8,
        borderColor: ink,
      });
      let rowY = top - 14;
      for (const row of headerRows) {
        const label = row[0];
        const value = label === 'Page' ? `Page ${index + 1} of ${count}` : row[1];
        item.drawText(label, { x: margin + 8, y: rowY, size: 9, font: bold, color: ink });
        const valueLines = wrap(encode(value || ' ', font).split(/\s+/).filter(Boolean), font, 9, contentWidth() - 168);
        valueLines.forEach((lineText, lineIndex) => {
          item.drawText(lineText, { x: margin + 156, y: rowY - lineIndex * 12, size: 9, font, color: ink });
        });
        rowY -= Math.max(valueLines.length, 1) * 12 + 2;
      }
    } else {
      const running = `${view.entryId}  ·  ${view.title}`;
      item.drawText(encode(running, font), { x: margin, y: top - 12, size: 9, font, color: ink });
      item.drawLine({
        start: { x: margin, y: top - 18 },
        end: { x: pageWidth - margin, y: top - 18 },
        thickness: 0.4,
        color: line,
      });
    }
    const fingerprint = view.shortFingerprint ? `  ·  ${view.shortFingerprint}` : '';
    const footer = `${view.entryId}${fingerprint}  ·  Page ${index + 1} of ${count}`;
    item.drawText(encode(footer, font), { x: margin, y: 28, size: 8, font, color: grey });
  }

  const created = new Date(record.createdAt);
  const signed = new Date(record.signedAt ?? record.createdAt);
  await applyPdfA(doc, {
    title: view.title,
    author: view.author,
    entryId: view.entryId,
    created: Number.isNaN(created.getTime()) ? new Date() : created,
    signed: Number.isNaN(signed.getTime()) ? new Date() : signed,
  });
  return doc.save({ useObjectStreams: false });
}

const regularFontUrl = new URL('./fonts/LiberationSerif-Regular.ttf', import.meta.url);
const boldFontUrl = new URL('./fonts/LiberationSerif-Bold.ttf', import.meta.url);
const italicFontUrl = new URL('./fonts/LiberationSerif-Italic.ttf', import.meta.url);

async function loadFont(url: URL): Promise<Uint8Array> {
  if (url.protocol === 'file:') {
    const fs = await import('node:fs/promises');
    return new Uint8Array(await fs.readFile(url));
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load the notebook font (${response.status}).`);
  return new Uint8Array(await response.arrayBuffer());
}

function glyphsFor(face: { glyphForCodePoint: (code: number) => { id: number } }, text: string): string {
  let out = '';
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code === 9 || code === 10 || code === 13) continue;
    if (face.glyphForCodePoint(code).id === 0) out += toPdfSafeText(char);
    else out += char;
  }
  return out;
}

function texts(blocks: ElnBlock[], section: ElnBlock['section']): string[] {
  return blocks.filter((block) => block.section === section).map((block) => capitalizeFirstLetter(block.text));
}

function orderedDeviations(items: ElnDeviation[]): ElnDeviation[] {
  return [...items].sort((a, b) => compareStep(a.stepNumber, b.stepNumber));
}

function compareStep(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff) return diff;
  }
  return 0;
}

function spokenTableLines(record: SessionRecord, section: string, addendum = false): string[] {
  const tables = (record.eln?.dataTables ?? []).filter((table) => table.section === section && Boolean(table.addendum) === addendum);
  return tables.flatMap((table) => {
    const header = `| ${table.headers.join(' | ')} |`;
    const rule = `| ${table.headers.map(() => '---').join(' | ')} |`;
    const rows = table.rows.map((row) => `| ${table.headers.map((_, index) => {
      const cell = row.cells[index];
      const text = (cell?.text || (cell?.uncertain ? '[unplaced]' : '')).replace(/\|/g, '\\|');
      return text;
    }).join(' | ')} |`);
    return [`### ${table.title}`, '', header, rule, ...rows, ''];
  });
}

function attachmentLines(record: SessionRecord, addendum: boolean): string[] {
  const files = (record.attachments ?? record.eln?.attachments ?? []).filter((file) => Boolean(file.addendum) === addendum);
  if (files.length === 0) return [];
  return [
    addendum ? '## Addendum attachments' : '## Attachments',
    '',
    ...files.map((file) => `- ${file.name} · ${formatBytes(file.size)} · ${file.section ?? 'entry'} · SHA-256 ${file.sha256}`),
    '',
  ];
}

function spokenTableParagraphs(record: SessionRecord, addendum: boolean): Array<Paragraph | Table> {
  const tables = (record.eln?.dataTables ?? []).filter((table) => Boolean(table.addendum) === addendum);
  const paragraphs: Array<Paragraph | Table> = [];
  for (const table of tables) {
    paragraphs.push(new Paragraph({ text: table.title, heading: HeadingLevel.HEADING_2 }));
    paragraphs.push(new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({ children: table.headers.map((header) => new TableCell({ children: [new Paragraph({ text: header })] })) }),
        ...table.rows.map((row) => new TableRow({
          children: table.headers.map((_, index) => new TableCell({
            children: [new Paragraph({ text: row.cells[index]?.text || (row.cells[index]?.uncertain ? '[unplaced]' : '') })],
          })),
        })),
      ],
    }));
  }
  return paragraphs;
}

function attachmentParagraphs(record: SessionRecord, addendum: boolean): Paragraph[] {
  const files = (record.attachments ?? record.eln?.attachments ?? []).filter((file) => Boolean(file.addendum) === addendum);
  if (files.length === 0) return [];
  return [
    new Paragraph({ text: addendum ? 'Addendum attachments' : 'Attachments', heading: HeadingLevel.HEADING_1 }),
    ...files.map((file) => new Paragraph({ text: `${file.name} · ${formatBytes(file.size)} · ${file.section ?? 'entry'} · SHA-256 ${file.sha256}` })),
  ];
}

function figureLines(
  record: SessionRecord,
  section: string,
  images: ReadonlyMap<string, Uint8Array>,
  counter: { n: number },
): string[] {
  const photos = record.photos.filter((photo) => {
    if (section === 'addendum') return Boolean(photo.addendum);
    return !photo.addendum && (photo.section ?? 'results') === section;
  });
  return photos.flatMap((photo) => {
    counter.n += 1;
    return figureBlock(photo, counter.n, images.get(photo.id));
  });
}

function figureBlock(photo: { caption: string }, figure: number, bytes: Uint8Array | undefined): string[] {
  const caption = `Figure ${figure}. ${photo.caption || 'Untitled photo'}`;
  if (!bytes) return [caption, ''];
  const mime = bytes[0] === 0x89 ? 'image/png' : 'image/jpeg';
  return [`![${caption}](data:${mime};base64,${bytesToBase64(bytes)})`, '', caption, ''];
}

function figureParagraphs(record: SessionRecord, images: ReadonlyMap<string, Uint8Array>, addendum: boolean): Paragraph[] {
  const photos = record.photos.filter((photo) => Boolean(photo.addendum) === addendum);
  if (photos.length === 0) return [];
  const paragraphs: Paragraph[] = [new Paragraph({ text: addendum ? 'Addendum figures' : 'Figures', heading: HeadingLevel.HEADING_1 })];
  let figure = record.photos.filter((photo) => !photo.addendum).length;
  photos.forEach((photo, index) => {
    const number = addendum ? figure + index + 1 : index + 1;
    const bytes = images.get(photo.id);
    const caption = `Figure ${number}. ${photo.caption || 'Untitled photo'}`;
    if (bytes) {
      const fitted = fitImage(bytes);
      paragraphs.push(new Paragraph({
        children: [new ImageRun({ type: fitted.type, data: bytes, transformation: { width: fitted.width, height: fitted.height }, altText: { description: caption, name: caption } })],
      }));
    }
    paragraphs.push(new Paragraph({ children: [new TextRun({ text: caption, italics: true })] }));
  });
  return paragraphs;
}

function fitImage(bytes: Uint8Array): { type: 'png' | 'jpg'; width: number; height: number } {
  const type = bytes[0] === 0x89 ? 'png' : 'jpg';
  const size = imageSize(bytes);
  const width = Math.max(1, Math.min(480, size.width));
  const height = Math.max(1, Math.round(size.height * (width / Math.max(1, size.width))));
  return { type, width, height };
}

function imageSize(bytes: Uint8Array): { width: number; height: number } {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes.length >= 24) {
    return { width: readUint32(bytes, 16), height: readUint32(bytes, 20) };
  }
  let offset = 2;
  while (offset + 8 < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1];
    if (marker === 0xd8 || marker === 0xd9) {
      offset += 2;
      continue;
    }
    const length = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
      return { width: (bytes[offset + 7] << 8) | bytes[offset + 8], height: (bytes[offset + 5] << 8) | bytes[offset + 6] };
    }
    offset += 2 + length;
  }
  return { width: 480, height: 360 };
}

function readUint32(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function paragraphs(lines: string[]): string[] {
  return lines.length ? [...lines, ''] : [''];
}

function meta(text: string): Paragraph {
  return new Paragraph({ children: [new TextRun({ text, italics: true, size: 20 })] });
}

function italic(text: string): Paragraph {
  return new Paragraph({ children: [new TextRun({ text, italics: true })] });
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
