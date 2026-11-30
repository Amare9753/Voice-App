import { getDocument, GlobalWorkerOptions, type PDFPageProxy } from 'pdfjs-dist';
import { splitProtocolSteps, stepsFromDrafts } from '@core/domain/protocol';
import type { Protocol, ProtocolStep } from '@core/domain/types';
import { recognizeImage } from '../ocr/ocrWeb';

export interface ReadProtocolResult {
  title: string;
  intro: string;
  steps: ProtocolStep[];
  numbering: 'detected' | 'inferred';
  textSource: Protocol['textSource'];
  text: string;
}

export async function readProtocolPdf(bytes: Uint8Array, fileName: string, nextId: () => string): Promise<ReadProtocolResult> {
  const base = import.meta.env.BASE_URL;
  GlobalWorkerOptions.workerSrc = `${base}pdfjs/pdf.worker.min.mjs`;
  const task = getDocument({
    data: bytes.slice(),
    cMapUrl: `${base}pdfjs/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${base}pdfjs/standard_fonts/`,
    disableRange: true,
    disableStream: true,
    isEvalSupported: false,
    useSystemFonts: false,
  });
  try {
    const pdf = await task.promise;
    const pageTexts: string[] = [];
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const page = await pdf.getPage(number);
      pageTexts.push(await textFromPage(page));
    }
    let text = pageTexts.join('\n').trim();
    let textSource: Protocol['textSource'] = 'pdf-text';
    if (text.replace(/\s+/g, '').length < 24) {
      const ocrPages: string[] = [];
      for (let number = 1; number <= pdf.numPages; number += 1) {
        const page = await pdf.getPage(number);
        const image = await renderPage(page);
        const ocr = await recognizeImage(image);
        ocrPages.push(ocr.text);
      }
      text = ocrPages.join('\n').trim();
      textSource = 'ocr';
    }
    if (!text) throw new Error('No text could be read from this PDF.');
    const parsed = splitProtocolSteps(text);
    const steps = stepsFromDrafts(parsed.steps, nextId);
    if (steps.length === 0) throw new Error('No steps could be read from this PDF.');
    return {
      title: protocolTitle(fileName, parsed.intro),
      intro: parsed.intro,
      steps,
      numbering: parsed.numbering,
      textSource,
      text,
    };
  } finally {
    await task.destroy().catch(() => undefined);
  }
}

async function textFromPage(page: PDFPageProxy): Promise<string> {
  const content = await page.getTextContent();
  const rows: Array<{ y: number; text: string }> = [];
  for (const item of content.items) {
    if (!item || typeof item !== 'object' || !('str' in item)) continue;
    const text = String((item as { str: string }).str);
    if (!text) continue;
    const transform = (item as { transform?: number[] }).transform;
    const y = Math.round(transform?.[5] ?? rows.length * -1);
    const current = rows[rows.length - 1];
    if (current && Math.abs(current.y - y) <= 2) current.text += text;
    else rows.push({ y, text });
  }
  return rows.map((row) => row.text.trim()).filter(Boolean).join('\n');
}

async function renderPage(page: PDFPageProxy): Promise<Blob> {
  const viewport = page.getViewport({ scale: 1.5 });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser could not draw the protocol page.');
  await page.render({ canvasContext: context, viewport }).promise;
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((value) => (value ? resolve(value) : reject(new Error('This browser could not draw the protocol page.'))), 'image/png');
  });
  canvas.width = 0;
  canvas.height = 0;
  return blob;
}

function protocolTitle(fileName: string, intro: string): string {
  const fromName = fileName.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim();
  if (intro && intro.length <= 80) return intro;
  return fromName || 'Protocol';
}
