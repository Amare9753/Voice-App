export type VoicePhase = 'off' | 'listening' | 'recording' | 'paused-needs-tap';

export type VoiceEvent = 'listen' | 'start-recording' | 'stop-recording' | 'stop-listening' | 'interrupt';

export interface VoiceSurface {
  phase: VoicePhase;
  indicator: string;
  banner: string | null;
}

export const SEGMENT_SAVED = 'Segment saved, still listening';

export function voiceIndicator(phase: VoicePhase): string {
  if (phase === 'off') return 'Off';
  if (phase === 'listening') return 'Listening';
  if (phase === 'recording') return 'Recording';
  return 'Tap to resume';
}

export function reduceVoice(phase: VoicePhase, event: VoiceEvent): VoiceSurface {
  if (event === 'listen') return surface('listening', null);
  if (event === 'start-recording') return surface('recording', 'Recording');
  if (event === 'stop-recording') {
    if (phase !== 'recording') return surface(phase === 'paused-needs-tap' ? phase : 'listening', null);
    return surface('listening', SEGMENT_SAVED);
  }
  if (event === 'stop-listening') return surface('off', 'Stopped');
  return surface('paused-needs-tap', 'Listening stopped — tap to resume');
}

/** A Stopped banner is only allowed when the indicator is Off or Tap to resume. */
export function surfacesAgree(view: VoiceSurface): boolean {
  if (view.indicator !== voiceIndicator(view.phase)) return false;
  const banner = view.banner ?? '';
  const saysStopped = /\bstopped\b/i.test(banner) && !/still listening/i.test(banner);
  if (!saysStopped) return true;
  return view.phase === 'off' || view.phase === 'paused-needs-tap';
}

function surface(phase: VoicePhase, banner: string | null): VoiceSurface {
  return { phase, indicator: voiceIndicator(phase), banner };
}
