import { describe, expect, it } from 'vitest';
import { sequentialIds } from './ids';
import { applyTranscript } from './interpret';
import {
  mergeStepWithNext,
  parseStepModifications,
  renumberSteps,
  splitProtocolSteps,
  splitStep,
  stepsFromDrafts,
} from './protocol';
import { attachProtocol, createEmptySession } from './session';
import type { Protocol } from './types';
import { vocabularyFromSeed } from './vocabulary';

const STEPS = stepsFromDrafts(
  [
    { number: '1', text: 'Add 5 mL lysis buffer.' },
    { number: '2', text: 'Incubate 10 minutes.' },
    { number: '2.1', text: 'Check that the pellet has resuspended.' },
    { number: '3', text: 'Centrifuge for 5 minutes.' },
    { number: '4', text: 'Record the recovered volume.' },
    { number: '5', text: 'Store the supernatant.' },
  ],
  sequentialIds('step').next,
);

describe('protocol steps', () => {
  it('splits numbered lines, step labels, and nested numbers', () => {
    const parsed = splitProtocolSteps(`
Lysis
1. Add 5 mL lysis buffer.
2) Incubate 10 minutes.
2.1. Check that the pellet has resuspended.
Step 3: Centrifuge for 5 minutes.
Step 4 Record the recovered volume.
`);
    expect(parsed.numbering).toBe('detected');
    expect(parsed.intro).toBe('Lysis');
    expect(parsed.steps.map((step) => `${step.number} ${step.text}`)).toEqual([
      '1 Add 5 mL lysis buffer.',
      '2 Incubate 10 minutes.',
      '2.1 Check that the pellet has resuspended.',
      '3 Centrifuge for 5 minutes.',
      '4 Record the recovered volume.',
    ]);
  });

  it('numbers plain paragraphs when the PDF has no step markers', () => {
    const parsed = splitProtocolSteps('Thaw the cells.\n\nAdd the buffer.');
    expect(parsed.numbering).toBe('inferred');
    expect(parsed.steps.map((step) => step.number)).toEqual(['1', '2']);
  });

  it('merges, splits, and renumbers steps without losing the parsed wording', () => {
    const merged = mergeStepWithNext(STEPS, STEPS[0].id);
    expect(merged[0]?.text).toContain('Add 5 mL lysis buffer.');
    expect(merged[0]?.text).toContain('Incubate 10 minutes.');
    expect(merged[0]?.sourceText).toBe('Add 5 mL lysis buffer.');
    const split = splitStep(STEPS, STEPS[1].id, 'step-new');
    expect(split).toHaveLength(STEPS.length + 1);
    expect(split[1]?.text.length).toBeGreaterThan(0);
    expect(split[2]?.sourceText).toBe('');
    const renumbered = renumberSteps(STEPS);
    expect(renumbered.map((step) => step.number)).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(renumbered[2]?.sourceNumber).toBe('2.1');
  });
});

describe('spoken step modifications', () => {
  const base = {
    steps: STEPS,
    utteranceId: 'utt-1',
    startedAt: '2026-04-02T15:00:00.000Z',
    endedAt: '2026-04-02T15:00:08.000Z',
  };

  it('attaches digits, spoken numbers, nested steps, and shared steps', () => {
    const ids = sequentialIds('mod');
    const modifications = parseStepModifications({
      ...base,
      transcript: 'step 4, I used 10 mL instead of 5 mL. step four, same change. step 2.1, incubated longer. steps 3 and 5, skipped the wash.',
      nextId: () => ids.next(),
    });
    expect(modifications.map((item) => [item.stepNumber, item.text, item.status])).toEqual([
      ['4', 'I used 10 mL instead of 5 mL.', 'matched'],
      ['4', 'same change.', 'matched'],
      ['2.1', 'incubated longer.', 'matched'],
      ['3', 'skipped the wash.', 'matched'],
      ['5', 'skipped the wash.', 'matched'],
    ]);
  });

  it('reads step two point one and flags text that names no step', () => {
    const ids = sequentialIds('mod');
    const modifications = parseStepModifications({
      ...base,
      transcript: 'the tube label was unreadable. step two point one, incubated 20 minutes instead of 10. steps three and five, skipped the wash.',
      nextId: () => ids.next(),
    });
    expect(modifications[0]).toMatchObject({
      stepNumber: null,
      status: 'unmatched',
      text: 'the tube label was unreadable.',
    });
    expect(modifications[1]).toMatchObject({ stepNumber: '2.1', status: 'matched', text: 'incubated 20 minutes instead of 10.' });
    expect(modifications.slice(2).map((item) => item.stepNumber)).toEqual(['3', '5']);
  });

  it('keeps an unknown step number for the researcher to reassign', () => {
    const modifications = parseStepModifications({
      ...base,
      transcript: 'step 9, used the backup tube.',
      nextId: sequentialIds('mod').next,
    });
    expect(modifications[0]).toMatchObject({
      stepNumber: null,
      parsedStepNumber: '9',
      status: 'unmatched',
      text: 'used the backup tube.',
    });
  });

  it('stores several modifications from one recording on the session', () => {
    const protocol: Protocol = {
      id: 'proto-1',
      title: 'Lysis',
      fileName: 'lysis.pdf',
      createdAt: '2026-04-02T14:00:00.000Z',
      updatedAt: '2026-04-02T14:00:00.000Z',
      textSource: 'pdf-text',
      numbering: 'detected',
      intro: '',
      steps: STEPS,
    };
    let record = createEmptySession({ id: 's1', title: 'Bench', now: '2026-04-02T15:00:00.000Z' });
    record = attachProtocol(record, protocol, '2026-04-02T15:00:00.000Z');
    record = applyTranscript(record, {
      rawText: 'step four, I used 10 mL instead of 5 mL. step 2.1, incubated longer. the cap was loose.',
      vocabulary: vocabularyFromSeed(),
      startedAt: '2026-04-02T15:01:00.000Z',
      endedAt: '2026-04-02T15:01:06.000Z',
      confidence: 0.9,
      audioUri: 'idb:audio:clip',
      audioStartMs: 0,
      audioEndMs: 6000,
      createdBy: 'speech',
    }, sequentialIds('utt')).record;
    expect(record.modifications.map((item) => [item.stepNumber, item.status])).toEqual([
      ['4', 'matched'],
      ['2.1', 'matched'],
      [null, 'unmatched'],
    ]);
    expect(record.modifications[2]?.text).toBe('the cap was loose.');
    expect(record.protocol?.fileName).toBe('lysis.pdf');
  });
});
