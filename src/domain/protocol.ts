import type { Protocol, ProtocolSnapshot, ProtocolStep, StepModification } from './types';

export interface StepDraft {
  number: string;
  text: string;
}

export interface SplitProtocolText {
  intro: string;
  numbering: 'detected' | 'inferred';
  steps: StepDraft[];
}

const ONES: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};

const TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const STEP_LINE = /^(?:step\s+(\d+(?:\.\d+)*)\s*(?:[:.)-]\s*|\s+)?(.*)|(\d+(?:\.\d+)*)[.)]\s+(.*))$/i;

interface Token {
  text: string;
  lower: string;
  start: number;
  end: number;
}

export function canonicalStep(value: string): string {
  const trimmed = value.trim();
  const parts = trimmed.split('.');
  if (parts.length === 0 || parts.some((part) => !/^\d+$/.test(part))) return trimmed;
  return parts.map((part) => String(Number(part))).join('.');
}

export function splitProtocolSteps(text: string): SplitProtocolText {
  const segments = protocolSegments(text);
  const steps: Array<{ number: string; text: string }> = [];
  const intro: string[] = [];
  let current: { number: string; text: string } | null = null;
  let seenStep = false;

  for (const segment of segments) {
    const parsed = parseStepLine(segment);
    if (parsed) {
      if (current) steps.push(current);
      current = parsed;
      seenStep = true;
      continue;
    }
    if (!seenStep) {
      intro.push(segment);
      continue;
    }
    if (!current) continue;
    current = { number: current.number, text: joinStepText(current.text, segment) };
  }
  if (current) steps.push(current);

  if (steps.length > 0) {
    return {
      intro: collapse(intro.join(' ')),
      numbering: 'detected',
      steps: steps.map((step) => ({ number: canonicalStep(step.number), text: collapse(step.text) })),
    };
  }

  const blocks = text
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n/)
    .map((block) => collapse(block))
    .filter(Boolean);
  const pieces = blocks.length > 1 ? blocks : text.split(/\n/).map((line) => collapse(line)).filter(Boolean);
  return {
    intro: '',
    numbering: 'inferred',
    steps: pieces.map((piece, index) => ({ number: String(index + 1), text: piece })),
  };
}

export function stepsFromDrafts(drafts: StepDraft[], nextId: () => string): ProtocolStep[] {
  return drafts.map((draft, order) => {
    const text = collapse(draft.text);
    const number = canonicalStep(draft.number);
    return {
      id: nextId(),
      number,
      text,
      order,
      sourceNumber: number,
      sourceText: text,
    };
  });
}

export function snapshotFromProtocol(protocol: Protocol): ProtocolSnapshot {
  return {
    protocolId: protocol.id,
    title: protocol.title,
    fileName: protocol.fileName,
    intro: protocol.intro,
    steps: protocol.steps.map((step) => ({ ...step })),
  };
}

export function replaceStep(steps: ProtocolStep[], id: string, patch: { number?: string; text?: string }): ProtocolStep[] {
  return steps.map((step) => {
    if (step.id !== id) return step;
    const number = patch.number === undefined ? step.number : canonicalStep(patch.number) || step.number;
    const text = patch.text === undefined ? step.text : patch.text;
    return { ...step, number, text };
  });
}

export function mergeStepWithNext(steps: ProtocolStep[], id: string): ProtocolStep[] {
  const index = steps.findIndex((step) => step.id === id);
  const next = steps[index + 1];
  const current = steps[index];
  if (!current || !next) return steps;
  const merged: ProtocolStep = {
    ...current,
    text: collapse(`${current.text} ${next.text}`),
  };
  return steps
    .filter((step) => step.id !== next.id)
    .map((step) => (step.id === current.id ? merged : step))
    .map((step, order) => ({ ...step, order }));
}

