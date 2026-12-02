// The forecast "cockpit" chart: actual cash, then the scenario projected forward
// with a range of outcomes (slower/faster growth), today marker, the month cash
// hits zero, and a hover scrubber that reads out any month. Plain SVG.

import React, { useEffect, useRef, useState } from "react";
import { money, monthLabel } from "./finance";

const PAD = { l: 66, r: 12, t: 30, b: 34 };

export default function FutureChart({ rows, scen, low, high, base, showBase, currency }) {
  const ref = useRef(null);
  const wrap = useRef(null);
  const [hover, setHover] = useState(null);
  // The viewBox tracks the rendered width, so one unit is one pixel and text
  // stays readable from phone to desktop.
  const [W, setW] = useState(1000);
  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(300, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = Math.round(Math.max(260, Math.min(440, W * 0.5)));
  const tickEvery = W < 560 ? 12 : 6;

  const hist = rows.map((r) => ({ month: r.month, cash: r.closingCash, actual: true }));
  const fut = scen.months.map((f) => ({ month: f.month, cash: f.cash }));
  const pts = [...hist, ...fut];
  const n = pts.length;
  const h0 = hist.length - 1;

  const vals = [
    ...pts.map((p) => p.cash),
    ...low.months.map((f) => f.cash),
    ...high.months.map((f) => f.cash),
    ...(showBase ? base.months.map((f) => f.cash) : []),
  ];
  const max = Math.max(...vals, 0) * 1.06;
  const min = Math.min(...vals, 0);
  const span = max - min || 1;

  const x = (i) => PAD.l + (i / Math.max(n - 1, 1)) * (W - PAD.l - PAD.r);
  const y = (v) => PAD.t + ((max - v) / span) * (H - PAD.t - PAD.b);
  const line = (arr, off = 0) =>
    arr.map((v, j) => `${j ? "L" : "M"}${x(j + off).toFixed(1)},${y(v).toFixed(1)}`).join("");

  const today = hist[h0].cash;
  const histD = line(hist.map((p) => p.cash));
  const scenD = line([today, ...scen.months.map((f) => f.cash)], h0);
  const baseD = line([today, ...base.months.map((f) => f.cash)], h0);
  const hiArr = [today, ...high.months.map((f) => f.cash)];
  const loArr = [today, ...low.months.map((f) => f.cash)];
  const bandD =
    line(hiArr, h0) +
    loArr
      .map((v, j) => [x(h0 + j), y(v)])
      .reverse()
      .map(([a, b]) => `L${a.toFixed(1)},${b.toFixed(1)}`)
      .join("") +
    "Z";
  const areaD = `${scenD}L${x(n - 1).toFixed(1)},${y(Math.max(min, 0)).toFixed(1)}L${x(h0).toFixed(1)},${y(Math.max(min, 0)).toFixed(1)}Z`;

  const zeroIdx = scen.zeroMonth ? h0 + 1 + scen.months.findIndex((f) => f.month === scen.zeroMonth) : null;

  // Nice y ticks.
  const step = (() => {
    const raw = span / 4;
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    return [1, 2, 2.5, 5, 10].map((k) => k * p).find((s) => s >= raw);
  })();
  const yTicks = [];
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) yTicks.push(Math.abs(v) < 1e-6 ? 0 : v);

  const onMove = (e) => {
    const box = ref.current.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    const i = Math.round(((px - PAD.l) / (W - PAD.l - PAD.r)) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };

  const hp = hover != null ? pts[hover] : null;
  const tipLeft = hover != null && x(hover) > W - 210;

  return (
    <div className="fc" ref={wrap}>
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Cash balance: actual, and forecast with a range of outcomes"
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id="fc-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#D4FF3A" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#D4FF3A" stopOpacity="0" />
          </linearGradient>
          <filter id="fc-glow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="5" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <pattern id="fc-grid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M24 0H0V24" fill="none" stroke="#25252A" strokeWidth="1" />
          </pattern>
        </defs>

        <rect x={x(h0)} y={PAD.t - 10} width={x(n - 1) - x(h0)} height={H - PAD.t - PAD.b + 10} fill="url(#fc-grid)" />

        {yTicks.map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} className={v === 0 ? "fc-zero" : "fc-gridline"} />
            <text x={PAD.l - 12} y={y(v) + 4} textAnchor="end" className="fc-label">
              {money(v, currency, { compact: true })}
            </text>
          </g>
        ))}

        {pts.map((p, i) =>
          i % tickEvery === 0 ? (
            <text key={p.month} x={x(i)} y={H - 10} textAnchor="middle" className="fc-label">
              {monthLabel(p.month)}
            </text>
          ) : null
        )}

        <path d={bandD} className="fc-band" />
        <path d={areaD} fill="url(#fc-area)" className="fc-anim" />
        {showBase && <path d={baseD} className="fc-base" />}
        <path d={histD} className="fc-hist" />
        <path d={scenD} className="fc-scen fc-anim" filter="url(#fc-glow)" />

        {/* today */}
        <line x1={x(h0)} x2={x(h0)} y1={PAD.t - 14} y2={H - PAD.b} className="fc-today" />
        <text x={x(h0) + 8} y={PAD.t - 2} className="fc-tag">TODAY</text>
        <circle cx={x(h0)} cy={y(today)} r="12" className="fc-pulse" />
        <circle cx={x(h0)} cy={y(today)} r="6" className="fc-now" />

        {/* cash out */}
        {zeroIdx != null && zeroIdx > h0 && (
          <g>
            <line x1={x(zeroIdx)} x2={x(zeroIdx)} y1={PAD.t - 14} y2={H - PAD.b} className="fc-out" />
            <rect x={Math.min(x(zeroIdx) - 76, W - 154)} y={PAD.t - 24} width="152" height="22" rx="11" className="fc-out-pill" />
            <text x={Math.min(x(zeroIdx), W - 78)} y={PAD.t - 9} textAnchor="middle" className="fc-out-text">
              CASH OUT · {monthLabel(scen.zeroMonth).toUpperCase()}
            </text>
          </g>
        )}

        {/* scrubber */}
        {hp && (
          <g pointerEvents="none">
            <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={H - PAD.b} className="fc-cross" />
            <circle cx={x(hover)} cy={y(hp.cash)} r="6" className="fc-now" />
            <g transform={`translate(${tipLeft ? x(hover) - 196 : x(hover) + 14}, ${Math.max(PAD.t, Math.min(y(hp.cash) - 30, H - PAD.b - 64))})`}>
              <rect width="182" height="60" rx="12" className="fc-tip" />
              <text x="14" y="23" className="fc-tip-k">
                {monthLabel(hp.month, true)} · {hp.actual ? "actual" : "forecast"}
              </text>
              <text x="14" y="48" className="fc-tip-v">{money(hp.cash, currency)}</text>
            </g>
          </g>
        )}
      </svg>
      <div className="fc-legend">
        <span><i className="fc-k fc-k-hist" />Actual</span>
        <span><i className="fc-k fc-k-scen" />Forecast</span>
        <span><i className="fc-k fc-k-band" />Range (growth ±3 pts)</span>
        {showBase && <span><i className="fc-k fc-k-base" />Before your changes</span>}
        <span className="fc-hint">Hover or drag across the chart to scrub through time</span>
      </div>
    </div>
  );
}
