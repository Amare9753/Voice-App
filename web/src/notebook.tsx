import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { builtinPcrTemplate, PCR_TEMPLATE_ID } from '@core/domain/pcrTemplate';
import { ensureLabDefaults, vocabularyFromSeed } from '@core/domain/vocabulary';
import { NotebookDb } from '@core/storage/idb';

const NotebookContext = createContext<NotebookDb | null>(null);

export function useNotebook(): NotebookDb {
  const db = useContext(NotebookContext);
  if (!db) throw new Error('The notebook is not open yet.');
  return db;
}

export function NotebookProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<NotebookDb | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const notebook = new NotebookDb();
    void notebook.open()
      .then(async () => {
        if ((await notebook.getSetting('vocabulary-initialized')) === '1') return;
        const existing = await notebook.listVocabulary();
        await notebook.saveVocabulary(ensureLabDefaults(existing.length > 0 ? existing : vocabularyFromSeed()));
        await notebook.setSetting('vocabulary-initialized', '1');
      })
      .then(async () => {
        const templates = await notebook.listTemplates();
        if (!templates.some((template) => template.id === PCR_TEMPLATE_ID)) {
          await notebook.saveTemplate(builtinPcrTemplate());
        }
      })
      .then(() => setDb(notebook))
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not open the notebook.'));
  }, []);

  if (error) return <main className="screen"><p className="banner warn">{error}</p></main>;
  if (!db) return <main className="screen"><p>Opening the notebook in this browser…</p></main>;
  return <NotebookContext.Provider value={db}>{children}</NotebookContext.Provider>;
}
