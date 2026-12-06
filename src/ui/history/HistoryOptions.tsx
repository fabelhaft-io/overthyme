import { periodEnd, type HistoryMode, type HistoryOptions } from '../../core/history/history.ts';
import { TIMESTAMP_FORMATS, type TimestampFormat } from '../../core/history/timestamp.ts';

interface Props {
  options: HistoryOptions;
  onChange: (options: HistoryOptions) => void;
  /** every field of the records found (JSON columns expanded, if they are) */
  fields: string[];
  /** the columns of the records found, as they are in the files */
  columns: string[];
  /** a column holds JSON: offer to expand it */
  hasJson: boolean;
  /** the format detected from the values, shown with "detected" */
  detected: TimestampFormat | null;
}

const MODES: Record<HistoryMode, { label: string; hint: string }> = {
  snapshots: { label: 'Snapshots', hint: 'every file is the full data set at one moment' },
  log: { label: 'Change log', hint: 'files hold changes, a record can appear many times' },
};

/** How the files are read: snapshots or change log, their order, the timestamp format, what to ignore. */
export function HistoryOptionsBar({ options, onChange, fields, columns, hasJson, detected }: Props) {
  const set = (patch: Partial<HistoryOptions>) => onChange({ ...options, ...patch });
  const comparable = fields.filter((field) => field !== options.timestampField && field !== periodEnd(options));
  return (
    <fieldset className="history-options" data-testid="history-options">
      <legend>How to read the files</legend>
      <div className="mode-choice" role="radiogroup" aria-label="The files are">
        {(Object.keys(MODES) as HistoryMode[]).map((mode) => (
          <label key={mode}>
            <input type="radio" name="mode" checked={options.mode === mode} onChange={() => set({ mode })} />
            <span>
              <strong>{MODES[mode].label}</strong> <span className="muted">- {MODES[mode].hint}</span>
            </span>
          </label>
        ))}
      </div>
      <div className="form-grid">
        {options.timestampField !== null && (
          <label>
            <span>Timestamp format</span>
            <select
              value={options.timestampFormat ?? ''}
              onChange={(event) => set({ timestampFormat: (event.target.value || null) as TimestampFormat | null })}
            >
              <option value="">
                {detected
                  ? `detected: ${TIMESTAMP_FORMATS[detected].replace(/ \(.*\)$/, '')}`
                  : 'detected: none fits the values'}
              </option>
              {(Object.keys(TIMESTAMP_FORMATS) as TimestampFormat[]).map((format) => (
                <option key={format} value={format}>
                  {TIMESTAMP_FORMATS[format]}
                </option>
              ))}
            </select>
          </label>
        )}
        {options.mode === 'log' && options.timestampField !== null && (
          <label>
            <span>Valid until (temporal tables)</span>
            <select
              value={options.periodEndField ?? ''}
              onChange={(event) => set({ periodEndField: event.target.value || null })}
            >
              <option value="">none</option>
              {columns
                .filter((column) => column !== options.timestampField)
                .map((column) => (
                  <option key={column} value={column}>
                    {column}
                  </option>
                ))}
            </select>
          </label>
        )}
        <div className="checks">
          {hasJson && (
            <label>
              <input
                type="checkbox"
                checked={options.expandJson}
                onChange={(event) => set({ expandJson: event.target.checked })}
              />
              Compare JSON in columns field by field
            </label>
          )}
          <label>
            <input type="checkbox" checked={options.trim} onChange={(event) => set({ trim: event.target.checked })} />
            Ignore leading and trailing spaces
          </label>
          <label>
            <input
              type="checkbox"
              checked={options.ignoreCase}
              onChange={(event) => set({ ignoreCase: event.target.checked })}
            />
            Ignore case
          </label>
        </div>
      </div>
      <p className="hint" data-testid="order-hint">
        {options.mode === 'snapshots' ? 'The files are read' : 'Records without a timestamp are put'} in the order of
        the list of files (“Show the files” above) - sort it or drag files into another order there.
      </p>
      {comparable.length > 0 && (
        <details className="ignored-fields">
          <summary>
            Ignore columns
            {options.ignoredFields.length > 0 && ` (${options.ignoredFields.length})`}
          </summary>
          <p className="hint">A change in an ignored column doesn&apos;t make a new version - e.g. an export date.</p>
          <div className="field-checks">
            {comparable.map((field) => (
              <label key={field}>
                <input
                  type="checkbox"
                  checked={options.ignoredFields.includes(field)}
                  onChange={(event) =>
                    set({
                      ignoredFields: event.target.checked
                        ? [...options.ignoredFields, field]
                        : options.ignoredFields.filter((other) => other !== field),
                    })
                  }
                />
                {field}
              </label>
            ))}
          </div>
        </details>
      )}
    </fieldset>
  );
}
