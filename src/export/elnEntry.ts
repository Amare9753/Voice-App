import { Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { calendarDate, deviationLabel } from '../domain/eln';
import type { ElnBlock, ElnDeviation, MaterialGroup, ProtocolTable, SessionRecord } from '../domain/types';
import { assertSigned } from './gate';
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
  materials: Array<MaterialGroup & { notes: string[][] }>;
  steps: Array<{ number: string; text: string; deviations: string[] }>;
  table: ProtocolTable | null;
  footnotes: string[];
  deviationSummary: string[];
  observations: string[];
  results: string[];
  conclusion: string[];
  signOffDate: string;
}

export function elnEntryView(record: SessionRecord): ElnEntryView {
  assertSigned(record);
  if (!record.eln) throw new Error('This record has no lab-notebook entry.');
  const entry = record.eln;
  const deviations = entry.deviations.filter((item) => item.stepNumber);
  return {
    entryId: entry.entryId,
    project: entry.project,
    title: record.title,
    date: calendarDate(`${entry.recordedOn}T00:00:00.000Z`),
    author: record.signedBy ?? '',
    protocolReference: entry.protocolReference,
    preamble: entry.preamble,
    objective: texts(entry.blocks, 'objective'),
    materials: entry.materials.map((group) => ({
      heading: group.heading,
      items: group.items,
      notes: group.items.map((item) => deviations.filter((deviation) => deviation.materialItem === item).map((deviation) => deviationLabel(deviation))),
    })),
    steps: entry.steps.map((step) => ({
      number: step.number,
      text: step.text,
      deviations: deviations.filter((item) => item.stepNumber === step.number).map((item) => deviationLabel(item)),
    })),
    table: entry.table,
    footnotes: entry.footnotes,
    deviationSummary: entry.deviations.map((item) => summaryLine(item)),
    observations: texts(entry.blocks, 'observations'),
    results: texts(entry.blocks, 'results'),
    conclusion: texts(entry.blocks, 'conclusion'),
    signOffDate: calendarDate(record.signedAt ?? entry.recordedOn),
  };
}

export function renderElnEntryMarkdown(record: SessionRecord): string {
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
  lines.push('## 1. Objective', '', ...paragraphs(view.objective));
  lines.push('## 2. Materials', '');
  for (const group of view.materials) {
    lines.push(`### ${group.heading}`, '');
    group.items.forEach((item, index) => {
      lines.push(`- ${item}`);
      for (const note of group.notes[index] ?? []) lines.push(`  - ${note}`);
    });
    lines.push('');
  }
  lines.push('## 3. Procedure', '');
  for (const step of view.steps) {
    lines.push(`${step.number}. ${step.text}`, '');
    for (const note of step.deviations) lines.push(`> ${note}`, '');
  }
  if (view.table) {
    lines.push(`## 4. ${view.table.title}`, '');
    lines.push(`| ${view.table.headers.join(' | ')} |`);
    lines.push(`| ${view.table.headers.map(() => '---').join(' | ')} |`);
    for (const row of view.table.rows) lines.push(`| ${row.join(' | ')} |`);
    lines.push('');
    for (const note of view.footnotes) lines.push(note);
    lines.push('');
  }
  lines.push('## 5. Observations', '');
  if (view.deviationSummary.length) {
    lines.push('Protocol deviations', '');
    for (const line of view.deviationSummary) lines.push(`- ${line}`);
    lines.push('');
  }
  lines.push(...paragraphs(view.observations));
  lines.push('## 6. Results', '', ...paragraphs(view.results));
  lines.push('## 7. Conclusion', '', ...paragraphs(view.conclusion));
  lines.push(
    '## Sign-off',
    '',
    `Performed by: ${view.author}`,
    'Signature: ______________________________',
    `Date: ${view.signOffDate}`,
    '',
    'Witnessed/Reviewed by: ______________________________',
    'Signature: ______________________________',
    'Date: ______________________________',
    '',
    `${view.entryId}`,
    'Recorded in Voice-App',
    '',
  );
  return lines.join('\n');
}

export function renderElnEntryJson(record: SessionRecord): string {
  const view = elnEntryView(record);
  return `${JSON.stringify({ schema: 'core-capture.eln-entry.v1', schemaVersion: '1.0.0', generator: 'Core Capture', entry: view }, null, 2)}\n`;
}

export async function renderElnEntryDocx(record: SessionRecord): Promise<Uint8Array> {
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
    group.items.forEach((item, index) => {
      children.push(new Paragraph({ text: item }));
      for (const note of group.notes[index] ?? []) children.push(italic(note));
    });
  }
  children.push(new Paragraph({ text: '3. Procedure', heading: HeadingLevel.HEADING_1 }));
  for (const step of view.steps) {
    children.push(new Paragraph({ text: `${step.number}. ${step.text}` }));
    for (const note of step.deviations) children.push(italic(note));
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
  if (view.deviationSummary.length) {
    children.push(new Paragraph({ text: 'Protocol deviations' }));
    for (const line of view.deviationSummary) children.push(new Paragraph({ text: line }));
  }
  for (const text of view.observations) children.push(new Paragraph({ text }));
  children.push(new Paragraph({ text: '6. Results', heading: HeadingLevel.HEADING_1 }));
  for (const text of view.results) children.push(new Paragraph({ text }));
  children.push(new Paragraph({ text: '7. Conclusion', heading: HeadingLevel.HEADING_1 }));
  for (const text of view.conclusion) children.push(new Paragraph({ text }));
  children.push(
    new Paragraph({ text: 'Sign-off', heading: HeadingLevel.HEADING_1 }),
    new Paragraph({ text: `Performed by: ${view.author}` }),
    new Paragraph({ text: 'Signature: ______________________________' }),
    new Paragraph({ text: `Date: ${view.signOffDate}` }),
    new Paragraph({ text: 'Witnessed/Reviewed by: ______________________________' }),
    new Paragraph({ text: 'Signature: ______________________________' }),
    new Paragraph({ text: 'Date: ______________________________' }),
    new Paragraph({ text: 'Recorded in Voice-App' }),
  );
  const buffer = await Packer.toBuffer(new Document({ sections: [{ children }] }));
  return new Uint8Array(buffer);
}

