import { useMemo, useState } from 'react';
import {
  buildHistory,
  DEFAULT_HISTORY_OPTIONS,
  guessMode,
  type HistoryFile,
  type HistoryHit,
  type HistoryOptions,
} from '../../core/history/history.ts';
import { detectTimestampFormat } from '../../core/history/timestamp.ts';
import { formatNumber } from '../format.ts';
import type { ScanState } from '../useScan.ts';
import { HistoryOptionsBar } from './HistoryOptions.tsx';
import { Timeline } from './Timeline.tsx';

interface Props {
  scan: ScanState;
}

/** The files of a scan as the history needs them: a file whose scan failed or didn't finish says nothing. */
function historyFiles(scan: ScanState): HistoryFile[] {
  return scan.files.map((entry, index) => {
    const status = scan.status[index];
    return {
      path: entry.path,
      modified: entry.file.lastModified,
      firstTimestamp: status?.state === 'done' ? status.summary.firstTimestamp : null,
      scanned: status?.state === 'done',
    };
  });
}

const plural = (count: number, one: string, many: string) => `${formatNumber(count)} ${count === 1 ? one : many}`;

/** The history of each key value searched: options, a summary and the versions. */
export function HistoryView({ scan }: Props) {
  const values = scan.spec.values;
  const [selected, setSelected] = useState(0);
  const value = values[selected] ?? '';
  // what the user changed; the rest is the default or guessed from the records
  const [overrides, setOverrides] = useState<Partial<HistoryOptions>>({});

  const files = useMemo(() => historyFiles(scan), [scan]);
  const counts = useMemo(() => {
    const byValue = new Map<number, number>();
    for (const hit of scan.hits) {
      byValue.set(hit.value, (byValue.get(hit.value) ?? 0) + 1);
    }
    return byValue;
  }, [scan.hits]);
  const hits = useMemo<HistoryHit[]>(
    () => scan.hits.filter((hit) => hit.value === selected).map(({ file, line, fields }) => ({ file, line, fields })),
    [scan.hits, selected],
  );
  const timestampField = scan.spec.timestampField;
  const options = useMemo<HistoryOptions>(
    () => ({ ...DEFAULT_HISTORY_OPTIONS, timestampField, mode: guessMode(hits), ...overrides }),
    [hits, timestampField, overrides],
  );
  const detected = useMemo(
    () => (timestampField === null ? null : detectTimestampFormat(hits.map((hit) => hit.fields[timestampField] ?? ''))),
    [hits, timestampField],
  );
  const history = useMemo(() => buildHistory(files, hits, options), [files, hits, options]);

  const changeOptions = (next: HistoryOptions) => {
    const changed: Partial<HistoryOptions> = {};
    for (const key of Object.keys(next) as (keyof HistoryOptions)[]) {
      if (JSON.stringify(next[key]) !== JSON.stringify(options[key]) || key in overrides) {
        Object.assign(changed, { [key]: next[key] });
      }
    }
    setOverrides(changed);
  };

  const present = history.versions.filter((version) => version.fields !== null).length;
  const seenIn = new Set(hits.map((hit) => hit.file)).size;
  const paths = scan.files.map((entry) => entry.path);
  const timestampProblem =
    timestampField !== null && hits.length > 0 && history.timestampFormat === null
      ? `No timestamp format fits the values of “${timestampField}”: the records are in file order.`
      : history.untimed > 0
        ? `${plural(history.untimed, 'record has', 'records have')} no timestamp that fits - placed last.`
        : null;

  return (
    <section className="history" aria-labelledby="history-title" data-testid="history">
      <div className="history-head">
        <h3 id="history-title">History of {value === '' ? 'the record' : <>“{value}”</>}</h3>
        {values.length > 1 && (
          <label className="value-choice">
            <span>Record</span>
            <select value={selected} onChange={(event) => setSelected(Number(event.target.value))}>
              {values.map((other, index) => (
                <option key={other} value={index}>
                  {other} ({plural(counts.get(index) ?? 0, 'record', 'records')})
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {hits.length === 0 ? (
        <p className="callout" data-testid="history-summary">
          No record with {scan.spec.keyField} = “{value}” was found
          {scan.phase === 'done' ? ' in any file.' : ' in the files searched.'}
        </p>
      ) : (
        <>
          <p className="history-summary" data-testid="history-summary">
            {plural(present, 'version', 'versions')} · {plural(hits.length, 'record', 'records')} in{' '}
            {plural(seenIn, 'file', 'files')}
            {options.mode === 'snapshots' && seenIn < files.length && ` of ${formatNumber(files.length)}`}
          </p>
          <HistoryOptionsBar options={options} onChange={changeOptions} fields={history.fields} detected={detected} />
          {timestampProblem && <p className="callout">{timestampProblem}</p>}
          {options.mode === 'snapshots' && history.duplicateFiles > 0 && (
            <p className="callout">
              {plural(history.duplicateFiles, 'file holds', 'files hold')} the record more than once - are they change
              logs rather than snapshots?
            </p>
          )}
          <Timeline
            history={history}
            mode={options.mode}
            paths={paths}
            hidden={[
              scan.spec.keyField,
              ...(timestampField === null ? [] : [timestampField]),
              ...options.ignoredFields,
            ]}
          />
        </>
      )}
    </section>
  );
}
