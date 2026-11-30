import { canonicalStep, findStep } from './protocol';
import type { ElnBlock, ElnDeviation, ElnSectionId, MaterialGroup, ProtocolStep } from './types';

const CONTENT_SECTIONS = new Set<ElnSectionId>(['objective', 'observations', 'results', 'conclusion']);

const KEYWORD =
  /\b(step-by-step protocol|objective|materials|procedure|observations|results|conclusion)\b\s*[:.;\-—]?\s*/gi;

const ONES: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

const MATERIAL_NOUNS = ['tubes', 'primer', 'buffer', 'polymerase', 'dntp', 'water', 'oil', 'agarose', 'marker', 'stain'];

export function routeElnTranscript(input: {
  transcript: string;
  openSection: ElnSectionId | null;
  steps: ProtocolStep[];
  materials: MaterialGroup[];
  utteranceId: string;
  startedAt: string;
  endedAt: string;
  nextId: () => string;
}): { blocks: ElnBlock[]; deviations: ElnDeviation[]; openSection: ElnSectionId | null } {
  const transcript = input.transcript.replace(/\s+/g, ' ').trim();
  const blocks: ElnBlock[] = [];
  const deviations: ElnDeviation[] = [];
  if (!transcript) return { blocks, deviations, openSection: input.openSection };

  const marks = [...transcript.matchAll(KEYWORD)].map((match) => ({
    section: sectionForKeyword(match[1] ?? ''),
    start: match.index ?? 0,
    end: (match.index ?? 0) + match[0].length,
  }));

  let openSection = input.openSection;
  const pieces: Array<{ section: ElnSectionId | null; text: string }> = [];
  if (marks.length === 0) {
    pieces.push({ section: openSection, text: transcript });
  } else {
    const lead = transcript.slice(0, marks[0]?.start ?? 0).trim();
    if (lead) pieces.push({ section: openSection, text: lead });
    marks.forEach((mark, index) => {
      const end = marks[index + 1]?.start ?? transcript.length;
      pieces.push({ section: mark.section, text: transcript.slice(mark.end, end).trim() });
    });
  }

  for (const piece of pieces) {
    const sentences = splitSentences(piece.text);
    const kept: string[] = [];
    for (const sentence of sentences) {
      const deviation = readDeviation(sentence);
      if (deviation) {
        for (const number of deviation.numbers) {
          const match = findStep(input.steps, number);
          const materialItem = materialLine(deviation.note, input.materials);
          deviations.push({
            id: input.nextId(),
            utteranceId: input.utteranceId,
            stepNumber: match ? match.number : null,
            parsedStepNumber: number,
            text: deviation.note,
            rawText: sentence,
            startedAt: input.startedAt,
            endedAt: input.endedAt,
            status: match ? 'matched' : 'unmatched',
            materialItem,
          });
        }
        continue;
      }
      if (sentence.trim()) kept.push(sentence.trim());
    }
    const prose = kept.join(' ').trim();
    if (!prose) {
      if (piece.section && CONTENT_SECTIONS.has(piece.section)) openSection = piece.section;
      continue;
    }
    const routed = piece.section && CONTENT_SECTIONS.has(piece.section) ? piece.section : null;
    blocks.push({
      id: input.nextId(),
      section: routed ?? 'unmatched',
      text: prose,
      rawText: prose,
      utteranceId: input.utteranceId,
      startedAt: input.startedAt,
      endedAt: input.endedAt,
    });
    if (routed) openSection = routed;
  }
  return { blocks, deviations, openSection };
}

export function deviationLabel(item: Pick<ElnDeviation, 'stepNumber' | 'text'>): string {
  return item.stepNumber ? `Deviation from step ${item.stepNumber}: ${item.text}` : `Deviation: ${item.text}`;
}

export function materialDeviationLabel(item: Pick<ElnDeviation, 'stepNumber' | 'text'>): string {
  return item.stepNumber ? `Deviation (step ${item.stepNumber}): ${item.text}` : `Deviation: ${item.text}`;
}

