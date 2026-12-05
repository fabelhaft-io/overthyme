import { formatBytes, formatDuration, formatNumber } from './format.ts';
import type { ScanState } from './useScan.ts';

/** How far a scan is: bytes and files read, speed, time left - or how it ended. */
export function ScanProgress({ scan }: { scan: ScanState }) {
  const now = scan.ended ?? performance.now();
  const seconds = Math.max((now - scan.started) / 1000, 0.001);
  const rate = scan.bytesDone / seconds;
  const filesDone = scan.status.filter((status) => status.state === 'done' || status.state === 'failed').length;
  const left = rate > 0 ? ((scan.bytesTotal - scan.bytesDone) / rate) * 1000 : null;
  const words = {
    scanning: 'Searching',
    done: 'Searched',
    cancelled: 'Cancelled after',
    budget: 'Stopped after',
  }[scan.phase];
  return (
    <div className="scan-progress" data-testid="scan-progress" role="status">
      <progress max={scan.bytesTotal || 1} value={scan.bytesDone} aria-label="Bytes searched" />
      <p>
        {words} {formatBytes(scan.bytesDone)} of {formatBytes(scan.bytesTotal)} · {formatNumber(filesDone)} of{' '}
        {formatNumber(scan.files.length)} files · {formatBytes(rate)}/s
        {scan.phase === 'scanning' && left !== null && scan.bytesDone > 0 && ` · about ${formatDuration(left)} left`}
        {scan.phase !== 'scanning' && ` · ${formatDuration(now - scan.started)}`}
      </p>
    </div>
  );
}
