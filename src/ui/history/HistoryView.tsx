import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  buildHistory,
  DEFAULT_HISTORY_OPTIONS,
  guessMode,
  guessPeriodEnd,
  periodEnd,
  type HistoryFile,
  type HistoryHit,
  type HistoryOptions,
} from '../../core/history/history.ts';
import { looksLikeJson } from '../../core/formats/jsonl.ts';
import { detectTimestampFormat } from '../../core/history/timestamp.ts';
import { saveBlob } from '../download.ts';
import { formatNumber } from '../format.ts';
import { tabKeyTarget } from '../tabs.ts';
import { useChangeKeys } from '../useChangeKeys.ts';
import type { ScanState } from '../useScan.ts';
import { exportBlob, exportName, type ExportFormat, type ExportKind, type ExportSource } from './export.ts';
import { FieldChart } from './FieldChart.tsx';
import { HistoryOptionsBar } from './HistoryOptions.tsx';
import { displayOrder, type Order } from './labels.ts';
import { RecordsTable, VersionTable } from './Tables.tsx';
import { Timeline } from './Timeline.tsx';

interface Props {
  scan: ScanState;
  /** the scan's file indexes in the order of the list of files */
  fileOrder: readonly number[];
}

type ViewId = 'timeline' | 'table' | 'field' | 'records';

const VIEWS: { id: ViewId; label: string }[] = [
  { id: 'timeline', label: 'Timeline' },
  { id: 'table', label: 'Table' },
  { id: 'field', label: 'Field history' },
  { id: 'records', label: 'Records found' },
];

const EXPORTS: { kind: ExportKind; format: ExportFormat; label: string }[] = [
  { kind: 'versions', format: 'csv', label: 'Versions as CSV' },
  { kind: 'versions', format: 'json', label: 'Versions as JSON' },
  { kind: 'records', format: 'csv', label: 'Records as CSV' },
  { kind: 'records', format: 'json', label: 'Records as JSON' },
];

/** The files of a scan as the history needs them: a file whose scan failed or didn't finish says nothing. */
function historyFiles(scan: ScanState): HistoryFile[] {
  return scan.files.map((entry, index) => {
    const status = scan.status[index];
    return {
      path: entry.path,
      firstTimestamp: status?.state === 'done' ? status.summary.firstTimestamp : null,
      scanned: status?.state === 'done',
    };
  });
}

const plural = (count: number, one: string, many: string) => `${formatNumber(count)} ${count === 1 ? one : many}`;

/**
 * The history of each key value searched: options, a summary and the views - timeline, table, field history,
 * records found - with export and `n` / `p` through the versions. While the scan runs it shows what was found so
 * far, marked provisional.
 */
