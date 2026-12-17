'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Store, MemoryBackend } = require('../src/store');
const { makeJira } = require('../src/jira');
const { createService, UserError } = require('../src/service');
const { makeActions } = require('../src/actions');
const { defineAll } = require('../src/resolvers');
const { createFakeJira } = require('../dev/fake-jira');

function setup(day = '2026-12-14') {
  const fake = createFakeJira();
  const store = new Store(new MemoryBackend());
  const jira = makeJira({ transport: fake.transport, route: fake.route });
  const svc = createService({ store, jira, now: () => new Date(day + 'T09:00:00Z') });
  return { fake, store, svc };
}

test('work orders need a configured project, and config is validated against Jira', async () => {
  const { svc } = setup();
  await svc.loadSample({});
  await assert.rejects(svc.reportFailure({ assetTag: 'P-101A', failureMode: 'VIB' }), UserError);
  await assert.rejects(svc.saveConfig({ projectKey: 'MNT', issueTypeId: '99' }), /not available/);
  await assert.rejects(svc.saveConfig({ projectKey: 'NOPE', issueTypeId: '10001' }), /404/);
  const cfg = await svc.saveConfig({ projectKey: 'MNT', issueTypeId: '10001' });
  assert.equal(cfg.issueTypeName, 'Task');
});

test('loading the sample creates live work orders in Jira when a project is set', async () => {
  const { svc, fake } = setup();
  await svc.saveConfig({ projectKey: 'MNT', issueTypeId: '10001' });
  const res = await svc.loadSample({});
  assert.equal(res.assets, 14);
  assert.ok(res.workOrders.length >= 3, `work orders ${res.workOrders}`);
  assert.deepEqual(res.pmErrors, []);
  const first = fake.issues.get(res.workOrders[0]);
  assert.match(first.fields.summary, /^\[C-301\]/);
  assert.ok(first.fields.labels.includes('runwell-corrective'));
  assert.ok(first.fields.labels.includes('asset-c-301'));
  await assert.rejects(svc.loadSample({}), /already has data/);
  const again = await svc.loadSample({ replace: true, createWorkOrders: false });
  assert.equal(again.assets, 14);
  const setupInfo = await svc.getSetup();
  assert.equal(setupInfo.counts.assets, 14);
  assert.equal(setupInfo.config.projectKey, 'MNT');
});

test('the daily run does not raise a second work order for the same plan', async () => {
  const { svc } = setup();
  await svc.saveConfig({ projectKey: 'MNT', issueTypeId: '10001' });
  await svc.loadSample({ createWorkOrders: false });
  const first = await svc.raiseDuePm();
  assert.ok(first.created.length > 0);
  const second = await svc.raiseDuePm();
  assert.equal(second.created.length, 0);
});

test('report, close out and learn: a closed failure becomes a suggested fix', async () => {
  const { svc, fake } = setup();
  await svc.saveConfig({ projectKey: 'MNT', issueTypeId: '10001' });
  await svc.loadSample({ createWorkOrders: false });
  const r = await svc.reportFailure({ assetTag: 'p-101b', failureMode: 'vibration', description: 'Standby pump vibrating badly after switchover', downtimeHours: 1.5 });
  assert.equal(r.asset.tag, 'P-101B');
  const ctx = await svc.getIssueContext({ issueKey: r.issueKey });
  assert.equal(ctx.linked, true);
  assert.equal(ctx.kind, 'event');
  assert.ok(ctx.similar.matches.some((m) => m.assetTag === 'P-101A' && m.failureMode === 'VIB'), 'finds the sister pump history');
  await assert.rejects(svc.closeOutEvent({ issueKey: r.issueKey, mechanism: 'MISALIGN' }), /Describe what was done/);
  await assert.rejects(svc.closeOutEvent({ issueKey: r.issueKey, mechanism: 'MISALIGN', fix: 'x', downtimeHours: -3 }), /between 0 and 8760/);
  const closed = await svc.closeOutEvent({ issueKey: r.issueKey, mechanism: 'Misalignment', cause: 'INSTALL', downtimeHours: 3, repairHours: 2, fix: 'Realigned after base bolts were found loose', parts: '' });
  assert.equal(closed.status, 'closed');
  assert.equal(closed.mechanism, 'MISALIGN');
  assert.equal(fake.comments.filter((c) => c.key === r.issueKey).length, 1);
  const sim = await svc.similar({ text: 'pump vibration, base bolts loose', failureMode: 'VIB', assetTag: 'P-101A' });
  assert.ok(sim.suggestedFixes.some((f) => /base bolts/.test(f.fix)));
});

test('completing a PM updates the plan and is idempotent; Jira Done also completes it', async () => {
  const { svc, store } = setup();
  await svc.saveConfig({ projectKey: 'MNT', issueTypeId: '10001' });
  await svc.loadSample({ createWorkOrders: false });
  const { created } = await svc.raiseDuePm();
  const one = created[0];
  const res = await svc.completePm({ issueKey: one.issueKey, notes: 'All good' });
  assert.equal(res.order.completedDate, '2026-12-14');
  const plan = await store.getPlan(res.order.planId);
  assert.equal(plan.lastDone, '2026-12-14');
  assert.equal((await svc.completePm({ issueKey: one.issueKey })).alreadyDone, true);
  const two = created[1];
  const out = await svc.onIssueUpdated({ issue: { key: two.issueKey, fields: { status: { statusCategory: { key: 'done' } } } } });
  assert.equal(out.completedPm, true);
  const skip = await svc.onIssueUpdated({ issue: { key: 'MNT-999', fields: { status: { statusCategory: { key: 'done' } } } } });
  assert.equal(skip.skipped, 'not linked');
});

