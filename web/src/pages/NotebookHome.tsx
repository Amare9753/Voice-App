import { useEffect, useMemo, useState } from 'react';
import { notebookRow, type NotebookRow } from '@core/domain/notebookList';
import type { ProtocolTemplate } from '@core/domain/types';
import { offerUndo } from '../a11y';
import { useNotebook } from '../notebook';
import { go } from '../route';
import { startEntry } from './startEntry';

const STATUS_LABEL = { draft: 'Draft', signed: 'Signed' } as const;

export function NotebookHome() {
  const db = useNotebook();
  const [rows, setRows] = useState<NotebookRow[] | null>(null);
  const [query, setQuery] = useState('');
  const [week, setWeek] = useState(false);
  const [template, setTemplate] = useState<string | null>(null);
  const [draftOnly, setDraftOnly] = useState(false);
  const [signedOnly, setSignedOnly] = useState(false);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const [picker, setPicker] = useState(false);
  const [library, setLibrary] = useState<ProtocolTemplate[]>([]);

  useEffect(() => {
    if (!picker) return;
    const heading = document.getElementById('template-sheet-title');
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (heading) {
      heading.tabIndex = -1;
      heading.focus();
    }
    return () => previous?.focus();
  }, [picker]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const summaries = await db.listSessions();
      const records = (await Promise.all(summaries.map((item) => db.getSession(item.id)))).filter((item) => item !== null);
      if (!active) return;
      setRows(records.map((record) => notebookRow(record)));
      setLibrary(await db.listTemplates());
    })();
    return () => {
      active = false;
    };
  }, [db]);

  const templates = useMemo(() => [...new Set((rows ?? []).map((row) => row.template))].sort(), [rows]);
  const weekStart = useMemo(() => {
    const today = new Date();
    today.setUTCDate(today.getUTCDate() - 6);
    return today.toISOString().slice(0, 10);
  }, []);

  const entries = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (rows ?? []).filter((entry) => {
      if (week && entry.iso < weekStart) return false;
      if (template && entry.template !== template) return false;
      if (draftOnly && entry.status !== 'draft') return false;
      if (signedOnly && entry.status !== 'signed') return false;
      if (!needle) return true;
      return [entry.entryId, entry.title, entry.project, entry.template].join(' ').toLowerCase().includes(needle);
    });
  }, [rows, query, week, weekStart, template, draftOnly, signedOnly]);

  const projects = groupByProject(entries);
  const filtersOn = week || template !== null || draftOnly || signedOnly;
  const emptyNotebook = rows !== null && rows.length === 0;

  async function removeDraft(id: string, title: string) {
    const full = await db.getSession(id);
    if (!full || full.status !== 'draft') return;
    await db.deleteSession(id);
    setRows((current) => (current ?? []).filter((row) => row.sessionId !== id));
    offerUndo(`Deleted ${title}`, async () => {
      await db.saveSession(full);
      setRows((current) => current ? [notebookRow(full), ...current.filter((row) => row.sessionId !== id)] : [notebookRow(full)]);
    });
  }

  function clearFilters() {
    setWeek(false);
    setTemplate(null);
    setDraftOnly(false);
    setSignedOnly(false);
  }

  return (
    <main className="page" id="notebook">
      <header className="page-head">
        <p className="eyebrow">On this phone</p>
        <h1>Notebook</h1>
      </header>
      <label className="search">
        <span className="sr">Search entries</span>
        <input type="text" value={query} placeholder="Search entries" onChange={(event) => setQuery(event.target.value)} />
      </label>
      <div className="chips" role="toolbar" aria-label="Filters">
        <button type="button" className={filtersOn ? 'chip' : 'chip on'} aria-pressed={!filtersOn} onClick={clearFilters}>All</button>
        <button type="button" className={week ? 'chip on' : 'chip'} aria-pressed={week} onClick={() => setWeek(!week)}>This week</button>
        {templates.map((name) => (
          <button key={name} type="button" className={template === name ? 'chip on' : 'chip'} aria-pressed={template === name} onClick={() => setTemplate(template === name ? null : name)}>{shortTemplate(name)}</button>
        ))}
        <button type="button" className={draftOnly ? 'chip on' : 'chip'} aria-pressed={draftOnly} onClick={() => { setDraftOnly(!draftOnly); setSignedOnly(false); }}>Draft</button>
        <button type="button" className={signedOnly ? 'chip on' : 'chip'} aria-pressed={signedOnly} onClick={() => { setSignedOnly(!signedOnly); setDraftOnly(false); }}>Signed</button>
      </div>
      <button type="button" className="btn primary" id="new-entry" onClick={() => setPicker(true)}>New entry</button>
      {emptyNotebook ? <p className="empty">No entries yet. Tap New entry or start from a template.</p> : null}
      {rows !== null && !emptyNotebook && projects.length === 0 ? <p className="empty">No entries match.</p> : null}
      {projects.map(([project, list]) => {
        const open = !closed[project];
        return (
          <section key={project} className="project">
            <button type="button" className="project-toggle" aria-expanded={open} onClick={() => setClosed({ ...closed, [project]: open })}>
              <span>{project}</span>
              <span className="project-count">{list.length}</span>
              <i className={open ? 'chevron open' : 'chevron'} />
            </button>
            {open ? list.map((entry) => (
              <div key={entry.sessionId}>
              <button type="button" className="entry-row" onClick={() => go(entry.status === 'signed' ? { name: 'entry', id: entry.sessionId, phase: 'review' } : { name: 'record', sessionId: entry.sessionId })}>
                <span className="entry-id">{entry.entryId}</span>
                <span className="entry-title">{entry.title}</span>
                <span className="entry-meta">{entry.date} · {entry.template}</span>
                <span className="badge-row">
                  <span className={`badge ${entry.status}`}>{STATUS_LABEL[entry.status]}</span>
                  {entry.status === 'signed' ? <span className="badge locked">Locked</span> : null}
                </span>
              </button>
              {entry.status === 'draft' ? (
                <button type="button" className="text-btn" onClick={() => void removeDraft(entry.sessionId, entry.title)}>Delete {entry.title}</button>
              ) : null}
              </div>
            )) : null}
          </section>
        );
      })}
      {picker ? (
        <div className="sheet-backdrop" onClick={() => setPicker(false)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="template-sheet-title" onClick={(event) => event.stopPropagation()}>
            <h2 id="template-sheet-title">Choose a template</h2>
            {library.map((template) => (
              <button key={template.id} type="button" className="sheet-row" onClick={() => void startEntry(db, template)}>
                <strong>{template.name}</strong>
                <span>{template.steps.length} steps</span>
              </button>
            ))}
            <button type="button" className="btn quiet" onClick={() => setPicker(false)}>Cancel</button>
          </div>
        </div>
      ) : null}
    </main>
  );
}

function shortTemplate(name: string): string {
  if (/polymerase chain reaction|\bpcr\b/i.test(name)) return 'PCR';
  return name.length > 22 ? `${name.slice(0, 21)}…` : name;
}

function groupByProject(entries: NotebookRow[]): Array<[string, NotebookRow[]]> {
  const order: string[] = [];
  const groups = new Map<string, NotebookRow[]>();
  for (const entry of entries) {
    const list = groups.get(entry.project);
    if (list) list.push(entry);
    else {
      order.push(entry.project);
      groups.set(entry.project, [entry]);
    }
  }
  return order.map((project) => [project, groups.get(project) ?? []]);
}
