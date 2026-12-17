'use strict';
const iso = require('./domain/iso14224');
const A = require('./domain/analytics');
const { findSimilar } = require('./domain/similarity');
const { planStatus, plansToRaise, nextDue } = require('./domain/pm');
const { parseCsv, logRowsToEvents } = require('./domain/csv');
const { buildSample } = require('./domain/sample');
const { today: todayOf, isDay, diffDays } = require('./domain/dates');
const { PREFIX, newId } = require('./store');

class UserError extends Error {}

const clean = (s, max = 2000) => String(s === undefined || s === null ? '' : s).trim().slice(0, max);
const hours = (v, label) => {
  if (v === undefined || v === null || v === '') return 0;
  const n = Number(v);
  if (!isFinite(n) || n < 0 || n > 8760) throw new UserError(`${label} must be a number of hours between 0 and 8760.`);
  return Math.round(n * 10) / 10;
};
const label = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function createService({ store, jira, now = () => new Date() }) {
  const today = () => todayOf(now());

  async function requireConfig() {
    const cfg = await store.getConfig();
    if (!cfg || !cfg.projectKey || !cfg.issueTypeId) {
      throw new UserError('Choose a Jira project for work orders on the RunWell Settings tab first.');
    }
    return cfg;
  }

  async function assetsIndex() {
    const assets = await store.listAssets();
    return {
      assets,
      byId: Object.fromEntries(assets.map((a) => [a.id, a])),
      byTag: Object.fromEntries(assets.map((a) => [a.tag.toUpperCase(), a])),
    };
  }

  async function resolveAsset({ assetId, assetTag }) {
    if (assetId) {
      const a = await store.getAsset(assetId);
      if (a) return a;
    }
    if (assetTag) {
      const { byTag, assets } = await assetsIndex();
      const t = String(assetTag).trim().toUpperCase();
      if (byTag[t]) return byTag[t];
      const loose = assets.filter((a) => a.tag.toUpperCase().includes(t) || a.name.toUpperCase().includes(t));
      if (loose.length === 1) return loose[0];
      if (loose.length > 1) throw new UserError(`"${assetTag}" matches ${loose.length} assets: ${loose.map((a) => a.tag).join(', ')}. Use the exact tag.`);
    }
    throw new UserError(`No asset found for ${assetTag ? `tag "${assetTag}"` : 'that id'}.`);
  }

  function openPmByPlan(pmOrders) {
    const out = {};
    for (const o of pmOrders) if (!o.completedDate) out[o.planId] = o;
    return out;
  }

  // ---------- Setup ----------
  async function getSetup() {
    const cfg = await store.getConfig();
    const snap = await store.snapshot();
    return {
      config: cfg,
      counts: {
        assets: snap.assets.length,
        plans: snap.plans.length,
        events: snap.events.length,
        pmOrders: snap.pmOrders.length,
      },
      hasSample: snap.assets.some((a) => a.sample),
      reference: {
        failureModes: iso.FAILURE_MODES,
        mechanisms: iso.MECHANISMS,
        causes: iso.CAUSES,
        equipmentClasses: iso.EQUIPMENT_CLASSES,
        criticality: iso.CRITICALITY,
      },
      today: today(),
    };
  }

  async function listProjects() {
    return jira.listProjects();
  }
  async function listIssueTypes({ projectKey }) {
    if (!projectKey) throw new UserError('Pick a project first.');
    return jira.listIssueTypes(projectKey);
  }
  async function saveConfig({ projectKey, issueTypeId, issueTypeName }) {
    if (!projectKey || !issueTypeId) throw new UserError('Pick both a project and a work type.');
    const types = await jira.listIssueTypes(projectKey);
    const type = types.find((t) => String(t.id) === String(issueTypeId));
    if (!type) throw new UserError(`Work type ${issueTypeName || issueTypeId} is not available in project ${projectKey}.`);
    const prev = (await store.getConfig()) || {};
    return store.setConfig({ ...prev, projectKey, issueTypeId: String(type.id), issueTypeName: type.name, updatedAt: now().toISOString() });
  }

  // ---------- Work orders ----------
  async function createWorkOrder(cfg, { asset, kind, summary, description, extraLabels = [] }) {
    const labels = ['runwell', kind === 'pm' ? 'runwell-pm' : 'runwell-corrective', `asset-${label(asset.tag)}`, ...extraLabels];
    return jira.createIssue({ projectKey: cfg.projectKey, issueTypeId: cfg.issueTypeId, summary, description, labels });
  }

  async function reportFailure(input) {
    const cfg = await requireConfig();
    const asset = await resolveAsset(input);
    const mode = iso.normaliseMode(input.failureMode);
    if (!mode) throw new UserError(`Unknown failure mode "${input.failureMode}". Use one of: ${iso.FAILURE_MODES.map((m) => m.code).join(', ')}.`);
    const title = clean(input.title, 200) || `${iso.modeName(mode)} on ${asset.name}`;
    const description = clean(input.description);
    const date = input.date && isDay(input.date) ? input.date : today();
    if (date > today()) throw new UserError('The failure date cannot be in the future.');
    const ev = {
      id: newId('e'),
      assetId: asset.id,
      date,
      type: 'corrective',
      status: 'open',
      source: input.source || 'app',
      failureMode: mode,
      mechanism: null,
      cause: null,
      title,
      description,
      fix: '',
      parts: '',
      downtimeHours: hours(input.downtimeHours, 'Downtime'),
      repairHours: 0,
      reportedBy: input.accountId || null,
    };
    const crit = iso.CRITICALITY[asset.criticality];
    const issue = await createWorkOrder(cfg, {
      asset,
      kind: 'corrective',
      summary: `[${asset.tag}] ${title}`,
      description: [
        { h: 'Failure report' },
        `Asset: ${asset.tag} ${asset.name} (${asset.equipmentClass}, ${asset.location || 'no location'})`,
        `Criticality: ${crit ? crit.label : asset.criticality}`,
        `Failure mode: ${mode} ${iso.modeName(mode)}`,
        `Date: ${date}`,
        description ? `What happened: ${description}` : null,
        'Record the cause, downtime and fix in the RunWell panel on this work item when the job is done.',
      ],
    });
    ev.issueKey = issue.key;
    await store.putEvent(ev);
    await store.linkIssue(issue.key, 'event', ev.id);
    return { event: ev, issueKey: issue.key, asset: { id: asset.id, tag: asset.tag, name: asset.name } };
  }

  async function raiseDuePm() {
    const cfg = await requireConfig();
    const [plans, pmOrders, { byId }] = await Promise.all([store.listPlans(), store.listPmOrders(), assetsIndex()]);
    const due = plansToRaise(plans, openPmByPlan(pmOrders), today());
    const created = [];
    const errors = [];
    for (const p of due) {
      const asset = byId[p.assetId];
      if (!asset) {
        errors.push({ planId: p.id, error: 'The asset for this plan no longer exists.' });
        continue;
      }
      const dueDate = nextDue(p);
      try {
        const issue = await createWorkOrder(cfg, {
          asset,
          kind: 'pm',
          summary: `[${asset.tag}] PM: ${p.title} (due ${dueDate})`,
          description: [
            { h: 'Preventive maintenance' },
            `Asset: ${asset.tag} ${asset.name}`,
            `Plan: ${p.title}, every ${p.intervalDays} days`,
            `Due: ${dueDate}`,
            { h: 'Checklist' },
            { list: p.checklist && p.checklist.length ? p.checklist : ['Carry out the planned work'] },
            'Mark the work as done in the RunWell panel, or move the work item to Done.',
          ],
        });
        const order = { id: newId('o'), planId: p.id, assetId: p.assetId, dueDate, completedDate: null, issueKey: issue.key, source: 'app' };
        await store.putPmOrder(order);
        await store.linkIssue(issue.key, 'pmOrder', order.id);
        created.push({ issueKey: issue.key, assetTag: asset.tag, plan: p.title, dueDate });
      } catch (err) {
        errors.push({ planId: p.id, assetTag: asset.tag, error: err.message });
      }
    }
    return { created, errors };
  }

  async function closeOutEvent(input) {
    const ev = input.eventId ? await store.getEvent(input.eventId) : await recordForIssue(input.issueKey, 'event');
    if (!ev) throw new UserError('This work item is not a RunWell corrective work order.');
    const mechanism = input.mechanism ? iso.normaliseMechanism(input.mechanism) : null;
    if (input.mechanism && !mechanism) throw new UserError(`Unknown failure mechanism "${input.mechanism}".`);
    const mode = input.failureMode ? iso.normaliseMode(input.failureMode) : ev.failureMode;
    if (!mode) throw new UserError(`Unknown failure mode "${input.failureMode}".`);
    const updated = {
      ...ev,
      failureMode: mode,
      mechanism: mechanism || ev.mechanism,
      cause: input.cause || ev.cause,
      downtimeHours: hours(input.downtimeHours ?? ev.downtimeHours, 'Downtime'),
      repairHours: hours(input.repairHours ?? ev.repairHours, 'Repair time'),
      fix: clean(input.fix ?? ev.fix),
      parts: clean(input.parts ?? ev.parts, 500),
      status: 'closed',
      closedDate: today(),
    };
    if (!updated.fix) throw new UserError('Describe what was done to fix it, so the next person can learn from it.');
    await store.putEvent(updated);
    if (updated.issueKey) {
      await jira.addComment(updated.issueKey, [
        { h: 'RunWell close-out' },
        { list: [
          `Failure mode: ${updated.failureMode} ${iso.modeName(updated.failureMode)}`,
          `Mechanism: ${updated.mechanism ? iso.mechanismName(updated.mechanism) : 'not recorded'}`,
          `Cause: ${updated.cause ? iso.causeName(updated.cause) : 'not recorded'}`,
          `Downtime: ${updated.downtimeHours} h, repair: ${updated.repairHours} h`,
          `Fix: ${updated.fix}`,
          updated.parts ? `Parts: ${updated.parts}` : 'Parts: none',
        ] },
      ]);
    }
    return updated;
  }

  async function completePm(input) {
    const order = input.orderId ? await store.getPmOrder(input.orderId) : await recordForIssue(input.issueKey, 'pmOrder');
    if (!order) throw new UserError('This work item is not a RunWell preventive work order.');
    if (order.completedDate) return { order, alreadyDone: true };
    const done = input.completedDate && isDay(input.completedDate) ? input.completedDate : today();
    if (done > today()) throw new UserError('The completion date cannot be in the future.');
    const updated = { ...order, completedDate: done, notes: clean(input.notes, 1000) };
    await store.putPmOrder(updated);
    const plan = await store.getPlan(order.planId);
    if (plan && (!plan.lastDone || done > plan.lastDone)) await store.putPlan({ ...plan, lastDone: done });
    if (order.issueKey && input.comment !== false) {
      const late = diffDays(done, order.dueDate);
      await jira.addComment(order.issueKey, [
        `RunWell: preventive work recorded as done on ${done} (${late > 0 ? `${late} days after the due date` : 'on time'}).`,
        updated.notes ? `Notes: ${updated.notes}` : null,
        plan ? `Next due: ${nextDue({ ...plan, lastDone: done > (plan.lastDone || '') ? done : plan.lastDone })}` : null,
      ]);
    }
    return { order: updated, alreadyDone: false };
  }

  async function recordForIssue(issueKey, kind) {
    if (!issueKey) return null;
    const link = await store.getLink(issueKey);
    if (!link || (kind && link.kind !== kind)) return null;
    return link.kind === 'event' ? store.getEvent(link.id) : store.getPmOrder(link.id);
  }

  // Turns an existing Jira work item into a RunWell corrective work order.
  async function linkExistingIssue(input) {
    if (!input.issueKey) throw new UserError('No work item to link.');
    const existing = await store.getLink(input.issueKey);
    if (existing) throw new UserError(`${input.issueKey} is already linked to RunWell.`);
    const asset = await resolveAsset(input);
    const mode = iso.normaliseMode(input.failureMode);
    if (!mode) throw new UserError('Pick a failure mode.');
    const issue = await jira.getIssue(input.issueKey);
    const ev = {
      id: newId('e'),
      assetId: asset.id,
      date: issue.created ? issue.created.slice(0, 10) : today(),
      type: 'corrective',
      status: 'open',
      source: 'linked',
      failureMode: mode,
      mechanism: null,
      cause: null,
      title: issue.summary || '',
      description: clean(input.description),
      fix: '',
      parts: '',
      downtimeHours: hours(input.downtimeHours, 'Downtime'),
      repairHours: 0,
      issueKey: input.issueKey,
    };
    await store.putEvent(ev);
    await store.linkIssue(input.issueKey, 'event', ev.id);
    return ev;
  }

  // ---------- Reading ----------
  async function getDashboard({ days = 365 } = {}) {
    const t = today();
    const window = A.defaultWindow(t, Math.min(Math.max(Number(days) || 365, 30), 730));
    const snap = await store.snapshot();
    const { assets, events, plans, pmOrders } = snap;
    const byId = Object.fromEntries(assets.map((a) => [a.id, a]));
    const failures = events.filter((e) => A.isFailure(e) && e.date >= window.start && e.date <= window.end);
    const downtime = failures.reduce((s, e) => s + (Number(e.downtimeHours) || 0), 0);
    const critical = assets.filter((a) => a.criticality === 'A');
    const calendarHours = (diffDays(window.end, window.start) + 1) * 24;
    const critRel = critical.map((a) => A.assetReliability(a, events, window));
    const critFailures = critRel.reduce((s, r) => s + r.failures, 0);
    const critDowntime = critRel.reduce((s, r) => s + r.downtimeHours, 0);
    const openPm = openPmByPlan(pmOrders);
    const planRows = plans
      .filter((p) => p.active !== false)
      .map((p) => ({ plan: p, status: planStatus(p, t, openPm[p.id]), asset: byId[p.assetId] }))
      .filter((r) => r.asset);
    const upcoming = planRows
      .filter((r) => r.status.daysLeft !== null && r.status.daysLeft <= 14)
      .sort((a, b) => a.status.daysLeft - b.status.daysLeft)
      .slice(0, 8)
      .map((r) => ({
        planId: r.plan.id,
        title: r.plan.title,
        assetTag: r.asset.tag,
        assetName: r.asset.name,
        due: r.status.due,
        daysLeft: r.status.daysLeft,
        state: r.status.state,
        issueKey: openPm[r.plan.id] ? openPm[r.plan.id].issueKey : null,
      }));
    const insights = [];
    for (const a of assets) {
      for (const i of A.insightsForAsset(a, events, plans, window)) insights.push({ ...i, assetId: a.id, assetTag: a.tag, assetName: a.name });
    }
    const sev = { high: 0, medium: 1, low: 2 };
    insights.sort((x, y) => sev[x.severity] - sev[y.severity] || (byId[x.assetId].criticality || 'C').localeCompare(byId[y.assetId].criticality || 'C'));
    const openWork = events.filter((e) => e.status === 'open' && e.issueKey).map((e) => ({ issueKey: e.issueKey, title: e.title, assetTag: byId[e.assetId] ? byId[e.assetId].tag : '?', date: e.date, kind: 'corrective' }))
      .concat(pmOrders.filter((o) => !o.completedDate && o.issueKey).map((o) => ({ issueKey: o.issueKey, title: (plans.find((p) => p.id === o.planId) || {}).title || 'Preventive work', assetTag: byId[o.assetId] ? byId[o.assetId].tag : '?', date: o.dueDate, kind: 'pm' })))
      .sort((a, b) => b.date.localeCompare(a.date));
    return {
      today: t,
      window,
      empty: assets.length === 0,
      kpis: {
        failures: failures.length,
        downtimeHours: A.round(downtime),
        criticalAvailability: critical.length ? A.round(((critical.length * calendarHours - critDowntime) / (critical.length * calendarHours)) * 100, 2) : null,
        criticalMtbfHours: critFailures ? A.round((critical.length * calendarHours - critDowntime) / critFailures, 0) : null,
        mttrHours: failures.length ? A.round(downtime / failures.length) : null,
        pmCompliance: A.pmCompliance(pmOrders, window, t),
        overduePm: planRows.filter((r) => r.status.state === 'overdue' || r.status.state === 'overdue-open').length,
        openWorkOrders: openWork.length,
        assets: assets.length,
        criticalAssets: critical.length,
      },
      badActors: A.badActors(assets, events, window, 6),
      pareto: A.failurePareto(events, window),
      trend: A.monthlyTrend(events, t, 12),
      upcoming,
      insights: insights.slice(0, 8),
      openWork: openWork.slice(0, 10),
    };
  }

  async function listAssets() {
    const t = today();
    const window = A.defaultWindow(t);
    const { assets, events, plans, pmOrders } = await store.snapshot();
    const openPm = openPmByPlan(pmOrders);
    return assets
      .map((a) => {
        const r = A.assetReliability(a, events, window);
        const myPlans = plans.filter((p) => p.assetId === a.id && p.active !== false);
        const states = myPlans.map((p) => planStatus(p, t, openPm[p.id]).state);
        return {
          ...a,
          reliability: r,
          planCount: myPlans.length,
          overduePlans: states.filter((s) => s.startsWith('overdue')).length,
          openWorkOrders: events.filter((e) => e.assetId === a.id && e.status === 'open').length + pmOrders.filter((o) => o.assetId === a.id && !o.completedDate).length,
          insightCount: A.insightsForAsset(a, events, plans, window).length,
        };
      })
      .sort((x, y) => (x.criticality || 'C').localeCompare(y.criticality || 'C') || x.tag.localeCompare(y.tag));
  }

  async function getAsset({ assetId, assetTag }) {
    const asset = await resolveAsset({ assetId, assetTag });
    const t = today();
    const window = A.defaultWindow(t);
    const { assets, events, plans, pmOrders } = await store.snapshot();
    const openPm = openPmByPlan(pmOrders);
    const mine = events.filter((e) => e.assetId === asset.id).sort((a, b) => b.date.localeCompare(a.date));
    const myPlans = plans.filter((p) => p.assetId === asset.id);
    return {
      asset,
      parent: asset.parentId ? assets.find((a) => a.id === asset.parentId) || null : null,
      children: assets.filter((a) => a.parentId === asset.id).map((a) => ({ id: a.id, tag: a.tag, name: a.name })),
      reliability: A.assetReliability(asset, events, window),
      insights: A.insightsForAsset(asset, events, plans, window),
      events: mine.slice(0, 50).map((e) => ({ ...e, failureModeName: iso.modeName(e.failureMode), mechanismName: e.mechanism ? iso.mechanismName(e.mechanism) : null })),
      plans: myPlans.map((p) => ({ ...p, status: planStatus(p, t, openPm[p.id]), openIssueKey: openPm[p.id] ? openPm[p.id].issueKey : null })),
      pmHistory: pmOrders.filter((o) => o.assetId === asset.id).sort((a, b) => b.dueDate.localeCompare(a.dueDate)).slice(0, 12),
      trend: A.monthlyTrend(mine, t, 12),
    };
  }

  async function saveAsset(input) {
    const tag = clean(input.tag, 40).toUpperCase();
    const name = clean(input.name, 120);
    if (!tag) throw new UserError('Every asset needs a tag, for example P-101A.');
    if (!/^[A-Z0-9][A-Z0-9._/-]*$/.test(tag)) throw new UserError('Use letters, numbers, dots, dashes or slashes in the tag.');
    if (!name) throw new UserError('Every asset needs a name.');
    if (!iso.CRITICALITY[input.criticality]) throw new UserError('Criticality must be A, B or C.');
    const { byTag } = await assetsIndex();
    const clash = byTag[tag];
    if (clash && clash.id !== input.id) throw new UserError(`Tag ${tag} is already used by ${clash.name}.`);
    const prev = input.id ? await store.getAsset(input.id) : null;
    if (input.id && !prev) throw new UserError('That asset no longer exists.');
    if (input.parentId && input.parentId === input.id) throw new UserError('An asset cannot be its own parent.');
    const asset = {
      ...(prev || {}),
      id: prev ? prev.id : newId('a'),
      tag,
      name,
      equipmentClass: iso.EQUIPMENT_CLASSES.includes(input.equipmentClass) ? input.equipmentClass : 'Other',
      criticality: input.criticality,
      location: clean(input.location, 120),
      site: clean(input.site, 120) || (prev && prev.site) || '',
      manufacturer: clean(input.manufacturer, 120),
      model: clean(input.model, 120),
      installDate: isDay(input.installDate) ? input.installDate : (prev && prev.installDate) || null,
      parentId: input.parentId || null,
    };
    return store.putAsset(asset);
  }

  async function deleteAsset({ assetId }) {
    const { events, plans, assets } = await store.snapshot();
    if (events.some((e) => e.assetId === assetId)) throw new UserError('This asset has maintenance history, so it cannot be deleted. History is what makes the reliability figures trustworthy.');
    if (assets.some((a) => a.parentId === assetId)) throw new UserError('Other assets sit under this one. Move or delete them first.');
    for (const p of plans.filter((x) => x.assetId === assetId)) await store.deletePlan(p.id);
    await store.deleteAsset(assetId);
    return { deleted: true };
  }

  async function listPlans() {
    const t = today();
    const { assets, plans, pmOrders } = await store.snapshot();
    const byId = Object.fromEntries(assets.map((a) => [a.id, a]));
    const openPm = openPmByPlan(pmOrders);
    return plans
      .map((p) => ({
        ...p,
        asset: byId[p.assetId] ? { id: p.assetId, tag: byId[p.assetId].tag, name: byId[p.assetId].name, criticality: byId[p.assetId].criticality } : null,
        status: planStatus(p, t, openPm[p.id]),
        openIssueKey: openPm[p.id] ? openPm[p.id].issueKey : null,
      }))
      .sort((a, b) => (a.status.daysLeft ?? 9999) - (b.status.daysLeft ?? 9999));
  }

  async function savePlan(input) {
    const asset = await resolveAsset(input);
    const title = clean(input.title, 120);
    if (!title) throw new UserError('Give the plan a short title, for example "Monthly lubrication".');
    const interval = Number(input.intervalDays);
    if (!Number.isInteger(interval) || interval < 1 || interval > 1825) throw new UserError('The interval must be a whole number of days between 1 and 1825.');
    const lead = input.leadDays === undefined || input.leadDays === '' ? 3 : Number(input.leadDays);
    if (!Number.isInteger(lead) || lead < 0 || lead > 60) throw new UserError('Days of notice must be a whole number between 0 and 60.');
    const prev = input.id ? await store.getPlan(input.id) : null;
    if (input.id && !prev) throw new UserError('That plan no longer exists.');
    const checklist = (Array.isArray(input.checklist) ? input.checklist : String(input.checklist || '').split('\n'))
      .map((s) => clean(s, 200))
      .filter(Boolean)
      .slice(0, 30);
    const lastDone = isDay(input.lastDone) ? input.lastDone : (prev && prev.lastDone) || null;
    const startDate = isDay(input.startDate) ? input.startDate : (prev && prev.startDate) || (lastDone ? null : today());
    if (lastDone && lastDone > today()) throw new UserError('The last time it was done cannot be in the future.');
    const plan = {
      ...(prev || {}),
      id: prev ? prev.id : newId('p'),
      assetId: asset.id,
      title,
      intervalDays: interval,
      leadDays: lead,
      lastDone,
      startDate,
      checklist,
      active: input.active !== false,
    };
    return store.putPlan(plan);
  }

  async function deletePlan({ planId }) {
    const pmOrders = await store.listPmOrders();
    const open = pmOrders.find((o) => o.planId === planId && !o.completedDate);
    if (open) throw new UserError(`Close work item ${open.issueKey} first, or pause the plan instead.`);
    await store.deletePlan(planId);
    return { deleted: true };
  }

  async function listEvents({ assetId, limit = 200 } = {}) {
    const { assets, events } = await store.snapshot();
    const byId = Object.fromEntries(assets.map((a) => [a.id, a]));
    return events
      .filter((e) => !assetId || e.assetId === assetId)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, Math.min(Number(limit) || 200, 500))
      .map((e) => ({
        ...e,
        assetTag: byId[e.assetId] ? byId[e.assetId].tag : '?',
        assetName: byId[e.assetId] ? byId[e.assetId].name : 'Deleted asset',
        failureModeName: iso.modeName(e.failureMode),
        mechanismName: e.mechanism ? iso.mechanismName(e.mechanism) : null,
      }));
  }

  async function similar({ text, failureMode, assetId, assetTag, excludeId }) {
    const { byId, byTag } = await assetsIndex();
    const asset = assetId ? byId[assetId] : assetTag ? byTag[String(assetTag).toUpperCase()] : null;
    const events = (await store.listEvents()).filter((e) => e.status === 'closed');
    return findSimilar({ text, failureMode: iso.normaliseMode(failureMode), assetId: asset ? asset.id : null }, events, byId, { excludeId });
  }

  // Everything the Jira work item panel needs in one call.
  async function getIssueContext({ issueKey }) {
    if (!issueKey) throw new UserError('No work item in context.');
    const link = await store.getLink(issueKey);
    const setup = { reference: { failureModes: iso.FAILURE_MODES, mechanisms: iso.MECHANISMS, causes: iso.CAUSES } };
    if (!link) {
      const assets = (await store.listAssets()).map((a) => ({ id: a.id, tag: a.tag, name: a.name })).sort((a, b) => a.tag.localeCompare(b.tag));
      return { linked: false, issueKey, assets, ...setup };
    }
    const record = link.kind === 'event' ? await store.getEvent(link.id) : await store.getPmOrder(link.id);
    if (!record) return { linked: false, issueKey, broken: true, assets: [], ...setup };
    const detail = await getAsset({ assetId: record.assetId });
    const out = { linked: true, issueKey, kind: link.kind, record, asset: detail.asset, reliability: detail.reliability, insights: detail.insights, recent: detail.events.filter((e) => e.id !== record.id).slice(0, 5), ...setup };
    if (link.kind === 'event') {
      out.similar = await similar({ text: `${record.title} ${record.description}`, failureMode: record.failureMode, assetId: record.assetId, excludeId: record.id });
    } else {
      out.plan = await store.getPlan(record.planId);
    }
    return out;
  }

  async function importLog({ csv }) {
    if (!csv || !String(csv).trim()) throw new UserError('Paste the CSV text of your maintenance log.');
    if (String(csv).length > 500000) throw new UserError('That file is too large. Split it into parts under 500 KB.');
    const { byTag } = await assetsIndex();
    const rows = parseCsv(csv);
    if (!rows.length) throw new UserError('No rows found. The first line must be the column names.');
    const { events, errors } = logRowsToEvents(rows, byTag);
    const withIds = events.map((e) => ({ ...e, id: newId('e') }));
    await store.putMany(PREFIX.event, withIds);
    return { imported: withIds.length, errors: errors.slice(0, 50), errorCount: errors.length, rows: rows.length };
  }

  async function loadSample({ replace = false, createWorkOrders = true } = {}) {
    const existing = await store.snapshot();
    const hasData = existing.assets.length || existing.events.length;
    if (hasData && !replace) throw new UserError('RunWell already has data. Clear it first if you want the sample plant.');
    if (hasData) await store.clearData();
    const s = buildSample(today());
    await store.putMany(PREFIX.asset, s.assets);
    await store.putMany(PREFIX.plan, s.plans);
    await store.putMany(PREFIX.event, s.events);
    await store.putMany(PREFIX.pmOrder, s.pmOrders);
    const cfg = await store.getConfig();
    const out = { assets: s.assets.length, plans: s.plans.length, events: s.events.length, workOrders: [] };
    if (createWorkOrders && cfg && cfg.projectKey) {
      const live = await reportFailure({
        assetTag: 'C-301',
        failureMode: 'OHE',
        title: 'Compressor tripped on high temperature',
        description: 'Element outlet temperature alarm at 112 C during the morning shift. Room is hot and the cooler looks dusty.',
        downtimeHours: 2,
        source: 'sample',
      });
      out.workOrders.push(live.issueKey);
      const pm = await raiseDuePm();
      out.workOrders.push(...pm.created.map((c) => c.issueKey));
      out.pmErrors = pm.errors;
    }
    return out;
  }

  async function resetData() {
    const removed = await store.clearData();
    return { removed };
  }

  // Product trigger: when a linked preventive work item moves to Done, record it.
  async function onIssueUpdated(event) {
    const issue = event && event.issue;
    if (!issue || !issue.key) return { skipped: 'no issue' };
    const cat = issue.fields && issue.fields.status && issue.fields.status.statusCategory && issue.fields.status.statusCategory.key;
    if (cat !== 'done') return { skipped: 'not done' };
    const link = await store.getLink(issue.key);
    if (!link) return { skipped: 'not linked' };
    if (link.kind === 'pmOrder') {
      const res = await completePm({ orderId: link.id, comment: true });
      return { completedPm: !res.alreadyDone };
    }
    const ev = await store.getEvent(link.id);
    if (ev && ev.status === 'open' && !ev.resolvedDate) {
      await store.putEvent({ ...ev, resolvedDate: today() });
      return { markedResolved: true };
    }
    return { skipped: 'nothing to do' };
  }

  return {
    getSetup,
    listProjects,
    listIssueTypes,
    saveConfig,
    reportFailure,
    raiseDuePm,
    closeOutEvent,
    completePm,
    linkExistingIssue,
    getDashboard,
    listAssets,
    getAsset,
    saveAsset,
    deleteAsset,
    listPlans,
    savePlan,
    deletePlan,
    listEvents,
    similar,
    getIssueContext,
    importLog,
    loadSample,
    resetData,
    onIssueUpdated,
    resolveAsset,
  };
}

module.exports = { createService, UserError };
