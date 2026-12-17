'use strict';
const { CRITICALITY, modeName, mechanismName } = require('./iso14224');
const { addDays, diffDays, monthKey, lastMonths } = require('./dates');

const round = (n, dp = 1) => (n === null || n === undefined || !isFinite(n) ? null : Math.round(n * 10 ** dp) / 10 ** dp);

// A failure event counts towards reliability figures when it is corrective
// and caused a functional failure (downtime > 0 or a mode other than SER).
function isFailure(ev) {
  return ev.type !== 'pm' && ev.failureMode && ev.failureMode !== 'SER';
}

function inWindow(ev, start, end) {
  return ev.date >= start && ev.date <= end;
}

// Reliability figures for one asset over a window of days.
// MTBF = operating hours / failures; MTTR = downtime hours / failures;
// availability = operating hours / calendar hours.
function assetReliability(asset, events, { start, end }) {
  const calendarHours = (diffDays(end, start) + 1) * 24;
  const mine = events.filter((e) => e.assetId === asset.id && inWindow(e, start, end));
  const failures = mine.filter(isFailure);
  const downtime = failures.reduce((s, e) => s + (Number(e.downtimeHours) || 0), 0);
  const operating = Math.max(calendarHours - downtime, 0);
  const n = failures.length;
  const modeCounts = countBy(failures, (e) => e.failureMode);
  const topMode = topEntry(modeCounts);
  return {
    assetId: asset.id,
    tag: asset.tag,
    name: asset.name,
    criticality: asset.criticality,
    failures: n,
    downtimeHours: round(downtime),
    mtbfHours: n ? round(operating / n, 0) : null,
    mtbfAtLeastHours: n ? null : calendarHours,
    mttrHours: n ? round(downtime / n) : null,
    availability: round((operating / calendarHours) * 100, 2),
    topMode: topMode ? { code: topMode[0], name: modeName(topMode[0]), count: topMode[1] } : null,
    lastFailure: failures.length ? failures.map((e) => e.date).sort().slice(-1)[0] : null,
  };
}

function countBy(list, fn) {
  const out = {};
  for (const x of list) {
    const k = fn(x);
    if (k === undefined || k === null) continue;
    out[k] = (out[k] || 0) + 1;
  }
  return out;
}
function topEntry(counts) {
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return entries[0] || null;
}

// "Bad actors": assets that cost the most production, weighted by criticality.
function badActors(assets, events, window, limit = 5) {
  return assets
    .map((a) => {
      const r = assetReliability(a, events, window);
      const weight = (CRITICALITY[a.criticality] || CRITICALITY.C).weight;
      return { ...r, score: round(r.downtimeHours * weight + r.failures * weight, 1) };
    })
    .filter((r) => r.failures > 0)
    .sort((a, b) => b.score - a.score || b.downtimeHours - a.downtimeHours)
    .slice(0, limit);
}

function failurePareto(events, window) {
  const failures = events.filter((e) => isFailure(e) && inWindow(e, window.start, window.end));
  const byMode = {};
  for (const e of failures) {
    const k = e.failureMode;
    byMode[k] = byMode[k] || { code: k, name: modeName(k), count: 0, downtimeHours: 0 };
    byMode[k].count += 1;
    byMode[k].downtimeHours += Number(e.downtimeHours) || 0;
  }
  const rows = Object.values(byMode).sort((a, b) => b.downtimeHours - a.downtimeHours || b.count - a.count);
  const total = rows.reduce((s, r) => s + r.downtimeHours, 0);
  let running = 0;
  return rows.map((r) => {
    running += r.downtimeHours;
    return { ...r, downtimeHours: round(r.downtimeHours), cumulativePct: total ? round((running / total) * 100, 0) : 0 };
  });
}

function monthlyTrend(events, endDay, months = 12) {
  const keys = lastMonths(endDay, months);
  const rows = keys.map((k) => ({ month: k, failures: 0, downtimeHours: 0 }));
  const idx = Object.fromEntries(keys.map((k, i) => [k, i]));
  for (const e of events) {
    if (!isFailure(e)) continue;
    const i = idx[monthKey(e.date)];
    if (i === undefined) continue;
    rows[i].failures += 1;
    rows[i].downtimeHours += Number(e.downtimeHours) || 0;
  }
  return rows.map((r) => ({ ...r, downtimeHours: round(r.downtimeHours) }));
}

// PM compliance: share of preventive work orders that fell due in the window
// and were completed no later than the due day plus a grace period.
function pmCompliance(pmOrders, window, today, graceDays = 3) {
  const due = pmOrders.filter((o) => o.dueDate >= window.start && o.dueDate <= window.end && o.dueDate <= today);
  if (!due.length) return { due: 0, onTime: 0, late: 0, open: 0, pct: null };
  let onTime = 0;
  let late = 0;
  let open = 0;
  for (const o of due) {
    if (!o.completedDate) {
      if (diffDays(today, o.dueDate) > graceDays) late += 1;
      else open += 1;
    } else if (diffDays(o.completedDate, o.dueDate) <= graceDays) onTime += 1;
    else late += 1;
  }
  const counted = onTime + late;
  return { due: due.length, onTime, late, open, pct: counted ? round((onTime / counted) * 100, 0) : null };
}

// Plain rules that turn the numbers into advice a maintenance lead can act on.
function insightsForAsset(asset, events, plans, window) {
  const out = [];
  const r = assetReliability(asset, events, window);
  const failures = events.filter((e) => e.assetId === asset.id && isFailure(e) && inWindow(e, window.start, window.end));
  const byMode = countBy(failures, (e) => e.failureMode);
  for (const [mode, count] of Object.entries(byMode)) {
    if (count >= 3) {
      const mechs = countBy(failures.filter((e) => e.failureMode === mode), (e) => e.mechanism);
      const topMech = topEntry(mechs);
      out.push({
        kind: 'repeat',
        severity: 'high',
        text: `${modeName(mode)} has happened ${count} times. A root cause analysis is worth doing${topMech ? `; the recorded mechanism is mostly ${mechanismName(topMech[0]).toLowerCase()}` : ''}.`,
      });
    }
  }
  const myPlans = plans.filter((p) => p.assetId === asset.id && p.active !== false);
  if (r.mtbfHours !== null && myPlans.length) {
    const shortest = Math.min(...myPlans.map((p) => p.intervalDays));
    if (r.mtbfHours / 24 < shortest) {
      out.push({
        kind: 'interval',
        severity: 'medium',
        text: `Failures come every ${round(r.mtbfHours / 24, 0)} days on average, but the shortest preventive plan runs every ${shortest} days. A shorter interval or condition checks may catch faults earlier.`,
      });
    }
  }
  if (!myPlans.length && (asset.criticality === 'A' || r.failures >= 2)) {
    out.push({
      kind: 'no-pm',
      severity: asset.criticality === 'A' ? 'high' : 'medium',
      text: 'This asset has no preventive maintenance plan yet.',
    });
  }
  if (r.availability !== null && asset.criticality === 'A' && r.availability < 97) {
    out.push({
      kind: 'availability',
      severity: 'high',
      text: `Availability is ${r.availability}%, below the 97% usually expected of a critical asset.`,
    });
  }
  return out;
}

function defaultWindow(today, days = 365) {
  return { start: addDays(today, -(days - 1)), end: today };
}

module.exports = {
  round,
  isFailure,
  assetReliability,
  badActors,
  failurePareto,
  monthlyTrend,
  pmCompliance,
  insightsForAsset,
  defaultWindow,
  countBy,
  topEntry,
};
