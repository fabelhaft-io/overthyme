import type { FileEntry } from './files.ts';
import { formatBytes, formatNumber } from './format.ts';

interface Props {
  entries: FileEntry[];
  onChange: (entries: FileEntry[]) => void;
  onRemove: () => void;
  disabled: boolean;
}

const dateTime = new Intl.DateTimeFormat('en-CA', { dateStyle: 'short', timeStyle: 'short' });

/** The chosen files: how many and how large, and a list to leave some out. */
export function FilesPanel({ entries, onChange, onRemove, disabled }: Props) {
  const included = entries.filter((entry) => entry.included);
  const bytes = included.reduce((sum, entry) => sum + entry.file.size, 0);
  const setAll = (value: boolean) => onChange(entries.map((entry) => ({ ...entry, included: value })));
  return (
    <section className="files-panel" aria-label="Files" data-testid="files-panel">
      <div className="files-summary">
        <strong>
          {formatNumber(included.length)} {included.length === 1 ? 'file' : 'files'}, {formatBytes(bytes)}
        </strong>
        {included.length < entries.length && (
          <span className="muted"> ({formatNumber(entries.length - included.length)} left out)</span>
        )}
        <button type="button" className="link" onClick={onRemove} disabled={disabled}>
          Remove files
        </button>
      </div>
      <details>
        <summary>Show the files</summary>
        <div className="files-actions">
          <button type="button" className="link" onClick={() => setAll(true)} disabled={disabled}>
            Include all
          </button>
          <button type="button" className="link" onClick={() => setAll(false)} disabled={disabled}>
            Leave all out
          </button>
        </div>
        <ul className="file-list">
          {entries.map((entry, index) => (
            <li key={entry.path}>
              <label>
                <input
                  type="checkbox"
                  checked={entry.included}
                  disabled={disabled}
                  onChange={(event) =>
                    onChange(
                      entries.map((other, i) => (i === index ? { ...other, included: event.target.checked } : other)),
                    )
                  }
                />
                <span className="path">{entry.path}</span>
              </label>
              <span className="size">{formatBytes(entry.file.size)}</span>
              <span className="date">{dateTime.format(entry.file.lastModified)}</span>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
