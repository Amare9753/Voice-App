import { describe, expect, it } from 'vitest';
import { parseBenchCommand, signingRequiresTap, VOICE_COMMAND_HELP } from './benchCommands';
import { createEmptySession, startElnEntry } from './session';
import { builtinPcrTemplate } from './pcrTemplate';
import {
  commitSegment,
  joinDictation,
  openGate,
  receiveUtterance,
  scratchLastParagraph,
  undoSnapshot,
} from './voiceControl';

function gate() {
  return openGate(true);
}

function practice() {
  return startElnEntry(
    createEmptySession({ id: 'note', title: 'Colony PCR', now: '2026-12-08T12:00:00.000Z' }),
    builtinPcrTemplate(),
    { entryId: 'ELN-2026-0004', project: 'Cloning', now: '2026-12-08T12:00:00.000Z' },
  );
}

describe('hands-free commands', () => {
  it('parses every listed command and keeps partial sentences out', () => {
    expect(parseBenchCommand('next step')).toEqual({ type: 'next-step' });
    expect(parseBenchCommand('previous step')).toEqual({ type: 'previous-step' });
    expect(parseBenchCommand('go to step 4')).toEqual({ type: 'go-step', step: '4' });
    expect(parseBenchCommand('Voice app, go to step four.')).toEqual({ type: 'go-step', step: '4' });
    expect(parseBenchCommand('section observations')).toEqual({ type: 'go-section', section: 'observations' });
    expect(parseBenchCommand('go to materials')).toEqual({ type: 'go-section', section: 'materials' });
    expect(parseBenchCommand('go to procedure')).toEqual({ type: 'go-section', section: 'procedure' });
    expect(parseBenchCommand('go to objective')).toEqual({ type: 'go-section', section: 'objective' });
    expect(parseBenchCommand('go to results')).toEqual({ type: 'go-section', section: 'results' });
    expect(parseBenchCommand('go to conclusion')).toEqual({ type: 'go-section', section: 'conclusion' });
    expect(parseBenchCommand('go to cycler program')).toEqual({ type: 'go-cycler' });
    expect(parseBenchCommand('enter bench mode')).toEqual({ type: 'enter-bench' });
    expect(parseBenchCommand('exit bench mode')).toEqual({ type: 'exit-bench' });
    expect(parseBenchCommand('start recording')).toEqual({ type: 'start-recording' });
    expect(parseBenchCommand('stop record')).toEqual({ type: 'stop-recording' });
    expect(parseBenchCommand('new table')).toEqual({ type: 'new-table' });
    expect(parseBenchCommand('take photo')).toEqual({ type: 'take-photo' });
    expect(parseBenchCommand('start a two minute timer')).toEqual({ type: 'start-timer', minutes: 2, label: '2 min' });
    expect(parseBenchCommand('cancel timer')).toEqual({ type: 'cancel-timer' });
    expect(parseBenchCommand('review')).toEqual({ type: 'review' });
    expect(parseBenchCommand('export')).toEqual({ type: 'export' });
    expect(parseBenchCommand('sign entry')?.type).toBe('sign-entry');
    expect(parseBenchCommand('scratch that')).toEqual({ type: 'scratch-that' });
    expect(parseBenchCommand('undo')).toEqual({ type: 'undo' });
    expect(parseBenchCommand('what can I say')).toEqual({ type: 'what-can-i-say' });
    expect(parseBenchCommand('where am I')).toEqual({ type: 'where-am-i' });
    expect(parseBenchCommand('stop listening')).toEqual({ type: 'stop-listening' });
    expect(parseBenchCommand('the next step was cloudy')).toBeNull();
    expect(parseBenchCommand('stop')).toBeNull();
    expect(VOICE_COMMAND_HELP.length).toBeGreaterThan(10);
  });

  it('requires a tap before a spoken sign entry can sign', () => {
    const command = parseBenchCommand('sign entry');
    expect(command?.type).toBe('sign-entry');
    expect(command && signingRequiresTap(command)).toBe(true);
    expect(signingRequiresTap({ type: 'start-recording' })).toBe(false);
  });
});

