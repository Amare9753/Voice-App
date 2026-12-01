import type { ElnSectionId } from './types';

export type BenchCommand =
  | { type: 'next-step' }
  | { type: 'previous-step' }
  | { type: 'go-section'; section: ElnSectionId }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'stop-recording' }
  | { type: 'start-timer'; minutes: number; label: string };

const NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30,
};

export function parseBenchCommand(raw: string): BenchCommand | null {
  let text = raw.trim().replace(/[.!?]+$/g, '').replace(/\s+/g, ' ').trim();
  text = text.replace(/^(?:hey\s+)?voice\s*app[,:]?\s+/i, '');
  const folded = text.toLowerCase();
  if (!folded) return null;
  if (folded === 'next step') return { type: 'next-step' };
  if (folded === 'previous step' || folded === 'prior step') return { type: 'previous-step' };
  if (folded === 'pause' || folded === 'pause recording') return { type: 'pause' };
  if (folded === 'resume' || folded === 'resume recording') return { type: 'resume' };
  if (folded === 'stop recording') return { type: 'stop-recording' };
  const section = folded.match(/^(?:go to|switch to|open)\s+(objective|aim|goal|materials|protocol|procedure|method|methods|observations?|notes?|results?|conclusions?)$/);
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

function sectionFor(token: string): ElnSectionId {
  if (/^material/.test(token)) return 'materials';
  if (/^protocol|^procedure|^method/.test(token)) return 'procedure';
  if (/^observation|^note/.test(token)) return 'observations';
  if (/^result/.test(token)) return 'results';
  if (/^conclusion/.test(token)) return 'conclusion';
  return 'objective';
}
