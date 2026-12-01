import { clampTextScale, resolveContrast, resolveTheme, type ContrastChoice, type ThemeChoice } from '@core/domain/appearance';

export interface UndoOffer {
  label: string;
  undo: () => void | Promise<void>;
}

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';
type Cue = 'start' | 'stop' | 'command' | 'timer';

const listeners = new Set<() => void>();
let live = '';
let banner = '';
let undo: UndoOffer | null = null;
let saveStatus: SaveStatus = 'idle';
let snapshot: { live: string; banner: string; undo: UndoOffer | null; saveStatus: SaveStatus } = { live, banner, undo, saveStatus };
let undoTimer = 0;
let bannerTimer = 0;
let audio: AudioContext | null = null;

function emit(): void {
  snapshot = { live, banner, undo, saveStatus };
  for (const listener of listeners) listener();
}

export function subscribeA11y(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function a11ySnapshot(): { live: string; banner: string; undo: UndoOffer | null; saveStatus: SaveStatus } {
  return snapshot;
}

export function announce(message: string): void {
  live = '';
  emit();
  window.setTimeout(() => {
    live = message;
    emit();
  }, 30);
}

export function flash(message: string): void {
  banner = message;
  emit();
  window.clearTimeout(bannerTimer);
  bannerTimer = window.setTimeout(() => {
    banner = '';
    emit();
  }, 4500);
  announce(message);
}

export function offerUndo(label: string, revert: () => void | Promise<void>): void {
  undo = { label, undo: revert };
  emit();
  announce(`${label}. Undo is available.`);
  window.clearTimeout(undoTimer);
  undoTimer = window.setTimeout(() => {
    undo = null;
    emit();
  }, 6000);
}

export async function runUndo(): Promise<void> {
  const current = undo;
  undo = null;
  emit();
  if (!current) return;
  await current.undo();
  announce('Undone.');
}

export function setSaveStatus(status: SaveStatus): void {
  saveStatus = status;
  emit();
  if (status === 'saved') announce('Saved');
  if (status === 'error') announce('Could not save');
}

export async function trackedSave(save: () => Promise<void>): Promise<void> {
  setSaveStatus('saving');
  try {
    await save();
    setSaveStatus('saved');
  } catch (error) {
    setSaveStatus('error');
    throw error;
  }
}

export function cue(kind: Cue): void {
  if (localStorage.getItem('voice-audio') === '0') return;
  const Context = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Context) return;
  if (!audio) audio = new Context();
  const now = audio.currentTime;
  const notes = kind === 'start' ? [523, 659] : kind === 'stop' ? [494, 392] : kind === 'timer' ? [784, 880, 988] : [660, 880];
  notes.forEach((frequency, index) => {
    const oscillator = audio!.createOscillator();
    const gain = audio!.createGain();
    oscillator.frequency.value = frequency;
    oscillator.type = 'sine';
    const start = now + index * 0.12;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.08, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.11);
    oscillator.connect(gain);
    gain.connect(audio!.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.12);
  });
}

export function applyAppearance(): void {
  const themeChoice = readTheme();
  const contrastChoice = readContrast();
  const scale = clampTextScale(Number(localStorage.getItem('voice-text') || '1'));
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const prefersMore = window.matchMedia('(prefers-contrast: more)').matches;
  const theme = resolveTheme(themeChoice, prefersDark);
  const contrast = resolveContrast(contrastChoice, prefersMore);
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.contrast = contrast ? 'more' : 'off';
  document.documentElement.style.setProperty('--text-scale', String(scale));
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0c5c5c' : '#0f6e6e');
}

export function readTheme(): ThemeChoice {
  const stored = localStorage.getItem('voice-theme');
  if (stored === 'light' || stored === 'dark' || stored === 'system') return stored;
  return 'system';
}

export function readContrast(): ContrastChoice {
  const stored = localStorage.getItem('voice-contrast');
  if (stored === 'more' || stored === 'off' || stored === 'system') return stored;
  return 'system';
}

export function watchAppearance(): () => void {
  const dark = window.matchMedia('(prefers-color-scheme: dark)');
  const contrast = window.matchMedia('(prefers-contrast: more)');
  const onChange = () => applyAppearance();
  dark.addEventListener('change', onChange);
  contrast.addEventListener('change', onChange);
  return () => {
    dark.removeEventListener('change', onChange);
    contrast.removeEventListener('change', onChange);
  };
}