export async function renderElnEntryPdf(record: SessionRecord): Promise<Uint8Array> {
  const view = elnEntryView(record);
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const italic = await doc.embedFont(StandardFonts.TimesRomanItalic);
  const pageWidth = 612;
  const pageHeight = 792;
  const margin = 54;
  const headerHeight = 176;
  const ink = rgb(0.08, 0.08, 0.08);
  const grey = rgb(0.28, 0.28, 0.28);
  const line = rgb(0.35, 0.35, 0.35);
  const pages: PDFPage[] = [];
  let page = doc.addPage([pageWidth, pageHeight]);
  pages.push(page);
  let y = pageHeight - margin - headerHeight - 18;

  const contentWidth = () => pageWidth - margin * 2;
  const ensure = (height: number) => {
    if (y - height >= margin + 28) return;
    page = doc.addPage([pageWidth, pageHeight]);
    pages.push(page);
    y = pageHeight - margin - headerHeight - 18;
  };
  const draw = (text: string, size: number, face: PDFFont, color = ink, gap = 3) => {
    const words = toPdfSafeText(text).split(/\s+/).filter(Boolean);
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
    const rows = wrap(toPdfSafeText(text).split(/\s+/).filter(Boolean), face, size, inner);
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
  section('2. Materials');
  for (const group of view.materials) {
    draw(group.heading, 11, bold, ink, 2);
    group.items.forEach((item, index) => {
      draw(`- ${item}`, 11, font, ink, 1);
      for (const note of group.notes[index] ?? []) noteBox(note);
    });
  }
  section('3. Procedure');
  for (const step of view.steps) {
    draw(`${step.number}. ${step.text}`, 11, font, ink, 2);
    for (const note of step.deviations) noteBox(note);
  }
  if (view.table && view.table.headers.length) {
    section(`4. ${view.table.title}`);
    drawTable(view.table);
    for (const footnote of view.footnotes) draw(footnote, 9, italic, grey, 1);
  }
  section('5. Observations');
  if (view.deviationSummary.length) {
    draw('Protocol deviations', 11, bold, ink, 2);
    for (const item of view.deviationSummary) draw(item, 11, font);
  }
  for (const text of view.observations) draw(text, 11, font);
  section('6. Results');
  for (const text of view.results) draw(text, 11, font);
  section('7. Conclusion');
  for (const text of view.conclusion) draw(text, 11, font);
  section('Sign-off');
  draw(`Performed by: ${view.author}`, 11, font, ink, 1);
  draw('Signature: ______________________________', 11, font, ink, 1);
  draw(`Date: ${view.signOffDate}`, 11, font, ink, 6);
  draw('Witnessed/Reviewed by: ______________________________', 11, font, ink, 1);
  draw('Signature: ______________________________', 11, font, ink, 1);
  draw('Date: ______________________________', 11, font);

  const total = pages.length;
  pages.forEach((item, index) => stamp(item, index, total));
  return doc.save();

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
        page.drawText(toPdfSafeText(cell).slice(0, 42), { x: x + 3, y: y, size: 8, font: row === rows[0] ? bold : font, color: ink });
        x += width;
      });
      y -= height;
    }
    y -= 6;
  }

  function stamp(item: PDFPage, index: number, count: number) {
    const top = pageHeight - margin;
    item.drawRectangle({
      x: margin,
      y: top - headerHeight,
      width: contentWidth(),
      height: headerHeight,
      borderWidth: 0.8,
      borderColor: ink,
    });
    const rows: Array<[string, string]> = [
      ['Notebook / Entry ID', view.entryId],
      ['Project', view.project || ''],
      ['Experiment title', view.title],
      ['Date', view.date],
      ['Author', view.author],
      ['Protocol reference', view.protocolReference],
      ['Page', `Page ${index + 1} of ${count}`],
    ];
    let rowY = top - 16;
    for (const row of rows) {
      item.drawText(row[0], { x: margin + 8, y: rowY, size: 9, font: bold, color: ink });
      const valueLines = wrap(toPdfSafeText(row[1] || ' ').split(/\s+/).filter(Boolean), font, 9, 300).slice(0, 2);
      valueLines.forEach((value, lineIndex) => {
        item.drawText(value, { x: margin + 150, y: rowY - lineIndex * 11, size: 9, font, color: ink });
      });
      rowY -= valueLines.length > 1 ? 28 : 18;
    }
    const footer = `${view.entryId}    ${index + 1}    Recorded in Voice-App`;
    item.drawText(footer, { x: margin, y: 28, size: 8, font, color: grey });
  }
}

function texts(blocks: ElnBlock[], section: ElnBlock['section']): string[] {
  return blocks.filter((block) => block.section === section).map((block) => block.text);
}

function summaryLine(item: ElnDeviation): string {
  return item.stepNumber ? `Step ${item.stepNumber}: ${item.text}` : `Unassigned: ${item.text}`;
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
