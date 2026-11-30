import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { whisperModelAccess } from './whisperAccess';

const ROOT = join(import.meta.dirname, '../../..');

describe('whisper model access', () => {
  it('keeps a model source enabled so transcription can use the cache or the hub', () => {
    const access = whisperModelAccess();
    expect(access.allowLocalModels || access.allowRemoteModels).toBe(true);
    expect(access.allowRemoteModels).toBe(true);
    expect(access.useBrowserCache).toBe(true);
  });

  it('is the config transcription applies, and no module or worker turns both sources off', () => {
    const whisperWeb = readFileSync(join(ROOT, 'web/src/speech/whisperWeb.ts'), 'utf8');
    expect(whisperWeb).toContain('whisperModelAccess()');
    expect(whisperWeb).not.toMatch(/allowRemoteModels\s*=\s*false/);
    expect(whisperWeb).not.toMatch(/local_files_only\s*:\s*true/);

    const offenders: string[] = [];
    for (const file of sourceFiles(ROOT)) {
      const text = readFileSync(file, 'utf8');
      const disablesLocal = /allowLocalModels\s*=\s*false/.test(text);
      const disablesRemote = /allowRemoteModels\s*=\s*false/.test(text);
      if (disablesLocal && disablesRemote) offenders.push(relative(ROOT, file));
    }
    expect(offenders).toEqual([]);
  });
});

function sourceFiles(root: string): string[] {
  const roots = ['src', 'web/src', 'web/public'].map((dir) => join(root, dir));
  const files: string[] = [];
  for (const dir of roots) walk(dir, files);
  return files.filter((file) => /\.(ts|tsx|js|mjs)$/.test(file) && !file.includes(`${join('web', 'public', 'pdfjs')}`));
}

function walk(dir: string, files: string[]): void {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry === 'node_modules' || entry === 'dist' || entry === 'ort' || entry === 'tesseract' || entry === 'tessdata') continue;
    const path = join(dir, entry);
    const info = statSync(path);
    if (info.isDirectory()) walk(path, files);
    else files.push(path);
  }
}