describe('dictation gate', () => {
  it('discards speech outside the gate and does not keep a command log', () => {
    let state = gate();
    const aside = receiveUtterance(state, 'the gel looks odd', true);
    expect(aside.discard).toBe(true);
    expect(aside.paragraph).toBeNull();
    expect(aside.command).toBeNull();
    expect(aside.gate.writing).toBe(false);
    state = aside.gate;
    const command = receiveUtterance(state, 'go to results', true);
    expect(command.command?.type).toBe('go-section');
    expect(command.paragraph).toBeNull();
    expect(command.discard).toBe(true);
    expect(command.gate.chunks).toEqual([]);
  });

  it('joins every chunk between start and stop into one paragraph and strips the commands', () => {
    let state = gate();
    state = receiveUtterance(state, 'start recording', true).gate;
    expect(state.writing).toBe(true);
    state = receiveUtterance(state, 'the pellet is white', true).gate;
    state = receiveUtterance(state, 'after spinning', true).gate;
    const stopped = receiveUtterance(state, 'stop recording', true);
    expect(stopped.command?.type).toBe('stop-recording');
    expect(stopped.paragraph).toBe('the pellet is white after spinning');
    expect(stopped.gate.writing).toBe(false);
    expect(stopped.gate.chunks).toEqual([]);
    expect(joinDictation(['the pellet is white', 'after spinning'])).toBe('the pellet is white after spinning');
    const saved = commitSegment(practice(), stopped.paragraph ?? '', {
      benchStep: null,
      now: '2026-12-08T12:01:00.000Z',
      nextId: sequential('seg'),
    });
    expect(saved.eln?.blocks).toHaveLength(1);
    expect(saved.eln?.blocks[0]?.text).toBe('the pellet is white after spinning');
    expect(saved.utterances).toHaveLength(1);
    expect(saved.commands).toHaveLength(0);
  });

  it('routes a leading section word and files a bench step as one adjustment', () => {
    let state = gate();
    state = receiveUtterance(state, 'start recording', true).gate;
    state = receiveUtterance(state, 'Observations the tube is clear', true).gate;
    const stopped = receiveUtterance(state, 'stop recording', true);
    const routed = commitSegment(practice(), stopped.paragraph ?? '', {
      benchStep: '2',
      now: '2026-12-08T12:02:00.000Z',
      nextId: sequential('obs'),
    });
    expect(routed.eln?.blocks).toHaveLength(1);
    expect(routed.eln?.blocks[0]?.section).toBe('observations');
    expect(routed.eln?.deviations).toHaveLength(0);

    let bench = gate();
    bench = receiveUtterance(bench, 'start recording', true).gate;
    bench = receiveUtterance(bench, 'used 10 microliters', true).gate;
    const done = receiveUtterance(bench, 'stop recording', true);
    const adjusted = commitSegment(practice(), done.paragraph ?? '', {
      benchStep: '2',
      now: '2026-12-08T12:03:00.000Z',
      nextId: sequential('adj'),
    });
    expect(adjusted.eln?.blocks).toHaveLength(0);
    expect(adjusted.eln?.deviations).toHaveLength(1);
    expect(adjusted.eln?.deviations[0]?.stepNumber).toBe('2');
    expect(adjusted.eln?.deviations[0]?.text).toContain('10');
  });

  it('scratches the last paragraph and undo restores the previous snapshot', () => {
    const base = practice();
    const first = commitSegment(base, 'the pellet is white', {
      benchStep: null,
      now: '2026-12-08T12:04:00.000Z',
      nextId: sequential('one'),
    });
    const second = commitSegment(first, 'the supernatant is clear', {
      benchStep: null,
      now: '2026-12-08T12:05:00.000Z',
      nextId: sequential('two'),
    });
    expect(second.eln?.blocks).toHaveLength(2);
    const scratched = scratchLastParagraph(second, '2026-12-08T12:06:00.000Z');
    expect(scratched.eln?.blocks.map((block) => block.text)).toEqual(['the pellet is white']);
    const undone = undoSnapshot([base, first]);
    expect(undone.record?.eln?.blocks).toHaveLength(1);
    expect(undoSnapshot([]).record).toBeNull();
  });
});

function sequential(prefix: string): () => string {
  let n = 0;
  return () => `${prefix}-${n += 1}`;
}
