import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useElementHeight } from './useElementHeight.ts';

export interface Column<T> {
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** a class for the cell (e.g. `changed`) */
  className?: (row: T) => string | undefined;
}

interface Props<T> {
  rows: readonly T[];
  columns: Column<T>[];
  rowKey: (row: T, index: number) => string;
  label: string;
  testId: string;
  /** a row to highlight and scroll to (as far as needed) */
  current?: number | null;
  rowClass?: (row: T) => string | undefined;
}

/** Row height in CSS pixels: rows are one line (cells don't wrap), so every row is as high. */
export const ROW_HEIGHT = 28;
/** Rows rendered beyond the visible ones, in each direction. */
const OVERSCAN = 20;

/**
 * A table of any number of rows that renders only the visible ones: spacer rows above and below stand in for the
 * rest. The hit budget bounds the rows (200,000 x 28 px stays below the height browsers allow), so the scrollbar
 * is never scaled. Columns scroll sideways as usual; the header stays on top.
 */
export function WindowedTable<T>({ rows, columns, rowKey, label, testId, current, rowClass }: Props<T>) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const viewport = useElementHeight(scrollRef);
  const [scrollTop, setScrollTop] = useState(0);
  const visible = Math.ceil((viewport || 600) / ROW_HEIGHT);
  const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const last = Math.min(rows.length, Math.floor(scrollTop / ROW_HEIGHT) + visible + OVERSCAN);

  useEffect(() => {
    const element = scrollRef.current;
    if (current === null || current === undefined || !element) {
      return;
    }
    const header = element.querySelector('thead')?.getBoundingClientRect().height ?? ROW_HEIGHT;
    const top = current * ROW_HEIGHT;
    if (top < element.scrollTop) {
      element.scrollTop = top;
    } else if (top + ROW_HEIGHT > element.scrollTop + element.clientHeight - header) {
      element.scrollTop = top + ROW_HEIGHT - element.clientHeight + header;
    }
  }, [current]);

  return (
    <div
      ref={scrollRef}
      className="table-scroll windowed"
      tabIndex={0}
      aria-label={`${label} (scrolls)`}
      data-testid={testId}
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
    >
      <table aria-label={label} aria-rowcount={rows.length + 1}>
        <thead>
          <tr aria-rowindex={1}>
            {columns.map((column) => (
              <th scope="col" key={column.id}>
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {first > 0 && (
            <tr aria-hidden="true" className="spacer" style={{ height: first * ROW_HEIGHT }}>
              <td colSpan={columns.length} />
            </tr>
          )}
          {rows.slice(first, last).map((row, offset) => {
            const index = first + offset;
            const classes = [rowClass?.(row), index === current ? 'current' : undefined].filter(Boolean).join(' ');
            return (
              <tr
                key={rowKey(row, index)}
                aria-rowindex={index + 2}
                aria-current={index === current ? 'true' : undefined}
                className={classes || undefined}
                style={{ height: ROW_HEIGHT }}
              >
                {columns.map((column) => (
                  <td key={column.id} className={column.className?.(row)}>
                    {column.cell(row)}
                  </td>
                ))}
              </tr>
            );
          })}
          {last < rows.length && (
            <tr aria-hidden="true" className="spacer" style={{ height: (rows.length - last) * ROW_HEIGHT }}>
              <td colSpan={columns.length} />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
