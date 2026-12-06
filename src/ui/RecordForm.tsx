import { LIMITS } from '../core/limits.ts';
import type { RecordSettings } from './record.ts';

interface Props {
  columns: string[];
  /** some values of each column: shown with the names when they say nothing (a CSV file without a header) */
  samples: Readonly<Record<string, readonly string[]>>;
  settings: RecordSettings;
  onChange: (settings: RecordSettings) => void;
  /** CSV: whether the first row is a header (null: not CSV) */
  header: boolean | null;
  onHeaderChange: (header: boolean) => void;
  disabled: boolean;
  /** where the columns come from, e.g. "from 2026-01-01.csv" */
  source: string;
}

/** The record to follow: key column, key value(s), timestamp column. */
export function RecordForm({ columns, samples, settings, onChange, header, onHeaderChange, disabled, source }: Props) {
  const label = (column: string) => {
    const example = samples[column]?.find((value) => value.trim() !== '');
    return example === undefined
      ? column
      : `${column} (e.g. ${example.length > 40 ? `${example.slice(0, 40)}…` : example})`;
  };
  const tooMany = settings.valuesText.split('\n').filter((value) => value.trim() !== '').length > LIMITS.values;
  // one line high like the selects next to it; a line more for each value, up to six
  const lines = Math.min(6, settings.valuesText.split('\n').length);
  return (
    <fieldset className="record-form" disabled={disabled} data-testid="record-form">
      <legend>The record to follow</legend>
      <div className="form-grid">
        <label>
          <span>Key column</span>
          <select
            value={settings.keyField}
            onChange={(event) => onChange({ ...settings, keyField: event.target.value })}
          >
            {columns.map((column) => (
              <option key={column} value={column}>
                {label(column)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Key value</span>
          <textarea
            className="key-values"
            rows={lines}
            value={settings.valuesText}
            placeholder="e.g. 4711 - one per line for several"
            onChange={(event) => onChange({ ...settings, valuesText: event.target.value })}
            spellCheck={false}
          />
        </label>
        <label>
          <span>Timestamp column</span>
          <select
            value={settings.timestampField ?? ''}
            onChange={(event) => onChange({ ...settings, timestampField: event.target.value || null })}
          >
            <option value="">none - use the order of the files</option>
            {columns.map((column) => (
              <option key={column} value={column}>
                {label(column)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {header !== null && (
        <label className="header-choice">
          <input type="checkbox" checked={header} onChange={(event) => onHeaderChange(event.target.checked)} />
          The first row holds the column names
        </label>
      )}
      <p className="hint">
        Columns {source}.{tooMany && ` At most ${LIMITS.values} key values are searched at once.`}
      </p>
    </fieldset>
  );
}
