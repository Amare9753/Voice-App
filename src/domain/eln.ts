import { parseNumberExpression, formatNumber, NUMBER_WORD } from './numbers';
import { canonicalStep, findStep } from './protocol';
import type { ElnBlock, ElnDeviation, ElnSectionId, ProtocolStep } from './types';

const KEYWORD = 'step-by-step protocol|objectives?|aims?|goals?|materials|protocols?|procedures?|methods?|observations?|results?|conclusions?|notes?';
const START_KEYWORD = new RegExp(`^(?:${KEYWORD})\\b\\s*[:.]?\\s*`, 'i');
const NUMBER_SPAN = `(?:\\b\\d+(?:\\.\\d+)?|\\b(?:${NUMBER_WORD})\\b(?:\\s+\\b(?:${NUMBER_WORD})\\b){0,6})`;

const ONES: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

export function routeElnTranscript(input: {
  transcript: string;
  openSection: ElnSectionId | null;
  steps: ProtocolStep[];
  utteranceId: string;
  startedAt: string;
  endedAt: string;
  nextId: () => string;
}): { blocks: ElnBlock[]; deviations: ElnDeviation[]; openSection: ElnSectionId | null } {
  const transcript = stripFillers(input.transcript).replace(/\s+/g, ' ').trim();
  const blocks: ElnBlock[] = [];
  const deviations: ElnDeviation[] = [];
  if (!transcript) return { blocks, deviations, openSection: input.openSection };

  let openSection = input.openSection;
  for (const sentence of splitSentences(transcript)) {
    for (const fragment of keywordFragments(sentence)) {
      if (fragment.keyword) openSection = fragment.keyword;
      const step = fragment.keyword === null || fragment.keyword === 'procedure' ? extractStep(fragment.text) : null;
      if (step) {
        const note = cleanNotebookSentence(dropLeadingI(step.note));
        for (const number of step.numbers) {
          const match = findStep(input.steps, number);
          deviations.push({
            id: input.nextId(),
            utteranceId: input.utteranceId,
            stepNumber: match ? match.number : null,
            parsedStepNumber: number,
            text: note,
            rawText: sentence,
            startedAt: input.startedAt,
            endedAt: input.endedAt,
            status: match ? 'matched' : 'unmatched',
            materialItem: null,
          });
        }
        continue;
      }
      const prose = cleanNotebookSentence(fragment.text);
      if (!prose) continue;
      blocks.push({
        id: input.nextId(),
        section: openSection ?? 'unmatched',
        text: prose,
        rawText: sentence,
        utteranceId: input.utteranceId,
        startedAt: input.startedAt,
        endedAt: input.endedAt,
      });
    }
  }
  return { blocks, deviations, openSection };
}

export function cleanNotebookSentence(text: string): string {
  let value = stripFillers(text).replace(/\s+/g, ' ').trim();
  if (!value) return '';
  value = value.replace(new RegExp(`(${NUMBER_SPAN})\\s*kb\\b`, 'gi'), (_, raw: string) => `${digit(raw)} kb`);
  value = value.replace(new RegExp(`(${NUMBER_SPAN})\\s*base\\s+pairs\\b`, 'gi'), (_, raw: string) => `${digit(raw)} bp`);
  value = value.replace(new RegExp(`(${NUMBER_SPAN})\\s*bp\\b`, 'gi'), (_, raw: string) => `${digit(raw)} bp`);
  value = value.replace(new RegExp(`(${NUMBER_SPAN})\\s*microlit(?:er|re)s?\\b`, 'gi'), (_, raw: string) => `${digit(raw)} µL`);
  value = value.replace(new RegExp(`(${NUMBER_SPAN})\\s*millilit(?:er|re)s?\\b`, 'gi'), (_, raw: string) => `${digit(raw)} mL`);
  value = value.replace(new RegExp(`(${NUMBER_SPAN})\\s*micrograms?\\b`, 'gi'), (_, raw: string) => `${digit(raw)} µg`);
  value = value.replace(new RegExp(`(${NUMBER_SPAN})\\s*micromolars?\\b`, 'gi'), (_, raw: string) => `${digit(raw)} µM`);
  value = value.replace(new RegExp(`(${NUMBER_SPAN})\\s*millimolars?\\b`, 'gi'), (_, raw: string) => `${digit(raw)} mM`);
  value = value.replace(new RegExp(`(${NUMBER_SPAN})\\s*minutes?\\b`, 'gi'), (_, raw: string) => `${digit(raw)} min`);
  value = value.replace(new RegExp(`(${NUMBER_SPAN})\\s*seconds?\\b`, 'gi'), (_, raw: string) => `${digit(raw)} s`);
  value = value.replace(new RegExp(`(${NUMBER_SPAN})\\s*x\\s*g\\b`, 'gi'), (_, raw: string) => `${digit(raw)} × g`);
  value = value.replace(/\brpm\b/gi, 'rpm');
  value = value.replace(/\bdegrees?(?:\s+celsius|\s+c)\b/gi, '°C');
  value = value.replace(/\s+/g, ' ').trim();
  value = capitalizeFirstLetter(value);
  if (!/[.!?]$/.test(value)) value = `${value}.`;
  return value;
}

