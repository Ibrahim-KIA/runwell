'use strict';
const { modeName, mechanismName } = require('./iso14224');

// Small, dependency-free text matcher (TF-IDF with cosine similarity) used to
// find past failures that look like a new one. Runs inside the app, so no
// maintenance data leaves Atlassian.

const STOP = new Set(
  'a an and are as at be by for from has have in is it its of on or that the this to was were with after before when while during not no very also our we they them there then than into out up down over under again'.split(' ')
);

function tokens(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((t) => t.length > 2 && !STOP.has(t))
    .map(stem);
}

// Very light stemming so "leaking", "leaks" and "leak" match.
function stem(t) {
  if (t.length > 5 && t.endsWith('ing')) return t.slice(0, -3);
  if (t.length > 4 && t.endsWith('ed')) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss')) return t.slice(0, -1);
  return t;
}

function eventText(ev) {
  return [ev.title, ev.description, ev.fix, ev.mechanism ? mechanismName(ev.mechanism) : '', ev.failureMode ? modeName(ev.failureMode) : ''].join(' ');
}

function vectorise(docs) {
  const df = {};
  const tfs = docs.map((d) => {
    const tf = {};
    for (const t of tokens(d)) tf[t] = (tf[t] || 0) + 1;
    for (const t of Object.keys(tf)) df[t] = (df[t] || 0) + 1;
    return tf;
  });
  const n = docs.length;
  const idf = (t) => Math.log((n + 1) / ((df[t] || 0) + 1)) + 1;
  const vecs = tfs.map((tf) => {
    const v = {};
    let norm = 0;
    for (const [t, c] of Object.entries(tf)) {
      v[t] = c * idf(t);
      norm += v[t] * v[t];
    }
    return { v, norm: Math.sqrt(norm) };
  });
  return { vecs, idf };
}

function cosine(a, b) {
  if (!a.norm || !b.norm) return 0;
  let dot = 0;
  const [small, large] = Object.keys(a.v).length < Object.keys(b.v).length ? [a, b] : [b, a];
  for (const [t, w] of Object.entries(small.v)) if (large.v[t]) dot += w * large.v[t];
  return dot / (a.norm * b.norm);
}

// query: { text, failureMode?, assetId?, equipmentClass? }
// events: past events (closed ones carry fixes); assetsById: lookup for class.
function findSimilar(query, events, assetsById, { limit = 5, excludeId } = {}) {
  const pool = events.filter((e) => e.type !== 'pm' && e.id !== excludeId && (e.description || e.title));
  if (!pool.length) return { matches: [], likelyMechanisms: [], suggestedFixes: [] };
  const docs = pool.map(eventText);
  const qText = [query.text, query.failureMode ? modeName(query.failureMode) : ''].join(' ');
  const { vecs, idf } = vectorise([...docs, qText]);
  const q = vecs[vecs.length - 1];
  const qClass = query.equipmentClass || (query.assetId && assetsById[query.assetId] && assetsById[query.assetId].equipmentClass);
  const scored = pool.map((e, i) => {
    let s = cosine(q, vecs[i]);
    const a = assetsById[e.assetId];
    if (query.failureMode && e.failureMode === query.failureMode) s += 0.15;
    if (qClass && a && a.equipmentClass === qClass) s += 0.1;
    if (query.assetId && e.assetId === query.assetId) s += 0.1;
    return { e, a, score: s };
  });
  void idf;
  const ranked = scored.filter((x) => x.score > 0.12).sort((x, y) => y.score - x.score).slice(0, limit);
  const matches = ranked.map(({ e, a, score }) => ({
    id: e.id,
    date: e.date,
    issueKey: e.issueKey || null,
    assetTag: a ? a.tag : null,
    assetName: a ? a.name : null,
    failureMode: e.failureMode,
    failureModeName: modeName(e.failureMode),
    mechanism: e.mechanism || null,
    mechanismName: e.mechanism ? mechanismName(e.mechanism) : null,
    title: e.title,
    description: e.description,
    fix: e.fix || null,
    parts: e.parts || null,
    downtimeHours: e.downtimeHours,
    score: Math.round(Math.min(score, 1) * 100),
  }));
  const mechVotes = {};
  for (const m of matches) if (m.mechanism) mechVotes[m.mechanism] = (mechVotes[m.mechanism] || 0) + m.score;
  const totalVotes = Object.values(mechVotes).reduce((s, v) => s + v, 0);
  const likelyMechanisms = Object.entries(mechVotes)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([code, v]) => ({ code, name: mechanismName(code), share: Math.round((v / totalVotes) * 100) }));
  const seen = new Set();
  const suggestedFixes = [];
  for (const m of matches) {
    if (!m.fix) continue;
    const key = m.fix.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    suggestedFixes.push({ fix: m.fix, from: m.issueKey || m.date, assetTag: m.assetTag });
    if (suggestedFixes.length === 3) break;
  }
  return { matches, likelyMechanisms, suggestedFixes };
}

module.exports = { tokens, findSimilar, cosine, vectorise };
