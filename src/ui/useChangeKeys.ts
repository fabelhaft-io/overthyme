import { useEffect, useRef } from 'react';
import { useRoute } from './useRoute.ts';

/**
 * `n` / `p` step to the next / previous version anywhere on the page (as deltastic does through its changes),
 * unless the user is typing in a field or holds a modifier, or another page (licenses, ...) is shown.
 */
export function useChangeKeys(step: (direction: 1 | -1) => void): void {
  // the latest step without re-subscribing on every render
  const latest = useRef(step);
  // the history page stays (hidden) while another page is shown: no steps there
  const route = useRoute();
  const shown = useRef(route === 'history');
  useEffect(() => {
    latest.current = step;
    shown.current = route === 'history';
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      const typing = target?.closest('input, textarea, select');
      if (!shown.current || event.altKey || event.ctrlKey || event.metaKey || typing) {
        return;
      }
      if (event.key === 'n' || event.key === 'p') {
        latest.current(event.key === 'n' ? 1 : -1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
