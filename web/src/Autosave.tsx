import { useSyncExternalStore } from 'react';
import { a11ySnapshot, subscribeA11y } from './a11y';

export function AutosaveNote() {
  const status = useSyncExternalStore(subscribeA11y, a11ySnapshot, a11ySnapshot).saveStatus;
  const text = status === 'saving' ? 'Saving…' : status === 'error' ? 'Not saved' : status === 'saved' ? 'Saved' : '';
  if (!text) return null;
  return <p className={status === 'error' ? 'autosave error' : 'autosave'} role="status">{text}</p>;
}