export function HistoryView({ scan, fileOrder }: Props) {
  const values = scan.spec.values;
  const [selected, setSelected] = useState(0);
  const value = values[selected] ?? '';
  // what the user changed; the rest is the default or guessed from the records
  const [overrides, setOverrides] = useState<Partial<HistoryOptions>>({});
  const [view, setView] = useState<ViewId>('timeline');
  const [order, setOrder] = useState<Order>('oldest');
  const [current, setCurrent] = useState<number | null>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  // hits and status change in place while the scan runs: the revision says when
  const revision = scan.revision;
  const files = useMemo(() => {
    void revision;
    return historyFiles(scan);
  }, [scan, revision]);
  const counts = useMemo(() => {
    void revision;
    const byValue = new Map<number, number>();
    for (const hit of scan.hits) {
      byValue.set(hit.value, (byValue.get(hit.value) ?? 0) + 1);
    }
    return byValue;
  }, [scan, revision]);
  const hits = useMemo<HistoryHit[]>(() => {
    void revision;
    return scan.hits.filter((hit) => hit.value === selected).map(({ file, line, fields }) => ({ file, line, fields }));
  }, [scan, revision, selected]);
  const timestampField = scan.spec.timestampField;
  // the columns of the records as found (before JSON in them is expanded), and whether any holds JSON
  const columns = useMemo(() => [...new Set(hits.flatMap((hit) => Object.keys(hit.fields)))], [hits]);
  const hasJson = useMemo(
    () => hits.some((hit) => Object.values(hit.fields).some((value) => looksLikeJson(value))),
    [hits],
  );
  const options = useMemo<HistoryOptions>(
    () => ({
      ...DEFAULT_HISTORY_OPTIONS,
      timestampField,
      mode: guessMode(hits),
      periodEndField: timestampField === null ? null : guessPeriodEnd(columns),
      ...overrides,
      fileOrder,
    }),
    [hits, timestampField, columns, overrides, fileOrder],
  );
  const detected = useMemo(
    () => (timestampField === null ? null : detectTimestampFormat(hits.map((hit) => hit.fields[timestampField] ?? ''))),
    [hits, timestampField],
  );
  const history = useMemo(() => buildHistory(files, hits, options), [files, hits, options]);
  const versions = history.versions.length;
  const currentVersion = current !== null && current < versions ? current : null;

  useChangeKeys((direction) => {
    if (versions === 0) {
      return;
    }
    const indexes = displayOrder(versions, order);
    const position = currentVersion === null ? (direction === 1 ? -1 : versions) : indexes.indexOf(currentVersion);
    const next = indexes[Math.max(0, Math.min(versions - 1, position + direction))];
    if (next !== undefined) {
      setCurrent(next);
      if (view !== 'timeline' && view !== 'table') {
        setView('timeline');
      }
    }
  });

  const changeOptions = (next: HistoryOptions) => {
    const changed: Partial<HistoryOptions> = {};
    for (const key of Object.keys(next) as (keyof HistoryOptions)[]) {
      if (JSON.stringify(next[key]) !== JSON.stringify(options[key]) || key in overrides) {
        Object.assign(changed, { [key]: next[key] });
      }
    }
    setOverrides(changed);
  };

  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const selectedTab = VIEWS.findIndex((tab) => tab.id === view);
    const focused = tabs.current.findIndex((button) => button === document.activeElement);
    const to = tabKeyTarget(event, focused >= 0 ? focused : selectedTab, VIEWS.length);
    const tab = to === null ? undefined : VIEWS[to];
    if (to === null || !tab) {
      return;
    }
    event.preventDefault();
    tabs.current[to]?.focus();
    setView(tab.id);
  };

  const paths = scan.files.map((entry) => entry.path);
  const end = periodEnd(options);
  const hidden = [
    scan.spec.keyField,
    ...(timestampField === null ? [] : [timestampField]),
    ...(end === null ? [] : [end]),
  ];
  const source: ExportSource = { history, mode: options.mode, paths, keyField: scan.spec.keyField, value };
  const present = history.versions.filter((version) => version.fields !== null).length;
  const seenIn = new Set(hits.map((hit) => hit.file)).size;
  const scanning = scan.phase === 'scanning';
  const searched = scan.status.filter((status) => status.state === 'done' || status.state === 'failed').length;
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
      {scanning && (
        <p className="callout provisional" data-testid="provisional">
          Provisional: {formatNumber(searched)} of {formatNumber(scan.files.length)} files searched so far - the history
          can still change.
        </p>
      )}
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
          <HistoryOptionsBar
            options={options}
            onChange={changeOptions}
            fields={history.fields}
            columns={columns}
            hasJson={hasJson}
            detected={detected}
          />
          {timestampProblem && <p className="callout">{timestampProblem}</p>}
          {options.mode === 'snapshots' && history.duplicateFiles > 0 && (
            <p className="callout">
              {plural(history.duplicateFiles, 'file holds', 'files hold')} the record more than once - are they change
              logs rather than snapshots?
            </p>
          )}
          <div className="history-toolbar">
            <div className="view-tabs" role="tablist" aria-label="Views" onKeyDown={onTabKey}>
              {VIEWS.map((tab, index) => (
                <button
                  key={tab.id}
                  ref={(button) => {
                    tabs.current[index] = button;
                  }}
                  id={`history-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={tab.id === view}
                  aria-controls="history-panel"
                  tabIndex={tab.id === view ? 0 : -1}
                  onClick={() => setView(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="toolbar-end">
              {view !== 'field' && (
                <div className="segmented" role="group" aria-label="Order">
                  <button type="button" aria-pressed={order === 'oldest'} onClick={() => setOrder('oldest')}>
                    Oldest first
                  </button>
                  <button type="button" aria-pressed={order === 'newest'} onClick={() => setOrder('newest')}>
                    Newest first
                  </button>
                </div>
              )}
              <details className="export-menu">
                <summary>Export</summary>
                <div className="menu">
                  {EXPORTS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      className="secondary"
                      onClick={(event) => {
                        saveBlob(exportBlob(source, item.kind, item.format), exportName(value, item.kind, item.format));
                        event.currentTarget.closest('details')?.removeAttribute('open');
                      }}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </details>
            </div>
          </div>
          <div id="history-panel" className="history-panel" role="tabpanel" aria-labelledby={`history-tab-${view}`}>
            {(view === 'timeline' || view === 'table') && (
              <p className="hint keys">
                <kbd>n</kbd> / <kbd>p</kbd>: next / previous version
              </p>
            )}
            {view === 'timeline' && (
              <Timeline
                history={history}
                mode={options.mode}
                paths={paths}
                hidden={[...hidden, ...options.ignoredFields]}
                order={order}
                current={currentVersion}
              />
            )}
            {view === 'table' && (
              <VersionTable
                history={history}
                mode={options.mode}
                paths={paths}
                order={order}
                current={currentVersion}
              />
            )}
            {view === 'field' && (
              <FieldChart history={history} mode={options.mode} paths={paths} hidden={hidden} trim={options.trim} />
            )}
            {view === 'records' && <RecordsTable history={history} paths={paths} order={order} />}
          </div>
        </>
      )}
    </section>
  );
}
