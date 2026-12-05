import { useEffect } from 'react';

interface Props {
  /** called with true while a result is shown (the header gets compact), false otherwise */
  onResultShown: (shown: boolean) => void;
}

/** The main page: files in, the record's history out. */
export function HistoryPage({ onResultShown }: Props) {
  useEffect(() => onResultShown(false), [onResultShown]);
  return (
    <section className="welcome" data-testid="welcome">
      <h2>Follow one record through all your files</h2>
      <p>
        Drop in a folder of exports - a year of daily snapshots, a pile of change logs - name the record you care about
        and see every version of it, and what changed from one to the next.
      </p>
    </section>
  );
}
