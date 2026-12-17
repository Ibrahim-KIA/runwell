'use strict';
// Dates are kept as ISO calendar days ("2026-12-14") in UTC so that sorting,
// storage keys and arithmetic stay simple and deterministic.

const DAY_MS = 24 * 60 * 60 * 1000;

function isDay(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(Date.parse(value + 'T00:00:00Z'));
}
function toDay(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) throw new Error(`Not a valid date: ${date}`);
  return d.toISOString().slice(0, 10);
}
function today(now = new Date()) {
  return toDay(now);
}
function addDays(day, n) {
  return toDay(new Date(Date.parse(day + 'T00:00:00Z') + n * DAY_MS));
}
function diffDays(a, b) {
  // a - b in whole days
  return Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / DAY_MS);
}
function monthKey(day) {
  return day.slice(0, 7);
}
function lastMonths(endDay, count) {
  const [y, m] = endDay.split('-').map(Number);
  const out = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(d.toISOString().slice(0, 7));
  }
  return out;
}

module.exports = { DAY_MS, isDay, toDay, today, addDays, diffDays, monthKey, lastMonths };
