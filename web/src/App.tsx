import { useEffect, useState } from 'react';
import { Capture } from './pages/Capture';
import { EntryView } from './pages/EntryMock';
import { ModelPage } from './pages/Model';
import { NotebookHome } from './pages/NotebookHome';
import { ProtocolEditor, Protocols } from './pages/Protocols';
import { RecordScreen } from './pages/RecordMock';
import { Review } from './pages/Review';
import { SettingsPage } from './pages/Settings';
import { TemplateEditor, Templates } from './pages/Templates';
import { VocabularyPage } from './pages/Vocabulary';
import { NotebookProvider } from './notebook';
import { parseHash, type Route } from './route';
import { AppShell } from './shell/AppShell';
import { RecordingProvider } from './shell/recording';

export function App() {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  useEffect(() => {
    const onHash = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  let page = <NotebookHome />;
  if (route.name === 'capture') page = <Capture id={route.id} />;
  if (route.name === 'review') page = <Review id={route.id} />;
  if (route.name === 'vocabulary') page = <VocabularyPage />;
  if (route.name === 'model') page = <ModelPage />;
  if (route.name === 'protocols') page = <Protocols sessionId={route.sessionId} />;
  if (route.name === 'protocol') page = <ProtocolEditor id={route.id} sessionId={route.sessionId} />;
  if (route.name === 'templates') page = <Templates />;
  if (route.name === 'template') page = <TemplateEditor id={route.id} />;
  if (route.name === 'record') page = <RecordScreen sessionId={route.sessionId} />;
  if (route.name === 'settings') page = <SettingsPage />;
  if (route.name === 'entry') page = <EntryView id={route.id} />;

  return (
    <NotebookProvider>
      <RecordingProvider>
        <AppShell route={route}>{page}</AppShell>
      </RecordingProvider>
    </NotebookProvider>
  );
}
