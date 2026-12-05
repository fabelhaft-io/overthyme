import { useEffect, useRef, useState } from 'react';
import type { FieldChange, History, HistoryMode, Version } from '../../core/history/history.ts';
import { formatNumber } from '../format.ts';
import { displayOrder, KIND_WORDS, show, sourceLabel, spanLabel, type Order } from './labels.ts';

interface Props {
  history: History;
  mode: HistoryMode;
  paths: readonly string[];
  /** fields the first version doesn't list: the key, the timestamp, ignored ones */
  hidden: readonly string[];
  order: Order;
  /** the current version (index into `history.versions`): focused when it changes */
  current: number | null;
}

/** Versions shown at first, and added with each "Show more". */
const PAGE = 500;

/** The symbol of a kind of version, so it never depends on colour alone. */
const KIND_SYMBOLS: Record<Version['kind'], string> = {
  first: '+',
  changed: '~',
  removed: '−',
  back: '+',
  absent: '·',
};

/** One change: "price 12.50 → 13.00". */
export function Change({ change }: { change: FieldChange }) {
  return (
    <li className={`change ${change.kind}`}>
      <span className="field">{change.field}</span>{' '}
      {change.kind === 'added' ? (
        <>
          <span className="visually-hidden">added: </span>
          <span className="new">{show(change.new)}</span>
        </>
      ) : change.kind === 'removed' ? (
        <>
          <span className="old">{show(change.old)}</span>
          <span className="visually-hidden"> removed</span>
          <span aria-hidden="true"> → ∅</span>
        </>
      ) : (
        <>
          <span className="old">{show(change.old)}</span> → <span className="new">{show(change.new)}</span>
        </>
      )}
    </li>
  );
}

/** The versions of the record, each with what changed. */
export function Timeline({ history, mode, paths, hidden, order, current }: Props) {
  const [limit, setLimit] = useState(PAGE);
  const items = useRef(new Map<number, HTMLLIElement>());
  const indexes = displayOrder(history.versions.length, order);
  const position = current === null ? -1 : indexes.indexOf(current);
  // the current version is always shown
  const shown = Math.max(limit, position + 1);

  useEffect(() => {
    if (current !== null) {
      items.current.get(current)?.focus();
    }
  }, [current]);

  return (
    <>
      <ol className="timeline" data-testid="timeline" aria-label="Versions">
        {indexes.slice(0, shown).map((index) => {
          const version = history.versions[index] as Version;
          const first = history.observations[version.from];
          return (
            <li
              key={index}
              ref={(element) => {
                if (element) {
                  items.current.set(index, element);
                } else {
                  items.current.delete(index);
                }
              }}
              className={`version ${version.kind}${index === current ? ' current' : ''}`}
              aria-current={index === current ? 'true' : undefined}
              tabIndex={-1}
            >
              <div className="version-head">
                <span className="symbol" aria-hidden="true">
                  {KIND_SYMBOLS[version.kind]}
                </span>
                <span className="when">{spanLabel(history, version.from, version.to, mode, paths)}</span>
                <span className="kind">{KIND_WORDS[version.kind]}</span>
              </div>
              {version.kind === 'first' && version.fields && (
                <ul className="fields">
                  {history.fields
                    .filter((field) => !hidden.includes(field) && version.fields?.[field] !== undefined)
                    .map((field) => (
                      <li key={field}>
                        <span className="field">{field}</span> {show(version.fields?.[field] ?? null)}
                      </li>
                    ))}
                </ul>
              )}
              {version.changes.length > 0 && (
                <ul className="changes">
                  {version.changes.map((change) => (
                    <Change key={change.field} change={change} />
                  ))}
                </ul>
              )}
              {version.kind === 'back' && version.changes.length === 0 && (
                <p className="muted">unchanged since it was last seen</p>
              )}
              {first && <p className="source">{sourceLabel(first, paths)}</p>}
            </li>
          );
        })}
      </ol>
      {shown < indexes.length && (
        <p className="show-more">
          <button type="button" className="secondary" onClick={() => setLimit(shown + PAGE)}>
            Show {formatNumber(Math.min(PAGE, indexes.length - shown))} more
          </button>{' '}
          <span className="muted">
            {formatNumber(shown)} of {formatNumber(indexes.length)} versions shown - the table shows all of them
          </span>
        </p>
      )}
    </>
  );
}
