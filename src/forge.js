'use strict';
// Wires the service to the Forge runtime: KVS storage and the Jira REST API.
const api = require('@forge/api');
const { kvs, WhereConditions } = require('@forge/kvs');
const { Store, KvsBackend } = require('./store');
const { makeJira } = require('./jira');
const { createService } = require('./service');

const store = new Store(new KvsBackend(kvs, WhereConditions));

function serviceAs(who) {
  const requester = who === 'user' ? api.asUser() : api.asApp();
  const jira = makeJira({ transport: (r, init) => requester.requestJira(r, init), route: api.route });
  return createService({ store, jira });
}

module.exports = { serviceAs, store };
