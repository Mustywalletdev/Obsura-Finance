import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

import type { Round } from '../chain';
import { formatDate, formatDateTime, formatPrice } from '../format';

const RANGES = { '24h': 86_400, '7d': 604_800, '30d': 2_592_000 } as const;
const KEY = 'obsura.chart-range';
const savedRange = () => {
  const saved = localStorage.getItem(KEY);
  return saved && saved in RANGES ? (saved as keyof typeof RANGES) : '30d';
};
const PAD = { top: 16, right: 58, bottom: 28, left: 0 };

function niceTicks(min: number, max: number) {
  const raw = (max - min) / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw)!;
  const ticks = [];
  for (let t = Math.ceil(min / step) * step; t <= max; t += step) ticks.push(t);
  return ticks;
}

export const PriceChart = memo(function PriceChart({ rounds, now }: { rounds: Round[]; now: number }) {
  const [range, setRange] = useState<keyof typeof RANGES>(savedRange);
  const [{ width, height, rem }, setFrame] = useState({ width: 0, height: 0, rem: 16 });
  const [hover, setHover] = useState<number>();
  const [table, setTable] = useState(false);
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0)
        setFrame({
          width: entry.contentRect.width,
          height: entry.contentRect.height,
          rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
        });
    });
    if (frame.current) observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);

  const points = useMemo(() => {
    const visible = rounds.filter((r) => r.at >= now - RANGES[range]);
    return visible.length >= 2 ? visible : rounds.slice(-2);
  }, [rounds, range, now]);

  if (points.length < 2) return null;
  const prices = points.map((p) => p.price);
  const spread = Math.max(Math.max(...prices) - Math.min(...prices), prices[0] * 0.01);
  const low = Math.min(...prices) - spread * 0.12;
  const high = Math.max(...prices) + spread * 0.12;
  const from = points[0].at;
  const to = points[points.length - 1].at;
  const x = (at: number) => PAD.left + ((at - from) / (to - from || 1)) * (width - PAD.left - PAD.right);
  const y = (price: number) => PAD.top + (1 - (price - low) / (high - low)) * (height - PAD.top - PAD.bottom);
  // Each round holds until the next one, so the honest line is a step.
  const path = points.map((p, i) => (i === 0 ? `M${x(p.at)},${y(p.price)}` : `H${x(p.at)}V${y(p.price)}`)).join('');
  const dateCount = width < 520 ? 3 : 5;
  const dates = Array.from({ length: dateCount }, (_, i) => from + ((to - from) * i) / (dateCount - 1));
  const tip = 8.25 * rem;
  const active = hover === undefined ? undefined : points[Math.min(hover, points.length - 1)];
  const last = points[points.length - 1];

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const at = e.clientX - e.currentTarget.getBoundingClientRect().left;
    let best = 0;
    points.forEach((p, i) => {
      if (Math.abs(x(p.at) - at) < Math.abs(x(points[best].at) - at)) best = i;
    });
    setHover(best);
  };
  const onKey = (e: KeyboardEvent) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!move) return;
    e.preventDefault();
    setHover((h) => Math.max(0, Math.min(points.length - 1, (h ?? points.length - 1) + move)));
  };

  return (
    <figure className="chart">
      <div className="chart-controls">
        <div className="segmented" role="group" aria-label="Time range">
          {(Object.keys(RANGES) as (keyof typeof RANGES)[]).map((key) => (
            <button
              key={key}
              aria-pressed={range === key}
              onClick={() => {
                setRange(key);
                localStorage.setItem(KEY, key);
                setHover(undefined);
              }}
            >
              {key}
            </button>
          ))}
        </div>
        <button className="link" onClick={() => setTable(!table)}>
          {table ? 'Show chart' : 'Show as table'}
        </button>
      </div>
      <div ref={frame} className="chart-frame" hidden={table}>
        {width > 0 && (
          <svg
            width={width}
            height={height}
            role="img"
            tabIndex={0}
            aria-label={`Simulated price from ${formatDate(from)} to ${formatDate(to)}, last ${formatPrice(last.price)}. Use the arrow keys to read each point.`}
            onPointerMove={onMove}
            onPointerLeave={() => setHover(undefined)}
            onKeyDown={onKey}
            onBlur={() => setHover(undefined)}
          >
            {niceTicks(low, high).map((t) => (
              <g key={t}>
                <line className="gridline" x1={0} x2={width - PAD.right} y1={y(t)} y2={y(t)} />
                <text className="tick" x={width - PAD.right + 8} y={y(t) + 4}>
                  ${(t / 1e6).toFixed(2)}
                </text>
              </g>
            ))}
            {dates.map((at, i) => (
              <text
                key={i}
                className="tick"
                x={x(at)}
                y={height - 6}
                textAnchor={i === 0 ? 'start' : i === dates.length - 1 ? 'end' : 'middle'}
              >
                {range === '24h' || to - from < 172_800
                  ? new Date(at * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
                  : new Date(at * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
              </text>
            ))}
            <path className="line" d={path} />
            {active && <line className="crosshair" x1={x(active.at)} x2={x(active.at)} y1={PAD.top} y2={height - PAD.bottom} />}
            <circle className="dot" r={6} cx={x((active ?? last).at)} cy={y((active ?? last).price)} />
          </svg>
        )}
        {active && (
          <div className="tooltip" style={{ left: Math.min(Math.max(x(active.at) - tip / 2, 0), Math.max(width - PAD.right - tip, 0)) }}>
            <strong>{formatPrice(active.price)}</strong>
            <span>{formatDateTime(active.at)}</span>
          </div>
        )}
      </div>
      {table && (
        <div className="chart-table" tabIndex={0} role="region" aria-label="Published prices">
          <table>
            <thead>
              <tr>
                <th>Published</th>
                <th className="num">Price</th>
              </tr>
            </thead>
            <tbody>
              {[...points].reverse().map((p) => (
                <tr key={p.at}>
                  <td>{formatDateTime(p.at)}</td>
                  <td className="num">{formatPrice(p.price)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <figcaption className="muted small">Simulated testnet data. These are not real H100 rental prices.</figcaption>
    </figure>
  );
});
