import { useEffect, useId, useRef, useState } from 'react';
import { formatMinutes } from '../lib/dates';

export interface Point {
  key: string;
  label: string; // short axis label
  longLabel: string; // tooltip / screen reader
  value: number; // minutes
}

/** Monotone cubic path so the line never overshoots below zero between points. */
function smoothPath(pts: Array<[number, number]>): string {
  if (pts.length < 2) return pts.length ? `M${pts[0][0]},${pts[0][1]}` : '';
  const n = pts.length;
  const dx: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(pts[i + 1][0] - pts[i][0]);
    m.push((pts[i + 1][1] - pts[i][1]) / (dx[i] || 1));
  }
  const t: number[] = [m[0]];
  for (let i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2);
  t.push(m[n - 2]);
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += ` C${pts[i][0] + h},${pts[i][1] + t[i] * h} ${pts[i + 1][0] - h},${pts[i + 1][1] - t[i + 1] * h} ${pts[i + 1][0]},${pts[i + 1][1]}`;
  }
  return d;
}

/**
 * Study-time line chart in the style of the reference: thin line, soft fill, a dashed guide and a dark
 * value pill. Hover, touch or arrow keys move the marker.
 */
export function AreaChart({ data, height = 96, label, showAxis = true, initialIndex }: { data: Point[]; height?: number; label: string; showAxis?: boolean; initialIndex?: number }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);
  const [active, setActive] = useState<number>(initialIndex ?? Math.max(0, data.length - 1));
  const [hovering, setHovering] = useState(false);
  const descId = useId();

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(120, entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    setActive(initialIndex ?? Math.max(0, data.length - 1));
  }, [data.length, initialIndex]);

  const padTop = 30;
  const padBottom = 4;
  const max = Math.max(30, ...data.map((d) => d.value));
  const step = data.length > 1 ? width / (data.length - 1) : width;
  const y = (v: number) => padTop + (height - padTop - padBottom) * (1 - v / max);
  const pts: Array<[number, number]> = data.map((d, i) => [data.length > 1 ? i * step : width / 2, y(d.value)]);
  const line = smoothPath(pts);
  const area = pts.length ? `${line} L${pts[pts.length - 1][0]},${height} L${pts[0][0]},${height} Z` : '';
  const a = pts[active];
  const total = data.reduce((s, d) => s + d.value, 0);

  const pick = (clientX: number) => {
    const rect = wrap.current?.getBoundingClientRect();
    if (!rect || !data.length) return;
    const idx = Math.round(((clientX - rect.left) / rect.width) * (data.length - 1));
    setActive(Math.max(0, Math.min(data.length - 1, idx)));
  };

  const pillLeft = a ? Math.max(34, Math.min(width - 34, a[0])) : 0;

  return (
    <div className="chart">
      <div
        ref={wrap}
        className="chart__plot"
        style={{ height }}
        tabIndex={0}
        role="img"
        aria-roledescription="line chart"
        aria-label={`${label}. ${formatMinutes(total)} in total. Use the arrow keys to read each day.`}
        aria-describedby={descId}
        onPointerMove={(e) => {
          setHovering(true);
          pick(e.clientX);
        }}
        onPointerLeave={() => {
          setHovering(false);
          setActive(initialIndex ?? Math.max(0, data.length - 1));
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            setActive((i) => Math.min(data.length - 1, i + 1));
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            setActive((i) => Math.max(0, i - 1));
          }
        }}
      >
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
          <path d={area} fill="var(--sky-line)" opacity="0.14" />
          <path d={line} fill="none" stroke="var(--sky-line)" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
          {a && (
            <>
              <line x1={a[0]} x2={a[0]} y1={a[1]} y2={height} stroke="var(--sky-line)" strokeDasharray="2 3" strokeWidth="1" />
              <circle cx={a[0]} cy={a[1]} r="5.5" fill="var(--sky-line)" stroke="#fff" strokeWidth="2" />
            </>
          )}
        </svg>
        {a && (
          <div className="chart__pill num" style={{ left: pillLeft, top: Math.max(0, a[1] - 34) }} aria-hidden="true">
            {formatMinutes(data[active].value)}
          </div>
        )}
        <span className="sr-only" aria-live="polite">
          {hovering || document.activeElement === wrap.current ? `${data[active]?.longLabel}: ${formatMinutes(data[active]?.value ?? 0)}` : ''}
        </span>
      </div>
      {showAxis && (
        <div className="chart__axis" aria-hidden="true">
          {data.map((d, i) => (
            <span key={d.key} className={i === active ? 'is-active' : undefined} style={{ left: `${data.length > 1 ? (i / (data.length - 1)) * 100 : 50}%` }}>
              {d.label}
            </span>
          ))}
        </div>
      )}
      <table id={descId} className="sr-only">
        <caption>{label}</caption>
        <tbody>
          {data.map((d) => (
            <tr key={d.key}>
              <th scope="row">{d.longLabel}</th>
              <td>{formatMinutes(d.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
