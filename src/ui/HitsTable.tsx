import { formatNumber } from './format.ts';
import type { ScanState } from './useScan.ts';

/** How many hits the table shows. */
const SHOWN = 500;

/** Every record found, with its file and line - for checking where a version comes from. */
export function HitsTable({ scan }: { scan: ScanState }) {
  const hits = [...scan.hits].sort((a, b) => a.file - b.file || a.line - b.line);
  const columns = [...new Set(hits.slice(0, SHOWN).flatMap((hit) => Object.keys(hit.fields)))];
  if (hits.length === 0) {
    return null;
  }
  return (
    <section className="hits" aria-label="Records found" data-testid="hits">
      <h3>
        {formatNumber(hits.length)} {hits.length === 1 ? 'record' : 'records'} found
        {hits.length > SHOWN && <span className="muted"> (the first {formatNumber(SHOWN)} shown)</span>}
      </h3>
      <div className="table-scroll" tabIndex={0} aria-label="Records found (scrolls)">
        <table>
          <thead>
            <tr>
              <th scope="col">File</th>
              <th scope="col">Line</th>
              {columns.map((column) => (
                <th scope="col" key={column}>
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {hits.slice(0, SHOWN).map((hit) => (
              <tr key={`${hit.file}:${hit.offset}`}>
                <td className="path">{scan.files[hit.file]?.path}</td>
                <td className="number">{formatNumber(hit.line)}</td>
                {columns.map((column) => (
                  <td key={column}>{hit.fields[column] ?? ''}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