export function splitStep(steps: ProtocolStep[], id: string, newId: string): ProtocolStep[] {
  const index = steps.findIndex((step) => step.id === id);
  const current = steps[index];
  if (!current) return steps;
  const parts = splitStepText(current.text);
  if (!parts) return steps;
  const created: ProtocolStep = {
    id: newId,
    number: childNumber(current.number, steps),
    text: parts[1],
    order: current.order + 1,
    sourceNumber: '',
    sourceText: '',
  };
  const updated: ProtocolStep = { ...current, text: parts[0] };
  const next = [...steps.slice(0, index), updated, created, ...steps.slice(index + 1)];
  return next.map((step, order) => ({ ...step, order }));
}

export function renumberSteps(steps: ProtocolStep[]): ProtocolStep[] {
  return steps.map((step, order) => ({ ...step, order, number: String(order + 1) }));
}

export function parseStepModifications(input: {
  transcript: string;
  steps: ProtocolStep[];
  utteranceId: string;
  startedAt: string;
  endedAt: string;
  nextId: () => string;
}): StepModification[] {
  const transcript = input.transcript.replace(/\s+/g, ' ').trim();
  if (!transcript) return [];
  const tokens = tokenize(transcript);
  const markers: Array<{ start: number; noteStart: number; numbers: string[] }> = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token || (token.lower !== 'step' && token.lower !== 'steps')) continue;
    const list = readStepList(tokens, index + 1);
    if (!list) continue;
    const noteToken = tokens[list.next];
    markers.push({
      start: token.start,
      noteStart: noteToken ? noteToken.start : transcript.length,
      numbers: list.numbers,
    });
    index = Math.max(index, list.next - 1);
  }

  const modifications: StepModification[] = [];
  const push = (stepNumber: string | null, parsedStepNumber: string | null, text: string, rawText: string) => {
    const note = collapse(text);
    const raw = collapse(rawText);
    if (!note && !raw) return;
    const match = stepNumber ? findStep(input.steps, stepNumber) : undefined;
    modifications.push({
      id: input.nextId(),
      utteranceId: input.utteranceId,
      stepNumber: match ? match.number : null,
      parsedStepNumber,
      text: note || raw,
      sourceText: note || raw,
      rawText: raw || note,
      startedAt: input.startedAt,
      endedAt: input.endedAt,
      status: match ? 'matched' : 'unmatched',
    });
  };

  if (markers.length === 0) {
    push(null, null, transcript, transcript);
    return modifications;
  }

  const prefix = transcript.slice(0, markers[0]?.start ?? 0);
  if (collapse(prefix)) push(null, null, prefix, prefix);

  markers.forEach((marker, index) => {
    const end = markers[index + 1]?.start ?? transcript.length;
    const raw = transcript.slice(marker.start, end);
    const noteBody = transcript.slice(marker.noteStart, end);
    const { note, rest } = takeFirstSentence(noteBody);
    for (const number of marker.numbers) push(number, number, note, raw);
    if (collapse(rest)) push(null, null, rest, rest);
  });
  return modifications;
}

export function findStep(steps: ProtocolStep[], number: string): ProtocolStep | undefined {
  const key = canonicalStep(number);
  return steps.find((step) => canonicalStep(step.number) === key);
}

function protocolSegments(text: string): string[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const segments: string[] = [];
  for (const line of lines) {
    const pieces = line.split(/(?=\s(?:step\s+\d+(?:\.\d+)*\b|\d+(?:\.\d+)*[.)]\s))/i);
    for (const piece of pieces) {
      const trimmed = piece.trim();
      if (trimmed) segments.push(trimmed);
    }
  }
  return segments;
}

function parseStepLine(segment: string): { number: string; text: string } | null {
  const match = segment.match(STEP_LINE);
  if (!match) return null;
  const number = match[1] ?? match[3];
  if (!number) return null;
  return { number, text: (match[2] ?? match[4] ?? '').trim() };
}

function joinStepText(current: string, extra: string): string {
  if (!current) return extra;
  return `${current} ${extra}`;
}

