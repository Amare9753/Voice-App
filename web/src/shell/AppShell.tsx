import type { ReactNode } from 'react';
import { go, type Route } from '../route';
import { useRecording } from './recording';

export function tabFor(route: Route): 'notebook' | 'templates' | 'record' | 'settings' {
  if (route.name === 'templates' || route.name === 'template') return 'templates';
  if (route.name === 'record') return 'record';
  if (route.name === 'settings' || route.name === 'vocabulary' || route.name === 'model') return 'settings';
  return 'notebook';
}

export function AppShell({ route, children }: { route: Route; children: ReactNode }) {
  const tab = tabFor(route);
  const recording = useRecording();
  return (
    <div className="app-shell">
      {children}
      <nav className="tabbar" aria-label="Primary">
        <div className="tab-side">
          <button type="button" className={tab === 'notebook' ? 'tab on' : 'tab'} onClick={() => go({ name: 'home' })}>
            <NotebookIcon />
            Notebook
          </button>
          <button type="button" className={tab === 'templates' ? 'tab on' : 'tab'} onClick={() => go({ name: 'templates' })}>
            <TemplateIcon />
            Templates
          </button>
        </div>
        <span className="tab-gap" />
        <div className="tab-side end">
          <button type="button" className={tab === 'settings' ? 'tab on' : 'tab'} onClick={() => go({ name: 'settings' })}>
            <SettingsIcon />
            Settings
          </button>
        </div>
        <button type="button" className={recording.listening ? 'tab-record stop' : tab === 'record' ? 'tab-record on' : 'tab-record'} aria-label={recording.listening ? 'Stop' : 'Record'} onClick={recording.toggle}>
          {recording.listening ? <span className="tab-record-square" /> : <span className="tab-record-dot" />}
        </button>
      </nav>
    </div>
  );
}

function NotebookIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 3.5h8.5A2.5 2.5 0 0 1 18 6v14.5H8.5A2.5 2.5 0 0 1 6 18V5.5A2 2 0 0 1 8 3.5H7z" />
      <path d="M8 3.5h9" />
      <path d="M9.5 8.5h6M9.5 12h6M9.5 15.5h4" />
    </svg>
  );
}

function TemplateIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="3.5" width="16" height="17" rx="2" />
      <path d="M8 8.5h8M8 12h8M8 15.5h5" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6.1 6.1l1.6 1.6M16.3 16.3l1.6 1.6M17.9 6.1l-1.6 1.6M7.7 16.3l-1.6 1.6" />
    </svg>
  );
}
