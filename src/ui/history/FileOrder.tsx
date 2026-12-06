import { useLayoutEffect, useRef, useState, type DragEvent } from 'react';
import type { FileOrder, HistoryFile, HistoryMode, HistoryOptions } from '../../core/history/history.ts';
import { dateInName } from '../../core/history/timestamp.ts';
import { ArrowIcon } from '../brand/icons.tsx';
import { formatNumber } from '../format.ts';
import { baseName } from './labels.ts';

interface Props {
  files: readonly HistoryFile[];
  /** the file indexes in the order used */
  order: readonly number[];
  options: HistoryOptions;
  mode: HistoryMode;
  set: (patch: Partial<HistoryOptions>) => void;
}

/** The orders a button sorts by (`custom` is what dragging makes). */
const SORTS: { order: Exclude<FileOrder, 'custom'>; label: string }[] = [
  { order: 'name', label: 'Name' },
  { order: 'date-in-name', label: 'Date in name' },
  { order: 'modified', label: 'Modified' },
  { order: 'first-record', label: 'First record' },
];

export const ORDER_LABELS: Record<FileOrder, string> = {
  name: 'by name',
  'date-in-name': 'by the date in their name',
  modified: 'by modification date',
  'first-record': 'by the timestamp of their first record',
  custom: 'in your own order',
};

const dateTime = new Intl.DateTimeFormat('en-CA', { dateStyle: 'short', timeStyle: 'short' });

/** `order` with the file at `from` moved to `to` (both positions in it). */
export function moveFile(order: readonly number[], from: number, to: number): number[] {
  const next = [...order];
  const [file] = next.splice(from, 1);
  if (file !== undefined) {
    next.splice(Math.max(0, Math.min(next.length, to)), 0, file);
  }
  return next;
}

/**
 * The order of the files: sorted with a button (name, date in the name, modification date, first record), then
 * arranged by hand - dragged, or moved with the arrow buttons (keyboard, touch). The browser knows no creation
 * date, so there is no button for one.
 */
export function FileOrderList({ files, order, options, mode, set }: Props) {
  const [dragging, setDragging] = useState<number | null>(null);
  const [drop, setDrop] = useState<{ position: number; after: boolean } | null>(null);
  const [announcement, setAnnouncement] = useState('');
  // the arrow button to focus again after a move (its row has moved)
  const [focus, setFocus] = useState<{ file: number; direction: 'up' | 'down' } | null>(null);
  const list = useRef<HTMLOListElement>(null);

  useLayoutEffect(() => {
    if (focus === null) {
      return;
    }
    const row = list.current?.querySelector(`[data-file="${focus.file}"]`);
    const wanted = row?.querySelector<HTMLButtonElement>(`button.${focus.direction}`);
    const other = row?.querySelector<HTMLButtonElement>(`button.${focus.direction === 'up' ? 'down' : 'up'}`);
    (wanted && !wanted.disabled ? wanted : other)?.focus();
  }, [focus, order]);

  const sorts = SORTS.filter(
    (sort) =>
      (sort.order !== 'first-record' || options.timestampField !== null) &&
      (sort.order !== 'date-in-name' || files.some((file) => dateInName(baseName(file.path)) !== null)),
  );
  const name = (file: number) => baseName(files[file]?.path ?? '');

  const move = (from: number, to: number) => {
    const file = order[from];
    if (file === undefined || from === to) {
      return;
    }
    const next = moveFile(order, from, to);
    set({ fileOrder: 'custom', customOrder: next });
    setAnnouncement(
      `${name(file)} moved to position ${formatNumber(next.indexOf(file) + 1)} of ${formatNumber(next.length)}`,
    );
  };

  const endDrag = () => {
    setDragging(null);
    setDrop(null);
  };

  const dragOver = (event: DragEvent<HTMLLIElement>, position: number) => {
    if (dragging === null) {
      return; // not a row of this list (files from outside, say)
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const box = event.currentTarget.getBoundingClientRect();
    const after = event.clientY > box.top + box.height / 2;
    if (drop?.position !== position || drop.after !== after) {
      setDrop({ position, after });
    }
  };

  const dropOn = (event: DragEvent<HTMLLIElement>, position: number) => {
    if (dragging === null) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const box = event.currentTarget.getBoundingClientRect();
    const target = position + (event.clientY > box.top + box.height / 2 ? 1 : 0);
    // the place counted without the dragged row
    move(dragging, target > dragging ? target - 1 : target);
    endDrag();
  };

  return (
    <details className="file-order" data-testid="file-order">
      <summary>
        {mode === 'snapshots' ? 'Order of the files' : 'Order of the files (for records without a timestamp)'}:{' '}
        <span className="muted">{ORDER_LABELS[options.fileOrder]}</span>
      </summary>
      <div className="file-order-sort">
        <span id="file-order-sort-label">Sort by</span>
        <div className="segmented" role="group" aria-labelledby="file-order-sort-label">
          {sorts.map((sort) => (
            <button
              key={sort.order}
              type="button"
              aria-pressed={options.fileOrder === sort.order}
              onClick={() => set({ fileOrder: sort.order, customOrder: [] })}
            >
              {sort.label}
            </button>
          ))}
        </div>
      </div>
      <p className="hint">Then drag files into another order, or move one with its arrows.</p>
      <ol className="file-order-list" ref={list} aria-label="Files in order">
        {order.map((file, position) => {
          const entry = files[file];
          const classes = [
            dragging === position ? 'dragging' : '',
            drop?.position === position && dragging !== null ? (drop.after ? 'drop-after' : 'drop-before') : '',
          ].join(' ');
          return (
            <li
              key={file}
              data-file={file}
              className={classes.trim() || undefined}
              draggable
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', name(file));
                setDragging(position);
              }}
              onDragOver={(event) => dragOver(event, position)}
              onDrop={(event) => dropOn(event, position)}
              onDragEnd={endDrag}
            >
              <span className="grip" aria-hidden="true">
                ⠿
              </span>
              <span className="rank">{formatNumber(position + 1)}</span>
              <span className="path" title={entry?.path}>
                {entry?.path}
              </span>
              <span className="date">{entry ? dateTime.format(entry.modified) : ''}</span>
              <span className="moves">
                <button
                  type="button"
                  className="up"
                  aria-label={`Move ${name(file)} up`}
                  disabled={position === 0}
                  onClick={() => {
                    move(position, position - 1);
                    setFocus({ file, direction: 'up' });
                  }}
                >
                  <ArrowIcon />
                </button>
                <button
                  type="button"
                  className="down"
                  aria-label={`Move ${name(file)} down`}
                  disabled={position === order.length - 1}
                  onClick={() => {
                    move(position, position + 1);
                    setFocus({ file, direction: 'down' });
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
    </details>
  );
}