export function capitalizeFirstLetter(text: string): string {
  const chars = Array.from(text);
  const index = chars.findIndex((char) => /\p{L}/u.test(char));
  if (index < 0) return text;
  chars[index] = chars[index].toLocaleUpperCase('en-US');
  return chars.join('');
}

export function nextEntryId(existing: string[], year: number): string {
  let max = 0;
  const pattern = new RegExp(`^ELN-${year}-(\\d+)$`);
  for (const id of existing) {
    const match = id.match(pattern);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `ELN-${year}-${String(max + 1).padStart(4, '0')}`;
}

export function calendarDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${date.getUTCDate()} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

function sectionForKeyword(keyword: string): ElnSectionId {
  const folded = keyword.toLowerCase();
  if (folded === 'step-by-step protocol' || folded === 'procedure') return 'procedure';
  if (folded === 'observations') return 'observations';
  if (folded === 'results') return 'results';
  if (folded === 'conclusion') return 'conclusion';
  if (folded === 'materials') return 'materials';
  return 'objective';
}

function splitSentences(text: string): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  return cleaned.split(/(?<=[.!?])\s+/).map((part) => part.trim()).filter(Boolean);
}

function readDeviation(sentence: string): { numbers: string[]; note: string } | null {
  const match = sentence.match(/^(?:in\s+)?steps?\s+(.+)$/i);
  if (!match) return null;
  const rest = match[1] ?? '';
  const tokens = rest.match(/[A-Za-z]+|\d+(?:\.\d+)*/g) ?? [];
  const numbers: string[] = [];
  let used = 0;
  let index = 0;
  while (index < tokens.length) {
    const parsed = readNumber(tokens, index);
    if (!parsed) break;
    numbers.push(parsed.number);
    used = parsed.consumedChars;
    index = parsed.next;
    const separator = tokens[index]?.toLowerCase();
    if (separator === 'and' || separator === 'or') {
      index += 1;
      continue;
    }
    break;
  }
  if (numbers.length === 0) return null;
  const consumed = tokens.slice(0, index).join(' ');
  const note = rest.slice(rest.toLowerCase().indexOf(consumed.toLowerCase()) + consumed.length).replace(/^[\s,;:.-]+/, '').trim();
  if (!note) return null;
  void used;
  return { numbers, note };
}

function readNumber(tokens: string[], index: number): { number: string; next: number; consumedChars: number } | null {
  const token = tokens[index];
  if (!token) return null;
  if (/^\d+(?:\.\d+)*$/.test(token)) return { number: canonicalStep(token), next: index + 1, consumedChars: token.length };
  const tens = TENS[token.toLowerCase()];
  const ones = ONES[token.toLowerCase()];
  if (tens === undefined && ones === undefined) return null;
  let value = tens ?? ones ?? 0;
  let next = index + 1;
  if (tens !== undefined) {
    const follow = tokens[next]?.toLowerCase();
    if (follow && ONES[follow] !== undefined && ONES[follow] < 10) {
      value = tens + ONES[follow];
      next += 1;
    }
  }
  if (tokens[next]?.toLowerCase() === 'point') {
    const fraction = readNumber(tokens, next + 1);
    if (fraction && !fraction.number.includes('.')) {
      return { number: `${value}.${fraction.number}`, next: fraction.next, consumedChars: 0 };
    }
  }
  return { number: String(value), next, consumedChars: 0 };
}

function materialLine(note: string, materials: MaterialGroup[]): string | null {
  const folded = note.toLowerCase();
  const nouns = MATERIAL_NOUNS.filter((noun) => folded.includes(noun));
  if (nouns.length === 0) return null;
  if (!/\d/.test(folded) && !/\b(instead|were|was)\b/.test(folded)) return null;
  for (const group of materials) {
    for (const item of group.items) {
      const line = item.toLowerCase();
      if (nouns.some((noun) => line.includes(noun))) return item;
    }
  }
  return null;
}
