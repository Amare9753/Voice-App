import { describe, expect, it } from 'vitest';
import { SEGMENT_SAVED, reduceVoice, surfacesAgree, type VoicePhase, type VoiceSurface } from './voiceState';

function step(phase: VoicePhase, event: Parameters<typeof reduceVoice>[1]): VoiceSurface {
  const view = reduceVoice(phase, event);
  expect(surfacesAgree(view)).toBe(true);
  return view;
}

describe('voice state surfaces', () => {
  it('keeps the indicator and banner in agreement across listen, record, and stop', () => {
    const listening = step('off', 'listen');
    expect(listening).toMatchObject({ phase: 'listening', indicator: 'Listening', banner: null });

    const recording = step(listening.phase, 'start-recording');
    expect(recording).toMatchObject({ phase: 'recording', indicator: 'Recording', banner: 'Recording' });

    const saved = step(recording.phase, 'stop-recording');
    expect(saved.phase).toBe('listening');
    expect(saved.indicator).toBe('Listening');
    expect(saved.banner).toBe(SEGMENT_SAVED);
    expect(saved.banner).not.toMatch(/Stopped/);

    const off = step(saved.phase, 'stop-listening');
    expect(off).toMatchObject({ phase: 'off', indicator: 'Off', banner: 'Stopped' });
    expect(surfacesAgree(off)).toBe(true);
  });

  it('marks a lost microphone as tap-to-resume, not still listening', () => {
    const paused = step('listening', 'interrupt');
    expect(paused.phase).toBe('paused-needs-tap');
    expect(paused.indicator).toBe('Tap to resume');
    expect(paused.banner).toMatch(/tap to resume/i);
    expect(surfacesAgree({ phase: 'listening', indicator: 'Listening', banner: 'Stopped' })).toBe(false);
    expect(surfacesAgree({ phase: 'recording', indicator: 'Recording', banner: 'Stopped' })).toBe(false);
  });
});
