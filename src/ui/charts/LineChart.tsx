import { useState, type ReactNode } from 'react';
import { whenText } from '../../engine/calendar';
import { fmt, niceMax, useSize, type Series } from './chartUtils';

/*
 * A line chart over game time, for one series or several. One series is drawn as a line over a soft area;
 * several are thin lines in their own colours, named at their ends and in a legend, so colour is never
 * the only clue. A crosshair and a tooltip with every series' value follow the pointer. One y-axis.
 */

/** Spreads end labels apart so they do not sit on top of each other. */
function spread(ys: number[], gap: number, lo: number, hi: number): number[] {
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  for (let k = 1; k < order.length; k++) order[k].y = Math.max(order[k].y, order[k - 1].y + gap);
  const over = order.length ? order[order.length - 1].y - hi : 0;
  if (over > 0) for (const o of order) o.y -= over;
  for (let k = 0; k < order.length; k++) order[k].y = Math.max(order[k].y, lo + k * gap);
  const out = new Array<number>(ys.length);
  for (const o of order) out[o.i] = o.y;
  return out;
}

export function LineChart(p: {
  series: Series[];
  /** "people", "resources an hour": said in the tooltip and the label for screen readers. */
  unit: string;
  caption?: ReactNode;
  /** Name lines at their right end (several series). */
  endLabels?: boolean;
  className?: string;
}) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const multi = p.series.length > 1;
  const labels = multi && p.endLabels !== false;
  const pad = { l: 44, r: labels ? 104 : 12, t: 10, b: 20 };
  const all = p.series.flatMap((s) => s.points);
  const top = niceMax(Math.max(...all.map((q) => q.value), 0));
  const first = Math.min(...all.map((q) => q.at), Infinity) === Infinity ? 1 : Math.min(...all.map((q) => q.at));
  const last = Math.max(first + 1, ...all.map((q) => q.at));
  const x = (turn: number) => pad.l + ((turn - first) / (last - first)) * (w - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - Math.max(0, v) / top) * (h - pad.t - pad.b);
  const turns = [...new Set(all.map((q) => q.at))].sort((a, b) => a - b);
  const hoverTurn = hover !== null ? turns[hover] : null;

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!turns.length) return;
    const mx = e.clientX - e.currentTarget.getBoundingClientRect().left;
    let best = 0;
    for (let i = 1; i < turns.length; i++) if (Math.abs(x(turns[i]) - mx) < Math.abs(x(turns[best]) - mx)) best = i;
    setHover(best);
  };

  const ends = p.series.map((s) => s.points[s.points.length - 1]);
  const labelY = labels ? spread(ends.map((e) => (e ? y(e.value) : 0)), 13, pad.t + 4, h - pad.b) : [];
  const at = (s: Series, turn: number) => s.points.find((q) => q.at === turn)?.value;
  const tipRows = hoverTurn === null ? [] : p.series.map((s) => ({ s, v: at(s, hoverTurn) })).filter((r) => r.v !== undefined).sort((a, b) => b.v! - a.v!);
  const latest = ends[0]?.value ?? 0;

  return (
    <figure className={`line-chart ${p.className ?? ''}`}>
      {p.caption && (
        <figcaption>
          {p.caption}
          {!multi && <strong>{fmt(latest)}</strong>}
        </figcaption>
      )}
      <div className="chart-plot" ref={ref}>
        <svg
          width={w}
          height={h}
          role="img"
          aria-label={`${p.series.map((s) => `${s.label}: ${fmt(s.points[s.points.length - 1]?.value ?? 0)}`).join(', ')} ${p.unit}, ${whenText(first)} to ${whenText(last)}`}
          onMouseMove={onMove}
          onMouseLeave={() => setHover(null)}
        >
          {[0, 0.5, 1].map((f) => (
            <g key={f}>
              <line x1={pad.l} x2={w - pad.r} y1={y(top * f)} y2={y(top * f)} className="chart-grid" />
              <text x={pad.l - 6} y={y(top * f) + 4} textAnchor="end" className="chart-axis">
                {fmt(top * f)}
              </text>
            </g>
          ))}
          <text x={pad.l} y={h - 4} className="chart-axis">
            {whenText(first)}
          </text>
          <text x={w - pad.r} y={h - 4} textAnchor="end" className="chart-axis">
            {whenText(last)}
          </text>
          {p.series.map((s, si) => {
            const d = s.points.map((q, i) => `${i ? 'L' : 'M'}${x(q.at).toFixed(1)},${y(q.value).toFixed(1)}`).join(' ');
            const lastP = s.points[s.points.length - 1];
            return (
              <g key={s.id}>
                {!multi && s.points.length > 1 && <path d={`${d} L${x(lastP.at)},${y(0)} L${x(s.points[0].at)},${y(0)} Z`} className="chart-area" />}
                <path d={d} className={multi ? 'chart-line thin' : 'chart-line'} style={multi ? { stroke: s.color } : undefined} />
                {s.points.length === 1 && <circle cx={x(lastP.at)} cy={y(lastP.value)} r={4} className="chart-dot" style={multi ? { fill: s.color } : undefined} />}
                {labels && lastP && (
                  <text x={x(lastP.at) + 6} y={labelY[si] + 4} className="chart-end">
                    {s.label.length > 15 ? `${s.label.slice(0, 14)}…` : s.label}
                  </text>
                )}
              </g>
            );
          })}
          {hoverTurn !== null && (
            <g pointerEvents="none">
              <line x1={x(hoverTurn)} x2={x(hoverTurn)} y1={pad.t} y2={h - pad.b} className="chart-cross" />
              {tipRows.map(({ s, v }) => (
                <circle key={s.id} cx={x(hoverTurn)} cy={y(v!)} r={4} className="chart-dot" style={multi ? { fill: s.color } : undefined} />
              ))}
            </g>
          )}
        </svg>
        {hoverTurn !== null && tipRows.length > 0 && (
          <div className="chart-tip" style={{ left: Math.min(w - 170, Math.max(0, x(hoverTurn) + 10)), top: 0 }}>
            <div className="muted">{whenText(hoverTurn)}</div>
            {tipRows.slice(0, 8).map(({ s, v }) => (
              <div key={s.id} className="chart-tip-row">
                {multi && <i style={{ background: s.color }} />}
                {multi && <span>{s.label}</span>}
                <b>{fmt(v!)}</b>
                {!multi && <span> {p.unit}</span>}
              </div>
            ))}
          </div>
        )}
      </div>
      {multi && (
        <ul className="chart-legend">
          {p.series.map((s) => (
            <li key={s.id}>
              <i style={{ background: s.color }} /> {s.label}
            </li>
          ))}
        </ul>
      )}
    </figure>
  );
}
