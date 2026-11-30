import { useEffect, useState } from 'react';

const SECTIONS = ['Objective', 'Materials', 'Procedure', 'Observations', 'Results', 'Conclusion'] as const;
type SectionName = (typeof SECTIONS)[number];

const LINES: Array<{ section: SectionName; text: string; live?: boolean }> = [
  { section: 'Objective', text: 'Amplify GAPDH from HeLa cDNA.' },
  { section: 'Procedure', text: 'Added an extra 10 µL to ensure accuracy.' },
  { section: 'Observations', text: 'I am seeing a faint band around 1 kb in lane 1', live: true },
];

const BARS = [8, 14, 22, 18, 30, 36, 24, 40, 28, 16, 34, 42, 26, 18, 32, 38, 20, 12, 28, 36, 22, 14, 30, 18];

export function RecordMock() {
  const [section, setSection] = useState<SectionName>('Observations');
  useEffect(() => {
    document.querySelector('#record-screen .chip.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [section]);
  return (
    <main className="page record-page" id="record-screen">
      <header className="page-head tight">
        <p className="eyebrow live-label"><i /> Recording</p>
        <h1>00:42</h1>
        <p className="subhead">ELN-2026-0001 · GAPDH amplification</p>
      </header>
      <div className="wave" aria-hidden="true">
        {BARS.map((height, index) => <span key={index} style={{ height }} />)}
      </div>
      <p className="chip-label">Routing to</p>
      <div className="chips scroll" role="toolbar" aria-label="Section">
        {SECTIONS.map((name) => (
          <button key={name} type="button" className={section === name ? 'chip on' : 'chip'} onClick={() => setSection(name)}>
            {name}
          </button>
        ))}
      </div>
      <section className="feed" aria-label="Live transcript">
        <h2>Live transcript</h2>
        {LINES.map((line) => (
          <p key={line.text} className={`feed-line ${slug(line.section)}${line.live ? ' live' : ''}`}>
            <span>{line.section}</span>
            {line.text}{line.live ? <i className="caret" /> : null}
          </p>
        ))}
        <p className="feed-target">Next words go to {section}.</p>
      </section>
    </main>
  );
}

function slug(section: string): string {
  return section.toLowerCase();
}
