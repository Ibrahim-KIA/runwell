'use strict';
const { UserError } = require('./service');

// Methods the RunWell screens may call. Each receives the payload from the
// screen and returns plain JSON. Errors are turned into a message the screen
// can show; unexpected errors are logged with their stack.
const METHODS = [
  'getSetup',
  'listProjects',
  'listIssueTypes',
  'saveConfig',
  'reportFailure',
  'raiseDuePm',
  'closeOutEvent',
  'completePm',
  'linkExistingIssue',
  'getDashboard',
  'listAssets',
  'getAsset',
  'saveAsset',
  'deleteAsset',
  'listPlans',
  'savePlan',
  'deletePlan',
  'listEvents',
  'similar',
  'getIssueContext',
  'importLog',
  'loadSample',
  'resetData',
];

function defineAll(resolver, getService) {
  for (const name of METHODS) {
    resolver.define(name, async ({ payload, context }) => {
      const svc = getService(context);
      const input = { ...(payload || {}) };
      // The issue in view always comes from Forge, never from the screen.
      const issueKey = context && context.extension && context.extension.issue && context.extension.issue.key;
      if (issueKey && ['getIssueContext', 'closeOutEvent', 'completePm', 'linkExistingIssue'].includes(name)) input.issueKey = issueKey;
      if (context && context.accountId) input.accountId = context.accountId;
      try {
        return { ok: true, data: await svc[name](input) };
      } catch (err) {
        if (err instanceof UserError) return { ok: false, error: err.message };
        if (err && err.status) return { ok: false, error: err.message };
        console.error(`RunWell ${name} failed`, err);
        return { ok: false, error: `Something went wrong in RunWell (${name}). The details are in the app logs.` };
      }
    });
  }
  return resolver;
}

module.exports = { defineAll, METHODS };
