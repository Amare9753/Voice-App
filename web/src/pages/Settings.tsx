import { useEffect, useState } from 'react';
import { createId } from '@core/domain/ids';
import { createEmptySession } from '@core/domain/session';
import { useNotebook } from '../notebook';
import { go } from '../route';

type Theme = 'light' | 'dark';

export function SettingsPage() {
  const db = useNotebook();
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'));

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('voice-theme', theme);
  }, [theme]);

  async function blank() {
    const record = createEmptySession({ id: createId(), title: 'Bench note', now: new Date().toISOString() });
    await db.saveSession(record);
    go({ name: 'capture', id: record.id });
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
      <p className="fine">Version 0.5.0. This layout is a preview. Capture, review, and export still use the working screens.</p>
    </main>
  );
}
