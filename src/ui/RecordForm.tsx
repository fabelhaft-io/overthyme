import { LIMITS } from '../core/limits.ts';
import type { RecordSettings } from './record.ts';

interface Props {
  columns: string[];
  settings: RecordSettings;
  onChange: (settings: RecordSettings) => void;
  disabled: boolean;
  /** where the columns come from, e.g. "from 2026-01-01.csv" */
  source: string;
}

/** The record to follow: key column, key value(s), timestamp column. */
export function RecordForm({ columns, settings, onChange, disabled, source }: Props) {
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
                {column}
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
                {column}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="hint">
        Columns {source}.{tooMany && ` At most ${LIMITS.values} key values are searched at once.`}
      </p>
    </fieldset>
  );
}
