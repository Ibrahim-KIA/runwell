import React, { useEffect, useRef } from 'react';
import { router } from '@forge/bridge';
import { fmt } from './api.js';

export function Loading({ text = 'Loading' }) {
  return (
    <div className="loading" role="status">
      <span className="spinner" aria-hidden="true" />
      <span>{text}…</span>
    </div>
  );
}

export function Banner({ kind = 'info', children, onClose }) {
  if (!children) return null;
  return (
    <div className={`banner ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <div>{children}</div>
      {onClose && (
        <button className="x" onClick={onClose} aria-label="Dismiss">
          ×
        </button>
      )}
    </div>
  );
}

export function Lozenge({ tone, children }) {
  return <span className={`lozenge ${tone || ''}`}>{children}</span>;
}

export function Crit({ level }) {
  const label = { A: 'Criticality A: stops production or unsafe', B: 'Criticality B: reduces output', C: 'Criticality C: little effect' }[level];
  return (
    <span className={`crit ${level}`} title={label} aria-label={label}>
      {level}
    </span>
  );
}

const STATE = {
  overdue: ['danger', 'Overdue'],
  'overdue-open': ['danger', 'Overdue, in progress'],
  'due-soon': ['warning', 'Due soon'],
  open: ['info', 'Work order open'],
  scheduled: ['success', 'Scheduled'],
  paused: ['', 'Paused'],
  unscheduled: ['', 'Not scheduled'],
};
export function PlanState({ state }) {
  const [tone, label] = STATE[state] || ['', state];
  return <Lozenge tone={tone}>{label}</Lozenge>;
}

export function IssueLink({ issueKey }) {
  if (!issueKey) return <span className="muted">–</span>;
  return (
    <a
      href={`/browse/${issueKey}`}
      onClick={(e) => {
        e.preventDefault();
        router.open(`/browse/${issueKey}`);
      }}
    >
      {issueKey}
    </a>
  );
}

export function Modal({ title, children, onClose, footer }) {
  const ref = useRef(null);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const first = ref.current && ref.current.querySelector('input, select, textarea, button');
    if (first) first.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <h2>{title}</h2>
        {children}
        {footer && <div className="foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, children, hint }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <div className="small muted" style={{ marginTop: 4 }}>{hint}</div>}
    </label>
  );
}

// Horizontal bars, e.g. bad actors by downtime.
export function BarList({ rows, value, label, right, onClick, alt }) {
  const max = Math.max(...rows.map(value), 1);
  return (
    <div>
      {rows.map((r, i) => (
        <div
          className="bar-row"
          key={i}
          onClick={onClick ? () => onClick(r) : undefined}
          style={{ cursor: onClick ? 'pointer' : 'default' }}
          title={typeof label(r) === 'string' ? label(r) : undefined}
        >
          <div className="name">{label(r)}</div>
          <div className="bar-track">
            <div className={`bar ${alt ? 'alt' : ''}`} style={{ width: `${(value(r) / max) * 100}%` }} />
          </div>
          <div className="num small" style={{ textAlign: 'right' }}>{right(r)}</div>
        </div>
      ))}
    </div>
  );
}

// Monthly column chart with an accessible table fallback.
export function ColumnChart({ rows, value, label, unit, height = 140 }) {
  const w = 600;
  const pad = 24;
  const max = Math.max(...rows.map(value), 1);
  const bw = (w - pad) / rows.length;
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${w} ${height + 22}`} role="img" aria-label={`${unit} by month: ${rows.map((r) => `${label(r)} ${value(r)}`).join(', ')}`}>
        {[0, 0.5, 1].map((t) => (
          <g key={t}>
            <line x1={pad} x2={w} y1={height - t * (height - 10)} y2={height - t * (height - 10)} stroke="var(--rw-border)" />
            <text x={0} y={height - t * (height - 10) + 4}>{Math.round(t * max)}</text>
          </g>
        ))}
        {rows.map((r, i) => {
          const h = (value(r) / max) * (height - 10);
          return (
            <g key={i}>
              <rect x={pad + i * bw + bw * 0.18} y={height - h} width={bw * 0.64} height={h} rx="2" fill="var(--rw-chart-1)">
                <title>{`${label(r)}: ${value(r)} ${unit}`}</title>
              </rect>
              <text x={pad + i * bw + bw / 2} y={height + 16} textAnchor="middle">{label(r)}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function Pareto({ rows }) {
  if (!rows.length) return <p className="muted">No failures in this period.</p>;
  const top = rows.slice(0, 7);
  return (
    <BarList
      rows={top}
      alt
      value={(r) => r.downtimeHours}
      label={(r) => `${r.code} ${r.name}`}
      right={(r) => `${fmt.num(r.downtimeHours, 0)} h · ${r.cumulativePct}%`}
    />
  );
}

export function useEscape(onClose) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
}
