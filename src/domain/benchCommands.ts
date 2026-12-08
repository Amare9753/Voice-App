import type { ElnSectionId } from './types';

export type BenchCommand =
  | { type: 'next-step' }
  | { type: 'previous-step' }
  | { type: 'go-step'; step: string }
  | { type: 'go-section'; section: ElnSectionId }
  | { type: 'go-cycler' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'start-recording' }
  | { type: 'stop-recording' }
  | { type: 'stop-listening' }
  | { type: 'enter-bench' }
  | { type: 'exit-bench' }
  | { type: 'new-table' }
  | { type: 'take-photo' }
  | { type: 'start-timer'; minutes: number; label: string }
  | { type: 'cancel-timer' }
  | { type: 'review' }
  | { type: 'export' }
  | { type: 'sign-entry' }
  | { type: 'scratch-that' }
  | { type: 'undo' }
  | { type: 'what-can-i-say' }
  | { type: 'where-am-i' };

export const VOICE_COMMAND_HELP = [
  'Start recording',
  'Stop recording',
  'Stop listening',
  'Next step',
  'Previous step',
  'Go to step 4',
  'Go to observations',
  'Section results',
  'Go to cycler program',
  'Enter bench mode',
  'Exit bench mode',
  'New table',
  'Take photo',
  'Start a 5 minute timer',
  'Cancel timer',
  'Review',
  'Export',
  'Sign entry',
  'Scratch that',
  'Undo',
  'Where am I',
  'What can I say',
] as const;

const NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30,
};

export function parseBenchCommand(raw: string): BenchCommand | null {
  let text = raw.trim().replace(/[.!?]+$/g, '').replace(/\s+/g, ' ').trim();
  text = text.replace(/^(?:hey\s+)?voice\s*app[,:]?\s+/i, '');
  const folded = text.toLowerCase();
  if (!folded) return null;
  if (/^next steps?$/.test(folded)) return { type: 'next-step' };
  if (/^(?:previous|prior|last) steps?$/.test(folded) || folded === 'back a step') return { type: 'previous-step' };
  if (folded === 'pause' || folded === 'pause recording') return { type: 'pause' };
  if (folded === 'resume' || folded === 'resume recording') return { type: 'resume' };
  if (/^(?:start|begin) record(?:ing)?$/.test(folded)) return { type: 'start-recording' };
  if (/^(?:stop|end) record(?:ing)?$/.test(folded)) return { type: 'stop-recording' };
  if (folded === 'stop listening' || folded === 'stop listen') return { type: 'stop-listening' };
  if (/^(?:enter|start|open) bench(?: mode)?$/.test(folded)) return { type: 'enter-bench' };
  if (/^(?:exit|leave|close) bench(?: mode)?$/.test(folded)) return { type: 'exit-bench' };
  if (/^(?:new table|start(?: a)? table)$/.test(folded)) return { type: 'new-table' };
  if (/^(?:take|snap|capture)(?: a)? (?:photo|picture|image)$/.test(folded)) return { type: 'take-photo' };
  if (/^cancel(?: the)? timer$/.test(folded)) return { type: 'cancel-timer' };
  if (folded === 'review' || folded === 'review entry') return { type: 'review' };
  if (folded === 'export' || folded === 'export entry') return { type: 'export' };
  if (folded === 'sign entry' || folded === 'sign the entry') return { type: 'sign-entry' };
  if (folded === 'scratch that' || folded === 'scratch that last') return { type: 'scratch-that' };
  if (folded === 'undo') return { type: 'undo' };
  if (folded === 'what can i say' || folded === 'what can i say?') return { type: 'what-can-i-say' };
  if (folded === 'where am i') return { type: 'where-am-i' };
  const step = folded.match(/^(?:go to |open )?step (\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty)$/);
  if (step) {
    const number = numberOf(step[1]);
    if (number) return { type: 'go-step', step: String(number) };
  }
  if (/^(?:go to|open|section) cycler(?: program)?$/.test(folded)) return { type: 'go-cycler' };
  const section = folded.match(/^(?:go to|switch to|open|section)\s+(objective|aim|goal|materials|protocol|procedure|method|methods|observations?|notes?|results?|conclusions?)$/);
  if (section) return { type: 'go-section', section: sectionFor(section[1]) };
  const timer = folded.match(/^(?:start\s+)?(?:a\s+|an\s+)?(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty)\s+minutes?\s+timer$/);
  const minutes = timer ? numberOf(timer[1]) : null;
  if (minutes && minutes > 0 && minutes <= 180) {
    return { type: 'start-timer', minutes, label: `${minutes} min` };
  }
  return null;
}

function numberOf(token: string): number | null {
  if (/^\d+$/.test(token)) return Number(token);
  return NUMBERS[token] ?? null;
}

export function commandChip(command: BenchCommand): string {
  if (command.type === 'next-step') return 'Next step';
  if (command.type === 'previous-step') return 'Previous step';
  if (command.type === 'go-step') return `Step ${command.step}`;
  if (command.type === 'go-section') return `Go to ${sectionLabel(command.section)}`;
  if (command.type === 'go-cycler') return 'Cycler program';
  if (command.type === 'pause') return 'Paused';
  if (command.type === 'resume') return 'Resumed';
  if (command.type === 'start-recording') return 'Recording';
  if (command.type === 'stop-recording') return 'Stopped';
  if (command.type === 'stop-listening') return 'Listening stopped';
  if (command.type === 'enter-bench') return 'Bench mode';
  if (command.type === 'exit-bench') return 'Left bench mode';
  if (command.type === 'new-table') return 'New table';
  if (command.type === 'take-photo') return 'Photo';
  if (command.type === 'cancel-timer') return 'Timer cancelled';
  if (command.type === 'review') return 'Review';
  if (command.type === 'export') return 'Export';
  if (command.type === 'sign-entry') return 'Sign entry';
  if (command.type === 'scratch-that') return 'Scratched';
  if (command.type === 'undo') return 'Undone';
  if (command.type === 'what-can-i-say') return 'Commands';
  if (command.type === 'where-am-i') return 'Where you are';
  return `Timer ${command.label}`;
}

/** Voice can open the sign screen. The signature itself always needs a tap. */
export function signingRequiresTap(command: BenchCommand): boolean {
  return command.type === 'sign-entry';
}

function sectionLabel(section: ElnSectionId): string {
  if (section === 'materials') return 'Materials';
  if (section === 'procedure') return 'Procedure';
  if (section === 'observations') return 'Observations';
  if (section === 'results') return 'Results';
  if (section === 'conclusion') return 'Conclusion';
  return 'Objective';
}

function sectionFor(token: string): ElnSectionId {
  if (/^material/.test(token)) return 'materials';
  if (/^protocol|^procedure|^method/.test(token)) return 'procedure';
  if (/^observation|^note/.test(token)) return 'observations';
  if (/^result/.test(token)) return 'results';
  if (/^conclusion/.test(token)) return 'conclusion';
  return 'objective';
}
