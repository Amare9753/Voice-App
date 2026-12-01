export type ThemeChoice = 'system' | 'light' | 'dark';
export type ContrastChoice = 'system' | 'more' | 'off';

export const TEXT_SCALE_MIN = 1;
export const TEXT_SCALE_MAX = 2;

export function clampTextScale(value: number): number {
  if (!Number.isFinite(value)) return 1;
  const stepped = Math.round(value * 20) / 20;
  return Math.min(TEXT_SCALE_MAX, Math.max(TEXT_SCALE_MIN, stepped));
}

export function resolveTheme(choice: ThemeChoice, prefersDark: boolean): 'light' | 'dark' {
  if (choice === 'light' || choice === 'dark') return choice;
  return prefersDark ? 'dark' : 'light';
}

export function resolveContrast(choice: ContrastChoice, prefersMore: boolean): boolean {
  if (choice === 'more') return true;
  if (choice === 'off') return false;
  return prefersMore;
}

/** Relative luminance contrast, WCAG 2.x. */
export function contrastRatio(foreground: string, background: string): number {
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

function luminance(hex: string): number {
  const value = Number.parseInt(hex.slice(1), 16);
  const channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((channel) => {
    const unit = channel / 255;
    return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

export interface Palette {
  bg: string;
  surface: string;
  ink: string;
  muted: string;
  accent: string;
  onAccent: string;
  link: string;
}

export const PALETTES: Record<'light' | 'dark' | 'light-contrast' | 'dark-contrast', Palette> = {
  light: {
    bg: '#f4f5f6',
    surface: '#ffffff',
    ink: '#1a1d21',
    muted: '#5e6770',
    accent: '#0f6e6e',
    onAccent: '#ffffff',
    link: '#0f6e6e',
  },
  dark: {
    bg: '#121416',
    surface: '#1b1e21',
    ink: '#f3f5f6',
    muted: '#c5ccd1',
    accent: '#0c5c5c',
    onAccent: '#ffffff',
    link: '#8fd4d1',
  },
  'light-contrast': {
    bg: '#ffffff',
    surface: '#ffffff',
    ink: '#000000',
    muted: '#1a1a1a',
    accent: '#084646',
    onAccent: '#ffffff',
    link: '#084646',
  },
  'dark-contrast': {
    bg: '#000000',
    surface: '#000000',
    ink: '#ffffff',
    muted: '#f2f2f2',
    accent: '#9ef6f3',
    onAccent: '#001816',
    link: '#9ef6f3',
  },
};
