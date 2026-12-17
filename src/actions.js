'use strict';
const iso = require('./domain/iso14224');
const { UserError } = require('./service');

// Rovo agent actions and MCP tools. They return compact JSON that the agent
// turns into an answer. Inputs are treated as untrusted text.

function issueKeyFrom(payload) {
  const c = payload && payload.context;
  return (c && c.jira && c.jira.issueKey) || (payload && payload.issueKey) || null;
}

function wrap(fn) {
  return async (payload, context) => {
    try {
      return await fn(payload || {}, context || {});
    } catch (err) {
      if (err instanceof UserError || (err && err.status)) return { error: err.message };
      console.error('RunWell action failed', err);
      return { error: 'RunWell could not complete this action. The details are in the app logs.' };
    }
  };
}

function makeActions(getService) {
  return {
    plantHealth: wrap(async (p) => {
      const d = await getService('user').getDashboard({ days: p.days || 365 });
      return {
        period: d.window,
        kpis: d.kpis,
        badActors: d.badActors.map((b) => ({ tag: b.tag, name: b.name, criticality: b.criticality, failures: b.failures, downtimeHours: b.downtimeHours, mtbfHours: b.mtbfHours, topFailureMode: b.topMode && b.topMode.name })),
        topFailureModes: d.pareto.slice(0, 5),
        overdueOrDueSoon: d.upcoming,
        insights: d.insights.map((i) => `${i.assetTag}: ${i.text}`),
      };
    }),

    assetReliability: wrap(async (p) => {
      let tag = p.assetTag;
      if (!tag) {
        const key = issueKeyFrom(p);
        if (key) {
          const ctx = await getService('user').getIssueContext({ issueKey: key });
          if (ctx.linked) tag = ctx.asset.tag;
        }
      }
      if (!tag) return { error: 'Tell me which asset (its tag, for example P-101A).' };
      const d = await getService('user').getAsset({ assetTag: tag });
      return {
        asset: { tag: d.asset.tag, name: d.asset.name, class: d.asset.equipmentClass, criticality: d.asset.criticality, location: d.asset.location },
        last12Months: d.reliability,
        insights: d.insights.map((i) => i.text),
        recentFailures: d.events.filter((e) => e.type !== 'pm').slice(0, 10).map((e) => ({ date: e.date, workItem: e.issueKey, mode: e.failureModeName, mechanism: e.mechanismName, what: e.title, fix: e.fix, downtimeHours: e.downtimeHours })),
        maintenancePlans: d.plans.map((pl) => ({ title: pl.title, everyDays: pl.intervalDays, lastDone: pl.lastDone, nextDue: pl.status.due, state: pl.status.state })),
      };
    }),

    similarFailures: wrap(async (p) => {
      let text = p.symptom || '';
      let mode = p.failureMode;
      let tag = p.assetTag;
      const key = issueKeyFrom(p);
      if (key && (!text || !tag)) {
        const ctx = await getService('user').getIssueContext({ issueKey: key });
        if (ctx.linked && ctx.kind === 'event') {
          text = text || `${ctx.record.title} ${ctx.record.description}`;
          mode = mode || ctx.record.failureMode;
          tag = tag || ctx.asset.tag;
        }
      }
      if (!text) return { error: 'Describe the symptom, for example "pump vibrating after motor change".' };
      const r = await getService('user').similar({ text, failureMode: mode, assetTag: tag });
      return {
        searchedFor: { symptom: text.slice(0, 300), failureMode: mode ? iso.modeName(iso.normaliseMode(mode)) : null, assetTag: tag || null },
        likelyMechanisms: r.likelyMechanisms,
        fixesThatWorkedBefore: r.suggestedFixes,
        matches: r.matches.map((m) => ({ date: m.date, workItem: m.issueKey, asset: m.assetTag, mode: m.failureModeName, mechanism: m.mechanismName, what: m.title, fix: m.fix, parts: m.parts, match: `${m.score}%` })),
      };
    }),

    dueMaintenance: wrap(async (p) => {
      const days = Math.min(Math.max(Number(p.days) || 14, 1), 90);
      const plans = await getService('user').listPlans();
      const rows = plans.filter((pl) => pl.active !== false && pl.status.daysLeft !== null && pl.status.daysLeft <= days);
      return {
        withinDays: days,
        count: rows.length,
        items: rows.map((pl) => ({ asset: pl.asset && pl.asset.tag, title: pl.title, due: pl.status.due, daysLeft: pl.status.daysLeft, state: pl.status.state, workItem: pl.openIssueKey })),
      };
    }),

    reportFailure: wrap(async (p, context) => {
      if (!p.assetTag) return { error: 'Which asset failed? Give its tag.' };
      const res = await getService('user').reportFailure({
        assetTag: p.assetTag,
        failureMode: p.failureMode,
        title: p.title,
        description: p.description,
        downtimeHours: p.downtimeHours,
        accountId: context.accountId,
        source: 'rovo',
      });
      return { created: res.issueKey, asset: res.asset, failureMode: iso.modeName(res.event.failureMode), message: `Work order ${res.issueKey} raised for ${res.asset.tag}.` };
    }),

    rcaBrief: wrap(async (p) => {
      if (!p.assetTag) return { error: 'Which asset? Give its tag.' };
      const svc = getService('user');
      const d = await svc.getAsset({ assetTag: p.assetTag });
      const mode = p.failureMode ? iso.normaliseMode(p.failureMode) : d.reliability.topMode && d.reliability.topMode.code;
      const evs = d.events.filter((e) => e.type !== 'pm' && (!mode || e.failureMode === mode));
      const mech = {};
      for (const e of evs) if (e.mechanism) mech[e.mechanismName] = (mech[e.mechanismName] || 0) + 1;
      return {
        asset: { tag: d.asset.tag, name: d.asset.name, class: d.asset.equipmentClass, criticality: d.asset.criticality },
        failureMode: mode ? iso.modeName(mode) : null,
        occurrences: evs.length,
        totalDowntimeHours: Math.round(evs.reduce((s, e) => s + (Number(e.downtimeHours) || 0), 0) * 10) / 10,
        mechanismsRecorded: mech,
        timeline: evs.slice(0, 15).map((e) => ({ date: e.date, workItem: e.issueKey, what: e.title, detail: e.description, fix: e.fix, parts: e.parts })),
        preventivePlans: d.plans.map((pl) => ({ title: pl.title, everyDays: pl.intervalDays, lastDone: pl.lastDone, state: pl.status.state, checklist: pl.checklist })),
        note: 'Facts only. Write the 5 whys and actions from this evidence, and say which steps are guesses.',
      };
    }),
  };
}

module.exports = { makeActions };