export function adjustmentLabel(item: Pick<ElnDeviation, 'stepNumber' | 'text'>): string {
  return item.stepNumber ? `Adjustment (step ${item.stepNumber}): ${item.text}` : `Adjustment: ${item.text}`;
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

function keywordFragments(sentence: string): Array<{ keyword: ElnSectionId | null; text: string }> {
  const fragments: Array<{ keyword: ElnSectionId | null; text: string }> = [];
  let rest = sentence.trim();
  let keyword: ElnSectionId | null = null;
  const start = rest.match(START_KEYWORD);
  if (start) {
    keyword = sectionForKeyword(start[0]);
    rest = rest.slice(start[0].length).trim();
  }
  const colon = new RegExp(`\\b(?:${KEYWORD})\\s*:\\s*`, 'i');
  const found = rest.match(colon);
  if (found && found.index !== undefined && found.index > 0) {
    fragments.push({ keyword, text: rest.slice(0, found.index).trim() });
    keyword = sectionForKeyword(found[0]);
    rest = rest.slice(found.index + found[0].length).trim();
  }
  fragments.push({ keyword, text: rest });
  return fragments.filter((fragment) => fragment.text || fragment.keyword);
}

function sectionForKeyword(keyword: string): ElnSectionId {
  const folded = keyword.toLowerCase();
  if (/step-by-step|^protocol|^procedure|^method/.test(folded)) return 'procedure';
  if (/^observation|^note/.test(folded)) return 'observations';
  if (/^result/.test(folded)) return 'results';
  if (/^conclusion/.test(folded)) return 'conclusion';
  if (/^material/.test(folded)) return 'materials';
  return 'objective';
}

function stripFillers(text: string): string {
  return text.replace(/\b(?:um|uh)\b[,.]?/gi, ' ');
}

function dropLeadingI(text: string): string {
  return text.replace(/^I\s+(?=[a-z])/, '');
}

function digit(raw: string): string {
  const parsed = parseNumberExpression(raw);
  if (parsed === null) return raw.trim();
  return formatNumber(parsed);
}

function splitSentences(text: string): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  return cleaned.split(/(?<=[.!?])\s+/).map((part) => part.trim()).filter(Boolean);
}

function extractStep(sentence: string): { numbers: string[]; note: string } | null {
  const tokens = [...sentence.matchAll(/[A-Za-z]+|\d+(?:\.\d+)*/g)].map((match) => ({
    text: match[0],
    lower: match[0].toLowerCase(),
    start: match.index ?? 0,
    end: (match.index ?? 0) + match[0].length,
  }));
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token || (token.lower !== 'step' && token.lower !== 'steps')) continue;
    const list = readStepList(tokens.map((item) => item.text), index + 1);
    if (!list) continue;
    const previous = tokens[index - 1];
    const start = previous?.lower === 'in' ? previous.start : token.start;
    const end = tokens[list.next - 1]?.end ?? token.end;
    const note = `${sentence.slice(0, start)} ${sentence.slice(end)}`.replace(/\s+/g, ' ').replace(/^[\s,;:.-]+|[\s,;:.-]+$/g, '').trim();
    if (!note) return null;
    return { numbers: list.numbers, note };
  }
  return null;
}

function readStepList(words: string[], index: number): { numbers: string[]; next: number } | null {
  const tokens = words;
  const numbers: string[] = [];
  let cursor = index;
  while (cursor < tokens.length) {
    const parsed = readNumber(tokens, cursor);
    if (!parsed) break;
    numbers.push(parsed.number);
    cursor = parsed.next;
    const separator = tokens[cursor]?.toLowerCase();
    if (separator === 'and' || separator === 'or') {
      cursor += 1;
      continue;
    }
    break;
  }
  if (numbers.length === 0) return null;
  return { numbers, next: cursor };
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
