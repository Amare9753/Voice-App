import { go } from '../route';
import { SpeechModelPanel } from './SpeechModelPanel';

export function ModelPage() {
  return (
    <main className="page" id="model-page">
      <header className="page-head">
        <button type="button" className="text-btn" onClick={() => go({ name: 'settings' })}>Settings</button>
        <h1>Speech model</h1>
      </header>
      <SpeechModelPanel />
    </main>
  );
}
