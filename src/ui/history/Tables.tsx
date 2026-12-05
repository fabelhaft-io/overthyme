import type { History, HistoryMode, Observation, Version } from '../../core/history/history.ts';
import { formatNumber } from '../format.ts';
import { WindowedTable, type Column } from '../WindowedTable.tsx';
import { baseName, displayOrder, KIND_WORDS, show, spanLabel, type Order } from './labels.ts';

interface VersionProps {
  history: History;
  mode: HistoryMode;
  paths: readonly string[];
  order: Order;
  /** the current version (index into `history.versions`) */
  current: number | null;
}

/** One row per version, one column per field; the cells that changed in a version are marked. */
export function VersionTable({ history, mode, paths, order, current }: VersionProps) {
  const rows = displayOrder(history.versions.length, order);
  const version = (index: number) => history.versions[index] as Version;
  const changed = (index: number, field: string) => version(index).changes.some((change) => change.field === field);
  const columns: Column<number>[] = [
    { id: '#', header: '#', cell: (index) => formatNumber(index + 1), className: () => 'number' },
    {
      id: 'when',
      header: 'When',
      cell: (index) => spanLabel(history, version(index).from, version(index).to, mode, paths),
    },
    { id: 'kind', header: 'Version', cell: (index) => KIND_WORDS[version(index).kind] },
    ...history.fields.map((field): Column<number> => ({
      id: `field:${field}`,
      header: field,
      cell: (index) => {
        const fields = version(index).fields;
        if (fields === null) {
          return '';
        }
        if (!changed(index, field)) {
          return show(fields[field] ?? null);
        }
        const old = version(index).changes.find((change) => change.field === field)?.old ?? null;
        return (
          <span title={`was ${show(old)}`}>
            <span className="visually-hidden">changed from {show(old)} to </span>
            {show(fields[field] ?? null)}
          </span>
        );
      },
      className: (index) => (changed(index, field) ? 'changed' : undefined),
    })),
  ];
  return (
    <WindowedTable
      rows={rows}
      columns={columns}
      rowKey={(index) => String(index)}
      label="Versions"
      testId="version-table"
      current={current === null ? null : rows.indexOf(current)}
      rowClass={(index) => version(index).kind}
    />
  );
}

interface RecordProps {
  history: History;
  paths: readonly string[];
  order: Order;
}

/** Every record found for the key value, in history order: file, line, fields. */
export function RecordsTable({ history, paths, order }: RecordProps) {
  const present = history.observations.filter((observation) => observation.fields !== null);
  const rows = order === 'newest' ? [...present].reverse() : present;
  const columns: Column<Observation>[] = [
    {
      id: 'file',
      header: 'File',
      cell: (observation) => <span title={paths[observation.file]}>{baseName(paths[observation.file] ?? '')}</span>,
    },
    {
      id: 'line',
      header: 'Line',
      cell: (observation) => formatNumber(observation.line ?? 0),
      className: () => 'number',
    },
    ...history.fields.map((field): Column<Observation> => ({
      id: `field:${field}`,
      header: field,
      cell: (observation) => observation.fields?.[field] ?? '',
    })),
  ];
  return (
    <section className="records" aria-label="Records found" data-testid="records">
      <h4>
        {formatNumber(present.length)} {present.length === 1 ? 'record' : 'records'} found
      </h4>
      <WindowedTable
        rows={rows}
        columns={columns}
        rowKey={(observation) => `${observation.file}:${observation.line}`}
        label="Records found"
        testId="records-table"
      />
    </section>
  );
}
