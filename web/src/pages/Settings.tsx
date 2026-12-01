import { useEffect, useState } from 'react';
import { createId } from '@core/domain/ids';
import { verifyEntryFile, type VerificationResult } from '@core/domain/integrity';
import { createEmptySession } from '@core/domain/session';
import type { VocabularyEntry } from '@core/domain/types';
import { addVocabularyEntry, removeVocabularyEntry } from '@core/domain/vocabulary';
import { clampTextScale, type ContrastChoice, type ThemeChoice } from '@core/domain/appearance';
import { applyAppearance, offerUndo, readContrast, readTheme } from '../a11y';
import { useNotebook } from '../notebook';
import { go } from '../route';
import { SpeechModelPanel } from './SpeechModelPanel';

function shownTerms(terms: VocabularyEntry[]): VocabularyEntry[] {
  const pinned = ['taq', 'dntp', 'mgcl2', 'ul'];
  return [...terms].sort((a, b) => {
    const ai = pinned.indexOf(a.spoken.trim().toLowerCase());
    const bi = pinned.indexOf(b.spoken.trim().toLowerCase());
    if (ai !== -1 || bi !== -1) return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    return a.spoken.localeCompare(b.spoken);
  });
}

export function SettingsPage() {
  const db = useNotebook();
  const [theme, setTheme] = useState<ThemeChoice>(readTheme);
  const [contrast, setContrast] = useState<ContrastChoice>(readContrast);
  const [textScale, setTextScale] = useState(() => clampTextScale(Number(localStorage.getItem('voice-text') || '1')));
  const [audioOn, setAudioOn] = useState(() => localStorage.getItem('voice-audio') !== '0');
  const [check, setCheck] = useState<VerificationResult | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [commandsOn, setCommandsOn] = useState(() => localStorage.getItem('voice-commands') !== '0');
  const [terms, setTerms] = useState<VocabularyEntry[]>([]);
  const [heard, setHeard] = useState('');
  const [written, setWritten] = useState('');

  useEffect(() => {
    localStorage.setItem('voice-theme', theme);
    localStorage.setItem('voice-contrast', contrast);
    localStorage.setItem('voice-text', String(textScale));
    localStorage.setItem('voice-audio', audioOn ? '1' : '0');
    applyAppearance();
  }, [theme, contrast, textScale, audioOn]);

  useEffect(() => {
    void db.listVocabulary().then(setTerms);
  }, [db]);

  async function verify(file: File | undefined) {
    if (!file) return;
    setCheck(null);
    setCheckError(null);
    try {
      setCheck(await verifyEntryFile(await file.text()));
    } catch (error) {
      setCheckError(error instanceof Error ? error.message : 'That file could not be checked.');
    }
  }

  async function blank() {
    const record = createEmptySession({ id: createId(), title: 'Bench note', now: new Date().toISOString() });
    await db.saveSession(record);
    go({ name: 'record', sessionId: record.id });
  }

  return (
    <main className="page" id="settings">
      <header className="page-head">
        <p className="eyebrow">On this phone</p>
        <h1>Settings</h1>
      </header>
      <section className="settings-group" id="accessibility">
        <h2>Accessibility</h2>
        <div className="segment" role="group" aria-label="Theme">
          <button type="button" className={theme === 'system' ? 'on' : ''} aria-pressed={theme === 'system'} onClick={() => setTheme('system')}>System</button>
          <button type="button" className={theme === 'light' ? 'on' : ''} aria-pressed={theme === 'light'} onClick={() => setTheme('light')}>Light</button>
          <button type="button" className={theme === 'dark' ? 'on' : ''} aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')}>Dark</button>
        </div>
        <label className="switch">High contrast
          <input type="checkbox" checked={contrast === 'more' || (contrast === 'system' && window.matchMedia('(prefers-contrast: more)').matches)} onChange={(event) => setContrast(event.target.checked ? 'more' : 'off')} />
        </label>
        <label className="field">Text size
          <input id="text-size" type="range" min="1" max="2" step="0.05" value={textScale} aria-valuetext={`${Math.round(textScale * 100)} percent`} onChange={(event) => setTextScale(clampTextScale(Number(event.target.value)))} />
        </label>
        <p className="meta">Text also follows the iPhone text size. The slider goes up to twice that size.</p>
        <label className="switch">Audio cues
          <input type="checkbox" checked={audioOn} onChange={(event) => setAudioOn(event.target.checked)} />
        </label>
        <p className="meta">Short tones for record start, record stop, a recognized command, and a finished timer. Motion follows the system reduce-motion setting.</p>
      </section>
      <section className="settings-group">
        <h2>Notebook</h2>
        <button type="button" className="settings-row" onClick={() => go({ name: 'model' })}>
          <span>Speech model</span>
          <i />
        </button>
        <button type="button" className="settings-row" onClick={() => go({ name: 'vocabulary' })}>
          <span>Vocabulary</span>
          <i />
        </button>
        <button type="button" className="settings-row" onClick={() => void blank()}>
          <span>Blank working note</span>
          <i />
        </button>
      </section>
      <SpeechModelPanel />
      <section className="settings-group" id="voice-commands">
        <h2>Voice commands</h2>
        <label className="switch">Commands while recording
          <input type="checkbox" checked={commandsOn} onChange={(event) => {
            setCommandsOn(event.target.checked);
            localStorage.setItem('voice-commands', event.target.checked ? '1' : '0');
          }} />
        </label>
        <p className="meta">A command counts only when the whole utterance is the command, with an optional “Voice app” at the start.</p>
      </section>
      <section className="settings-group" id="vocabulary">
        <h2>Vocabulary</h2>
        <p className="meta">Heard as, then written as. Whole words only. You can delete any default.</p>
        <label className="field">Heard as
          <input id="vocab-heard" type="text" value={heard} placeholder="e.g. mgcl2" onChange={(event) => setHeard(event.target.value)} />
        </label>
        <label className="field">Write as
          <input id="vocab-written" type="text" value={written} placeholder="e.g. MgCl2" onChange={(event) => setWritten(event.target.value)} />
        </label>
        <button type="button" className="btn primary" disabled={!heard.trim() || !written.trim()} onClick={() => {
          const next = addVocabularyEntry(terms, { id: createId(), spoken: heard.trim(), canonical: written.trim(), kind: 'term' });
          setTerms(next);
          setHeard('');
          setWritten('');
          void db.saveVocabulary(next);
        }}>Add term</button>
        <div className="vocab-list" id="vocab-list">
          {shownTerms(terms).map((entry) => (
            <div key={entry.id} className="vocab-row">
              <span>{entry.spoken} → {entry.canonical}</span>
              <button type="button" className="text-btn" onClick={() => {
                const next = removeVocabularyEntry(terms, entry.id);
                setTerms(next);
                void db.saveVocabulary(next);
                offerUndo(`Deleted ${entry.spoken}`, () => {
                  const restored = addVocabularyEntry(next, entry);
                  setTerms(restored);
                  void db.saveVocabulary(restored);
                });
              }}>Delete {entry.canonical}</button>
            </div>
          ))}
        </div>
      </section>
      <section className="settings-group" id="verify-file">
        <h2>Verify a file</h2>
        <p className="meta">Pick an exported JSON record. The check stays on this phone.</p>
        <label className="btn quiet file">
          Choose JSON
          <input id="verify-json" type="file" accept="application/json,.json" onChange={(event) => void verify(event.target.files?.[0])} />
        </label>
        {check ? (
          <p id="verify-result" className={check.match ? 'banner info' : 'banner warn'}>
            {check.match ? 'Match' : 'Mismatch'} · {check.entryId || 'Entry'} · {check.computed.slice(0, 12)}
          </p>
        ) : null}
        {checkError ? <p className="banner warn">{checkError}</p> : null}
      </section>
      <p className="fine">Version 0.11.0. Stays on this phone.</p>
    </main>
  );
}
