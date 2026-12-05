import { useCallback, useMemo, useState } from 'react';
import type { History, HistoryMode } from '../../core/history/history.ts';
import { fitText, shortNumber, useCanvas, type Draw } from '../canvas.ts';
import { formatNumber } from '../format.ts';
import { WindowedTable, type Column } from '../WindowedTable.tsx';
import { show, timeLabel } from './labels.ts';
import { defaultField, fieldSeries, niceTicks, type Run, type Series } from './series.ts';

interface Props {
  history: History;
  mode: HistoryMode;
  paths: readonly string[];
  /** fields not offered: the key, the timestamp */
  hidden: readonly string[];
  trim: boolean;
}

const HEIGHT = 220;

/**
 * Where each observation sits on the x axis (0..1), one more for the end of the last: by time if every observation
 * has one and they are in order, else evenly (snapshots are mostly one per day anyway).
 */
function positions(history: History): { at: (index: number) => number; byTime: boolean } {
  const count = history.observations.length;
  const times = history.observations.map((observation) => observation.time);
  const ordered = times.every((time, index) => time !== null && (index === 0 || time >= (times[index - 1] ?? 0)));
  const start = times[0] ?? 0;
  const last = times[count - 1] ?? 0;
  if (ordered && count > 1 && last > start) {
    const end = last + (last - start) / (count - 1);
    return { at: (index) => ((index < count ? (times[index] ?? end) : end) - start) / (end - start), byTime: true };
  }
  return { at: (index) => index / Math.max(1, count), byTime: false };
}

function stepChart(series: Series, history: History, mode: HistoryMode, paths: readonly string[]): Draw {
  return (context, width, color, font) => {
    const { at } = positions(history);
    const ticks = niceTicks(series.min, series.max);
    const low = ticks[0] ?? series.min;
    const high = ticks.at(-1) ?? series.max;
    context.font = `12px ${font}`;
    const left = Math.ceil(Math.max(...ticks.map((tick) => context.measureText(shortNumber(tick)).width))) + 10;
    const right = 12;
    const top = 8;
    const bottom = 24;
    const plotWidth = Math.max(1, width - left - right);
    const plotHeight = HEIGHT - top - bottom;
    const x = (index: number) => left + at(index) * plotWidth;
    const y = (value: number) => top + (1 - (value - low) / (high - low)) * plotHeight;

    // grid and y labels
    context.strokeStyle = color('--border');
    context.fillStyle = color('--muted');
    context.lineWidth = 1;
    context.textAlign = 'right';
    context.textBaseline = 'middle';
    for (const tick of ticks) {
      const row = Math.round(y(tick)) + 0.5;
      context.beginPath();
      context.moveTo(left, row);
      context.lineTo(left + plotWidth, row);
      context.stroke();
      context.fillText(shortNumber(tick), left - 6, row);
    }

    // x labels: the first and the last moment
    const first = history.observations[0];
    const lastObservation = history.observations.at(-1);
    context.textBaseline = 'top';
    if (first) {
      context.textAlign = 'left';
      context.fillText(fitText(context, timeLabel(first, mode, paths), plotWidth / 2 - 8), left, HEIGHT - bottom + 6);
    }
    if (lastObservation && history.observations.length > 1) {
      context.textAlign = 'right';
      context.fillText(
        fitText(context, timeLabel(lastObservation, mode, paths), plotWidth / 2 - 8),
        left + plotWidth,
        HEIGHT - bottom + 6,
      );
    }

    // the steps: a level per run, joined where one number follows another, gaps where there is none
    context.strokeStyle = color('--accent');
    context.fillStyle = color('--accent');
    context.lineWidth = 2;
    let previous: Run | null = null;
    for (const run of series.runs) {
      if (run.number === null) {
        previous = null;
        continue;
      }
      const level = y(run.number);
      context.beginPath();
      if (previous !== null && previous.number !== null) {
        context.moveTo(x(run.from), y(previous.number));
        context.lineTo(x(run.from), level);
      } else {
        context.moveTo(x(run.from), level);
      }
      context.lineTo(x(run.to + 1), level);
      context.stroke();
      context.beginPath();
      context.arc(x(run.from), level, 3, 0, Math.PI * 2);
      context.fill();
      previous = run;
    }
  };
}

/** One field over time: a step chart if its values are numbers, and every value with when it held. */
export function FieldChart({ history, mode, paths, hidden, trim }: Props) {
  const fields = history.fields.filter((field) => !hidden.includes(field));
  const [chosen, setChosen] = useState<string | null>(null);
  const field = chosen !== null && fields.includes(chosen) ? chosen : defaultField(history, hidden);
  const series = useMemo(() => (field === null ? null : fieldSeries(history, field, trim)), [history, field, trim]);

  if (field === null || series === null) {
    return <p className="muted">The record has no fields besides the key and the timestamp.</p>;
  }
  const values = series.runs.filter((run) => run.value !== null);
  return (
    <div className="field-history" data-testid="field-history">
      <label className="field-choice">
        <span>Field</span>
        <select value={field} onChange={(event) => setChosen(event.target.value)}>
          {fields.map((other) => (
            <option key={other} value={other}>
              {other}
            </option>
          ))}
        </select>
      </label>
      {series.numeric ? (
        <StepChart series={series} history={history} mode={mode} paths={paths} />
      ) : (
        <p className="hint">Not all values are numbers, so there is no chart - every value is listed below.</p>
      )}
      <p className="hint">
        {formatNumber(values.length)} {values.length === 1 ? 'value' : 'values'} over time
        {series.numeric && values.length > 0 && `, from ${shortNumber(series.min)} to ${shortNumber(series.max)}`}.
      </p>
      <RunsTable series={series} history={history} mode={mode} paths={paths} />
    </div>
  );
}

function StepChart(props: { series: Series; history: History; mode: HistoryMode; paths: readonly string[] }) {
  const { series, history, mode, paths } = props;
  const draw = useCallback<Draw>(
    (...args) => stepChart(series, history, mode, paths)(...args),
    [series, history, mode, paths],
  );
  const { canvasRef, style } = useCanvas(HEIGHT, draw);
  return (
    <div className="chart">
      <canvas
        ref={canvasRef}
        style={style}
        role="img"
        aria-label={`${series.field} over time as a step chart, from ${shortNumber(series.min)} to ${shortNumber(series.max)}; every value is in the table below`}
      />
    </div>
  );
}

function RunsTable(props: { series: Series; history: History; mode: HistoryMode; paths: readonly string[] }) {
  const { series, history, mode, paths } = props;
  const when = (index: number) => {
    const observation = history.observations[index];
    return observation ? timeLabel(observation, mode, paths) : '';
  };
  const columns: Column<Run>[] = [
    { id: 'from', header: 'From', cell: (run) => when(run.from) },
    { id: 'to', header: 'To', cell: (run) => (run.to === run.from ? '' : when(run.to)) },
    {
      id: 'count',
      header: mode === 'snapshots' ? 'Files' : 'Records',
      cell: (run) => formatNumber(run.to - run.from + 1),
      className: () => 'number',
    },
    {
      id: 'value',
      header: series.field,
      cell: (run) => (run.value === null ? <span className="muted">no value</span> : show(run.value)),
    },
  ];
  return (
    <WindowedTable
      rows={series.runs}
      columns={columns}
      rowKey={(run) => String(run.from)}
      label={`Values of ${series.field}`}
      testId="field-values"
    />
  );
}
