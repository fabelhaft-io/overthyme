import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { csvLayout, type Inspection } from '../core/formats/inspect.ts';
import { LIMITS } from '../core/limits.ts';
import { inspectFile } from '../core/scan/read.ts';
import { DropZone } from './DropZone.tsx';
import { EXAMPLE_KEY, exampleEntries, temporalExampleEntries } from './example.ts';
import { guessKeyColumn, guessTimestampColumn, type FileEntry } from './files.ts';
import { FilesPanel } from './FilesPanel.tsx';
import { formatNumber } from './format.ts';
import { HistoryView } from './history/HistoryView.tsx';
import { RecordForm } from './RecordForm.tsx';
import { parseValues, type RecordSettings } from './record.ts';
import { ScanProgress } from './ScanProgress.tsx';
import { useScan } from './useScan.ts';

interface Props {
  /** called with true while a result is shown (the header gets compact), false otherwise */
  onResultShown: (shown: boolean) => void;
}

const EMPTY_SETTINGS: RecordSettings = { keyField: '', valuesText: '', timestampField: null };

/** The main page: files in, the record's history out. */
export function HistoryPage({ onResultShown }: Props) {
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [inspection, setInspection] = useState<{ path: string; result: Inspection } | null>(null);
  const [settings, setSettings] = useState<RecordSettings>(EMPTY_SETTINGS);
  const { scan, start, cancel, clear } = useScan();
  // "Try an example": the search starts as soon as the columns are known
  const [startWhenReady, setStartWhenReady] = useState(false);
  // CSV: whether the first row is a header, if the user said so for this first file (else as detected)
  const [headerChoice, setHeaderChoice] = useState<{ path: string; header: boolean } | null>(null);

  const included = useMemo(() => entries.filter((entry) => entry.included), [entries]);
  const first = included[0] ?? null;

  // the columns come from the first file
  useEffect(() => {
    if (!first) {
      setInspection(null);
      return;
    }
    let current = true;
    void inspectFile(first.file, first.file.name).then(
      (result) => current && setInspection({ path: first.path, result }),
      (error: unknown) =>
        current && setInspection({ path: first.path, result: { format: null, reason: String(error) } }),
    );
    return () => {
      current = false;
    };
  }, [first]);

  const result = inspection?.result ?? null;
  const header =
    result?.format === 'csv'
      ? headerChoice !== null && headerChoice.path === inspection?.path
        ? headerChoice.header
        : result.header
      : null;
  // the columns, and some values of each: without a header the names say nothing, so the form shows a value too
  const { columns, samples } = useMemo(() => {
    if (!result?.format) {
      return { columns: [], samples: {} };
    }
    if (result.format !== 'csv') {
      // JSON and XML: the values of the first records, to check a guessed timestamp column by
      const byPath: Record<string, string[]> = {};
      for (const column of result.columns) {
        byPath[column] = result.sample.map((record) => record[column] ?? '');
      }
      return { columns: result.columns, samples: byPath };
    }
    const layout = csvLayout(result.rows, header ?? true);
    const byColumn: Record<string, string[]> = {};
    layout.columns.forEach((column, index) => {
      byColumn[column] = layout.sample.map((row) => row[index] ?? '');
    });
    return { columns: layout.columns, samples: byColumn };
  }, [result, header]);
  // a column that isn't in the files (any more): guessed again
  useEffect(() => {
    if (columns.length === 0) {
      return;
    }
    setSettings((current) => ({
      ...current,
      keyField: columns.includes(current.keyField) ? current.keyField : guessKeyColumn(columns),
      timestampField:
        current.timestampField !== null && columns.includes(current.timestampField)
          ? current.timestampField
          : guessTimestampColumn(columns, samples),
    }));
  }, [columns, samples]);

  const shown = scan !== null;
  useEffect(() => onResultShown(shown), [shown, onResultShown]);

  const scanning = scan?.phase === 'scanning';
  const values = parseValues(settings.valuesText);
  const format = inspection?.result.format ?? null;
  const ready = format !== null && included.length > 0 && settings.keyField !== '' && values.length > 0;

  const changeFiles = (next: FileEntry[]) => {
    clear();
    setEntries(next);
  };

  // the order of the list is the order the history reads the files in: a new order needs no new search
  const fileOrder = useMemo(() => {
    const files = scan?.files ?? [];
    const position = new Map(entries.map((entry, index) => [entry.path, index]));
    const rank = (index: number) => position.get(files[index]?.path ?? '') ?? entries.length + index;
    return files.map((_, index) => index).sort((a, b) => rank(a) - rank(b));
  }, [scan, entries]);

  // after a search with a timestamp column: the timestamp of each file's first record, to sort by
  const revision = scan?.revision;
  const firstTimestamps = useMemo(() => {
    void revision;
    if (!scan || scan.phase === 'scanning' || scan.spec.timestampField === null) {
      return null;
    }
    const found = new Map<string, string>();
    scan.status.forEach((status, index) => {
      const path = scan.files[index]?.path;
      if (status.state === 'done' && status.summary.firstTimestamp !== null && path !== undefined) {
        found.set(path, status.summary.firstTimestamp);
      }
    });
    return found;
  }, [scan, revision]);

  const find = () => {
    if (format !== null) {
      start(included, {
        format,
        delimiter: null,
        keyField: settings.keyField,
        values,
        timestampField: settings.timestampField,
        ...(header === null ? {} : { header }),
      });
    }
  };

  const startExample = useEffectEvent(find);
  useEffect(() => {
    if (startWhenReady && ready) {
      setStartWhenReady(false);
      startExample();
    }
  }, [startWhenReady, ready]);

  const tryExample = (entries: FileEntry[]) => {
    changeFiles(entries);
    setSettings({ ...EMPTY_SETTINGS, valuesText: EXAMPLE_KEY });
    setStartWhenReady(true);
  };

  return (
    <div className="history-page">
      {entries.length === 0 && (
        <section className="welcome" data-testid="welcome">
          <h2>Follow one record through all your files</h2>
          <p>
            Drop in a folder of exports - a year of daily snapshots, a pile of change logs, or one export of a temporal
            table - name the record you care about and see every version of it, and what changed from one to the next.
          </p>
          <p className="try">
            <button type="button" className="secondary" onClick={() => tryExample(exampleEntries())}>
              Try an example
            </button>{' '}
            <span className="muted">120 daily stock snapshots, made up in your browser</span>
          </p>
          <p className="try">
            <button type="button" className="secondary" onClick={() => tryExample(temporalExampleEntries())}>
              Try a temporal table
            </button>{' '}
            <span className="muted">one export of a SQL Server temporal table with a JSON column</span>
          </p>
        </section>
      )}
      <DropZone onFiles={changeFiles} compact={entries.length > 0} />
      {entries.length > 0 && (
        <>
          <FilesPanel
            entries={entries}
            onChange={changeFiles}
            onReorder={setEntries}
            onRemove={() => changeFiles([])}
            disabled={scanning}
            firstTimestamps={firstTimestamps}
          />
          {inspection?.result.format === null && (
            <p className="callout problem" role="alert">
              {inspection.path} can&apos;t be searched: {inspection.result.reason}.
            </p>
          )}
          {format !== null && (
            <RecordForm
              columns={columns}
              samples={header === false ? samples : {}}
              settings={settings}
              onChange={setSettings}
              header={header}
              onHeaderChange={(value) => inspection && setHeaderChoice({ path: inspection.path, header: value })}
              disabled={scanning}
              source={`from ${inspection?.path ?? ''}`}
            />
          )}
          <div className="actions">
            {scanning ? (
              <button type="button" className="secondary" onClick={cancel}>
                Cancel
              </button>
            ) : (
              <button type="button" className="primary" disabled={!ready} onClick={find}>
                Find history
              </button>
            )}
          </div>
        </>
      )}
      {scan && <ScanProgress scan={scan} />}
      {scan && <Problems scan={scan} />}
      {scan && <HistoryView key={scan.started} scan={scan} fileOrder={fileOrder} />}
    </div>
  );
}

/** Files that couldn't be searched, and a scan stopped by the hit limit. */
function Problems({ scan }: { scan: NonNullable<ReturnType<typeof useScan>['scan']> }) {
  const failed = scan.status.flatMap((status, index) =>
    status.state === 'failed' ? [{ path: scan.files[index]?.path ?? '', message: status.message }] : [],
  );
  if (failed.length === 0 && scan.phase !== 'budget') {
    return null;
  }
  return (
    <div className="callout problem" data-testid="problems">
      {scan.phase === 'budget' && (
        <p>
          The search stopped: the key value matched more than {formatNumber(LIMITS.hits)} records. Is &ldquo;
          {scan.spec.keyField}&rdquo; really a key? The records found so far are shown.
        </p>
      )}
      {failed.length > 0 && (
        <>
          <p>
            {failed.length} {failed.length === 1 ? 'file' : 'files'} could not be searched:
          </p>
          <ul>
            {failed.slice(0, 20).map((file) => (
              <li key={file.path}>
                <span className="path">{file.path}</span>: {file.message}
              </li>
            ))}
            {failed.length > 20 && <li>and {failed.length - 20} more</li>}
          </ul>
        </>
      )}
    </div>
  );
}
