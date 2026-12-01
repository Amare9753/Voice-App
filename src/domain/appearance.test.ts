import { describe, expect, it } from 'vitest';
import { PALETTES, clampTextScale, contrastRatio, resolveContrast, resolveTheme } from './appearance';

describe('appearance', () => {
  it('follows the system theme unless the choice is explicit', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('follows system contrast until the toggle is set', () => {
    expect(resolveContrast('system', true)).toBe(true);
    expect(resolveContrast('system', false)).toBe(false);
    expect(resolveContrast('more', false)).toBe(true);
    expect(resolveContrast('off', true)).toBe(false);
  });

  it('keeps the text slider inside the accessibility range', () => {
    expect(clampTextScale(0.2)).toBe(1);
    expect(clampTextScale(1.33)).toBe(1.35);
    expect(clampTextScale(4)).toBe(2);
  });

  it('meets WCAG AA, and AAA when high contrast is on', () => {
    for (const [name, palette] of Object.entries(PALETTES)) {
      const minimum = name.includes('contrast') ? 7 : 4.5;
      expect(contrastRatio(palette.ink, palette.surface), `${name} ink`).toBeGreaterThanOrEqual(minimum);
      expect(contrastRatio(palette.muted, palette.surface), `${name} muted`).toBeGreaterThanOrEqual(minimum);
      expect(contrastRatio(palette.onAccent, palette.accent), `${name} button`).toBeGreaterThanOrEqual(minimum);
      expect(contrastRatio(palette.link, palette.surface), `${name} link`).toBeGreaterThanOrEqual(minimum);
    }
  });
});
