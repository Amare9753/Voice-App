export type EntryStatus = 'draft' | 'signed' | 'witnessed';

export interface NotebookEntry {
  id: string;
  title: string;
  project: string;
  date: string;
  iso: string;
  template: string;
  status: EntryStatus;
  author: string;
}

export const NOTEBOOK_ENTRIES: NotebookEntry[] = [
  {
    id: 'ELN-2026-0001',
    title: 'GAPDH amplification',
    project: 'HeLa cDNA',
    date: '30 Nov 2026',
    iso: '2026-11-30',
    template: 'PCR Protocol',
    status: 'draft',
    author: 'N. Baird',
  },
  {
    id: 'ELN-2026-0002',
    title: 'Repeat GAPDH',
    project: 'HeLa cDNA',
    date: '28 Nov 2026',
    iso: '2026-11-28',
    template: 'PCR Protocol',
    status: 'signed',
    author: 'N. Baird',
  },
  {
    id: 'ELN-2026-0003',
    title: 'pUC19 miniprep',
    project: 'Plasmid prep',
    date: '21 Nov 2026',
    iso: '2026-11-21',
    template: 'Plasmid prep',
    status: 'witnessed',
    author: 'N. Baird',
  },
  {
    id: 'ELN-2026-0004',
    title: 'Colony PCR screen',
    project: 'Plasmid prep',
    date: '18 Nov 2026',
    iso: '2026-11-18',
    template: 'PCR Protocol',
    status: 'draft',
    author: 'N. Baird',
  },
];

export const STATUS_LABEL: Record<EntryStatus, string> = {
  draft: 'Draft',
  signed: 'Signed',
  witnessed: 'Witnessed',
};
