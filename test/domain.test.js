'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../src/domain/analytics');
const { findSimilar } = require('../src/domain/similarity');
const { planStatus, plansToRaise, nextDue } = require('../src/domain/pm');
const { parseCsv, logRowsToEvents } = require('../src/domain/csv');
const { buildSample } = require('../src/domain/sample');
const iso = require('../src/domain/iso14224');
const { addDays, diffDays, lastMonths } = require('../src/domain/dates');

const asset = { id: 'a1', tag: 'P-1', name: 'Pump', criticality: 'A', equipmentClass: 'Centrifugal pump' };
const W = { start: '2026-01-01', end: '2026-01-10' }; // 240 calendar hours

test('dates arithmetic', () => {
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(diffDays('2027-01-02', '2026-12-30'), 3);
  assert.deepEqual(lastMonths('2026-03-15', 3), ['2026-01', '2026-02', '2026-03']);
});

test('MTBF, MTTR and availability for one asset', () => {
  const events = [
    { assetId: 'a1', date: '2026-01-02', type: 'corrective', failureMode: 'VIB', downtimeHours: 10 },
    { assetId: 'a1', date: '2026-01-05', type: 'corrective', failureMode: 'VIB', downtimeHours: 14 },
    { assetId: 'a1', date: '2026-01-06', type: 'corrective', failureMode: 'SER', downtimeHours: 0 },
    { assetId: 'a1', date: '2025-12-31', type: 'corrective', failureMode: 'VIB', downtimeHours: 50 },
    { assetId: 'a2', date: '2026-01-03', type: 'corrective', failureMode: 'VIB', downtimeHours: 5 },
  ];
  const r = A.assetReliability(asset, events, W);
  assert.equal(r.failures, 2);
  assert.equal(r.downtimeHours, 24);
  assert.equal(r.mtbfHours, 108); // (240 - 24) / 2
  assert.equal(r.mttrHours, 12);
  assert.equal(r.availability, 90);
  assert.equal(r.topMode.code, 'VIB');
});

test('an asset with no failures reports MTBF as at least the period', () => {
  const r = A.assetReliability(asset, [], W);
  assert.equal(r.failures, 0);
  assert.equal(r.mtbfHours, null);
  assert.equal(r.mtbfAtLeastHours, 240);
  assert.equal(r.availability, 100);
});

test('PM compliance counts on-time, late and still-open work', () => {
  const orders = [
    { dueDate: '2026-01-02', completedDate: '2026-01-02' },
    { dueDate: '2026-01-03', completedDate: '2026-01-05' }, // within 3-day grace
    { dueDate: '2026-01-03', completedDate: '2026-01-09' }, // late
    { dueDate: '2026-01-04', completedDate: null }, // overdue beyond grace at 2026-01-10
    { dueDate: '2026-01-09', completedDate: null }, // still in grace
    { dueDate: '2026-01-20', completedDate: null }, // future, ignored
  ];
  const c = A.pmCompliance(orders, { start: '2026-01-01', end: '2026-01-31' }, '2026-01-10');
  assert.deepEqual(c, { due: 5, onTime: 2, late: 2, open: 1, pct: 50 });
});

test('pareto is sorted by downtime and accumulates to 100%', () => {
  const ev = (mode, h) => ({ assetId: 'a1', date: '2026-01-02', type: 'corrective', failureMode: mode, downtimeHours: h });
  const p = A.failurePareto([ev('OHE', 3), ev('VIB', 10), ev('OHE', 4), ev('SER', 9)], W);
  assert.deepEqual(p.map((r) => r.code), ['VIB', 'OHE']);
  assert.equal(p[p.length - 1].cumulativePct, 100);
});

test('insights flag repeat failures, missing PM and intervals longer than MTBF', () => {
  const evs = [1, 3, 5, 7].map((d) => ({ assetId: 'a1', date: `2026-01-0${d}`, type: 'corrective', failureMode: 'OHE', mechanism: 'BLOCKAGE', downtimeHours: 2 }));
  const kinds = A.insightsForAsset(asset, evs, [], W).map((i) => i.kind).sort();
  assert.ok(kinds.includes('repeat'));
  assert.ok(kinds.includes('no-pm'));
  const withPlan = A.insightsForAsset(asset, evs, [{ assetId: 'a1', intervalDays: 30 }], W).map((i) => i.kind);
  assert.ok(withPlan.includes('interval'));
  assert.ok(!withPlan.includes('no-pm'));
});

