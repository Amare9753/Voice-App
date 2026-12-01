import { useEffect, useState } from 'react';
import { createId } from '@core/domain/ids';
import { verifyEntryFile, type VerificationResult } from '@core/domain/integrity';
import { createEmptySession } from '@core/domain/session';
import { useNotebook } from '../notebook';
import { go } from '../route';

type Theme = 'light' | 'dark';

export function SettingsPage() {
  const db = useNotebook();
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'));
  const [check, setCheck] = useState<VerificationResult | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('voice-theme', theme);
  }, [theme]);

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
      <section className="settings-group">
        <h2>Appearance</h2>
        <div className="segment" role="group" aria-label="Appearance">
          <button type="button" className={theme === 'light' ? 'on' : ''} onClick={() => setTheme('light')}>Light</button>
          <button type="button" className={theme === 'dark' ? 'on' : ''} onClick={() => setTheme('dark')}>Dark</button>
        </div>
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
      <p className="fine">Version 0.8.0. Stays on this phone.</p>
    </main>
  );
}
