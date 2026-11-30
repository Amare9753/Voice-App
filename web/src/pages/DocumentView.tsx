import type { DocumentLine } from '@core/export/documents';

export function DocumentView({ lines, id }: { lines: DocumentLine[]; id: string }) {
  return (
    <article className="paper" id={id}>
      {lines.map((line, index) => {
        if (line.kind === 'blank') return <div key={index} className="paper-gap" />;
        if (line.kind === 'title') return <h3 key={index}>{line.text}</h3>;
        if (line.kind === 'heading') return <h4 key={index}>{line.text}</h4>;
        if (line.kind === 'modification') return <p key={index} className="mod">{line.text}</p>;
        if (line.kind === 'meta') return <p key={index} className="paper-meta">{line.text}</p>;
        return <p key={index}>{line.text}</p>;
      })}
    </article>
  );
}