test('assets: validation, unique tags and protected history', async () => {
  const { svc } = setup();
  await svc.loadSample({ createWorkOrders: false });
  await assert.rejects(svc.saveAsset({ tag: 'G-401', name: 'dup', criticality: 'A' }), /already used/);
  await assert.rejects(svc.saveAsset({ tag: 'bad tag!', name: 'x', criticality: 'A' }), /letters, numbers/);
  await assert.rejects(svc.saveAsset({ tag: 'X-1', name: 'x', criticality: 'Z' }), /A, B or C/);
  const a = await svc.saveAsset({ tag: 'x-1', name: 'New pump', criticality: 'B', equipmentClass: 'Centrifugal pump' });
  assert.equal(a.tag, 'X-1');
  const g = await svc.resolveAsset({ assetTag: 'G-401' });
  await assert.rejects(svc.deleteAsset({ assetId: g.id }), /maintenance history/);
  assert.deepEqual(await svc.deleteAsset({ assetId: a.id }), { deleted: true });
  await assert.rejects(svc.resolveAsset({ assetTag: 'P-101' }), /matches 2 assets/);
});

test('plans: validation and safe deletion', async () => {
  const { svc } = setup();
  await svc.saveConfig({ projectKey: 'MNT', issueTypeId: '10001' });
  await svc.loadSample({ createWorkOrders: false });
  await assert.rejects(svc.savePlan({ assetTag: 'G-401', title: 'x', intervalDays: 0 }), /whole number of days/);
  await assert.rejects(svc.savePlan({ assetTag: 'G-401', title: '', intervalDays: 7 }), /short title/);
  const p = await svc.savePlan({ assetTag: 'W-204', title: 'Tunnel check', intervalDays: 14, checklist: 'Check heaters\n\nCheck belt' });
  assert.deepEqual(p.checklist, ['Check heaters', 'Check belt']);
  const { created } = await svc.raiseDuePm();
  const open = created.find((c) => c.assetTag === 'W-204');
  assert.ok(open, 'new plan with no history is due today');
  await assert.rejects(svc.deletePlan({ planId: p.id }), new RegExp(open.issueKey));
});

test('dashboard figures for the sample plant', async () => {
  const { svc } = setup();
  await svc.loadSample({ createWorkOrders: false });
  const d = await svc.getDashboard({});
  assert.equal(d.kpis.assets, 14);
  assert.equal(d.badActors[0].tag, 'G-401');
  assert.ok(d.kpis.criticalAvailability > 99 && d.kpis.criticalAvailability < 100);
  assert.ok(d.insights.length > 0);
  assert.equal(d.trend.length, 12);
  assert.ok(d.upcoming.some((u) => u.state === 'overdue'));
});

test('CSV import adds history for known assets and reports the rest', async () => {
  const { svc } = setup();
  await svc.loadSample({ createWorkOrders: false });
  const res = await svc.importLog({ csv: 'date,asset_tag,failure_mode,description,downtime_hours\n2026-11-01,B-501,LOO,Low steam,2\n2026-11-02,ZZ-1,LOO,?,1\n' });
  assert.equal(res.imported, 1);
  assert.equal(res.errorCount, 1);
  await assert.rejects(svc.importLog({ csv: '' }), /Paste the CSV/);
});

test('Rovo actions return compact answers and use the work item in context', async () => {
  const { svc } = setup();
  await svc.saveConfig({ projectKey: 'MNT', issueTypeId: '10001' });
  const loaded = await svc.loadSample({});
  const actions = makeActions(() => svc);
  const health = await actions.plantHealth({});
  assert.equal(health.badActors[0].tag, 'G-401');
  const inContext = await actions.similarFailures({ context: { jira: { issueKey: loaded.workOrders[0] } } });
  assert.equal(inContext.searchedFor.assetTag, 'C-301');
  assert.ok(inContext.fixesThatWorkedBefore.length > 0);
  assert.ok(inContext.matches[0].what.toLowerCase().includes('compressor'));
  const rel = await actions.assetReliability({ context: { jira: { issueKey: loaded.workOrders[0] } } });
  assert.equal(rel.asset.tag, 'C-301');
  const rca = await actions.rcaBrief({ assetTag: 'G-401' });
  assert.equal(rca.failureMode, 'Fail to start on demand');
  assert.ok(rca.occurrences >= 6);
  const due = await actions.dueMaintenance({ days: 7 });
  assert.ok(due.count > 0);
  const bad = await actions.reportFailure({ assetTag: 'NOPE', failureMode: 'VIB' }, {});
  assert.match(bad.error, /No asset found/);
  const ok = await actions.reportFailure({ assetTag: 'K-202', failureMode: 'ERO', title: 'Loose caps' }, { accountId: 'u1' });
  assert.match(ok.created, /^MNT-/);
});

test('resolvers take the work item from Forge context, not the screen', async () => {
  const { svc } = setup();
  await svc.saveConfig({ projectKey: 'MNT', issueTypeId: '10001' });
  const loaded = await svc.loadSample({});
  const defs = {};
  defineAll({ define: (n, fn) => { defs[n] = fn; } }, () => svc);
  const res = await defs.getIssueContext({ payload: { issueKey: 'MNT-999' }, context: { extension: { issue: { key: loaded.workOrders[0] } } } });
  assert.equal(res.ok, true);
  assert.equal(res.data.issueKey, loaded.workOrders[0]);
  const err = await defs.reportFailure({ payload: { assetTag: 'NOPE', failureMode: 'VIB' }, context: {} });
  assert.deepEqual(err, { ok: false, error: 'No asset found for tag "NOPE".' });
});