test('similar failures rank the matching symptom first and suggest its fix', () => {
  const assets = { a1: asset, a2: { id: 'a2', tag: 'G-1', name: 'Generator', equipmentClass: 'Diesel generator' } };
  const events = [
    { id: 'e1', assetId: 'a2', date: '2026-01-01', failureMode: 'FTS', mechanism: 'CONTAMINATION', title: 'Generator would not start', description: 'Water in fuel filter bowl', fix: 'Drained tank and changed fuel filters' },
    { id: 'e2', assetId: 'a1', date: '2026-01-02', failureMode: 'VIB', mechanism: 'MISALIGN', title: 'Pump vibrating', description: 'Coupling hot after motor change', fix: 'Laser aligned pump and motor' },
    { id: 'e3', assetId: 'a1', date: '2026-01-03', failureMode: 'ELP', mechanism: 'SEAL', title: 'Seal leaking', description: 'Water spraying from mechanical seal', fix: 'Replaced mechanical seal' },
  ];
  const r = findSimilar({ text: 'generator cranks but will not start, fuel looks dirty', failureMode: 'FTS' }, events, assets);
  assert.equal(r.matches[0].id, 'e1');
  assert.equal(r.likelyMechanisms[0].code, 'CONTAMINATION');
  assert.match(r.suggestedFixes[0].fix, /fuel filters/);
  const none = findSimilar({ text: 'zzz qqq' }, events, assets);
  assert.equal(none.matches.length, 0);
});

test('PM plans: next due, state and which to raise', () => {
  const plan = { id: 'p1', assetId: 'a1', intervalDays: 30, leadDays: 3, lastDone: '2026-01-01' };
  assert.equal(nextDue(plan), '2026-01-31');
  assert.equal(planStatus(plan, '2026-01-29', null).state, 'due-soon');
  assert.equal(planStatus(plan, '2026-02-02', null).state, 'overdue');
  assert.equal(planStatus(plan, '2026-02-02', { issueKey: 'X-1' }).state, 'overdue-open');
  assert.equal(planStatus({ ...plan, active: false }, '2026-02-02', null).state, 'paused');
  assert.equal(plansToRaise([plan], {}, '2026-01-27').length, 0);
  assert.equal(plansToRaise([plan], {}, '2026-01-28').length, 1);
  assert.equal(plansToRaise([plan], { p1: {} }, '2026-01-28').length, 0);
  assert.equal(nextDue({ intervalDays: 7, startDate: '2026-02-01' }), '2026-02-01');
});

test('CSV import accepts quoted fields and reports bad rows instead of dropping them', () => {
  const csv = 'Date,Asset Tag,Failure Mode,Description,Downtime Hours,Repair Hours,Mechanism,Fix\n' +
    '2026-01-02,p-1,Vibration,"Noisy, hot bearing",4,2,wear,"Replaced bearing ""6308"""\n' +
    '2026-01-03,X-9,VIB,unknown asset,1,1,,\n' +
    'not a date,P-1,VIB,bad date,1,1,,\n' +
    '2026-01-04,P-1,Wobbling,bad mode,1,1,,\n' +
    '2026-01-05,P-1,OHE,neg,-1,1,,\n';
  const rows = parseCsv(csv);
  assert.equal(rows.length, 5);
  const { events, errors } = logRowsToEvents(rows, { 'P-1': asset });
  assert.equal(events.length, 1);
  assert.equal(events[0].failureMode, 'VIB');
  assert.equal(events[0].mechanism, 'WEAR');
  assert.equal(events[0].description, 'Noisy, hot bearing');
  assert.equal(events[0].fix, 'Replaced bearing "6308"');
  assert.deepEqual(errors.map((e) => e.line), [3, 4, 5, 6]);
});

test('ISO 14224 lookups accept codes and names', () => {
  assert.equal(iso.normaliseMode('vib'), 'VIB');
  assert.equal(iso.normaliseMode('Fail to start'), 'FTS');
  assert.equal(iso.normaliseMode('nonsense'), null);
  assert.equal(iso.normaliseMechanism('Corrosion'), 'CORROSION');
});

test('sample plant is consistent and tells a clear story', () => {
  const s = buildSample('2026-12-14');
  const ids = new Set(s.assets.map((a) => a.id));
  assert.equal(ids.size, s.assets.length);
  for (const e of s.events) assert.ok(ids.has(e.assetId), e.id);
  for (const p of s.plans) assert.ok(ids.has(p.assetId), p.id);
  for (const e of s.events) assert.ok(iso.normaliseMode(e.failureMode) && iso.normaliseMechanism(e.mechanism), e.id);
  const bad = A.badActors(s.assets, s.events, A.defaultWindow('2026-12-14'));
  assert.deepEqual(bad.slice(0, 2).map((b) => b.tag), ['G-401', 'C-301']);
  const c = A.pmCompliance(s.pmOrders, A.defaultWindow('2026-12-14'), '2026-12-14');
  assert.ok(c.pct > 50 && c.pct < 95, `compliance ${c.pct}`);
});