function collapse(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function childNumber(number: string, steps: ProtocolStep[]): string {
  const base = canonicalStep(number);
  let suffix = 1;
  let candidate = `${base}.${suffix}`;
  const taken = new Set(steps.map((step) => canonicalStep(step.number)));
  while (taken.has(candidate)) {
    suffix += 1;
    candidate = `${base}.${suffix}`;
  }
  return candidate;
}

function splitStepText(text: string): [string, string] | null {
  const collapsed = collapse(text);
  if (collapsed.length < 2) return null;
  const midpoint = Math.floor(collapsed.length / 2);
  const boundaries: number[] = [];
  const sentence = /[.!?;]\s+/g;
  let found: RegExpExecArray | null;
  while ((found = sentence.exec(collapsed))) boundaries.push(found.index + found[0].length);
  const sentenceCut = boundaries.sort((a, b) => Math.abs(a - midpoint) - Math.abs(b - midpoint))[0];
  let cut = sentenceCut && sentenceCut > 0 && sentenceCut < collapsed.length ? sentenceCut : collapsed.indexOf(' ', midpoint);
  if (cut <= 0) cut = collapsed.lastIndexOf(' ', midpoint);
  if (cut <= 0 || cut >= collapsed.length - 1) return null;
  const left = collapsed.slice(0, cut).trim();
  const right = collapsed.slice(cut).trim();
  if (!left || !right) return null;
  return [left, right];
}

function tokenize(transcript: string): Token[] {
  const tokens: Token[] = [];
  const pattern = /[A-Za-z]+|\d+(?:\.\d+)*|[,:;]/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(transcript))) {
    tokens.push({
      text: match[0],
      lower: match[0].toLowerCase(),
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  return tokens;
}

function readStepList(tokens: Token[], index: number): { numbers: string[]; next: number } | null {
  const first = readStepNumber(tokens, index);
  if (!first) return null;
  const numbers = [first.number];
  let cursor = first.next;
  while (cursor < tokens.length) {
    const separator = tokens[cursor];
    if (!separator) break;
    if (separator.lower === 'and') {
      const more = readStepNumber(tokens, cursor + 1);
      if (!more) break;
      numbers.push(more.number);
      cursor = more.next;
      continue;
    }
    if (separator.lower === ',') {
      const more = readStepNumber(tokens, cursor + 1);
      if (!more) {
        cursor += 1;
        break;
      }
      numbers.push(more.number);
      cursor = more.next;
      continue;
    }
    if (separator.lower === ':' || separator.lower === ';') {
      cursor += 1;
      break;
    }
    break;
  }
  return { numbers, next: cursor };
}

function readStepNumber(tokens: Token[], index: number): { number: string; next: number } | null {
  const token = tokens[index];
  if (!token) return null;
  if (/^\d+(?:\.\d+)*$/.test(token.lower)) return { number: canonicalStep(token.lower), next: index + 1 };
  const spoken = readSpokenInteger(tokens, index);
  if (!spoken) return null;
  if (tokens[spoken.next]?.lower === 'point') {
    const fraction = readSpokenInteger(tokens, spoken.next + 1);
    if (!fraction) return spoken;
    return { number: `${spoken.number}.${fraction.number}`, next: fraction.next };
  }
  return spoken;
}

function readSpokenInteger(tokens: Token[], index: number): { number: string; next: number } | null {
  const token = tokens[index];
  if (!token) return null;
  if (/^\d+$/.test(token.lower)) return { number: String(Number(token.lower)), next: index + 1 };
  const tens = TENS[token.lower];
  const ones = ONES[token.lower];
  if (tens === undefined && ones === undefined) return null;
  if (tens !== undefined) {
    const next = tokens[index + 1];
    const nextOnes = next ? ONES[next.lower] : undefined;
    if (nextOnes !== undefined && nextOnes < 10) return { number: String(tens + nextOnes), next: index + 2 };
    return { number: String(tens), next: index + 1 };
  }
  return { number: String(ones), next: index + 1 };
}

function takeFirstSentence(value: string): { note: string; rest: string } {
  const cleaned = collapse(value);
  const match = cleaned.match(/^(.+?[.!?])(?:\s+([\s\S]+))?$/);
  if (!match) return { note: cleaned, rest: '' };
  return { note: match[1].trim(), rest: (match[2] ?? '').trim() };
}
