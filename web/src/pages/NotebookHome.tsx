import { useMemo, useState } from 'react';
import { NOTEBOOK_ENTRIES, STATUS_LABEL, type EntryStatus, type NotebookEntry } from '../design/demo';
import { go } from '../route';

type DateFilter = 'any' | 'week';
type TemplateFilter = 'any' | 'PCR Protocol' | 'Plasmid prep';
type StatusFilter = 'any' | EntryStatus;

export function NotebookHome() {
  const [query, setQuery] = useState('');
  const [date, setDate] = useState<DateFilter>('any');
  const [template, setTemplate] = useState<TemplateFilter>('any');
  const [status, setStatus] = useState<StatusFilter>('any');
  const [closed, setClosed] = useState<Record<string, boolean>>({});

  const entries = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return NOTEBOOK_ENTRIES.filter((entry) => {
      if (date === 'week' && entry.iso < '2026-11-24') return false;
      if (template !== 'any' && entry.template !== template) return false;
      if (status !== 'any' && entry.status !== status) return false;
      if (!needle) return true;
      return [entry.id, entry.title, entry.project, entry.template].join(' ').toLowerCase().includes(needle);
    });
  }, [query, date, template, status]);

  const projects = groupByProject(entries);
  const filtersOn = date !== 'any' || template !== 'any' || status !== 'any';

  function clearFilters() {
    setDate('any');
    setTemplate('any');
    setStatus('any');
  }

  return (
    <main className="page" id="notebook">
      <header className="page-head">
        <p className="eyebrow">On this phone</p>
        <h1>Notebook</h1>
      </header>
      <label className="search">
        <span className="sr">Search entries</span>
        <input
          type="text"
          value={query}
          placeholder="Search entries"
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <div className="chips" role="toolbar" aria-label="Filters">
        <button type="button" className={filtersOn ? 'chip' : 'chip on'} onClick={clearFilters}>All</button>
        <button type="button" className={date === 'week' ? 'chip on' : 'chip'} onClick={() => setDate(date === 'week' ? 'any' : 'week')}>This week</button>
        <button type="button" className={template === 'PCR Protocol' ? 'chip on' : 'chip'} onClick={() => setTemplate(template === 'PCR Protocol' ? 'any' : 'PCR Protocol')}>PCR</button>
        <button type="button" className={status === 'draft' ? 'chip on' : 'chip'} onClick={() => setStatus(status === 'draft' ? 'any' : 'draft')}>Draft</button>
        <button type="button" className={status === 'signed' ? 'chip on' : 'chip'} onClick={() => setStatus(status === 'signed' ? 'any' : 'signed')}>Signed</button>
        <button type="button" className={status === 'witnessed' ? 'chip on' : 'chip'} onClick={() => setStatus(status === 'witnessed' ? 'any' : 'witnessed')}>Witnessed</button>
      </div>
      {projects.length === 0 ? <p className="empty">No entries match.</p> : null}
      {projects.map(([project, rows]) => {
        const open = !closed[project];
        return (
          <section key={project} className="project">
            <button
              type="button"
              className="project-toggle"
              aria-expanded={open}
              onClick={() => setClosed({ ...closed, [project]: open })}
            >
              <span>{project}</span>
              <span className="project-count">{rows.length}</span>
              <i className={open ? 'chevron open' : 'chevron'} />
            </button>
            {open ? rows.map((entry) => (
              <button key={entry.id} type="button" className="entry-row" onClick={() => go({ name: 'entry', id: entry.id, phase: 'review' })}>
                <span className="entry-id">{entry.id}</span>
                <span className="entry-title">{entry.title}</span>
                <span className="entry-meta">{entry.date} · {entry.template}</span>
                <span className={`badge ${entry.status}`}>{STATUS_LABEL[entry.status]}</span>
              </button>
            )) : null}
          </section>
        );
      })}
    </main>
  );
}

function groupByProject(entries: NotebookEntry[]): Array<[string, NotebookEntry[]]> {
  const order: string[] = [];
  const groups = new Map<string, NotebookEntry[]>();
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
