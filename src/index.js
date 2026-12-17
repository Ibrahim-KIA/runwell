'use strict';
const Resolver = require('@forge/resolver').default;
const { serviceAs } = require('./forge');
const { defineAll } = require('./resolvers');
const { makeActions } = require('./actions');

// Screens (global page and work item panel) call these as the signed-in user.
const resolver = defineAll(new Resolver(), () => serviceAs('user'));
exports.handler = resolver.getDefinitions();

// Rovo agent actions and MCP tools.
const actions = makeActions((who) => serviceAs(who === 'app' ? 'app' : 'user'));
exports.plantHealth = actions.plantHealth;
exports.assetReliability = actions.assetReliability;
exports.similarFailures = actions.similarFailures;
exports.dueMaintenance = actions.dueMaintenance;
exports.reportFailure = actions.reportFailure;
exports.rcaBrief = actions.rcaBrief;

// Daily: raise work orders for preventive plans that fall due.
exports.dailyPm = async () => {
  const svc = serviceAs('app');
  try {
    const setup = await svc.getSetup();
    if (!setup.config || !setup.config.projectKey) {
      console.log('RunWell daily PM: no project chosen yet, nothing to do');
      return;
    }
    const res = await svc.raiseDuePm();
    console.log(`RunWell daily PM: raised ${res.created.length}, errors ${res.errors.length}`, JSON.stringify(res.errors));
  } catch (err) {
    console.error('RunWell daily PM failed', err);
    throw err;
  }
};

// Jira event: a linked work item moved to Done.
exports.issueUpdated = async (event) => {
  try {
    const res = await serviceAs('app').onIssueUpdated(event);
    if (res && !res.skipped) console.log('RunWell issue update', JSON.stringify(res));
  } catch (err) {
    console.error('RunWell issue update failed', err);
    throw err;
  }
};
