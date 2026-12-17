'use strict';
const { normaliseMode, normaliseMechanism } = require('./iso14224');
const { isDay, toDay } = require('./dates');

// Parses CSV text (RFC 4180 quoting) into an array of row objects keyed by
// lower-cased header names.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const s = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  return rows.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] || '').trim()])));
}

const num = (v) => {
  if (v === undefined || v === null || v === '') return 0;
  const n = Number(String(v).replace(/,/g, ''));
  return isFinite(n) ? n : NaN;
};

// Turns rows of a maintenance log into failure events. Returns accepted events
// and a list of row errors so nothing is dropped silently.
function logRowsToEvents(rows, assetsByTag) {
  const events = [];
  const errors = [];
  rows.forEach((r, i) => {
    const line = i + 2;
    const tag = (r.asset_tag || r.tag || r.asset || '').toUpperCase();
    const asset = assetsByTag[tag];
    if (!asset) return errors.push({ line, error: `Unknown asset tag "${tag}"` });
    let date = r.date || r.failure_date;
    if (!isDay(date)) {
      const parsed = Date.parse(date);
      if (isNaN(parsed)) return errors.push({ line, error: `Bad date "${date}"` });
      date = toDay(parsed);
    }
    const mode = normaliseMode(r.failure_mode || r.mode);
    if (!mode) return errors.push({ line, error: `Unknown failure mode "${r.failure_mode || r.mode || ''}"` });
    const downtime = num(r.downtime_hours || r.downtime);
    const repair = num(r.repair_hours || r.repair);
    if (isNaN(downtime) || downtime < 0) return errors.push({ line, error: 'Downtime hours must be a number of 0 or more' });
    if (isNaN(repair) || repair < 0) return errors.push({ line, error: 'Repair hours must be a number of 0 or more' });
    events.push({
      assetId: asset.id,
      date,
      type: 'corrective',
      status: 'closed',
      source: 'import',
      failureMode: mode,
      mechanism: normaliseMechanism(r.mechanism) || null,
      title: r.title || r.summary || '',
      description: r.description || r.symptom || '',
      fix: r.fix || r.action || r.repair_action || '',
      parts: r.parts || '',
      downtimeHours: downtime,
      repairHours: repair,
    });
  });
  return { events, errors };
}

module.exports = { parseCsv, logRowsToEvents };
