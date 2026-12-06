import { useLayoutEffect, useRef, useState, type DragEvent } from 'react';
import { ArrowIcon } from './brand/icons.tsx';
import { moveItem, sortEntries, type FileEntry, type FileSort } from './files.ts';
import { formatBytes, formatNumber } from './format.ts';

interface Props {
  entries: FileEntry[];
  /** files included or left out: a result shown is cleared */
  onChange: (entries: FileEntry[]) => void;
  /** the same files in another order: the history follows it, no new search */
  onReorder: (entries: FileEntry[]) => void;
  onRemove: () => void;
  disabled: boolean;
  /** after a search with a timestamp column: path -> the timestamp of the file's first record */
  firstTimestamps: ReadonlyMap<string, string> | null;
}

const dateTime = new Intl.DateTimeFormat('en-CA', { dateStyle: 'short', timeStyle: 'short' });

const SORTS: { by: FileSort; label: string }[] = [
  { by: 'name', label: 'Sort by name' },
  { by: 'date-in-name', label: 'Sort by date in name' },
  { by: 'modified', label: 'Sort by modification date' },
  { by: 'first-record', label: 'Sort by first record' },
];

/**
 * The chosen files: how many and how large, and a list to leave some out and to put them in the order the history
 * reads them in - sorted with a button, then dragged, or moved with the arrow buttons (keyboard, touch).
 */
export function FilesPanel({ entries, onChange, onReorder, onRemove, disabled, firstTimestamps }: Props) {
  const included = entries.filter((entry) => entry.included);
  const bytes = included.reduce((sum, entry) => sum + entry.file.size, 0);
  const setAll = (value: boolean) => onChange(entries.map((entry) => ({ ...entry, included: value })));

  const [open, setOpen] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);
  const [drop, setDrop] = useState<{ position: number; after: boolean } | null>(null);
  const [announcement, setAnnouncement] = useState('');
  // the arrow button to focus again after a move (its row has moved)
  const [focus, setFocus] = useState<{ path: string; direction: 'up' | 'down' } | null>(null);
  const list = useRef<HTMLOListElement>(null);

  useLayoutEffect(() => {
    if (focus === null) {
      return;
    }
    const row = [...(list.current?.children ?? [])].find((item) => item.getAttribute('data-path') === focus.path);
    const wanted = row?.querySelector<HTMLButtonElement>(`button.move-${focus.direction}`);
    const other = row?.querySelector<HTMLButtonElement>(`button.move-${focus.direction === 'up' ? 'down' : 'up'}`);
    (wanted && !wanted.disabled ? wanted : other)?.focus();
  }, [focus, entries]);

  const sorts = SORTS.filter((sort) => sort.by !== 'first-record' || (firstTimestamps?.size ?? 0) > 0);

  const move = (from: number, to: number) => {
    const entry = entries[from];
    if (entry === undefined || from === to) {
      return;
    }
    const next = moveItem(entries, from, to);
    onReorder(next);
    setAnnouncement(
      `${entry.path} moved to position ${formatNumber(next.indexOf(entry) + 1)} of ${formatNumber(next.length)}`,
    );
  };

  const endDrag = () => {
    setDragging(null);
    setDrop(null);
  };

  const below = (event: DragEvent<HTMLLIElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return event.clientY > box.top + box.height / 2;
  };

  return (
    <section className="files-panel" aria-label="Files" data-testid="files-panel">
      <div className="files-summary">
        <strong>
          {formatNumber(included.length)} {included.length === 1 ? 'file' : 'files'}, {formatBytes(bytes)}
        </strong>
        {included.length < entries.length && (
          <span className="muted"> ({formatNumber(entries.length - included.length)} left out)</span>
        )}
        <span className="files-buttons">
          <button
            type="button"
            className="secondary"
            aria-expanded={open}
            aria-controls="file-list-panel"
            onClick={() => setOpen(!open)}
          >
            {open ? 'Hide the files' : 'Show the files'}
          </button>
          <button type="button" className="secondary" onClick={onRemove} disabled={disabled}>
            Clear
          </button>
        </span>
      </div>
      <div id="file-list-panel" hidden={!open}>
        <div className="files-actions">
          <button type="button" className="secondary" onClick={() => setAll(true)} disabled={disabled}>
            Include all
          </button>
          <button type="button" className="secondary" onClick={() => setAll(false)} disabled={disabled}>
            Leave all out
          </button>
          {sorts.map((sort) => (
            <button
              key={sort.by}
              type="button"
              className="secondary"
              disabled={disabled}
              onClick={() => {
                onReorder(sortEntries(entries, sort.by, firstTimestamps ?? undefined));
                setAnnouncement(sort.label.replace('Sort', 'Sorted'));
              }}
            >
              {sort.label}
            </button>
          ))}
        </div>
        <p className="hint">
          The history reads the files in this order: drag them into another one, or move a file with its arrows.
        </p>
        <ol className="file-list" ref={list} aria-label="Files in order">
          {entries.map((entry, position) => {
            const classes = [
              dragging === position ? 'dragging' : '',
              drop?.position === position && dragging !== null ? (drop.after ? 'drop-after' : 'drop-before') : '',
            ]
              .join(' ')
              .trim();
            return (
              <li
                key={entry.path}
                data-path={entry.path}
                className={classes || undefined}
                draggable={!disabled}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('text/plain', entry.path);
                  setDragging(position);
                }}
                onDragOver={(event) => {
                  if (dragging === null) {
                    return; // not a row of this list (files from outside, say)
                  }
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'move';
                  const after = below(event);
                  if (drop?.position !== position || drop.after !== after) {
                    setDrop({ position, after });
                  }
                }}
                onDrop={(event) => {
                  if (dragging === null) {
                    return;
                  }
                  event.preventDefault();
                  event.stopPropagation();
                  const target = position + (below(event) ? 1 : 0);
                  // the place counted without the dragged row
                  move(dragging, target > dragging ? target - 1 : target);
                  endDrag();
                }}
                onDragEnd={endDrag}
              >
                <span className="grip" aria-hidden="true">
                  ⠿
                </span>
                <label>
                  <input
                    type="checkbox"
                    checked={entry.included}
                    disabled={disabled}
                    onChange={(event) =>
                      onChange(
                        entries.map((other, i) =>
                          i === position ? { ...other, included: event.target.checked } : other,
                        ),
                      )
                    }
                  />
                  <span className="path">{entry.path}</span>
                </label>
                <span className="size">{formatBytes(entry.file.size)}</span>
                <span className="date">{dateTime.format(entry.file.lastModified)}</span>
                <span className="moves">
                  <button
                    type="button"
                    className="move-up"
                    aria-label={`Move ${entry.path} up`}
                    disabled={disabled || position === 0}
                    onClick={() => {
                      move(position, position - 1);
                      setFocus({ path: entry.path, direction: 'up' });
                    }}
                  >
                    <ArrowIcon />
                  </button>
                  <button
                    type="button"
                    className="move-down"
                    aria-label={`Move ${entry.path} down`}
                    disabled={disabled || position === entries.length - 1}
                    onClick={() => {
                      move(position, position + 1);
                      setFocus({ path: entry.path, direction: 'down' });
                    }}
                  >
                    <ArrowIcon down />
                  </button>
                </span>
              </li>
            );
          })}
        </ol>
        <p className="visually-hidden" aria-live="polite">
          {announcement}
        </p>
      </div>
    </section>
  );
}
