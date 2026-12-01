import { useEffect, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { a11ySnapshot, runUndo, subscribeA11y } from '../a11y';
import { go, type Route } from '../route';

export function tabFor(route: Route): 'notebook' | 'templates' | 'settings' | null {
  if (route.name === 'record' || route.name === 'review' || route.name === 'export') return null;
  if (route.name === 'templates' || route.name === 'template') return 'templates';
  if (route.name === 'settings' || route.name === 'vocabulary' || route.name === 'model') return 'settings';
  return 'notebook';
}

export function AppShell({ route, children }: { route: Route; children: ReactNode }) {
  const tab = tabFor(route);
  const status = useSyncExternalStore(subscribeA11y, a11ySnapshot, a11ySnapshot);
  useEffect(() => {
    const main = document.querySelector('main');
    const heading = main?.querySelector('h1, .title-tap');
    if (heading instanceof HTMLElement) {
      if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
      heading.focus();
    }
  }, [route]);
  return (
    <div className={tab ? 'app-shell' : 'app-shell bare'}>
      <a className="sr" href="#main">Skip to content</a>
      <div id="main">{children}</div>
      <p className="sr" aria-live="polite" aria-atomic="true">{status.live}</p>
      {status.banner ? <p className="alert-banner" role="status">{status.banner}</p> : null}
      {status.undo ? (
        <div className="undo-bar" role="status">
          <span>{status.undo.label}</span>
          <button type="button" onClick={() => void runUndo()}>Undo</button>
        </div>
      ) : null}
      {tab ? (
        <nav className="tabbar" aria-label="Primary">
          <button type="button" className={tab === 'notebook' ? 'tab on' : 'tab'} aria-current={tab === 'notebook' ? 'page' : undefined} onClick={() => go({ name: 'home' })}>
            <NotebookIcon />
            Notebook
          </button>
          <button type="button" className={tab === 'templates' ? 'tab on' : 'tab'} aria-current={tab === 'templates' ? 'page' : undefined} onClick={() => go({ name: 'templates' })}>
            <TemplateIcon />
            Templates
          </button>
          <button type="button" className={tab === 'settings' ? 'tab on' : 'tab'} aria-current={tab === 'settings' ? 'page' : undefined} onClick={() => go({ name: 'settings' })}>
            <SettingsIcon />
            Settings
          </button>
        </nav>
      ) : null}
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
